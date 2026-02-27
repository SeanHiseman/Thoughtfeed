import authenticateCheck from '../functions/checks/authenticateCheck.js';
import { ContentAnalyser } from '../functions/contentAnalyser.js';
import dotenv from 'dotenv';
import { fileURLToPath } from 'url';
import fs from 'fs';
import { GenerateFileName } from '../functions/media_handling/generateFileName.js';
import { CourseProgress, Feeds, FeedChannels, Posts, Users } from '../models/relationships.js';
import path from 'path';
import OpenAI from 'openai';
import { Router } from 'express';
import { standardLimiter, higherLimiter } from '../functions/checks/limiters.js';
import { UploadToS3 } from '../functions/media_handling/s3Handling.js';
import { v4 } from 'uuid';

dotenv.config();
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const postsDir = path.join(__dirname, '..', 'media', 'posts');
if (!fs.existsSync(postsDir)) fs.mkdirSync(postsDir, { recursive: true });
const contentAnalyser = new ContentAnalyser();
const router = Router();
const grok = new OpenAI({
    apiKey: process.env.XAI_API_KEY,
    baseURL: 'https://api.x.ai/v1'
});

const fetchWikimediaImage = async (query) => {
    try {
        const params = new URLSearchParams({
            action: 'query',
            generator: 'search',
            gsrnamespace: '6',
            gsrsearch: query,
            gsrlimit: '5',
            prop: 'imageinfo',
            iiprop: 'url|extmetadata',
            iiurlwidth: '800',
            format: 'json',
            origin: '*'
        });
        const resp = await fetch(`https://commons.wikimedia.org/w/api.php?${params}`);
        if (!resp.ok) return null;
        const data = await resp.json();
        const pages = data?.query?.pages;
        if (!pages) return null;
        for (const page of Object.values(pages)) {
            const info = page.imageinfo?.[0];
            if (!info?.thumburl) continue;
            const meta = info.extmetadata || {};
            return {
                url: info.thumburl,
                title: page.title?.replace('File:', '') || '',
                artist: meta.Artist?.value?.replace(/<[^>]*>/g, '') || 'Unknown',
                license: meta.LicenseShortName?.value || 'Wikimedia Commons'
            };
        }
        return null;
    } catch (err) {
        console.error('[fetchWikimediaImage] error:', err.message);
        return null;
    }
};

const resolveImageSections = async (sections) => {
    if (!Array.isArray(sections)) return sections;
    const resolved = [];
    for (const section of sections) {
        if (section.type === 'image') {
            const result = await fetchWikimediaImage(section.search_query || section.title || '');
            if (result) {
                section.url = result.url;
                section.artist = result.artist;
                section.license = result.license;
                resolved.push(section);
            }
            // Drop image sections where Wikimedia fails
        } else {
            resolved.push(section);
        }
    }
    return resolved;
};

const LESSON_LENGTH_MAP = { Short: 3, Medium: 5, Long: 8 };
const SECTION_LENGTH_MAP = { Short: '1-2 paragraphs', Medium: '2-3 paragraphs', Long: '3-5 paragraphs' };
const COURSE_LENGTH_MAP = { Short: 3, Medium: 5, Long: 8 };

const trackUsage = async (completion, session) => {
    const inputTokens = completion.usage?.prompt_tokens || 0;
    const outputTokens = completion.usage?.completion_tokens || 0;
    const hasMembership = session.has_membership || false;
    const inputMultiplier = hasMembership ? 3.0 : 0.25;
    const outputMultiplier = hasMembership ? 15.0 : 1.25;
    const totalTokens = (inputTokens * inputMultiplier) + (outputTokens * outputMultiplier);
    await Users.increment('usage_count', {
        by: totalTokens,
        where: { user_id: session.user_id }
    });
};

