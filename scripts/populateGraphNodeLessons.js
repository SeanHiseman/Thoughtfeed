#!/usr/bin/env node

/**
 * Script to populate lessons for all knowledge graph nodes
 * Finds every knowledge graph and creates lessons for each node that doesn't have one
 *
 * Usage:
 *   node scripts/populateGraphNodeLessons.js [options]
 *
 * Options:
 *   --dry-run       Show what would be created without actually creating lessons
 *   --graph-id <id> Only process a specific graph
 *   --limit <n>     Limit number of nodes to process per graph
 */

import dotenv from 'dotenv';
import sequelize from '../databaseSetup.js';
import { KnowledgeGraphs, KnowledgeNodes, Posts, Feeds, FeedChannels } from '../models/relationships.js';
import { ContentAnalyser } from '../functions/contentAnalyser.js';
import { GenerateFileName } from '../functions/media_handling/generateFileName.js';
import { UploadToS3 } from '../functions/media_handling/s3Handling.js';
import { v4 } from 'uuid';
import OpenAI from 'openai';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { resolveAllSections } from '../functions/lessons/mediaFetchers.js';
import { CONCEPTS_RULE, estimateTokenBudget, LATEX_RULE, LESSON_LENGTH_MAP, NO_EMOJI_RULE, SECTION_LENGTH_MAP, SECTION_TYPES_DOC, STRUCTURE_RULES, WIKIPEDIA_LINKS_RULE, WRITING_STYLE_DOC } from '../functions/lessons/lessonPrompts.js';
import { trackUsage, callGrok, logTokenCost } from '../functions/lessons/api.js';
import { fixTakeawaysOrder } from '../functions/lessons/formatting.js';
import { extractAndStoreConceptsBackground } from '../functions/lessons/concepts.js';
import { getGenerateLessonWidgetBank } from '../functions/lessons/lazyImports.js';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const postsDir = path.join(__dirname, '..', 'media', 'posts');
if (!fs.existsSync(postsDir)) fs.mkdirSync(postsDir, { recursive: true });

const args = process.argv.slice(2);
const dryRun = args.includes('--dry-run');
const limitIdx = args.indexOf('--limit');
const limit = limitIdx !== -1 ? parseInt(args[limitIdx + 1]) : null;
const graphIdIdx = args.indexOf('--graph-id');
const graphId = graphIdIdx !== -1 ? args[graphIdIdx + 1] : null;

const BATCH_SIZE = 5; // Process 5 nodes in parallel per batch

const contentAnalyser = new ContentAnalyser();
const grok = new OpenAI({
    apiKey: process.env.XAI_API_KEY,
    baseURL: 'https://api.x.ai/v1'
});

/**
 * Create a lesson for a single graph node
 */
async function createLessonForNode(node, graph) {
    try {
        console.log(`    Creating: "${node.title}"`);

        if (dryRun) {
            console.log(`      [DRY RUN] Would create lesson`);
            return { success: true, dryRun: true };
        }

        const sectionCount = LESSON_LENGTH_MAP['Long'];
        const paragraphLength = SECTION_LENGTH_MAP['Long'];
        const systemPrompt = `Generate educational JSON lessons. The JSON response MUST include a top-level "concepts" array — this is mandatory, not optional. Advanced difficulty. Body: ${paragraphLength}, plain text, no markdown except Wikipedia links.
${CONCEPTS_RULE}
Stay strictly within the practical domain of the topic — teach only what is directly relevant and useful to the learner for that subject.
${LATEX_RULE}
${WIKIPEDIA_LINKS_RULE}
${NO_EMOJI_RULE}
${WRITING_STYLE_DOC['Formal']}
${STRUCTURE_RULES}
${SECTION_TYPES_DOC}
For video search_query fields: use 2-4 specific words that uniquely identify the subject. Include disambiguating context.
further_learning: include 3-5 topics the learner could explore next to deepen or broaden their understanding.`;

        const userPrompt = `"${node.title}"
{"title":"...","sections":[<${sectionCount} sections: mix of content, video where appropriate, quiz — LAST section MUST be takeaways>],//"sources":[],"further_learning":[{"title":"...","description":"..."}],"concepts":["specific concept 1","specific concept 2","..."]}`;

        const tokenBudget = estimateTokenBudget(sectionCount, 'Long');
        const { parsed: lesson, completion } = await callGrok(grok, systemPrompt, userPrompt, false, tokenBudget);

        if (!lesson.sections) {
            console.log(`      ✗ Invalid response from AI`);
            return { success: false, error: 'Invalid lesson structure' };
        }

        lesson.sections = fixTakeawaysOrder(await resolveAllSections(lesson.sections, lesson.title || node.title));

        // Build HTML summary
        const htmlParts = [`<h1>${lesson.title || node.title}</h1>`];
        for (const section of (lesson.sections || [])) {
            if (section.type === 'content') {
                htmlParts.push(`<h2>${section.title}</h2>`);
                for (const p of section.body.split('\n\n')) htmlParts.push(`<p>${p}</p>`);
            }
        }
        const finalHtml = htmlParts.join('\n');
        const htmlFileName = GenerateFileName({ originalname: 'post.html' }, 'post');
        let contentUrl;

        if (process.env.NODE_ENV === 'production') {
            const s3Key = `posts/${htmlFileName}`;
            await UploadToS3(s3Key, Buffer.from(finalHtml), 'text/html');
            contentUrl = `https://${process.env.CLOUDFRONT_DOMAIN}/${s3Key}`;
        } else {
            const localPath = path.join(postsDir, htmlFileName);
            fs.writeFileSync(localPath, finalHtml);
            contentUrl = `/media/posts/${htmlFileName}`;
        }

        const textBody = await contentAnalyser.extractTextBody(finalHtml);
        const postId = v4();

        await Posts.create({
            post_id: postId,
            feed_id: graph.feed_id,
            channel_id: node.topic_id,
            poster_id: null,
            title: lesson.title || node.title,
            content: contentUrl,
            text_body: textBody,
            is_lesson: true,
            is_private: false,
            lesson_content: lesson,
            rank_hotness: 0.1,
            boost_amount: 1.0
        });

        await Promise.all([
            Feeds.increment('post_count', { by: 1, where: { feed_id: graph.feed_id } }),
            FeedChannels.increment('post_count', { by: 1, where: { channel_id: node.topic_id } }),
            trackUsage(completion, { user_id: 'batch', viewer_id: 'batch', has_membership: false })
        ]);

        await KnowledgeNodes.update({ post_id: postId }, { where: { node_id: node.node_id } });

        // Background tasks
        extractAndStoreConceptsBackground(postId, lesson, node.topic_id, grok);
        const [feedRecord, channelRecord] = await Promise.all([
            Feeds.findByPk(graph.feed_id, { attributes: ['feed_name', 'feed_photo', 'category'] }),
            FeedChannels.findByPk(node.topic_id, { attributes: ['channel_name'] })
        ]);
        getGenerateLessonWidgetBank().then(fn => fn(
            postId, lesson, graph.feed_id, node.topic_id,
            feedRecord?.feed_name || '', channelRecord?.channel_name || '',
            feedRecord?.category || null
        )).catch(() => {});

        logTokenCost('batch_lesson_generation', completion.usage);
        console.log(`      ✓ Created: ${postId}`);
        return { success: true, post_id: postId };
    } catch (error) {
        console.error(`      ✗ ${error.message}`);
        return { success: false, error: error.message };
    }
}

