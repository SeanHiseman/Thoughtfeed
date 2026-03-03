/**
 * Seed script — 20 Subjects × 5 Topics + 20 AI Lessons
 *
 * Usage: node scripts/seed.js <user_id>
 */

import dotenv from 'dotenv';
dotenv.config();

import { fileURLToPath } from 'url';
import path from 'path';
import fs from 'fs';
import { v4 } from 'uuid';
import { Feeds, FeedChannels, Posts, Users, Followers } from '../models/relationships.js';
import { ContentAnalyser } from '../functions/contentAnalyser.js';
import { GenerateFileName } from '../functions/media_handling/generateFileName.js';
import {
    callGrok,
    SECTION_TYPES_DOC,
    VISUAL_MIX_DOC,
    STRUCTURE_RULES,
    sectionSchemaExamples
} from '../routes/lessons.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const postsDir = path.join(__dirname, '..', 'media', 'posts');
if (!fs.existsSync(postsDir)) fs.mkdirSync(postsDir, { recursive: true });

const contentAnalyser = new ContentAnalyser();

// ============================================================
// Subject data
// ============================================================

const SUBJECTS = [
    { name: 'Mathematics', topics: ['Algebra', 'Calculus', 'Statistics', 'Geometry', 'Number Theory'] },
    { name: 'Physics', topics: ['Classical Mechanics', 'Electromagnetism', 'Thermodynamics', 'Quantum Physics', 'Optics'] },
    { name: 'Chemistry', topics: ['Organic Chemistry', 'Inorganic Chemistry', 'Biochemistry', 'Physical Chemistry', 'Analytical Chemistry'] },
    { name: 'Biology', topics: ['Cell Biology', 'Genetics', 'Ecology', 'Evolution', 'Microbiology'] },
    { name: 'Computer Science', topics: ['Data Structures', 'Algorithms', 'Operating Systems', 'Databases', 'Networking'] },
    { name: 'History', topics: ['Ancient Civilizations', 'Medieval Europe', 'World War II', 'Cold War', 'Renaissance'] },
    { name: 'Philosophy', topics: ['Ethics', 'Logic', 'Metaphysics', 'Epistemology', 'Political Philosophy'] },
    { name: 'Economics', topics: ['Microeconomics', 'Macroeconomics', 'International Trade', 'Behavioral Economics', 'Finance'] },
    { name: 'Psychology', topics: ['Cognitive Psychology', 'Developmental Psychology', 'Social Psychology', 'Neuroscience', 'Clinical Psychology'] },
    { name: 'Literature', topics: ['Shakespeare', 'Poetry Analysis', 'Modern Fiction', 'Literary Theory', 'World Literature'] },
    { name: 'Music', topics: ['Music Theory', 'Composition', 'Jazz', 'Classical Music', 'Music History'] },
    { name: 'Art', topics: ['Art History', 'Drawing Fundamentals', 'Color Theory', 'Sculpture', 'Digital Art'] },
    { name: 'Geography', topics: ['Physical Geography', 'Human Geography', 'Cartography', 'Climate Science', 'Geopolitics'] },
    { name: 'Astronomy', topics: ['Solar System', 'Stellar Evolution', 'Cosmology', 'Exoplanets', 'Observational Astronomy'] },
    { name: 'Engineering', topics: ['Mechanical Engineering', 'Electrical Engineering', 'Civil Engineering', 'Aerospace', 'Robotics'] },
    { name: 'Medicine', topics: ['Anatomy', 'Physiology', 'Pharmacology', 'Pathology', 'Public Health'] },
    { name: 'Law', topics: ['Constitutional Law', 'Criminal Law', 'International Law', 'Contract Law', 'Human Rights'] },
    { name: 'Linguistics', topics: ['Phonetics', 'Syntax', 'Semantics', 'Sociolinguistics', 'Language Acquisition'] },
    { name: 'Environmental Science', topics: ['Climate Change', 'Conservation', 'Renewable Energy', 'Pollution', 'Biodiversity'] },
    { name: 'Sociology', topics: ['Social Theory', 'Inequality', 'Globalization', 'Urban Sociology', 'Research Methods'] },
];

// ============================================================
// Main
// ============================================================