router.post('/generate_lesson', authenticateCheck, standardLimiter, async (req, res) => {
    const timeout = setTimeout(() => {
        if (!res.headersSent) {
            res.status(408).json({ success: false, error: 'Request timeout' });
        }
    }, 120000);
    try {
        const startTime = Date.now();
        const log = (step) => console.log(`[generate_lesson] ${step} — ${Date.now() - startTime}ms`);

        const { prompt, difficulty = 'Intermediate', lessonLength = 'Medium', sectionLength = 'Medium', courseLength, feed_id, channel_id } = req.body;
        log(`START prompt="${prompt?.slice(0, 50)}" feed=${feed_id} channel=${channel_id}`);

        if (!prompt || !prompt.trim()) {
            clearTimeout(timeout);
            return res.status(400).json({ success: false, error: 'Prompt is required' });
        }
        if (!feed_id || !channel_id) {
            clearTimeout(timeout);
            return res.status(400).json({ success: false, error: 'Feed and channel are required' });
        }
        const viewerId = req.session.viewer_id;
        if (!viewerId) {
            clearTimeout(timeout);
            return res.status(401).json({ success: false, error: 'Not authenticated' });
        }
        const hasMembership = req.session.has_membership || false;
        const model = 'grok-3-fast';
        const paragraphLength = SECTION_LENGTH_MAP[sectionLength] || '2-3 paragraphs';

        const isCourse = !!courseLength;
        const partCount = isCourse ? (COURSE_LENGTH_MAP[courseLength] || 5) : 0;
        const sectionCount = isCourse ? (LESSON_LENGTH_MAP[lessonLength] || 5) : (LESSON_LENGTH_MAP[lessonLength] || 5);

        let lesson;
        let completion;

        if (isCourse) {
            log(`Course mode: ${partCount} parts, ${sectionCount} sections/part, detail: ${paragraphLength}`);

            const systemPrompt = `You are a course generator for Deepfeed, an AI-powered learning platform. Generate a structured multi-part course as JSON.

You must generate:
1. A course title
2. An outline with titles for all ${partCount} parts
3. The full content for Part 1 only

Part 1 requirements:
- ${sectionCount} content sections, each followed by either a multiple-choice quiz OR a written response question
- Alternate between quiz types: use mostly multiple-choice (type "quiz"), but include 1-2 written response questions (type "written") spread throughout
- Include 1-2 visual sections (chart, image, or diagram) interspersed among content sections
- Difficulty: ${difficulty} — adjust complexity and vocabulary accordingly
- Each content section body should be ${paragraphLength} of educational content
- Content should build progressively within the part
- No markdown formatting inside body text — plain prose only

Question types:
1. Multiple choice (type "quiz"): 4 options, one correct answer index, and an explanation
2. Written response (type "written"): An open-ended question with an expected_answer that describes what a good answer should cover

Visual section types:
3. Chart (type "chart"): chart_type is "bar", "line", or "pie". Include title, data array with 4-8 objects, xKey, and dataKeys array.
4. Image (type "image"): Include search_query (2-4 specific keywords for finding an educational image), title, and alt text. Set url to null.
5. Diagram (type "diagram"): Include title and mermaid string using simple "graph TD" or "graph LR" syntax with 4-8 nodes. No special characters in node labels.`;

            const userPrompt = `Generate a structured multi-part course for the topic: "${prompt}"`;

            const jsonSchema = `Respond with JSON:
{
  "title": "<course title>",
  "is_course": true,
  "part_count": ${partCount},
  "difficulty": "${difficulty}",
  "section_length": "${paragraphLength}",
  "outline": [
    { "part_number": 1, "title": "<part 1 title>" },
    { "part_number": 2, "title": "<part 2 title>" },
    ...for all ${partCount} parts
  ],
  "parts": {
    "1": {
      "part_number": 1,
      "title": "<part 1 title matching outline>",
      "sections": [
        { "type": "content", "title": "<title>", "body": "<${paragraphLength}>" },
        { "type": "quiz", "question": "<question>", "options": ["A","B","C","D"], "correct": <0-3>, "explanation": "<why>" },
        { "type": "written", "question": "<open-ended question>", "expected_answer": "<what a good answer should cover>" },
        { "type": "chart", "chart_type": "bar", "title": "<chart title>", "data": [{"name": "Label", "value": 42}], "xKey": "name", "dataKeys": ["value"] },
        { "type": "image", "search_query": "<2-4 keywords>", "title": "<image title>", "alt": "<description>", "url": null },
        { "type": "diagram", "title": "<diagram title>", "mermaid": "graph TD\\n  A[Node A]-->B[Node B]\\n  B-->C[Node C]" },
        ...
      ]
    }
  },
  "final_test": null
}`;

            log('Calling Grok API (course mode)...');
            completion = await grok.chat.completions.create({
                model,
                max_tokens: hasMembership ? 16384 : 8192,
                response_format: { type: 'json_object' },
                messages: [
                    { role: 'system', content: systemPrompt },
                    { role: 'user', content: userPrompt + '\n\n' + jsonSchema }
                ]
            });
            log(`Grok API complete — input: ${completion.usage?.prompt_tokens}, output: ${completion.usage?.completion_tokens}`);

            const aiReply = completion.choices[0].message.content.trim();
            try {
                lesson = JSON.parse(aiReply);
            } catch (parseError) {
                console.error('[generate_lesson] JSON parse failed. Raw reply (first 500 chars):', aiReply.slice(0, 500));
                clearTimeout(timeout);
                return res.status(500).json({ success: false, error: 'Failed to parse course content' });
            }

            lesson.is_course = true;
            lesson.part_count = partCount;
            lesson.difficulty = difficulty;
            lesson.section_length = paragraphLength;
            if (!lesson.final_test) lesson.final_test = null;
            if (lesson.parts?.["1"]?.sections) {
                lesson.parts["1"].sections = await resolveImageSections(lesson.parts["1"].sections);
            }
            log(`Parsed course: "${lesson.title}", ${lesson.outline?.length} parts outlined, part 1 has ${lesson.parts?.["1"]?.sections?.length} sections`);
        } else {
            log(`Using model: ${model}, sections: ${sectionCount}, detail: ${paragraphLength}`);

            const systemPrompt = `You are a lesson generator for Deepfeed, an AI-powered learning platform. Generate structured lessons as JSON.

Requirements:
- ${sectionCount} content sections, each followed by either a multiple-choice quiz OR a written response question
- Alternate between quiz types: use mostly multiple-choice (type "quiz"), but include 1-2 written response questions (type "written") spread throughout the lesson
- Include 1-2 visual sections (chart, image, or diagram) interspersed among content sections
- Difficulty: ${difficulty} — adjust complexity and vocabulary accordingly
- Each content section body should be ${paragraphLength} of educational content
- Content should build progressively
- No markdown formatting inside body text — plain prose only

Question types:
1. Multiple choice (type "quiz"): 4 options, one correct answer index, and an explanation
2. Written response (type "written"): An open-ended question with an expected_answer that describes what a good answer should cover

Visual section types:
3. Chart (type "chart"): chart_type is "bar", "line", or "pie". Include title, data array with 4-8 objects, xKey, and dataKeys array.
4. Image (type "image"): Include search_query (2-4 specific keywords for finding an educational image), title, and alt text. Set url to null.
5. Diagram (type "diagram"): Include title and mermaid string using simple "graph TD" or "graph LR" syntax with 4-8 nodes. No special characters in node labels.`;

            const userPrompt = `Generate a structured lesson for the topic: "${prompt}"`;

            const jsonSchema = `Respond with JSON: { "title": "<lesson title>", "sections": [
{ "type": "content", "title": "<title>", "body": "<${paragraphLength}>" },
{ "type": "quiz", "question": "<question>", "options": ["A","B","C","D"], "correct": <0-3>, "explanation": "<why>" },
{ "type": "written", "question": "<open-ended question>", "expected_answer": "<what a good answer should cover>" },
{ "type": "chart", "chart_type": "bar", "title": "<chart title>", "data": [{"name": "Label", "value": 42}], "xKey": "name", "dataKeys": ["value"] },
{ "type": "image", "search_query": "<2-4 keywords>", "title": "<image title>", "alt": "<description>", "url": null },
{ "type": "diagram", "title": "<diagram title>", "mermaid": "graph TD\\n  A[Node A]-->B[Node B]\\n  B-->C[Node C]" },
...] }`;

            log('Calling Grok API...');
            completion = await grok.chat.completions.create({
                model,
                max_tokens: hasMembership ? 16384 : 8192,
                response_format: { type: 'json_object' },
                messages: [
                    { role: 'system', content: systemPrompt },
                    { role: 'user', content: userPrompt + '\n\n' + jsonSchema }
                ]
            });
            log(`Grok API complete — input: ${completion.usage?.prompt_tokens}, output: ${completion.usage?.completion_tokens}`);

            clearTimeout(timeout);

            const aiReply = completion.choices[0].message.content.trim();
            try {
                lesson = JSON.parse(aiReply);
            } catch (parseError) {
                console.error('[generate_lesson] JSON parse failed. Raw reply (first 500 chars):', aiReply.slice(0, 500));
                return res.status(500).json({ success: false, error: 'Failed to parse lesson content' });
            }
            if (lesson.sections) {
                lesson.sections = await resolveImageSections(lesson.sections);
            }
            log(`Parsed lesson: "${lesson.title}", ${lesson.sections?.length} sections`);
        }

        clearTimeout(timeout);

        // Build an HTML summary from lesson content (part 1 for courses, all sections for lessons)
        const sectionsForHtml = isCourse ? (lesson.parts?.["1"]?.sections || []) : (lesson.sections || []);
        const htmlParts = [`<h1>${lesson.title || (isCourse ? 'Course' : 'Lesson')}</h1>`];
        for (const section of sectionsForHtml) {
            if (section.type === 'content') {
                htmlParts.push(`<h2>${section.title}</h2>`);
                const paragraphs = section.body.split('\n\n');
                for (const p of paragraphs) {
                    htmlParts.push(`<p>${p}</p>`);
                }
            } else if (section.type === 'chart') {
                htmlParts.push(`<p><strong>[Chart: ${section.title || 'Untitled'}]</strong></p>`);
            } else if (section.type === 'image') {
                if (section.url) {
                    htmlParts.push(`<img src="${section.url}" alt="${section.alt || section.title || ''}" style="max-width:100%;height:auto;" />`);
                } else {
                    htmlParts.push(`<p><strong>[Image: ${section.title || 'Untitled'}]</strong></p>`);
                }
            } else if (section.type === 'diagram') {
                htmlParts.push(`<p><strong>[Diagram: ${section.title || 'Untitled'}]</strong></p>`);
            }
        }
        const finalHtml = htmlParts.join('\n');

        // Store HTML file
        let contentUrl;
        const htmlFileName = GenerateFileName({ originalname: 'post.html' }, 'post');
        if (process.env.NODE_ENV === 'production') {
            const s3Key = `posts/${htmlFileName}`;
            await UploadToS3(s3Key, Buffer.from(finalHtml), 'text/html');
            contentUrl = `https://${process.env.CLOUDFRONT_DOMAIN}/${s3Key}`;
        } else {
            const localPath = path.join(postsDir, htmlFileName);
            fs.writeFileSync(localPath, finalHtml);
            contentUrl = `/media/posts/${htmlFileName}`;
        }
        log('HTML file stored');

        // Run text/embedding analysis
        const textBody = await contentAnalyser.extractTextBody(finalHtml);
        log('extractTextBody done');
        const embedding = await contentAnalyser.generateEmbedding(textBody);
        log('generateEmbedding done');
        const textProcessing = await contentAnalyser.processText(textBody);
        log('processText done');
        const sentimentScore = await contentAnalyser.calculateSentiment(textBody);
        log('calculateSentiment done');
        const words = textBody.split(/\s+/).filter(w => w.length > 0);
        const sentences = textBody.split(/[.!?]+/).filter(s => s.trim().length > 0);

        // Create Post
        const postId = v4();
        await Posts.create({
            post_id: postId,
            feed_id,
            channel_id,
            poster_id: viewerId,
            title: lesson.title || (isCourse ? 'Untitled Course' : 'Untitled Lesson'),
            content: contentUrl,
            text_body: textBody,
            text_length: textBody.length,
            word_count: words.length,
            sentence_count: sentences.length,
            has_text: true,
            has_interactive: true,
            tokens: textProcessing.tokens,
            embeddings: embedding,
            sentiment_score: sentimentScore,
            is_lesson: true,
            lesson_content: lesson,
            rank_hotness: 0.1,
            boost_amount: 1.0
        });
        log('Post created in DB');

        // Increment post counts
        await Feeds.increment('post_count', { by: 1, where: { feed_id } });
        await FeedChannels.increment('post_count', { by: 1, where: { channel_id } });
        if (viewerId !== feed_id) {
            await Feeds.increment('post_count', { by: 1, where: { feed_id: viewerId } });
        }
        log('Post counts incremented');

        // Track usage
        await trackUsage(completion, req.session);

        // Get feed_name and channel_name for navigation
        const feedRecord = await Feeds.findByPk(feed_id, { attributes: ['feed_name'] });
        const channelRecord = await FeedChannels.findByPk(channel_id, { attributes: ['channel_name'] });

        log(`DONE — total ${Date.now() - startTime}ms`);
        res.status(201).json({
            success: true,
            post_id: postId,
            feed_name: feedRecord?.feed_name,
            channel_name: channelRecord?.channel_name
        });
    } catch (error) {
        clearTimeout(timeout);
        console.error(new Date().toISOString(), '/generate_lesson error:', error);
        if (!res.headersSent) {
            res.status(500).json({ success: false, error: error.message });
        }
    }
});

