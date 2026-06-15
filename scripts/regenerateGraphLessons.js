#!/usr/bin/env node

/**
 * Regenerate lessons for knowledge graph nodes whose posts were created within a date range.
 * Replaces old lessons with newly generated ones using the full graph context approach:
 *   1. Unlinks old node concepts from graph nodes
 *   2. Pre-generates concepts for ALL nodes in the graph
 *   3. Deletes all data related to old lesson posts
 *   4. Generates new lessons node-by-node (depth order) with full prev/next/concept context
 *
 * Usage:
 *   node scripts/regenerateGraphLessons.js --from YYYY-MM-DD --to YYYY-MM-DD [options]
 *
 * Options:
 *   --from <date>      Start date (inclusive), e.g. 2025-01-01
 *   --to <date>        End date (inclusive), e.g. 2025-12-31
 *   --graph-id <id>    Only process a specific graph
 *   --dry-run          Show what would be changed without making any changes
 *   --limit <n>        Max nodes to regenerate per graph
 */

import dotenv from 'dotenv';
import OpenAI from 'openai';
import { Op } from 'sequelize';
import sequelize from '../databaseSetup.js';
import {
    Concepts, CourseProgress, FeedChannels, FeedWidgets, Feeds, KnowledgeGraphs, KnowledgeNodes,
    LearningInsights, LessonConcepts, LessonConversations, LessonScores, LessonSections,
    Posts, Reposts, SavedPosts, UserLessonHistory, UserNodeProgress,
    ViewedPosts, WidgetBank, WidgetResults, XPEvents
} from '../models/relationships.js';
import { generateAndStoreNodeConcepts } from '../functions/lessons/concepts.js';
import { generateLessonFromNode } from '../functions/lessons/lessonGenerator.js';
import { callGrok } from '../functions/lessons/api.js';
import DeleteMedia, { deleteLessonAudio } from '../functions/media_handling/deleteMedia.js';

dotenv.config();

const grok = new OpenAI({ apiKey: process.env.XAI_API_KEY, baseURL: 'https://api.x.ai/v1' });

// ── CLI args ──────────────────────────────────────────────────────────────────
const args = process.argv.slice(2);
const dryRun = args.includes('--dry-run');

const fromIdx = args.indexOf('--from');
const toIdx = args.indexOf('--to');
const graphIdIdx = args.indexOf('--graph-id');
const limitIdx = args.indexOf('--limit');

const fromDate = fromIdx !== -1 ? new Date(args[fromIdx + 1]) : null;
const toDate = toIdx !== -1 ? new Date(args[toIdx + 1] + 'T23:59:59Z') : null;
const filterGraphId = graphIdIdx !== -1 ? args[graphIdIdx + 1] : null;
const limitPerGraph = limitIdx !== -1 ? parseInt(args[limitIdx + 1]) : null;

if (!fromDate || !toDate || isNaN(fromDate) || isNaN(toDate)) {
    console.error('Error: --from and --to are required (YYYY-MM-DD)\n');
    console.error('Usage: node scripts/regenerateGraphLessons.js --from 2025-01-01 --to 2025-12-31');
    process.exit(1);
}

// ── Delete all data associated with an old lesson post ────────────────────────
async function deleteOldLesson(postId) {
    // Fetch post before deletion so media can be removed from disk/S3
    const post = await Posts.findByPk(postId, { attributes: ['feed_id', 'channel_id', 'poster_id', 'content', 'lesson_content'], raw: true });

    // Delete HTML file + embedded img/video, then audio files stored in lesson_content
    if (post?.content) await DeleteMedia(post.content);
    if (post?.lesson_content) await deleteLessonAudio(post.lesson_content);

    // Delete widget assignments sourced from this post (with their results)
    const bankEntries = await WidgetBank.findAll({
        where: { source_post_id: postId },
        attributes: ['bank_id'],
        raw: true
    });
    const bankIds = bankEntries.map(b => b.bank_id);
    if (bankIds.length) {
        const widgetIds = (await FeedWidgets.findAll({
            where: { content_id: { [Op.in]: bankIds } },
            attributes: ['widget_id'],
            raw: true
        })).map(w => w.widget_id);
        if (widgetIds.length) await WidgetResults.destroy({ where: { widget_id: { [Op.in]: widgetIds } } });
        await FeedWidgets.destroy({ where: { content_id: { [Op.in]: bankIds } } });
        await WidgetBank.destroy({ where: { bank_id: { [Op.in]: bankIds } } });
    }
    // Widgets directly sourced from this post (source_post_id, not via bank)
    const directWidgetIds = (await FeedWidgets.findAll({
        where: { source_post_id: postId },
        attributes: ['widget_id'],
        raw: true
    })).map(w => w.widget_id);
    if (directWidgetIds.length) {
        await WidgetResults.destroy({ where: { widget_id: { [Op.in]: directWidgetIds } } });
        await FeedWidgets.destroy({ where: { widget_id: { [Op.in]: directWidgetIds } } });
    }

    await Promise.all([
        CourseProgress.destroy({ where: { post_id: postId } }),
        LessonConcepts.destroy({ where: { post_id: postId } }),
        LessonConversations.destroy({ where: { post_id: postId } }),
        LessonScores.destroy({ where: { post_id: postId } }),
        LessonSections.destroy({ where: { post_id: postId } }),
        LearningInsights.destroy({ where: { post_id: postId } }),
        Reposts.destroy({ where: { post_id: postId } }),
        SavedPosts.destroy({ where: { post_id: postId } }),
        UserLessonHistory.destroy({ where: { post_id: postId } }),
        ViewedPosts.destroy({ where: { post_id: postId } }),
        XPEvents.destroy({ where: { post_id: postId } }),
    ]);

    if (post) {
        await Promise.all([
            Feeds.decrement('post_count', { by: 1, where: { feed_id: post.feed_id } }),
            FeedChannels.decrement('post_count', { by: 1, where: { channel_id: post.channel_id } }),
            // Decrement poster's personal feed if different from subject feed (matches /remove_post behaviour)
            post.poster_id && post.poster_id !== post.feed_id
                ? Feeds.decrement('post_count', { by: 1, where: { feed_id: post.poster_id } })
                : null,
        ]);
    }

    await Posts.destroy({ where: { post_id: postId } });
}