async function main() {
    const userId = process.argv[2];
    if (!userId) {
        console.error('Usage: node scripts/seed.js <user_id>');
        process.exit(1);
    }

    // Look up user and their personal feed
    const user = await Users.findByPk(userId);
    if (!user) {
        console.error(`User not found: ${userId}`);
        process.exit(1);
    }

    const personalFeed = await Feeds.findOne({ where: { feed_owner: userId, is_group: false } });
    if (!personalFeed) {
        console.error(`Personal feed not found for user: ${userId}`);
        process.exit(1);
    }
    const viewerFeedId = personalFeed.feed_id;

    console.log(`Seeding as user "${user.username || userId}" (feed: ${viewerFeedId})`);
    console.log(`Processing ${SUBJECTS.length} subjects sequentially...\n`);

    const defaultPhoto = process.env.DEFAULT_GROUP_IMAGE || '';

    for (let i = 0; i < SUBJECTS.length; i++) {
        const { name: subjectName, topics } = SUBJECTS[i];
        const label = `[${i + 1}/${SUBJECTS.length}] ${subjectName}`;
        const startTime = Date.now();
        process.stdout.write(`${label} — creating feed...`);

        try {
            // 1. Create the group feed
            const feedId = v4();
            await Feeds.create({
                feed_id: feedId,
                feed_name: subjectName,
                feed_photo: defaultPhoto,
                follower_count: 1,
                type: 'public',
                is_group: true,
                feed_owner: userId,
            });

            // 2. Create "Main" channel + 5 topic channels
            const mainChannelId = v4();
            await FeedChannels.create({
                channel_id: mainChannelId,
                channel_name: 'Main',
                feed_id: feedId,
                is_posts: true,
                is_chat: true,
                display_order: 0,
            });

            for (let t = 0; t < topics.length; t++) {
                await FeedChannels.create({
                    channel_id: v4(),
                    channel_name: topics[t],
                    feed_id: feedId,
                    is_posts: true,
                    is_chat: true,
                    display_order: t + 1,
                });
            }

            // 3. Create Follower record (user as admin)
            await Followers.create({
                follow_id: v4(),
                follower_id: viewerFeedId,
                feed_id: feedId,
                is_mod: true,
                is_admin: true,
            });

            // 4. Generate lesson via Grok API
            process.stdout.write(' generating lesson...');

            const prompt = `An introductory lesson on ${subjectName}, covering its main branches and why it matters`;
            const sectionCount = 5;
            const paragraphLength = '2-3 paragraphs';

            const systemPrompt = `You are a lesson generator for Deepfeed, an AI-powered learning platform. Generate structured lessons as JSON.

Requirements:
- Approximately ${sectionCount} content sections total
- Include a mix of quizzes, written questions, and 1-2 visual sections (chart, image, diagram, or interactive)
${STRUCTURE_RULES}
- Difficulty: Intermediate — adjust complexity and vocabulary accordingly
- Each content section body should be ${paragraphLength} of educational content
- Content should build progressively
- No markdown formatting inside body text — plain prose only

${VISUAL_MIX_DOC}

${SECTION_TYPES_DOC}`;

            const userPrompt = `Generate a structured lesson for the topic: "${prompt}"

Respond with JSON: { "title": "<lesson title>", "sections": [
${sectionSchemaExamples(paragraphLength)},
...] }`;

            const { parsed: lesson } = await callGrok(systemPrompt, userPrompt, true);

            // 5. Build HTML from lesson sections
            const htmlParts = [`<h1>${lesson.title || subjectName}</h1>`];
            for (const section of (lesson.sections || [])) {
                if (section.type === 'content') {
                    htmlParts.push(`<h2>${section.title}</h2>`);
                    for (const p of section.body.split('\n\n')) {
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
                } else if (section.type === 'interactive') {
                    htmlParts.push(`<p><strong>[Interactive: ${section.title || 'Untitled'}]</strong></p>`);
                }
            }
            const finalHtml = htmlParts.join('\n');

            // 6. Write HTML file
            const htmlFileName = GenerateFileName({ originalname: 'post.html' }, 'post');
            const localPath = path.join(postsDir, htmlFileName);
            fs.writeFileSync(localPath, finalHtml);
            const contentUrl = `/media/posts/${htmlFileName}`;

            // 7. Run ContentAnalyser
            const textBody = await contentAnalyser.extractTextBody(finalHtml);
            const embedding = await contentAnalyser.generateEmbedding(textBody);
            const textProcessing = await contentAnalyser.processText(textBody);
            const sentimentScore = await contentAnalyser.calculateSentiment(textBody);
            const words = textBody.split(/\s+/).filter(w => w.length > 0);
            const sentences = textBody.split(/[.!?]+/).filter(s => s.trim().length > 0);

            // 8. Create Post record
            const postId = v4();
            await Posts.create({
                post_id: postId,
                feed_id: feedId,
                channel_id: mainChannelId,
                poster_id: viewerFeedId,
                title: lesson.title || `Introduction to ${subjectName}`,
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
                is_private: true,
                lesson_content: lesson,
                rank_hotness: 0.1,
                boost_amount: 1.0,
            });

            // 9. Increment post_count on feed + channel
            await Feeds.increment('post_count', { by: 1, where: { feed_id: feedId } });
            await FeedChannels.increment('post_count', { by: 1, where: { channel_id: mainChannelId } });

            const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);
            console.log(` done (${elapsed}s)`);
        } catch (err) {
            console.log(` FAILED`);
            console.error(`  Error: ${err.message}`);
        }
    }

    console.log('\nSeed complete.');
    process.exit(0);
}

main().catch(err => {
    console.error('Fatal error:', err);
    process.exit(1);
});
