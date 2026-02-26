import authenticateCheck from '../functions/checks/authenticateCheck.js';
import { ContentAnalyser } from '../functions/contentAnalyser.js';
import dotenv from 'dotenv';
import { fileURLToPath } from 'url';
import fs from 'fs';
import { GenerateFileName } from '../functions/media_handling/generateFileName.js';
import { Feeds, FeedChannels, Posts, Users } from '../models/relationships.js';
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

const LESSON_LENGTH_MAP = { Short: 3, Medium: 5, Long: 8 };
const SECTION_LENGTH_MAP = { Short: '1-2 paragraphs', Medium: '2-3 paragraphs', Long: '3-5 paragraphs' };

router.post('/generate_lesson', authenticateCheck, standardLimiter, async (req, res) => {
    const timeout = setTimeout(() => {
        if (!res.headersSent) {
            res.status(408).json({ success: false, error: 'Request timeout' });
        }
    }, 120000);
    try {
        const startTime = Date.now();
        const log = (step) => console.log(`[generate_lesson] ${step} — ${Date.now() - startTime}ms`);

        const { prompt, difficulty = 'Intermediate', lessonLength = 'Medium', sectionLength = 'Medium', feed_id, channel_id } = req.body;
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
        const sectionCount = LESSON_LENGTH_MAP[lessonLength] || 5;
        const paragraphLength = SECTION_LENGTH_MAP[sectionLength] || '2-3 paragraphs';
        log(`Using model: ${model}, sections: ${sectionCount}, detail: ${paragraphLength}`);

        const systemPrompt = `You are a lesson generator for Deepfeed, an AI-powered learning platform. Generate structured lessons as JSON.

Requirements:
- ${sectionCount} content sections, each followed by either a multiple-choice quiz OR a written response question
- Alternate between quiz types: use mostly multiple-choice (type "quiz"), but include 1-2 written response questions (type "written") spread throughout the lesson
- Difficulty: ${difficulty} — adjust complexity and vocabulary accordingly
- Each content section body should be ${paragraphLength} of educational content
- Content should build progressively
- No markdown formatting inside body text — plain prose only

Question types:
1. Multiple choice (type "quiz"): 4 options, one correct answer index, and an explanation
2. Written response (type "written"): An open-ended question with an expected_answer that describes what a good answer should cover`;

        const userPrompt = `Generate a structured lesson for the topic: "${prompt}"`;

        const jsonSchema = `Respond with JSON: { "title": "<lesson title>", "sections": [
{ "type": "content", "title": "<title>", "body": "<${paragraphLength}>" },
{ "type": "quiz", "question": "<question>", "options": ["A","B","C","D"], "correct": <0-3>, "explanation": "<why>" },
{ "type": "written", "question": "<open-ended question>", "expected_answer": "<what a good answer should cover>" },
...] }`;

        log('Calling Grok API...');
        const completion = await grok.chat.completions.create({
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

        let lesson;
        try {
            lesson = JSON.parse(aiReply);
        } catch (parseError) {
            console.error('[generate_lesson] JSON parse failed. Raw reply (first 500 chars):', aiReply.slice(0, 500));
            return res.status(500).json({ success: false, error: 'Failed to parse lesson content' });
        }
        log(`Parsed lesson: "${lesson.title}", ${lesson.sections?.length} sections`);

        // Build an HTML summary from lesson sections
        const htmlParts = [`<h1>${lesson.title || 'Lesson'}</h1>`];
        for (const section of (lesson.sections || [])) {
            if (section.type === 'content') {
                htmlParts.push(`<h2>${section.title}</h2>`);
                const paragraphs = section.body.split('\n\n');
                for (const p of paragraphs) {
                    htmlParts.push(`<p>${p}</p>`);
                }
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
            title: lesson.title || 'Untitled Lesson',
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
        const inputTokens = completion.usage?.prompt_tokens || 0;
        const outputTokens = completion.usage?.completion_tokens || 0;
        const inputMultiplier = hasMembership ? 3.0 : 0.25;
        const outputMultiplier = hasMembership ? 15.0 : 1.25;
        const totalTokens = (inputTokens * inputMultiplier) + (outputTokens * outputMultiplier);
        await Users.increment('usage_count', {
            by: totalTokens,
            where: { user_id: req.session.user_id }
        });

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

        // Track usage
        const inputTokens = completion.usage?.prompt_tokens || 0;
        const outputTokens = completion.usage?.completion_tokens || 0;
        const hasMembership = req.session.has_membership || false;
        const inputMultiplier = hasMembership ? 3.0 : 0.25;
        const outputMultiplier = hasMembership ? 15.0 : 1.25;
        const totalTokens = (inputTokens * inputMultiplier) + (outputTokens * outputMultiplier);
        await Users.increment('usage_count', {
            by: totalTokens,
            where: { user_id: req.session.user_id }
        });

        res.json({ success: true, assessment });
    } catch (error) {
        console.error(new Date().toISOString(), '/assess_answer error:', error);
        res.status(500).json({ success: false, error: error.message });
    }
});

export default router;