// ── Process one graph ─────────────────────────────────────────────────────────
async function processGraph(graph, targetNodes) {
    console.log(`\nGraph: "${graph.title}" (${graph.graph_id})`);
    console.log(`  Subject feed: ${graph.feed_id}`);
    console.log(`  Target nodes: ${targetNodes.length}`);

    // Fetch all nodes in this graph for full context
    const allGraphNodes = await KnowledgeNodes.findAll({
        where: { graph_id: graph.graph_id },
        attributes: ['node_id', 'title', 'description', 'topic_id', 'prerequisites', 'depth', 'post_id'],
        raw: true
    });

    // Fetch subject name, type, and fallback channel (Main) for nodes with no topic_id
    const [feed, mainChannel] = await Promise.all([
        Feeds.findByPk(graph.feed_id, { attributes: ['feed_name', 'type'], raw: true }),
        FeedChannels.findOne({ where: { feed_id: graph.feed_id, channel_name: 'Main' }, attributes: ['channel_id'], raw: true })
    ]);
    const subjectName = feed?.feed_name || '';
    const isPrivate = feed?.type === 'private';
    const fallbackChannelId = mainChannel?.channel_id || null;

    const topicIds = [...new Set(allGraphNodes.map(n => n.topic_id).filter(Boolean))];
    const topicChannels = topicIds.length
        ? await FeedChannels.findAll({ where: { channel_id: topicIds }, attributes: ['channel_id', 'channel_name'], raw: true })
        : [];
    const topicNameMap = {};
    for (const tc of topicChannels) topicNameMap[tc.channel_id] = tc.channel_name;

    if (dryRun) {
        console.log(`  [DRY RUN] Would regenerate ${targetNodes.length} lessons`);
        console.log(`  [DRY RUN] Would regenerate concepts for all ${allGraphNodes.length} nodes`);
        for (const node of targetNodes) {
            console.log(`    - "${node.title}" (post: ${node.post_id})`);
        }
        return { regenerated: targetNodes.length, failed: 0 };
    }

    // Step 1: Unlink old concepts from all nodes in this graph
    const allNodeIds = allGraphNodes.map(n => n.node_id);
    const unlinked = await Concepts.update(
        { node_id: null },
        { where: { node_id: { [Op.in]: allNodeIds } } }
    );
    console.log(`  Unlinked ${unlinked[0]} concept(s) from nodes`);

    // Step 2: Pre-generate concepts for ALL nodes in the graph
    console.log(`  Generating concepts for all ${allGraphNodes.length} nodes...`);
    const nodeConceptsMap = await generateAndStoreNodeConcepts(
        graph.graph_id, allGraphNodes, subjectName, topicNameMap, grok, callGrok
    );
    const conceptCount = Object.values(nodeConceptsMap).reduce((sum, arr) => sum + (Array.isArray(arr) ? arr.length : 0), 0);
    console.log(`  Generated ${conceptCount} concepts across ${Object.keys(nodeConceptsMap).length} nodes`);

    // Step 3: Delete old lesson data and reset nodes (sorted shallow-first for clean deletion)
    const sorted = [...targetNodes].sort((a, b) => (a.depth || 0) - (b.depth || 0));
    for (const node of sorted) {
        if (node.post_id) {
            process.stdout.write(`  Deleting old lesson for "${node.title}"...`);
            await deleteOldLesson(node.post_id);
            await KnowledgeNodes.update(
                { post_id: null, is_generating: false },
                { where: { node_id: node.node_id } }
            );
            // Reset user progress for this node back to available
            await UserNodeProgress.update(
                { status: 'available', score: null, completed_at: null },
                { where: { node_id: node.node_id } }
            );
            console.log(' done');
        }
    }

    // Step 4: Generate new lessons (depth order, sequential for stability)
    const nodeById = {};
    for (const n of allGraphNodes) nodeById[n.node_id] = n;

    let regenerated = 0;
    let failed = 0;

    for (const node of sorted) {
        const prereqIds = node.prerequisites || [];
        const prereqTitles = prereqIds.map(id => nodeById[id]?.title).filter(Boolean);
        const prereqConcepts = [...new Set(prereqIds.flatMap(id => nodeConceptsMap[id] || []))];
        const subsequentTitles = allGraphNodes
            .filter(n => Array.isArray(n.prerequisites) && n.prerequisites.includes(node.node_id))
            .map(n => n.title);

        process.stdout.write(`  Generating lesson for "${node.title}"...`);
        const postId = await generateLessonFromNode({
            grok,
            node,
            feedId: graph.feed_id,
            channelId: node.topic_id || fallbackChannelId,
            isPrivate,
            callGrok,
            logPrefix: '[regen]',
            subjectName,
            topicName: node.topic_id ? (topicNameMap[node.topic_id] || '') : '',
            prerequisiteNodes: prereqTitles,
            subsequentNodes: subsequentTitles,
            prerequisiteConceptsList: prereqConcepts,
            targetConcepts: nodeConceptsMap[node.node_id] || []
        });

        if (postId) {
            console.log(` done (${postId})`);
            regenerated++;
        } else {
            console.log(' FAILED');
            failed++;
        }
    }

    return { regenerated, failed };
}