router.get('/course_progress/:postId', authenticateCheck, async (req, res) => {
    try {
        const { postId } = req.params;
        const userId = req.session.user_id;
        console.log(`[course_progress GET] postId=${postId} userId=${userId}`);
        if (!userId) return res.status(401).json({ success: false, error: 'Not authenticated' });

        let progress = await CourseProgress.findOne({ where: { post_id: postId, user_id: userId } });
        console.log(`[course_progress GET] found existing progress:`, progress ? `current_part=${progress.current_part} completed_parts=${JSON.stringify(progress.completed_parts)}` : 'null (creating new)');

        if (!progress) {
            progress = await CourseProgress.create({
                progress_id: v4(),
                post_id: postId,
                user_id: userId,
                current_part: 1,
                completed_parts: [],
                part_scores: {},
                final_test_score: null,
                is_completed: false
            });
            console.log(`[course_progress GET] created new progress row, progress_id=${progress.progress_id}`);
        }

        res.json({ success: true, progress });
    } catch (error) {
        console.error(new Date().toISOString(), '/course_progress error:', error);
        res.status(500).json({ success: false, error: error.message });
    }
});

router.post('/update_course_progress', authenticateCheck, async (req, res) => {
    try {
        const { postId, currentPart, completedPart, partScore } = req.body;
        const userId = req.session.user_id;
        console.log(`[update_course_progress] postId=${postId} userId=${userId} currentPart=${currentPart} completedPart=${completedPart} partScore=${JSON.stringify(partScore)}`);
        if (!userId) return res.status(401).json({ success: false, error: 'Not authenticated' });

        let progress = await CourseProgress.findOne({ where: { post_id: postId, user_id: userId } });
        if (!progress) {
            console.log(`[update_course_progress] ERROR: no progress row found`);
            return res.status(404).json({ success: false, error: 'Progress not found' });
        }
        console.log(`[update_course_progress] before update: current_part=${progress.current_part} completed_parts=${JSON.stringify(progress.completed_parts)}`);

        const updates = {};
        if (currentPart !== undefined) updates.current_part = currentPart;

        if (completedPart !== undefined) {
            const completedParts = Array.isArray(progress.completed_parts) ? [...progress.completed_parts] : [];
            if (!completedParts.includes(completedPart)) {
                completedParts.push(completedPart);
            }
            updates.completed_parts = completedParts;
        }

        if (partScore !== undefined && completedPart !== undefined) {
            const partScores = typeof progress.part_scores === 'object' && progress.part_scores !== null ? { ...progress.part_scores } : {};
            partScores[String(completedPart)] = partScore;
            updates.part_scores = partScores;
        }

        console.log(`[update_course_progress] applying updates:`, JSON.stringify(updates));
        await progress.update(updates);

        // Verify it was saved
        await progress.reload();
        console.log(`[update_course_progress] after save: current_part=${progress.current_part} completed_parts=${JSON.stringify(progress.completed_parts)}`);

        res.json({ success: true, progress });
    } catch (error) {
        console.error(new Date().toISOString(), '/update_course_progress error:', error);
        res.status(500).json({ success: false, error: error.message });
    }
});