/**
 * Process a batch of nodes in parallel
 */
async function processBatch(batch, graph) {
    const results = await Promise.allSettled(
        batch.map(node => createLessonForNode(node, graph))
    );

    let created = 0;
    let failed = 0;

    for (const result of results) {
        if (result.status === 'fulfilled' && result.value.success) {
            created++;
        } else {
            failed++;
        }
    }

    return { created, failed };
}

/**
 * Process a single knowledge graph
 */
async function processGraph(graph) {
    console.log(`\nGraph: "${graph.title}"`);

    const nodes = await KnowledgeNodes.findAll({
        where: {
            graph_id: graph.graph_id,
            post_id: null
        },
        order: [['created_at', 'ASC']],
        raw: true
    });

    if (nodes.length === 0) {
        console.log(`  All nodes have lessons ✓`);
        return { created: 0, failed: 0, skipped: 0 };
    }

    const nodesToProcess = limit ? nodes.slice(0, limit) : nodes;
    const skipped = nodes.length - nodesToProcess.length;

    console.log(`  Found ${nodes.length} nodes without lessons`);
    if (skipped > 0) console.log(`  Processing ${nodesToProcess.length} (limit: ${limit})`);

    let totalCreated = 0;
    let totalFailed = 0;

    // Process nodes in batches
    for (let i = 0; i < nodesToProcess.length; i += BATCH_SIZE) {
        const batch = nodesToProcess.slice(i, i + BATCH_SIZE);
        const batchNum = Math.floor(i / BATCH_SIZE) + 1;
        const totalBatches = Math.ceil(nodesToProcess.length / BATCH_SIZE);
        console.log(`  Batch ${batchNum}/${totalBatches} (${batch.length} nodes)...`);

        const result = await processBatch(batch, graph);
        totalCreated += result.created;
        totalFailed += result.failed;
    }

    return { created: totalCreated, failed: totalFailed, skipped };
}

/**
 * Main function
 */
async function main() {
    try {
        console.log(`\nKnowledge Graph Node Lesson Population\n`);
        if (dryRun) console.log(`[DRY RUN MODE]\n`);

        await sequelize.authenticate();
        console.log('✓ Database connected');

        const query = graphId ? { graph_id: graphId } : {};
        const graphs = await KnowledgeGraphs.findAll({
            where: query,
            order: [['created_at', 'DESC']],
            raw: true
        });

        if (graphs.length === 0) {
            console.log('✗ No knowledge graphs found\n');
            process.exit(0);
        }

        console.log(`✓ Found ${graphs.length} knowledge graph(s)\n`);

        let totalCreated = 0;
        let totalFailed = 0;
        let totalSkipped = 0;

        for (const graph of graphs) {
            const result = await processGraph(graph);
            totalCreated += result.created;
            totalFailed += result.failed;
            totalSkipped += result.skipped;
        }

        console.log(`\n${'='.repeat(50)}`);
        console.log(`Created: ${totalCreated}`);
        if (totalFailed > 0) console.log(`Failed:  ${totalFailed}`);
        if (totalSkipped > 0) console.log(`Skipped: ${totalSkipped}`);
        console.log(`${'='.repeat(50)}\n`);

        if (dryRun) {
            console.log(`To execute: node scripts/populateGraphNodeLessons.js\n`);
        }

        process.exit(totalFailed > 0 ? 1 : 0);
    } catch (error) {
        console.error('\n✗ Fatal error:', error.message);
        process.exit(1);
    } finally {
        await sequelize.close();
    }
}

main();