// ── Main ──────────────────────────────────────────────────────────────────────
async function main() {
    console.log('\nKnowledge Graph Lesson Regeneration');
    console.log(`Date range: ${fromDate.toISOString().slice(0, 10)} → ${toDate.toISOString().slice(0, 10)}`);
    if (filterGraphId) console.log(`Graph filter: ${filterGraphId}`);
    if (dryRun) console.log('[DRY RUN MODE]');
    console.log('');

    await sequelize.authenticate();
    console.log('✓ Database connected');

    // Find nodes with posts created in the date range
    const nodeWhere = { post_id: { [Op.ne]: null } };
    if (filterGraphId) nodeWhere.graph_id = filterGraphId;

    const candidateNodes = await KnowledgeNodes.findAll({
        where: nodeWhere,
        attributes: ['node_id', 'graph_id', 'title', 'description', 'topic_id', 'prerequisites', 'depth', 'post_id'],
        include: [{
            model: Posts,
            as: 'lesson',
            attributes: ['post_id', 'created_at'],
            where: {
                created_at: { [Op.between]: [fromDate, toDate] },
                is_lesson: true
            },
            required: true
        }],
        raw: false
    });

    if (!candidateNodes.length) {
        console.log('✗ No nodes found with lessons in that date range\n');
        process.exit(0);
    }

    // Group nodes by graph_id
    const byGraph = {};
    for (const node of candidateNodes) {
        const gid = node.graph_id;
        if (!byGraph[gid]) byGraph[gid] = [];
        const limited = limitPerGraph ? byGraph[gid].length < limitPerGraph : true;
        if (limited) byGraph[gid].push(node.get({ plain: true }));
    }

    const graphIds = Object.keys(byGraph);
    console.log(`✓ Found ${candidateNodes.length} node(s) across ${graphIds.length} graph(s)\n`);

    const graphs = await KnowledgeGraphs.findAll({
        where: { graph_id: { [Op.in]: graphIds } },
        raw: true
    });
    const graphMap = {};
    for (const g of graphs) graphMap[g.graph_id] = g;

    let totalRegenerated = 0;
    let totalFailed = 0;

    for (const graphId of graphIds) {
        const graph = graphMap[graphId];
        if (!graph) { console.warn(`  Warning: graph ${graphId} not found, skipping`); continue; }
        const { regenerated, failed } = await processGraph(graph, byGraph[graphId]);
        totalRegenerated += regenerated;
        totalFailed += failed;
    }

    console.log(`\n${'='.repeat(50)}`);
    console.log(`Regenerated: ${totalRegenerated}`);
    if (totalFailed > 0) console.log(`Failed:      ${totalFailed}`);
    console.log(`${'='.repeat(50)}\n`);

    process.exit(totalFailed > 0 ? 1 : 0);
}

main().catch(err => {
    console.error('\n✗ Fatal error:', err.message);
    process.exit(1);
}).finally(() => sequelize.close());