router.post('/generate_course_part', authenticateCheck, standardLimiter, async (req, res) => {
    const timeout = setTimeout(() => {
        if (!res.headersSent) {
            res.status(408).json({ success: false, error: 'Request timeout' });
        }
    }, 120000);
    try {
        const { postId, partNumber } = req.body;
        const viewerId = req.session.viewer_id;
        if (!viewerId) {
            clearTimeout(timeout);
            return res.status(401).json({ success: false, error: 'Not authenticated' });
        }

        const post = await Posts.findByPk(postId);
        if (!post || !post.lesson_content?.is_course) {
            clearTimeout(timeout);
            return res.status(404).json({ success: false, error: 'Course not found' });
        }

        // Deep copy to avoid Sequelize reference issues
        const lessonContent = JSON.parse(JSON.stringify(post.lesson_content));
        const hasMembership = req.session.has_membership || false;
        const model = 'grok-3-fast';

        console.log(`[generate_course_part] postId=${postId} partNumber=${partNumber} existingParts=${Object.keys(lessonContent.parts || {})} hasFinalTest=${!!lessonContent.final_test}`);

        // Handle final test generation
        if (partNumber === 'final_test') {
            if (lessonContent.final_test) {
                console.log(`[generate_course_part] returning CACHED final test`);
                clearTimeout(timeout);
                return res.json({ success: true, part: lessonContent.final_test });
            }

            const allPartSummaries = Object.keys(lessonContent.parts || {}).sort((a, b) => Number(a) - Number(b)).map(key => {
                const part = lessonContent.parts[key];
                return `Part ${part.part_number}: ${part.title}`;
            }).join('\n');

            const systemPrompt = `You are generating a final test for a course on Deepfeed. The test should cover material from all parts of the course. Generate a mix of multiple-choice and written response questions.

Course: "${lessonContent.title}"
Parts covered:
${allPartSummaries}

Requirements:
- Generate ${lessonContent.part_count + 2} questions total
- Use mostly multiple-choice (type "quiz"), but include 2-3 written response questions (type "written")
- Questions should span all parts of the course
- Difficulty: ${lessonContent.difficulty || 'Intermediate'}
- No markdown formatting — plain prose only`;

            const jsonSchema = `Respond with JSON:
{
  "title": "Final Test",
  "sections": [
    { "type": "quiz", "question": "<question>", "options": ["A","B","C","D"], "correct": <0-3>, "explanation": "<why>" },
    { "type": "written", "question": "<open-ended question>", "expected_answer": "<what a good answer should cover>" },
    ...
  ]
}`;

            const completion = await grok.chat.completions.create({
                model,
                max_tokens: hasMembership ? 16384 : 8192,
                response_format: { type: 'json_object' },
                messages: [
                    { role: 'system', content: systemPrompt },
                    { role: 'user', content: 'Generate the final test.\n\n' + jsonSchema }
                ]
            });

            clearTimeout(timeout);

            const aiReply = completion.choices[0].message.content.trim();
            let finalTest;
            try {
                finalTest = JSON.parse(aiReply);
            } catch {
                return res.status(500).json({ success: false, error: 'Failed to parse final test' });
            }

            // Re-fetch post to get latest lesson_content (other parts may have been saved concurrently)
            await post.reload();
            const updatedContent = JSON.parse(JSON.stringify(post.lesson_content));
            updatedContent.final_test = finalTest;
            post.lesson_content = updatedContent;
            post.changed('lesson_content', true);
            await post.save();
            await trackUsage(completion, req.session);

            return res.json({ success: true, part: finalTest });
        }

        // Handle regular part generation
        const partKey = String(partNumber);
        if (lessonContent.parts?.[partKey]) {
            console.log(`[generate_course_part] returning CACHED part ${partKey}`);
            clearTimeout(timeout);
            return res.json({ success: true, part: lessonContent.parts[partKey] });
        }

        console.log(`[generate_course_part] GENERATING new part ${partKey}`);
        const outlineEntry = lessonContent.outline?.find(o => o.part_number === Number(partNumber));
        if (!outlineEntry) {
            clearTimeout(timeout);
            return res.status(400).json({ success: false, error: 'Invalid part number' });
        }

        // Build context from previous parts
        const previousPartSummaries = Object.keys(lessonContent.parts || {}).sort((a, b) => Number(a) - Number(b)).map(key => {
            const part = lessonContent.parts[key];
            const contentSections = part.sections?.filter(s => s.type === 'content') || [];
            return `Part ${part.part_number} — "${part.title}": ${contentSections.map(s => s.title).join(', ')}`;
        }).join('\n');

        const outlineSummary = lessonContent.outline.map(o => `Part ${o.part_number}: ${o.title}`).join('\n');
        const sectionCount = LESSON_LENGTH_MAP[lessonContent.section_length] || 5;
        const paragraphLength = lessonContent.section_length || '2-3 paragraphs';

        const systemPrompt = `You are generating Part ${partNumber} of a multi-part course on Deepfeed.

Course: "${lessonContent.title}"
Full outline:
${outlineSummary}

Previously generated parts:
${previousPartSummaries || 'None yet'}

You are now generating Part ${partNumber}: "${outlineEntry.title}"

Requirements:
- ${sectionCount} content sections, each followed by either a multiple-choice quiz OR a written response question
- Alternate between quiz types: use mostly multiple-choice (type "quiz"), but include 1-2 written response questions (type "written")
- Include 1-2 visual sections (chart, image, or diagram) interspersed among content sections
- Difficulty: ${lessonContent.difficulty || 'Intermediate'}
- Each content section body should be ${paragraphLength} of educational content
- Content should build on what was covered in previous parts
- No markdown formatting inside body text — plain prose only

Question types:
1. Multiple choice (type "quiz"): 4 options, one correct answer index, and an explanation
2. Written response (type "written"): An open-ended question with an expected_answer that describes what a good answer should cover

Visual section types:
3. Chart (type "chart"): chart_type is "bar", "line", or "pie". Include title, data array with 4-8 objects, xKey, and dataKeys array.
4. Image (type "image"): Include search_query (2-4 specific keywords for finding an educational image), title, and alt text. Set url to null.
5. Diagram (type "diagram"): Include title and mermaid string using simple "graph TD" or "graph LR" syntax with 4-8 nodes. No special characters in node labels.`;

        const jsonSchema = `Respond with JSON:
{
  "part_number": ${partNumber},
  "title": "${outlineEntry.title}",
  "sections": [
    { "type": "content", "title": "<title>", "body": "<${paragraphLength}>" },
    { "type": "quiz", "question": "<question>", "options": ["A","B","C","D"], "correct": <0-3>, "explanation": "<why>" },
    { "type": "written", "question": "<open-ended question>", "expected_answer": "<what a good answer should cover>" },
    { "type": "chart", "chart_type": "bar", "title": "<chart title>", "data": [{"name": "Label", "value": 42}], "xKey": "name", "dataKeys": ["value"] },
    { "type": "image", "search_query": "<2-4 keywords>", "title": "<image title>", "alt": "<description>", "url": null },
    { "type": "diagram", "title": "<diagram title>", "mermaid": "graph TD\\n  A[Node A]-->B[Node B]\\n  B-->C[Node C]" },
    ...
  ]
}`;

        const completion = await grok.chat.completions.create({
            model,
            max_tokens: hasMembership ? 16384 : 8192,
            response_format: { type: 'json_object' },
            messages: [
                { role: 'system', content: systemPrompt },
                { role: 'user', content: `Generate Part ${partNumber}: "${outlineEntry.title}"\n\n${jsonSchema}` }
            ]
        });

        clearTimeout(timeout);

        const aiReply = completion.choices[0].message.content.trim();
        let newPart;
        try {
            newPart = JSON.parse(aiReply);
        } catch {
            return res.status(500).json({ success: false, error: 'Failed to parse course part' });
        }

        if (newPart.sections) {
            newPart.sections = await resolveImageSections(newPart.sections);
        }
        newPart.part_number = Number(partNumber);
        newPart.title = outlineEntry.title;

        // Re-fetch post to get latest lesson_content (other parts may have been saved concurrently)
        await post.reload();
        const updatedContent = JSON.parse(JSON.stringify(post.lesson_content));
        if (!updatedContent.parts) updatedContent.parts = {};
        updatedContent.parts[partKey] = newPart;
        post.lesson_content = updatedContent;
        post.changed('lesson_content', true);
        await post.save();
        await trackUsage(completion, req.session);

        res.json({ success: true, part: newPart });
    } catch (error) {
        clearTimeout(timeout);
        console.error(new Date().toISOString(), '/generate_course_part error:', error);
        if (!res.headersSent) {
            res.status(500).json({ success: false, error: error.message });
        }
    }
});

router.post('/submit_final_test', authenticateCheck, async (req, res) => {
    try {
        const { postId, score, total } = req.body;
        const userId = req.session.user_id;
        if (!userId) return res.status(401).json({ success: false, error: 'Not authenticated' });

        let progress = await CourseProgress.findOne({ where: { post_id: postId, user_id: userId } });
        if (!progress) {
            return res.status(404).json({ success: false, error: 'Progress not found' });
        }

        await progress.update({
            final_test_score: { score, total },
            is_completed: true
        });

        res.json({ success: true, progress });
    } catch (error) {
        console.error(new Date().toISOString(), '/submit_final_test error:', error);
        res.status(500).json({ success: false, error: error.message });
    }
});

router.post('/assess_answer', authenticateCheck, higherLimiter, async (req, res) => {
    try {
        const { question, expectedAnswer, userAnswer, lessonTitle } = req.body;
        if (!question || !userAnswer?.trim()) {
            return res.status(400).json({ success: false, error: 'Question and answer are required' });
        }

        const completion = await grok.chat.completions.create({
            model: 'grok-3-fast',
            max_tokens: 512,
            response_format: { type: 'json_object' },
            messages: [
                {
                    role: 'system',
                    content: `You are assessing a student's written answer to a lesson question. Be encouraging but honest. Respond with JSON: { "score": <1-10>, "feedback": "<2-3 sentences of constructive feedback>" }`
                },
                {
                    role: 'user',
                    content: `Lesson: "${lessonTitle || 'Unknown'}"\nQuestion: "${question}"\nExpected answer should cover: "${expectedAnswer || 'N/A'}"\n\nStudent's answer: "${userAnswer}"`
                }
            ]
        });

        const reply = completion.choices[0].message.content.trim();
        let assessment;
        try {
            assessment = JSON.parse(reply);
        } catch {
            return res.status(500).json({ success: false, error: 'Failed to parse assessment' });
        }

        await trackUsage(completion, req.session);

        res.json({ success: true, assessment });
    } catch (error) {
        console.error(new Date().toISOString(), '/assess_answer error:', error);
        res.status(500).json({ success: false, error: error.message });
    }
});

export default router;
