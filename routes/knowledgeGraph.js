import authenticateCheck from '../functions/checks/authenticateCheck.js';
import { getNextLessons, getPrevLessons, attachLessonNavigation } from '../functions/lessons/nodeHelpers.js';
import { generateLessonFromNode } from '../functions/lessons/lessonGenerator.js';
import { getSiteRole, isSiteMod } from '../functions/checks/permissionCheck.js';
import { standardLimiter } from '../functions/checks/limiters.js';
import { enrichPosts } from '../functions/enrichPosts.js';
import { getDueReviewItems } from '../functions/lessons/reviewQueue.js';
import { Concepts, DeepFeedContent, DeepFeeds, Feeds, FeedChannels, FeedWidgets, Followers, KnowledgeGraphs, KnowledgeNodes, LessonScores, Posts, PostVotes, UserConceptMastery, UserLessonHistory, UserNodeProgress, Users, WidgetBank, WidgetResults, WidgetTemplates } from '../models/relationships.js';
import { callGrok, logTokenCost } from './lessons.js';
import { validateQuizBankEntries } from './lessonChat.js';
import { generateAndStoreNodeConcepts } from '../functions/lessons/concepts.js';
import { getGraphConceptsMap } from '../functions/lessons/lessonContext.js';
import { Router } from 'express';
import { v4 } from 'uuid';
import { Op } from 'sequelize';
import dotenv from 'dotenv';
import OpenAI from 'openai';
dotenv.config();
const router = Router();
const grok = new OpenAI({
    apiKey: process.env.XAI_API_KEY,
    baseURL: 'https://api.x.ai/v1'
});

// ============================================================
// Shared helper — build node records from AI-parsed nodes
// topicIdResolver(node) returns the topic_id (or null) for a given node
// ============================================================
function buildNodeRecords(graphId, parsedNodes, topicIdResolver) {
    const idMap = {};
    for (const node of parsedNodes) idMap[node.id] = v4();
    const depthGroups = {};
    for (const node of parsedNodes) {
        const d = node.depth || 0;
        (depthGroups[d] = depthGroups[d] || []).push(node);
    }
    return parsedNodes.map(node => {
        const d = node.depth || 0;
        const group = depthGroups[d];
        const indexInGroup = group.indexOf(node);
        const totalInGroup = group.length;
        return {
            node_id: idMap[node.id],
            graph_id: graphId,
            title: (node.title || 'Untitled').slice(0, 200),
            description: (node.description || '').slice(0, 1000),
            topic_id: topicIdResolver(node),
            position_x: (indexInGroup - (totalInGroup - 1) / 2) * 250,
            position_y: d * 150,
            depth: d,
            prerequisites: (node.prerequisites || []).map(pid => idMap[pid]).filter(Boolean),
            is_generating: false
        };
    });
}

// ============================================================
// Shared helper — build full graph response with progress for any graph
// Handles both regular graphs (topic_id = channel_id) and combined (topic_id = feed_id)
// ============================================================
async function buildGraphWithProgress(graph, userId) {
    let feed_name = null;
    let feed_owner = null;
    if (graph.feed_id) {
        const subjectFeed = await Feeds.findByPk(graph.feed_id, { attributes: ['feed_name', 'feed_owner'] });
        feed_name = subjectFeed?.feed_name || null;
        feed_owner = subjectFeed?.feed_owner || null;
    }
    const topicIds = [...new Set(graph.nodes.map(n => n.topic_id).filter(Boolean))];
    const topicNameMap = {};
    if (topicIds.length) {
        if (graph.deep_feed_id) {
            // Combined graph: topic_id stores subject feed_id
            const feeds = await Feeds.findAll({ where: { feed_id: { [Op.in]: topicIds } }, attributes: ['feed_id', 'feed_name'], raw: true });
            for (const f of feeds) topicNameMap[f.feed_id] = f.feed_name;
        } else {
            const channels = await FeedChannels.findAll({ where: { channel_id: { [Op.in]: topicIds } }, attributes: ['channel_id', 'channel_name'] });
            for (const t of channels) topicNameMap[t.channel_id] = t.channel_name;
        }
    }
    let progressMap = {};
    if (userId) {
        let existing = await UserNodeProgress.findAll({ where: { user_id: userId, graph_id: graph.graph_id } });
        if (existing.length === 0 && graph.nodes.length > 0) {
            await UserNodeProgress.bulkCreate(graph.nodes.map(node => ({
                progress_id: v4(),
                user_id: userId,
                node_id: node.node_id,
                graph_id: graph.graph_id,
                status: Array.isArray(node.prerequisites) && node.prerequisites.length > 0 ? 'locked' : 'available'
            })), { ignoreDuplicates: true });
            existing = await UserNodeProgress.findAll({ where: { user_id: userId, graph_id: graph.graph_id } });
        }
        for (const p of existing) progressMap[p.node_id] = { status: p.status, score: p.score, completed_at: p.completed_at };
    }
    return {
        graph_id: graph.graph_id,
        title: graph.title,
        description: graph.description,
        subject: graph.subject,
        feed_name,
        feed_id: graph.feed_id,
        deep_feed_id: graph.deep_feed_id || null,
        creator_id: graph.creator_id,
        creator_username: graph.creator?.username || null,
        is_owner: userId && feed_owner ? userId === feed_owner : false,
        node_count: graph.node_count,
        is_public: graph.is_public,
        created_at: graph.created_at,
        nodes: graph.nodes.map(n => ({
            node_id: n.node_id,
            title: n.title,
            description: n.description,
            topic_id: n.topic_id,
            topic_name: n.topic_id ? (topicNameMap[n.topic_id] || null) : null,
            feed_name: graph.deep_feed_id ? (n.topic_id ? topicNameMap[n.topic_id] || null : null) : feed_name,
            channel_name: graph.deep_feed_id ? 'Main' : null,
            post_id: n.post_id,
            lesson_id: n.lesson_id,
            position_x: n.position_x,
            position_y: n.position_y,
            depth: n.depth,
            prerequisites: n.prerequisites || [],
            is_generating: n.is_generating
        })),
        progress: progressMap
    };
}

// ============================================================
// Shared helper — create a knowledge graph for an entire subject (feed)
// ============================================================
export async function createGraphForFeed(feedId, feedName, topics, grok, hasMembership = false, attachmentContent = null, difficulty = 'intermediate') {
    const existing = await KnowledgeGraphs.findOne({ where: { feed_id: feedId } });
    if (existing) return existing;
    const topicList = topics.map(t => t.channel_name || t).filter(Boolean);
    const topicNames = topicList.join(', ');
    const topicCount = topicList.length;
    // Node ranges by difficulty; attachment-based subjects stay small regardless
    const NODE_RANGES = {
        simple:       attachmentContent ? [2,  5] : topicCount <= 2 ? [3,  6] : topicCount <= 4 ? [5, 11] : topicCount <= 6 ? [8,  14] : [12, 21],
        intermediate: attachmentContent ? [3,  8] : topicCount <= 2 ? [4, 10] : topicCount <= 4 ? [8, 18] : topicCount <= 6 ? [14, 24] : [20, 35],
        advanced:     attachmentContent ? [4, 12] : topicCount <= 2 ? [6, 15] : topicCount <= 4 ? [12, 27] : topicCount <= 6 ? [20, 36] : [30, 52],
    };
    const [minNodes, maxNodes] = NODE_RANGES[difficulty] || NODE_RANGES.intermediate;
    const systemPrompt = `You are an expert curriculum designer. Given a subject and its topics, generate a knowledge graph — a structured learning map that spans the entire subject.

Return JSON with this exact structure:
{
  "title": "Short title for the knowledge graph",
  "description": "1-2 sentence summary of what this graph covers",
  "nodes": [
    { "id": "temp_1", "title": "Node Name", "description": "Brief description", "topic": "Topic Name", "prerequisites": [], "depth": 0 },
    { "id": "temp_2", "title": "Another Node", "description": "Brief description", "topic": "Topic Name", "prerequisites": ["temp_1"], "depth": 1 }
  ]
}

Rules:
- Generate ${minNodes}-${maxNodes} nodes spread across all topics
- Each node's "topic" field MUST exactly match one of the provided topic names
- Distribute nodes roughly evenly across topics, with more for broader topics
- Cross-topic prerequisites are encouraged — learning in one topic can unlock nodes in another
- Each node must have a unique temporary id (temp_1, temp_2, etc.)
- Prerequisites array contains ids of nodes that must be learned first
- Depth is the longest path from a root node (nodes with no prerequisites have depth 0)
- The graph must be a valid DAG — no circular dependencies
- Order from foundational to advanced
- Make descriptions concise but informative (1-2 sentences)
- Title should be clear and descriptive (max 200 chars)`;

    const attachmentSection = attachmentContent
        ? `\n\nCRITICAL: This subject was created from a specific document. Generate nodes ONLY for concepts, components, or sections present in this document — do not add nodes from the broader field. Keep the graph small and tightly scoped to the material.\n---\n${attachmentContent.slice(0, 2000)}\n---`
        : '';
    const { parsed, completion } = await callGrok({
        client: grok,
        systemPrompt,
        userPrompt: `Create a knowledge graph for the subject "${feedName}" with these topics: ${topicNames}${attachmentSection}`,
        imageAttachment: null,
        maxTokensOverride: 8192
    });
    logTokenCost('knowledge graph generation', completion.usage);
    if (!parsed.nodes || !Array.isArray(parsed.nodes) || parsed.nodes.length === 0) {
        throw new Error('AI returned invalid graph structure');
    }
    const topicNameToId = {};
    for (const t of topics) {
        const name = t.channel_name || t;
        topicNameToId[name.toLowerCase()] = t.channel_id || null;
    }
    const graphId = v4();
    const nodeRecords = buildNodeRecords(graphId, parsed.nodes, node =>
        node.topic ? (topicNameToId[node.topic.toLowerCase()] || null) : null
    );
    await KnowledgeGraphs.create({
        graph_id: graphId,
        title: (parsed.title || feedName).slice(0, 200),
        description: parsed.description || null,
        subject: feedName.slice(0, 500),
        creator_id: null,
        feed_id: feedId,
        node_count: nodeRecords.length,
        is_public: true
    });
    await KnowledgeNodes.bulkCreate(nodeRecords);
    // Generate each node's target concepts at creation time so every node "contains concepts"
    // before any lesson is generated — keeping the topic → graph → node(concepts) → lesson
    // structure consistent regardless of which node is generated first.
    const topicNameMap = {};
    for (const t of topics) { if (t.channel_id) topicNameMap[t.channel_id] = t.channel_name || t; }
    await generateAndStoreNodeConcepts(graphId, nodeRecords, feedName, topicNameMap, grok, callGrok);
    return { graph_id: graphId, feed_id: feedId, title: parsed.title || feedName, node_count: nodeRecords.length, nodes: nodeRecords };
}

// ============================================================
// Generate lessons for all ungenerated nodes in a graph (background)
// Pass excludeNodeIds to skip nodes already being handled by the main lesson flow
// Pass excludeNodeIds to skip nodes already being handled by the main lesson flow
// ============================================================
export async function generateGraphLessons(graphId, feedId, grokClient, excludeNodeIds = [], attachmentContent = '', difficulty = 'intermediate') {
    setImmediate(async () => {
        try {
            const feed = await Feeds.findByPk(feedId, { attributes: ['type', 'feed_name'], raw: true });
            const isPrivate = feed?.type === 'private';
            const subjectName = feed?.feed_name || '';
            const sourceContent = attachmentContent;
            const whereClause = {
                graph_id: graphId,
                post_id: null,
                is_generating: false,
                ...(excludeNodeIds.length ? { node_id: { [Op.notIn]: excludeNodeIds } } : {})
            };
            const nodes = await KnowledgeNodes.findAll({
                where: whereClause,
                attributes: ['node_id', 'title', 'topic_id', 'prerequisites'],
                raw: true
            });
            if (!nodes.length) return;
            // Fetch all nodes in the graph to build prerequisite/subsequent title maps
            const allGraphNodes = await KnowledgeNodes.findAll({
                where: { graph_id: graphId },
                attributes: ['node_id', 'title', 'topic_id', 'prerequisites'],
                raw: true
            });
            const nodeById = {};
            for (const n of allGraphNodes) nodeById[n.node_id] = n;
            // Batch-fetch topic names for context
            const topicIds = [...new Set(allGraphNodes.map(n => n.topic_id).filter(Boolean))];
            const topicChannels = topicIds.length
                ? await FeedChannels.findAll({ where: { channel_id: topicIds }, attributes: ['channel_id', 'channel_name'], raw: true })
                : [];
            const topicNameMap = {};
            for (const tc of topicChannels) topicNameMap[tc.channel_id] = tc.channel_name;
            // Concepts are generated at graph-creation time; read them here. Fall back to
            // generating for legacy graphs created before that step existed.
            let nodeConceptsMap = await getGraphConceptsMap(graphId);
            if (!Object.keys(nodeConceptsMap).length) {
                nodeConceptsMap = await generateAndStoreNodeConcepts(graphId, allGraphNodes, subjectName, topicNameMap, grokClient, callGrok);
            }
            const BATCH_SIZE = 3;
            for (let i = 0; i < nodes.length; i += BATCH_SIZE) {
                const batch = nodes.slice(i, i + BATCH_SIZE);
                await KnowledgeNodes.update(
                    { is_generating: true },
                    { where: { node_id: batch.map(n => n.node_id) } }
                );
                await Promise.all(batch.map(node => {
                    const prereqIds = node.prerequisites || [];
                    const prereqTitles = prereqIds.map(id => nodeById[id]?.title).filter(Boolean);
                    const prereqConcepts = [...new Set(prereqIds.flatMap(id => nodeConceptsMap[id] || []))];
                    const subsequentTitles = allGraphNodes
                        .filter(n => Array.isArray(n.prerequisites) && n.prerequisites.includes(node.node_id))
                        .map(n => n.title);
                    return generateLessonFromNode({
                        grok: grokClient,
                        node,
                        feedId,
                        channelId: node.topic_id || null,
                        isPrivate,
                        callGrok,
                        logPrefix: '[graph]',
                        attachmentContent: sourceContent,
                        difficulty,
                        subjectName,
                        topicName: node.topic_id ? (topicNameMap[node.topic_id] || '') : '',
                        prerequisiteNodes: prereqTitles,
                        subsequentNodes: subsequentTitles,
                        prerequisiteConceptsList: prereqConcepts,
                        targetConcepts: nodeConceptsMap[node.node_id] || []
                    });
                }));
            }
        } catch (err) {
            console.error(`[generateGraphLessons] Failed for graph ${graphId}:`, err.message);
        }
    });
}

// ============================================================
// GET /knowledge/list — Browse knowledge graphs
// ============================================================
router.get('/knowledge/list', authenticateCheck, async (req, res) => {
    try {
        const userId = req.session.user_id;
        const graphs = await KnowledgeGraphs.findAll({
            where: {
                [Op.or]: [
                    { is_public: true },
                    ...(userId ? [{ creator_id: userId }] : [])
                ]
            },
            include: [{ model: Users, as: 'creator', attributes: ['username'] }],
            order: [['created_at', 'DESC']]
        });
        res.json({
            success: true,
            graphs: graphs.map(g => ({
                graph_id: g.graph_id,
                title: g.title,
                description: g.description,
                subject: g.subject,
                creator_id: g.creator_id,
                creator_username: g.creator?.username || null,
                node_count: g.node_count,
                is_public: g.is_public,
                created_at: g.created_at
            }))
        });
    } catch (error) {
        console.error('/knowledge/list error:', error);
        res.status(500).json({ success: false, error: error.message });
    }
});

// Lessons the user has engaged with (started/completed a graph node, or scored a flat lesson).
// Source for standalone widget generation.
async function getEngagedLessonPostIds(userId) {
    const engagedNodes = await UserNodeProgress.findAll({
        where: { user_id: userId, status: { [Op.in]: ['in_progress', 'completed'] } },
        attributes: ['node_id'], raw: true
    });
    const engagedNodeIds = engagedNodes.map(n => n.node_id);
    const engagedPostIds = engagedNodeIds.length ? (await KnowledgeNodes.findAll({
        where: { node_id: { [Op.in]: engagedNodeIds }, post_id: { [Op.ne]: null } },
        attributes: ['post_id'], raw: true
    })).map(n => n.post_id) : [];
    const scoredPostIds = (await LessonScores.findAll({
        where: { user_id: userId }, attributes: ['post_id'], raw: true
    })).map(s => s.post_id);
    return [...new Set([...engagedPostIds, ...scoredPostIds])];
}

// ============================================================
// GET /knowledge/lessons_queue — Personalised lesson queue from followed subjects' knowledge graphs
// ============================================================
router.get('/knowledge/lessons_queue', authenticateCheck, async (req, res) => {
    try {
        const userId = req.session.user_id;
        const viewerId = req.session.viewer_id;
        if (!userId) return res.status(401).json({ success: false, error: 'Not authenticated' });
        const queueOffset = parseInt(req.query.offset, 10) || 0;
        const { deepFeedId } = req.query;
        const QUEUE_LIMIT = 20;
        // 1. Get subjects — either from a deep feed's contents or from the user's followed feeds
        let subjectFeedIds;
        if (deepFeedId) {
            const contents = await DeepFeedContent.findAll({
                where: { deep_feed_id: deepFeedId },
                attributes: ['feed_id'],
                raw: true
            });
            subjectFeedIds = contents.map(c => c.feed_id).filter(Boolean);
        } else {
            const followedRows = await Followers.findAll({
                where: { follower_id: viewerId },
                attributes: ['feed_id'],
                raw: true
            });
            subjectFeedIds = followedRows.map(r => r.feed_id);
        }
        const subjects = await Feeds.findAll({
            where: { feed_id: { [Op.in]: subjectFeedIds }, is_group: true },
            attributes: ['feed_id', 'feed_name', 'feed_photo', 'category'],
            raw: true
        });
        if (!subjects.length) return res.json({ success: true, feed_items: [], posts: [], generated_at: Date.now() });
        const subjectMap = {};
        for (const s of subjects) subjectMap[s.feed_id] = s;
        // 2. Get graphs — always use individual subject graphs for accurate per-subject progress tracking
        const usingCombinedGraph = false;
        const graphs = await KnowledgeGraphs.findAll({
            where: { feed_id: { [Op.in]: subjectFeedIds } },
            include: [{ model: KnowledgeNodes, as: 'nodes' }]
        });
        if (!graphs.length) return res.json({ success: true, feed_items: [], posts: [], generated_at: Date.now() });
        // Exclude posts already in user's lesson history
        const historyRows = await UserLessonHistory.findAll({
            where: { user_id: userId },
            attributes: ['post_id'],
            raw: true
        });
        const historyPostIds = new Set(historyRows.map(r => r.post_id));
        // 3. Collect eligible lesson nodes (same as before)
        const eligibleNodes = [];
        for (const graph of graphs) {
            const graphId = graph.graph_id;
            const nodes = graph.nodes || [];
            if (!nodes.length) continue;
            let progressRecords = await UserNodeProgress.findAll({
                where: { user_id: userId, graph_id: graphId },
                raw: true
            });
            if (progressRecords.length === 0) {
                const bulk = nodes.map(node => ({
                    progress_id: v4(),
                    user_id: userId,
                    node_id: node.node_id,
                    graph_id: graphId,
                    status: Array.isArray(node.prerequisites) && node.prerequisites.length > 0 ? 'locked' : 'available'
                }));
                try {
                    await UserNodeProgress.bulkCreate(bulk, { ignoreDuplicates: true });
                } catch (err) {
                    console.log(`[knowledge/lessons_queue] Duplicate node progress records, fetching existing...`);
                }
                progressRecords = await UserNodeProgress.findAll({
                    where: { user_id: userId, graph_id: graphId },
                    raw: true
                });
            }
            const progressByNode = {};
            for (const p of progressRecords) progressByNode[p.node_id] = p.status;
            const nodesById = {};
            for (const n of nodes) nodesById[n.node_id] = n;
            // A prerequisite is "blocking" only if it has a post that hasn't been completed.
            // No-post nodes can never be completed via lesson submission, so they never block.
            const isPrereqBlocking = (pid) => {
                const prereqNode = nodesById[pid];
                if (!prereqNode?.post_id) return false;
                return progressByNode[prereqNode.node_id] !== 'completed' && !historyPostIds.has(prereqNode.post_id);
            };
            for (const node of nodes) {
                if (!node.post_id) continue;
                if (historyPostIds.has(node.post_id)) continue;
                const status = progressByNode[node.node_id];
                if (status === 'completed') continue;
                if (status === 'locked') {
                    const prereqs = Array.isArray(node.prerequisites) ? node.prerequisites : [];
                    if (prereqs.some(isPrereqBlocking)) continue;
                    // All blocking prereqs satisfied — fall through as available
                }
                const subjectFeedId = graph.feed_id;
                const subject = subjectMap[subjectFeedId];
                eligibleNodes.push({
                    node_id: node.node_id,
                    graph_id: graphId,
                    post_id: node.post_id,
                    depth: node.depth || 0,
                    status: status || 'available',
                    feed_id: subjectFeedId,
                    feed_name: subject?.feed_name,
                    feed_photo: subject?.feed_photo
                });
            }
        }
        // 4. Sort and interleave lessons across subjects
        eligibleNodes.sort((a, b) => {
            if (a.status === 'in_progress' && b.status !== 'in_progress') return -1;
            if (b.status === 'in_progress' && a.status !== 'in_progress') return 1;
            return a.depth - b.depth;
        });
        const bySubject = {};
        for (const n of eligibleNodes) {
            (bySubject[n.feed_id] = bySubject[n.feed_id] || []).push(n);
        }
        const subjectQueues = Object.values(bySubject);
        const interleaved = [];
        const maxLen = Math.max(0, ...subjectQueues.map(q => q.length));
        for (let i = 0; i < maxLen && interleaved.length < 100; i++) {
            for (const q of subjectQueues) {
                if (q[i]) interleaved.push(q[i]);
                if (interleaved.length >= 100) break;
            }
        }
        // 5. Fetch posts
        const postIds = interleaved.map(n => n.post_id);
        const rawPosts = postIds.length ? await Posts.findAll({
            where: { post_id: { [Op.in]: postIds } },
            include: [
                { model: Feeds, as: 'poster' },
                { model: FeedChannels, as: 'parentChannel', include: [{ model: Feeds }] }
            ]
        }) : [];
        // const posts = await enrichPosts(rawPosts, viewerId, [
        //     { model: Feeds, as: 'poster' },
        //     { model: FeedChannels, as: 'parentChannel', include: [{ model: Feeds }] }
        // ]);
        const posts = await enrichPosts(rawPosts, viewerId, [
            { model: Feeds, as: 'poster' },
            { model: FeedChannels, as: 'parentChannel', include: [{ model: Feeds }] }
        ], { includeVotes: false });
        const postMap = {};
        for (const p of posts) postMap[p.post_id] = p;
        // 6. Build lesson feed items
        const lessonItems = [];
        for (const node of interleaved) {
            const post = postMap[node.post_id];
            if (!post) continue;
            lessonItems.push({
                feed_item_type: 'lesson',
                ...post,
                lesson_content: undefined,
                node_id: node.node_id,
                node_depth: node.depth || 0,
                graph_id: node.graph_id,
                node_status: node.status,
                // has_upvoted: post.votes?.[0]?.upvotes > 0 || false,
                // has_downvoted: post.votes?.[0]?.downvotes > 0 || false,
                has_upvoted: false,
                has_downvoted: false,
            });
        }
        // Paginate lesson items
        const hasMoreQueue = lessonItems.length > queueOffset + QUEUE_LIMIT;
        const pageLessons = lessonItems.slice(queueOffset, queueOffset + QUEUE_LIMIT);

        // 7. Attach next_lessons and prev_lessons to each page lesson
        if (pageLessons.length) {
            const allNodesMap = {};
            for (const graph of graphs) {
                for (const node of (graph.nodes || [])) allNodesMap[node.node_id] = node;
            }
            const allNodesList = Object.values(allNodesMap);
            let topicNameMap = {};
            let mapNode;
            if (usingCombinedGraph) {
                // topic_id on combined graph nodes is a subject feed_id
                for (const [feedId, subject] of Object.entries(subjectMap)) {
                    topicNameMap[feedId] = subject.feed_name;
                }
                mapNode = (n) => {
                    const subjectFeed = subjectMap[n.topic_id];
                    const chanUrl = subjectFeed ? `/s/${subjectFeed.feed_name}/Main` : null;
                    return {
                        node_id: n.node_id, graph_id: n.graph_id, title: n.title, description: n.description,
                        post_id: n.post_id, is_generating: n.is_generating,
                        channel_url: chanUrl, url: n.post_id && chanUrl ? `${chanUrl}/${n.post_id}` : null
                    };
                };
            } else {
                const graphUrlMap = {};
                for (const graph of graphs) {
                    const subject = subjectMap[graph.feed_id];
                    if (subject) graphUrlMap[graph.graph_id] = { feed_name: subject.feed_name, urlLetter: 'g' };
                }
                const topicIds = [...new Set(allNodesList.map(n => n.topic_id).filter(Boolean))];
                const topicChannels = topicIds.length
                    ? await FeedChannels.findAll({ where: { channel_id: topicIds }, attributes: ['channel_id', 'channel_name'] })
                    : [];
                for (const tc of topicChannels) topicNameMap[tc.channel_id] = tc.channel_name;
                mapNode = (n) => {
                    const urls = graphUrlMap[n.graph_id];
                    const channelName = n.topic_id ? topicNameMap[n.topic_id] : null;
                    const chanUrl = urls?.feed_name && channelName ? `/${urls.urlLetter}/${urls.feed_name}/${channelName}` : null;
                    return {
                        node_id: n.node_id, graph_id: n.graph_id, title: n.title, description: n.description,
                        post_id: n.post_id, is_generating: n.is_generating,
                        channel_url: chanUrl, url: n.post_id && chanUrl ? `${chanUrl}/${n.post_id}` : null
                    };
                };
            }
            for (const item of pageLessons) {
                const node = allNodesMap[item.node_id];
                if (!node) continue;
                item.next_lessons = allNodesList
                    .filter(n => n.graph_id === node.graph_id && n.node_id !== node.node_id && Array.isArray(n.prerequisites) && n.prerequisites.includes(node.node_id))
                    .sort((a, b) => (a.depth || 0) - (b.depth || 0))
                    .map(mapNode);
                item.prev_lessons = Array.isArray(node.prerequisites) && node.prerequisites.length
                    ? node.prerequisites.map(pid => allNodesMap[pid]).filter(Boolean).sort((a, b) => (a.depth || 0) - (b.depth || 0)).map(mapNode)
                    : [];
            }
        }

        // 8. Generate standalone quiz widgets from completed lessons — only on first page
        const widgets = [];
        if (queueOffset === 0) {
        // Pre-fetch all bank content_ids the user already has a row for (any status) — used to avoid duplicate assignments
        const assignedBankIds = new Set(
            (await FeedWidgets.findAll({
                where: { user_id: userId, content_id: { [Op.ne]: null } },
                attributes: ['content_id'],
                raw: true
            })).map(w => w.content_id)
        );
        try {
            // Find existing pending standalone_quiz widgets for this user. Skip ones spaced into the
            // future after a wrong answer (next_review_at) so they don't reappear too soon.
            const existingWidgets = await FeedWidgets.findAll({
                where: {
                    user_id: userId,
                    widget_type: 'standalone_quiz',
                    status: 'pending',
                    [Op.or]: [{ next_review_at: null }, { next_review_at: { [Op.lte]: new Date() } }],
                    ...(deepFeedId && subjectFeedIds.length ? { feed_id: { [Op.in]: subjectFeedIds } } : {})
                },
                raw: true
            });
            // console.log(`[lessons_queue] existing standalone_quiz widgets: ${existingWidgets.length}`);
            if (existingWidgets.length > 0) {
                // Use existing pending widgets
                for (const w of existingWidgets) {
                    const subject = subjectMap[w.feed_id];
                    widgets.push({
                        feed_item_type: 'widget',
                        widget_id: w.widget_id,
                        widget_type: w.widget_type,
                        widget_data: w.widget_data,
                        concept_id: w.concept_id,
                        source_post_id: w.source_post_id,
                        feed_id: w.feed_id,
                        feed_name: subject?.feed_name || null,
                        feed_photo: subject?.feed_photo || null
                    });
                }
            } else {
                // Generate new quiz widgets from any lesson the user has engaged with (started or completed)
                const engagedNodes = await UserNodeProgress.findAll({
                    where: { user_id: userId, status: { [Op.in]: ['in_progress', 'completed'] } },
                    attributes: ['node_id'],
                    raw: true
                });
                const engagedNodeIds = engagedNodes.map(n => n.node_id);
                const engagedPostIds = engagedNodeIds.length ? (await KnowledgeNodes.findAll({
                    where: { node_id: { [Op.in]: engagedNodeIds }, post_id: { [Op.ne]: null } },
                    attributes: ['post_id'],
                    raw: true
                })).map(n => n.post_id) : [];
                // Also include lessons the user has a score for (flat lessons)
                const scoredPostIds = (await LessonScores.findAll({
                    where: { user_id: userId },
                    attributes: ['post_id'],
                    raw: true
                })).map(s => s.post_id);
                const sourcePostIds = [...new Set([...engagedPostIds, ...scoredPostIds])];
                if (sourcePostIds.length > 0) {
                    // Fetch lesson_content for source lessons (need question_banks)
                    const completedPosts = await Posts.findAll({
                        where: {
                            post_id: { [Op.in]: sourcePostIds },
                            is_lesson: true,
                            ...(deepFeedId && subjectFeedIds.length ? { feed_id: { [Op.in]: subjectFeedIds } } : {})
                        },
                        attributes: ['post_id', 'lesson_content', 'feed_id', 'channel_id', 'title'],
                        raw: true
                    });
                    // First pass: collect all questions and concept slugs
                    const rawQuestions = [];
                    const allConceptSlugs = new Set();
                    for (const cp of completedPosts) {
                        const lc = cp.lesson_content;
                        if (!lc) continue;
                        const collectQuizSections = (sections) => {
                            if (!sections) return;
                            for (let si = 0; si < sections.length; si++) {
                                const s = sections[si];
                                if (s.type === 'quiz' && Array.isArray(s.question_bank) && s.question_bank.length >= 1) {
                                    // Grab the preceding content section for source context
                                    const prevSection = si > 0 ? sections[si - 1] : null;
                                    const cleanContent = prevSection?.body
                                        ? String(prevSection.body)
                                            .replace(/<[^>]+>/g, ' ')
                                            .replace(/\s+/g, ' ')
                                            .trim()
                                        : null;
                                    const sourceContent = cleanContent
                                        ? cleanContent.length > 600
                                            ? cleanContent.slice(0, cleanContent.lastIndexOf(' ', 600)) + '…'
                                            : cleanContent
                                        : null;
                                    // Serve the whole bank — questions the learner already answered
                                    // in the lesson are excluded below via assignedBankIds.
                                    for (const q of s.question_bank) {
                                        if (!q.question) continue;
                                        // Accept both multiple-choice and short-input bank questions.
                                        if (q.format === 'input') {
                                            if (!Array.isArray(q.accepted_answers) || !q.accepted_answers.length) continue;
                                        } else if (!Array.isArray(q.options) || q.correct === undefined) {
                                            continue;
                                        }
                                        const slug = q.concepts?.[0]?.toLowerCase().trim().replace(/\s+/g, ' ') || null;
                                        if (slug) allConceptSlugs.add(slug);
                                        rawQuestions.push({ q, slug, post: cp, lessonTitle: cp.title || lc.title, sourceContent });
                                    }
                                }
                            }
                        };
                        if (lc.parts) {
                            for (const partKey of Object.keys(lc.parts)) {
                                collectQuizSections(lc.parts[partKey]?.sections);
                            }
                        } else {
                            collectQuizSections(lc.sections);
                        }
                    }
                    // Batch lookup all concept slugs at once
                    const slugToId = {};
                    if (allConceptSlugs.size > 0) {
                        const conceptRows = await Concepts.findAll({
                            where: { slug: { [Op.in]: [...allConceptSlugs] } },
                            attributes: ['concept_id', 'slug'],
                            raw: true
                        });
                        for (const c of conceptRows) slugToId[c.slug] = c.concept_id;
                    }
                    // Fetch existing bank entries for these source posts so we can reuse them
                    const existingBankEntries = await WidgetBank.findAll({
                        where: { source_post_id: { [Op.in]: sourcePostIds }, widget_type: 'standalone_quiz' },
                        raw: true
                    });
                    const bankByKey = {};
                    for (const b of existingBankEntries) {
                        const key = `${b.source_post_id}:${b.widget_data?.question}`;
                        bankByKey[key] = b;
                    }
                    // Build widget objects, creating bank entries for new questions
                    const newBankEntries = [];
                    const newWidgets = rawQuestions.map(({ q, slug, post, lessonTitle, sourceContent }) => {
                        const bankKey = `${post.post_id}:${q.question}`;
                        let bankItem = bankByKey[bankKey];
                        if (!bankItem) {
                            const bankId = v4();
                            const bankData = {
                                bank_id: bankId,
                                source_post_id: post.post_id,
                                widget_type: 'standalone_quiz',
                                feed_id: post.feed_id,
                                channel_id: post.channel_id,
                                widget_data: {
                                    question: q.question,
                                    explanation: q.explanation,
                                    concepts: q.concepts || [],
                                    source_lesson_title: lessonTitle,
                                    source_content: sourceContent || null,
                                    ...(q.format === 'input'
                                        ? { format: 'input', accepted_answers: q.accepted_answers }
                                        : { options: q.options, correct: q.correct })
                                }
                            };
                            newBankEntries.push(bankData);
                            bankItem = bankData;
                            bankByKey[bankKey] = bankData;
                        }
                        return {
                            widget_id: v4(),
                            user_id: userId,
                            widget_type: 'standalone_quiz',
                            source_post_id: post.post_id,
                            content_id: bankItem.bank_id,
                            concept_id: slug ? (slugToId[slug] || null) : null,
                            channel_id: post.channel_id,
                            feed_id: post.feed_id,
                            widget_data: bankItem.widget_data,
                            status: 'pending'
                        };
                    });
                    if (newBankEntries.length > 0) {
                        await WidgetBank.bulkCreate(newBankEntries, { ignoreDuplicates: true });
                        // Validate answer correctness in background — don't await so feed loads fast
                        validateQuizBankEntries(newBankEntries.map(b => b.bank_id)).catch(() => {});
                    }
                    // Exclude bank entries the user already has a row for (mastered or pending from a prior run)
                    const unassignedWidgets = newWidgets.filter(w => !assignedBankIds.has(w.content_id));
                    // Shuffle and cap at 20 widgets
                    for (let i = unassignedWidgets.length - 1; i > 0; i--) {
                        const j = Math.floor(Math.random() * (i + 1));
                        [unassignedWidgets[i], unassignedWidgets[j]] = [unassignedWidgets[j], unassignedWidgets[i]];
                    }
                    const capped = unassignedWidgets.slice(0, 20);
                    if (capped.length > 0) {
                        await FeedWidgets.bulkCreate(capped);
                        for (const w of capped) {
                            const subject = subjectMap[w.feed_id];
                            widgets.push({
                                feed_item_type: 'widget',
                                widget_id: w.widget_id,
                                widget_type: w.widget_type,
                                widget_data: w.widget_data,
                                concept_id: w.concept_id,
                                source_post_id: w.source_post_id,
                                feed_id: w.feed_id,
                                feed_name: subject?.feed_name || null,
                                feed_photo: subject?.feed_photo || null
                            });
                        }
                    }
                }
            }
        } catch (widgetErr) {
            console.error('[lessons_queue] widget generation error:', widgetErr.message);
        }
        // 8b. Lesson-sourced category widgets — pulled from the widget bank populated at lesson creation time.
        // Each lesson generates exactly one category widget (conversation/discussion/problem/etc.)
        // tied to its specific content. We find bank entries for lessons this user has engaged with.
        try {
            const CATEGORY_WIDGET_TYPES = new Set([
                'arts_critique', 'business_case', 'conversation_practice', 'discussion_prompt',
                'geo_analysis', 'health_practice', 'law_analysis', 'problem_solving',
                'social_analysis', 'tech_problem'
            ]);
            // Check for existing pending category widgets for this user
            const existingCategoryWidgets = await FeedWidgets.findAll({
                where: {
                    user_id: userId,
                    widget_type: { [Op.in]: [...CATEGORY_WIDGET_TYPES] },
                    status: 'pending',
                    ...(deepFeedId && subjectFeedIds.length ? { feed_id: { [Op.in]: subjectFeedIds } } : {})
                },
                raw: true
            });
            if (existingCategoryWidgets.length > 0) {
                for (const w of existingCategoryWidgets) {
                    const subject = subjectMap[w.feed_id];
                    widgets.push({ feed_item_type: 'widget', widget_id: w.widget_id, widget_type: w.widget_type, widget_data: w.widget_data, concept_id: w.concept_id || null, feed_id: w.feed_id, feed_name: subject?.feed_name || null, feed_photo: subject?.feed_photo || null });
                }
            } else {
                // Find bank entries from lessons the user has engaged with
                const engagedPostIds = [
                    ...new Set([
                        ...(await UserNodeProgress.findAll({
                            where: { user_id: userId, status: { [Op.in]: ['in_progress', 'completed'] } },
                            attributes: ['node_id'], raw: true
                        }).then(async nodes => {
                            if (!nodes.length) return [];
                            return (await KnowledgeNodes.findAll({
                                where: { node_id: { [Op.in]: nodes.map(n => n.node_id) }, post_id: { [Op.ne]: null } },
                                attributes: ['post_id'], raw: true
                            })).map(n => n.post_id);
                        })),
                        ...(await LessonScores.findAll({ where: { user_id: userId }, attributes: ['post_id'], raw: true })).map(s => s.post_id)
                    ])
                ];
                if (engagedPostIds.length > 0) {
                    // Find bank entries for these lessons (category widget types only), excluding already-assigned ones
                    const bankEntries = (await WidgetBank.findAll({
                        where: {
                            source_post_id: { [Op.in]: engagedPostIds },
                            widget_type: { [Op.in]: [...CATEGORY_WIDGET_TYPES] },
                            ...(deepFeedId && subjectFeedIds.length ? { feed_id: { [Op.in]: subjectFeedIds } } : {})
                        },
                        raw: true
                    })).filter(b => !assignedBankIds.has(b.bank_id));
                    // Shuffle and assign up to 10
                    for (let i = bankEntries.length - 1; i > 0; i--) {
                        const j = Math.floor(Math.random() * (i + 1));
                        [bankEntries[i], bankEntries[j]] = [bankEntries[j], bankEntries[i]];
                    }
                    const newCategoryWidgets = bankEntries.slice(0, 10).map(b => ({
                        widget_id: v4(),
                        user_id: userId,
                        widget_type: b.widget_type,
                        content_id: b.bank_id,
                        source_post_id: b.source_post_id,
                        channel_id: b.channel_id,
                        feed_id: b.feed_id,
                        widget_data: b.widget_data,
                        status: 'pending'
                    }));
                    if (newCategoryWidgets.length > 0) {
                        await FeedWidgets.bulkCreate(newCategoryWidgets);
                        for (const w of newCategoryWidgets) {
                            const subject = subjectMap[w.feed_id];
                            widgets.push({ feed_item_type: 'widget', widget_id: w.widget_id, widget_type: w.widget_type, widget_data: w.widget_data, concept_id: null, feed_id: w.feed_id, feed_name: subject?.feed_name || null, feed_photo: subject?.feed_photo || null });
                        }
                    }
                }
            }
        } catch (err) {
            console.error('[lessons_queue] category widget error:', err.message);
        }
        // 8c. Standalone written-answer widgets — LLM-assessed short answers drawn from the written
        // sections of lessons the user has engaged with. Shown to everyone; free users are prompted
        // to upgrade when they try to answer. Mirrors the quiz widget flow: unseen questions are
        // served, wrong ones spaced ~24h via next_review_at.
        {
            try {
                const now = new Date();
                const existingWritten = await FeedWidgets.findAll({
                    where: {
                        user_id: userId,
                        widget_type: 'standalone_written',
                        status: 'pending',
                        [Op.or]: [{ next_review_at: null }, { next_review_at: { [Op.lte]: now } }],
                        ...(deepFeedId && subjectFeedIds.length ? { feed_id: { [Op.in]: subjectFeedIds } } : {})
                    },
                    raw: true
                });
                if (existingWritten.length > 0) {
                    for (const w of existingWritten) {
                        const subject = subjectMap[w.feed_id];
                        widgets.push({ feed_item_type: 'widget', widget_id: w.widget_id, widget_type: w.widget_type, widget_data: w.widget_data, concept_id: w.concept_id, source_post_id: w.source_post_id, feed_id: w.feed_id, feed_name: subject?.feed_name || null, feed_photo: subject?.feed_photo || null });
                    }
                } else {
                    const sourcePostIds = await getEngagedLessonPostIds(userId);
                    if (sourcePostIds.length > 0) {
                        const posts = await Posts.findAll({
                            where: {
                                post_id: { [Op.in]: sourcePostIds },
                                is_lesson: true,
                                ...(deepFeedId && subjectFeedIds.length ? { feed_id: { [Op.in]: subjectFeedIds } } : {})
                            },
                            attributes: ['post_id', 'lesson_content', 'feed_id', 'channel_id', 'title'],
                            raw: true
                        });
                        const rawWritten = [];
                        const writtenSlugs = new Set();
                        for (const cp of posts) {
                            const lc = cp.lesson_content;
                            if (!lc) continue;
                            const collectWritten = (sections) => {
                                if (!sections) return;
                                for (let si = 0; si < sections.length; si++) {
                                    const s = sections[si];
                                    if (s.type !== 'written' || !s.question || !s.expected_answer) continue;
                                    const prev = si > 0 ? sections[si - 1] : null;
                                    const sourceContent = prev?.body
                                        ? String(prev.body).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 600)
                                        : null;
                                    const slug = s.concepts?.[0]?.toLowerCase().trim().replace(/\s+/g, ' ') || null;
                                    if (slug) writtenSlugs.add(slug);
                                    rawWritten.push({ s, slug, post: cp, lessonTitle: cp.title || lc.title, sourceContent });
                                }
                            };
                            if (lc.parts) for (const k of Object.keys(lc.parts)) collectWritten(lc.parts[k]?.sections);
                            else collectWritten(lc.sections);
                        }
                        if (rawWritten.length > 0) {
                            const slugToId = {};
                            if (writtenSlugs.size > 0) {
                                const rows = await Concepts.findAll({ where: { slug: { [Op.in]: [...writtenSlugs] } }, attributes: ['concept_id', 'slug'], raw: true });
                                for (const c of rows) slugToId[c.slug] = c.concept_id;
                            }
                            const existingBank = await WidgetBank.findAll({ where: { source_post_id: { [Op.in]: sourcePostIds }, widget_type: 'standalone_written' }, raw: true });
                            const bankByKey = {};
                            for (const b of existingBank) bankByKey[`${b.source_post_id}:${b.widget_data?.question}`] = b;
                            const newBank = [];
                            const newWidgets = rawWritten.map(({ s, slug, post, lessonTitle, sourceContent }) => {
                                const key = `${post.post_id}:${s.question}`;
                                let bankItem = bankByKey[key];
                                if (!bankItem) {
                                    bankItem = {
                                        bank_id: v4(),
                                        source_post_id: post.post_id,
                                        widget_type: 'standalone_written',
                                        feed_id: post.feed_id,
                                        channel_id: post.channel_id,
                                        widget_data: {
                                            question: s.question,
                                            expected_answer: s.expected_answer,
                                            explanation: s.explanation || null,
                                            concepts: s.concepts || [],
                                            source_lesson_title: lessonTitle,
                                            source_content: sourceContent || null
                                        }
                                    };
                                    newBank.push(bankItem);
                                    bankByKey[key] = bankItem;
                                }
                                return {
                                    widget_id: v4(),
                                    user_id: userId,
                                    widget_type: 'standalone_written',
                                    source_post_id: post.post_id,
                                    content_id: bankItem.bank_id,
                                    concept_id: slug ? (slugToId[slug] || null) : null,
                                    channel_id: post.channel_id,
                                    feed_id: post.feed_id,
                                    widget_data: bankItem.widget_data,
                                    status: 'pending'
                                };
                            });
                            if (newBank.length > 0) await WidgetBank.bulkCreate(newBank, { ignoreDuplicates: true });
                            const unassigned = newWidgets.filter(w => !assignedBankIds.has(w.content_id));
                            for (let i = unassigned.length - 1; i > 0; i--) {
                                const j = Math.floor(Math.random() * (i + 1));
                                [unassigned[i], unassigned[j]] = [unassigned[j], unassigned[i]];
                            }
                            const capped = unassigned.slice(0, 5);
                            if (capped.length > 0) {
                                await FeedWidgets.bulkCreate(capped);
                                for (const w of capped) {
                                    const subject = subjectMap[w.feed_id];
                                    widgets.push({ feed_item_type: 'widget', widget_id: w.widget_id, widget_type: w.widget_type, widget_data: w.widget_data, concept_id: w.concept_id, source_post_id: w.source_post_id, feed_id: w.feed_id, feed_name: subject?.feed_name || null, feed_photo: subject?.feed_photo || null });
                                }
                            }
                        }
                    }
                }
            } catch (err) {
                console.error('[lessons_queue] written widget error:', err.message);
            }
        }
        } // end queueOffset === 0

        // 9. Interleave widgets into the lesson feed
        // Shuffle widgets so all types are distributed evenly rather than by insertion order
        for (let i = widgets.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [widgets[i], widgets[j]] = [widgets[j], widgets[i]];
        }
        // console.log(`[lessons_queue] total widgets: ${widgets.length} (by type: ${[...new Set(widgets.map(w => w.widget_type))].map(t => `${t}=${widgets.filter(w => w.widget_type === t).length}`).join(', ') || 'none'})`);
        // Insert a widget after every 2 lessons
        const feedItems = [];
        let widgetIdx = 0;
        for (let i = 0; i < pageLessons.length; i++) {
            feedItems.push(pageLessons[i]);
            if ((i + 1) % 2 === 0 && widgetIdx < widgets.length) {
                feedItems.push(widgets[widgetIdx++]);
            }
        }
        // Append remaining widgets at the end
        while (widgetIdx < widgets.length) {
            feedItems.push(widgets[widgetIdx++]);
        }
        // On the first page, surface spaced-repetition reviews and resurfaced skipped
        // lessons at the top of the feed.
        if (queueOffset === 0) {
            const reviewItems = await getDueReviewItems(userId, viewerId).catch(err => {
                console.error('[lessons_queue] review items error:', err.message);
                return [];
            });
            if (reviewItems.length) feedItems.unshift(...reviewItems);
        }
        // Backward-compatible: also return posts array (lessons only)
        const postsOnly = feedItems.filter(item => item.feed_item_type === 'lesson');
        if (postsOnly.length) {
            await attachLessonNavigation(postsOnly);
        }
        res.json({ success: true, feed_items: feedItems, posts: postsOnly, has_more: hasMoreQueue, generated_at: Date.now() });
    } catch (error) {
        console.error('/knowledge/lessons_queue error:', error);
        res.status(500).json({ success: false, error: error.message });
    }
});

// ============================================================
// POST /knowledge/deep_feed/create — Combine existing subject knowledge graphs into one
// Nodes are copied from each subject's existing graph; topic_id = subject feed_id for labelling
// ============================================================
router.post('/knowledge/deep_feed/create', authenticateCheck, async (req, res) => {
    try {
        const { deepFeedId } = req.body;
        const userId = req.session.user_id;
        if (!userId) return res.status(401).json({ success: false, error: 'Not authenticated' });
        if (!deepFeedId) return res.status(400).json({ success: false, error: 'deepFeedId required' });

        const contents = await DeepFeedContent.findAll({
            where: { deep_feed_id: deepFeedId },
            attributes: ['feed_id'],
            raw: true
        });
        const subjectFeedIds = contents.map(c => c.feed_id).filter(Boolean);
        if (!subjectFeedIds.length) return res.status(400).json({ success: false, error: 'No subjects in this feed' });

        const subjects = await Feeds.findAll({
            where: { feed_id: { [Op.in]: subjectFeedIds }, is_group: true },
            attributes: ['feed_id', 'feed_name'],
            raw: true
        });
        if (!subjects.length) return res.status(400).json({ success: false, error: 'No valid subjects found' });

        const subjectGraphs = await KnowledgeGraphs.findAll({
            where: { feed_id: { [Op.in]: subjectFeedIds } },
            include: [{ model: KnowledgeNodes, as: 'nodes' }]
        });
        const graphsWithNodes = subjectGraphs.filter(g => g.nodes && g.nodes.length > 0);
        if (!graphsWithNodes.length) {
            return res.status(400).json({ success: false, error: 'No knowledge graphs exist yet for the subjects in this feed' });
        }

        const existingCombined = await KnowledgeGraphs.findOne({
            where: { deep_feed_id: deepFeedId },
            include: [{ model: KnowledgeNodes, as: 'nodes' }]
        });

        // ── Incremental update: add only new subjects to an existing combined graph ──
        if (existingCombined) {
            const existingTopicIds = new Set((existingCombined.nodes || []).map(n => n.topic_id).filter(Boolean));
            const newSubjectGraphs = graphsWithNodes.filter(sg => !existingTopicIds.has(sg.feed_id));

            if (!newSubjectGraphs.length) {
                // Nothing new to add — return the existing graph as-is
                return res.status(200).json({ success: true, graph_id: existingCombined.graph_id, node_count: existingCombined.node_count });
            }

            // Determine xOffset: place new clusters to the right of all existing nodes
            const existingMaxX = existingCombined.nodes.length
                ? Math.max(...existingCombined.nodes.map(n => (n.position_x || 0))) + 400
                : 0;
            let xOffset = existingMaxX;

            const newNodeRecords = [];
            // subjectNodeMap for AI analysis — include existing nodes too
            const subjectNodeMap = {};
            for (const n of existingCombined.nodes) {
                if (!n.topic_id) continue;
                if (!subjectNodeMap[n.topic_id]) subjectNodeMap[n.topic_id] = { feedName: n.topic_id, nodes: [] };
                subjectNodeMap[n.topic_id].nodes.push({ nodeId: n.node_id, title: n.title, description: n.description || '' });
            }
            // Fill in feed names for existing subjects
            for (const s of subjects) {
                if (subjectNodeMap[s.feed_id]) subjectNodeMap[s.feed_id].feedName = s.feed_name;
            }

            for (const sg of newSubjectGraphs) {
                const nodes = sg.nodes;
                const idMap = {};
                for (const node of nodes) idMap[node.node_id] = v4();
                const xs = nodes.map(n => n.position_x || 0);
                const minX = Math.min(...xs);
                const maxX = Math.max(...xs);
                const subjectFeed = subjects.find(s => s.feed_id === sg.feed_id);
                subjectNodeMap[sg.feed_id] = { feedName: subjectFeed?.feed_name || sg.feed_id, nodes: [] };
                for (const node of nodes) {
                    const newId = idMap[node.node_id];
                    newNodeRecords.push({
                        node_id: newId,
                        graph_id: existingCombined.graph_id,
                        title: node.title,
                        description: node.description,
                        topic_id: sg.feed_id,
                        post_id: node.post_id || null,
                        lesson_id: node.lesson_id || null,
                        position_x: (node.position_x || 0) - minX + xOffset,
                        position_y: node.position_y || 0,
                        depth: node.depth || 0,
                        prerequisites: (node.prerequisites || []).map(pid => idMap[pid]).filter(Boolean),
                        is_generating: false
                    });
                    subjectNodeMap[sg.feed_id].nodes.push({ nodeId: newId, title: node.title, description: node.description || '' });
                }
                xOffset += (maxX - minX) + 400;
            }

            // AI bridge analysis: connect terminal nodes of existing subjects to entry nodes of new subjects
            const totalNodeCount = (existingCombined.nodes?.length || 0) + newNodeRecords.length;
            if (totalNodeCount <= 150) {
                try {
                    const allNodeRecords = [...(existingCombined.nodes || []).map(n => ({
                        node_id: n.node_id, topic_id: n.topic_id, prerequisites: n.prerequisites || []
                    })), ...newNodeRecords];
                    const nodeById = {};
                    for (const nr of allNodeRecords) nodeById[nr.node_id] = nr;
                    const newTopicIds = new Set(newNodeRecords.map(n => n.topic_id));

                    // Identify terminal nodes of existing subjects (not a prerequisite of any other node in same subject)
                    const existingByTopic = {};
                    for (const n of existingCombined.nodes || []) {
                        if (!n.topic_id) continue;
                        (existingByTopic[n.topic_id] = existingByTopic[n.topic_id] || []).push(n);
                    }
                    const existingTerminals = [];
                    for (const topicNodes of Object.values(existingByTopic)) {
                        const usedAsPrereq = new Set(topicNodes.flatMap(n => n.prerequisites || []));
                        topicNodes.filter(n => !usedAsPrereq.has(n.node_id)).slice(0, 4).forEach(n =>
                            existingTerminals.push({ nodeId: n.node_id, title: n.title, subject: subjectNodeMap[n.topic_id]?.feedName || n.topic_id })
                        );
                    }

                    // Identify entry nodes of new subjects (no intra-subject prerequisites)
                    const newEntries = [];
                    for (const sg of newSubjectGraphs) {
                        const idMap = {};
                        for (const nr of newNodeRecords.filter(n => n.topic_id === sg.feed_id)) idMap[nr.node_id] = nr;
                        const newNodeIds = new Set(Object.keys(idMap));
                        Object.values(idMap).filter(n => !n.prerequisites.some(p => newNodeIds.has(p))).slice(0, 4).forEach(n =>
                            newEntries.push({ nodeId: n.node_id, title: n.title, subject: subjectNodeMap[sg.feed_id]?.feedName || sg.feed_id })
                        );
                    }

                    const newSubjectNames = newSubjectGraphs.map(sg => subjects.find(s => s.feed_id === sg.feed_id)?.feed_name || sg.feed_id).join(', ');
                    const bridgeContext = `Existing subject terminal nodes (end of existing knowledge):\n${existingTerminals.map(n => `  [${n.nodeId}] "${n.title}" (from "${n.subject}")`).join('\n')}\n\nNew subject entry nodes (start of new knowledge):\n${newEntries.map(n => `  [${n.nodeId}] "${n.title}" (from "${n.subject}")`).join('\n')}`;

                    const systemPrompt = `You are an expert curriculum designer. New subject(s) have been added to an existing combined knowledge graph: ${newSubjectNames}.
Your task is to identify bridge connections from terminal nodes of existing subjects to entry nodes of the new subject(s), creating a logical learning progression.

Return JSON with this exact structure:
{
  "connections": [
    { "prerequisite_node_id": "<id>", "dependent_node_id": "<id>", "reason": "brief reason" }
  ]
}

Rules:
- connections must link nodes from DIFFERENT subjects
- prefer terminal nodes of existing subjects as prerequisites, entry nodes of new subjects as dependents
- only add connections where the bridge is genuinely meaningful — a specific concept in one subject directly enables understanding a specific concept in the next
- do not add connections just because subjects are related; only connect where the link is concrete and clear
- if no meaningful bridge exists, return { "connections": [] }
- the prerequisite_node_id must represent knowledge that leads into the dependent_node_id`;

                    const { parsed } = await callGrok({
                        client: grok,
                        systemPrompt,
                        userPrompt: `Create bridge connections between existing and new subjects:\n\n${bridgeContext}`,
                        maxTokensOverride: 4096
                    });

                    const connections = parsed?.connections || [];
                    const validNodeIds = new Set(allNodeRecords.map(n => n.node_id));
                    for (const conn of connections) {
                        const { prerequisite_node_id, dependent_node_id } = conn;
                        if (!prerequisite_node_id || !dependent_node_id) continue;
                        if (!validNodeIds.has(prerequisite_node_id) || !validNodeIds.has(dependent_node_id)) continue;
                        const prereqNode = nodeById[prerequisite_node_id];
                        const depNode = nodeById[dependent_node_id];
                        if (!prereqNode || !depNode) continue;
                        if (prereqNode.topic_id === depNode.topic_id) continue;
                        // At least one end must be a new node
                        if (!newTopicIds.has(prereqNode.topic_id) && !newTopicIds.has(depNode.topic_id)) continue;
                        if (newTopicIds.has(depNode.topic_id)) {
                            // New node is the dependent — update its newNodeRecord
                            const nr = newNodeRecords.find(n => n.node_id === dependent_node_id);
                            if (nr && !nr.prerequisites.includes(prerequisite_node_id)) nr.prerequisites.push(prerequisite_node_id);
                        } else {
                            // Existing node gains a new prerequisite — update it in DB after bulk create
                            if (!depNode.prerequisites.includes(prerequisite_node_id)) depNode.prerequisites.push(prerequisite_node_id);
                        }
                    }

                    // Persist any updated prerequisites on existing nodes
                    const existingNodesToUpdate = allNodeRecords.filter(n => !newTopicIds.has(n.topic_id) && existingTopicIds.has(n.topic_id));
                    for (const n of existingNodesToUpdate) {
                        const orig = existingCombined.nodes.find(en => en.node_id === n.node_id);
                        const origPrereqs = orig?.prerequisites || [];
                        if (n.prerequisites.length !== origPrereqs.length || n.prerequisites.some(p => !origPrereqs.includes(p))) {
                            await KnowledgeNodes.update({ prerequisites: n.prerequisites }, { where: { node_id: n.node_id } });
                        }
                    }
                } catch (err) {
                    console.error('[deep_feed/create] incremental cross-subject AI analysis failed (non-fatal):', err.message);
                }
            }

            await KnowledgeNodes.bulkCreate(newNodeRecords);
            const newTotal = (existingCombined.node_count || 0) + newNodeRecords.length;
            await KnowledgeGraphs.update({ node_count: newTotal }, { where: { graph_id: existingCombined.graph_id } });

            return res.status(200).json({ success: true, graph_id: existingCombined.graph_id, node_count: newTotal });
        }

        // ── Full creation: no combined graph exists yet ──
        const graphId = v4();

        // Build per-subject node maps with new IDs, and identify terminal/entry nodes
        const subjectNodeMap = {};
        const subjectIdMaps = {};
        for (const sg of graphsWithNodes) {
            const nodes = sg.nodes;
            const idMap = {};
            for (const node of nodes) idMap[node.node_id] = v4();
            subjectIdMaps[sg.feed_id] = idMap;
            const subjectFeed = subjects.find(s => s.feed_id === sg.feed_id);
            const nodeIds = new Set(nodes.map(n => n.node_id));
            // Terminal: not a prerequisite of any other node within this subject
            const usedAsPrereq = new Set(nodes.flatMap(n => (n.prerequisites || []).filter(p => nodeIds.has(p))));
            // Entry: no prerequisites within this subject
            const entryNodes = nodes.filter(n => !(n.prerequisites || []).some(p => nodeIds.has(p)));
            const terminalNodes = nodes.filter(n => !usedAsPrereq.has(n.node_id));
            subjectNodeMap[sg.feed_id] = {
                feedId: sg.feed_id,
                feedName: subjectFeed?.feed_name || sg.feed_id,
                nodes: nodes.map(n => ({ nodeId: idMap[n.node_id], title: n.title, description: n.description || '' })),
                entryNodes: entryNodes.slice(0, 6).map(n => ({ nodeId: idMap[n.node_id], title: n.title })),
                terminalNodes: terminalNodes.slice(0, 6).map(n => ({ nodeId: idMap[n.node_id], title: n.title }))
            };
        }

        // Ask AI to order subjects and create bridge connections between consecutive subjects
        let orderedFeedIds = graphsWithNodes.map(sg => sg.feed_id);
        const nodeById = {};

        if (graphsWithNodes.length > 1) {
            try {
                const subjectDescriptions = Object.values(subjectNodeMap).map(({ feedId, feedName, entryNodes, terminalNodes, nodes }) =>
                    `Subject "${feedName}" (feed_id: ${feedId}, ${nodes.length} nodes)\n` +
                    `  Entry nodes (start of subject): ${entryNodes.map(n => `[${n.nodeId}] ${n.title}`).join(', ')}\n` +
                    `  Terminal nodes (end of subject): ${terminalNodes.map(n => `[${n.nodeId}] ${n.title}`).join(', ')}`
                ).join('\n\n');

                const systemPrompt = `You are an expert curriculum designer. You will be given multiple subjects for a combined knowledge graph.

Your tasks:
1. Determine the logical learning progression order for these subjects (foundational/earliest first, advanced/latest last). For chronological topics (e.g. WW1, WW2) use time order. For academic topics (e.g. Algebra, Calculus) use prerequisite order.
2. Identify bridge connections between consecutive subjects — specifically from TERMINAL nodes of an earlier subject to ENTRY nodes of the next subject, but ONLY where a genuine logical or narrative connection exists. Do not force connections.

Return JSON with this exact structure:
{
  "subject_order": ["<feed_id1>", "<feed_id2>", ...],
  "connections": [
    { "prerequisite_node_id": "<node_id>", "dependent_node_id": "<node_id>", "reason": "brief reason" }
  ]
}

Rules:
- subject_order must include ALL provided feed_ids exactly once
- connections must only link nodes from DIFFERENT subjects
- prefer terminal nodes of earlier subjects as prerequisites; prefer entry nodes of later subjects as dependents
- only add a connection if there is a clear, genuine logical link — do not invent connections to fill a quota
- if subjects are truly parallel (not sequential), still order them most-general to most-specific, and return no connections if none are warranted`;

                const { parsed } = await callGrok({
                    client: grok,
                    systemPrompt,
                    userPrompt: `Order these subjects and identify bridge connections:\n\n${subjectDescriptions}`,
                    maxTokensOverride: 4096
                });

                if (parsed?.subject_order?.length === graphsWithNodes.length) {
                    const allFeedIds = new Set(graphsWithNodes.map(sg => sg.feed_id));
                    if (parsed.subject_order.every(id => allFeedIds.has(id))) {
                        orderedFeedIds = parsed.subject_order;
                    }
                }

                // Build nodeById after ID remapping so connections can be applied below
                for (const sg of graphsWithNodes) {
                    const idMap = subjectIdMaps[sg.feed_id];
                    for (const node of sg.nodes) {
                        const newId = idMap[node.node_id];
                        nodeById[newId] = {
                            node_id: newId,
                            topic_id: sg.feed_id,
                            prerequisites: (node.prerequisites || []).map(pid => idMap[pid]).filter(Boolean)
                        };
                    }
                }

                const validNodeIds = new Set(Object.keys(nodeById));
                for (const conn of (parsed?.connections || [])) {
                    const { prerequisite_node_id, dependent_node_id } = conn;
                    if (!prerequisite_node_id || !dependent_node_id) continue;
                    if (!validNodeIds.has(prerequisite_node_id) || !validNodeIds.has(dependent_node_id)) continue;
                    const prereqNode = nodeById[prerequisite_node_id];
                    const depNode = nodeById[dependent_node_id];
                    if (!prereqNode || !depNode) continue;
                    if (prereqNode.topic_id === depNode.topic_id) continue;
                    if (!depNode.prerequisites.includes(prerequisite_node_id)) depNode.prerequisites.push(prerequisite_node_id);
                }
            } catch (err) {
                console.error('[deep_feed/create] subject ordering AI call failed (non-fatal):', err.message);
            }
        }

        // Build final nodeRecords in logical subject order
        const nodeRecords = [];
        let xOffset = 0;
        for (const feedId of orderedFeedIds) {
            const sg = graphsWithNodes.find(g => g.feed_id === feedId);
            if (!sg) continue;
            const nodes = sg.nodes;
            const idMap = subjectIdMaps[sg.feed_id];
            const xs = nodes.map(n => n.position_x || 0);
            const minX = Math.min(...xs);
            const maxX = Math.max(...xs);
            for (const node of nodes) {
                const newId = idMap[node.node_id];
                const resolved = nodeById[newId];
                nodeRecords.push({
                    node_id: newId,
                    graph_id: graphId,
                    title: node.title,
                    description: node.description,
                    topic_id: sg.feed_id,
                    post_id: node.post_id || null,
                    lesson_id: node.lesson_id || null,
                    position_x: (node.position_x || 0) - minX + xOffset,
                    position_y: node.position_y || 0,
                    depth: node.depth || 0,
                    prerequisites: resolved?.prerequisites || (node.prerequisites || []).map(pid => idMap[pid]).filter(Boolean),
                    is_generating: false
                });
            }
            xOffset += (maxX - minX) + 400;
        }

        const subjectNames = orderedFeedIds.map(id => subjects.find(s => s.feed_id === id)?.feed_name).filter(Boolean);
        await KnowledgeGraphs.create({
            graph_id: graphId,
            title: subjectNames.join(' + '),
            description: null,
            subject: subjectNames.join(', '),
            creator_id: userId,
            deep_feed_id: deepFeedId,
            feed_id: null,
            node_count: nodeRecords.length,
            is_public: false
        });
        await KnowledgeNodes.bulkCreate(nodeRecords);

        res.status(201).json({ success: true, graph_id: graphId, title: subjectNames.join(' + '), node_count: nodeRecords.length });
    } catch (error) {
        console.error('/knowledge/deep_feed/create error:', error);
        if (!res.headersSent) res.status(500).json({ success: false, error: error.message });
    }
});

// ============================================================
// GET /knowledge/deep_feed/:deepFeedId — Fetch stored combined graph with user progress
// Delegates to the shared buildGraphWithProgress helper used by GET /knowledge/:graphId
// ============================================================
router.get('/knowledge/deep_feed/:deepFeedId', authenticateCheck, async (req, res) => {
    try {
        const { deepFeedId } = req.params;
        const userId = req.session?.user_id;
        const graph = await KnowledgeGraphs.findOne({
            where: { deep_feed_id: deepFeedId },
            include: [{ model: KnowledgeNodes, as: 'nodes' }, { model: Users, as: 'creator', attributes: ['username'] }]
        });
        if (!graph) return res.json({ success: true, graph: null });
        const graphData = await buildGraphWithProgress(graph, userId);
        res.json({ success: true, graph: graphData, progress: graphData.progress });
    } catch (error) {
        console.error('/knowledge/deep_feed/:deepFeedId error:', error);
        res.status(500).json({ success: false, error: error.message });
    }
});

// ============================================================
// PUT /knowledge/deep_feed/:deepFeedId/nodes/:nodeId/connections
// — Update prerequisites for a node in a combined graph (owner only)
// ============================================================
router.put('/knowledge/deep_feed/:deepFeedId/nodes/:nodeId/connections', authenticateCheck, async (req, res) => {
    try {
        const { deepFeedId, nodeId } = req.params;
        const { prerequisites } = req.body;
        const viewerId = req.session?.viewer_id;
        const deepFeed = await DeepFeeds.findByPk(deepFeedId, { attributes: ['owner_id'], raw: true });
        if (!deepFeed) return res.status(404).json({ success: false, error: 'Combined feed not found' });
        if (deepFeed.owner_id !== viewerId) return res.status(403).json({ success: false, error: 'Not authorised' });
        const graph = await KnowledgeGraphs.findOne({ where: { deep_feed_id: deepFeedId }, attributes: ['graph_id'] });
        if (!graph) return res.status(404).json({ success: false, error: 'Graph not found' });
        const node = await KnowledgeNodes.findOne({ where: { node_id: nodeId, graph_id: graph.graph_id } });
        if (!node) return res.status(404).json({ success: false, error: 'Node not found' });
        node.prerequisites = Array.isArray(prerequisites) ? prerequisites : [];
        await node.save();
        res.json({ success: true });
    } catch (error) {
        console.error('/knowledge/deep_feed/:deepFeedId/nodes/:nodeId/connections PUT error:', error);
        res.status(500).json({ success: false, error: error.message });
    }
});

// ============================================================
// POST /knowledge/dismiss_lessons — Batch dismiss lessons (scrolled past without interaction)
// ============================================================
router.post('/knowledge/dismiss_lessons', authenticateCheck, async (req, res) => {
    try {
        const { postIds } = req.body;
        const userId = req.session.user_id;
        if (!userId || !Array.isArray(postIds) || !postIds.length) return res.json({ success: true });
        const nodes = await KnowledgeNodes.findAll({
            where: { post_id: { [Op.in]: postIds } },
            attributes: ['node_id', 'post_id', 'graph_id']
        });
        const nodeByPost = {};
        for (const n of nodes) nodeByPost[n.post_id] = n;
        if (nodes.length) {
            const nodeIds = nodes.map(n => n.node_id);
            await UserNodeProgress.update(
                { status: 'completed', completed_at: new Date() },
                { where: { user_id: userId, node_id: { [Op.in]: nodeIds } } }
            );
        }
        // Record in lesson history
        const historyRecords = postIds.map(postId => {
            const node = nodeByPost[postId];
            return {
                history_id: v4(),
                user_id: userId,
                post_id: postId,
                node_id: node?.node_id || null,
                graph_id: node?.graph_id || null,
                action: 'dismissed'
            };
        });
        await UserLessonHistory.bulkCreate(historyRecords);
        res.json({ success: true });
    } catch (error) {
        console.error('/knowledge/dismiss_lessons error:', error);
        res.status(500).json({ success: false, error: error.message });
    }
});

// ============================================================
// POST /knowledge/generate_more — Find empty graph nodes and return them for lesson generation
// ============================================================
router.post('/knowledge/generate_more', authenticateCheck, async (req, res) => {
    try {
        const userId = req.session.user_id;
        const viewerId = req.session.viewer_id;
        if (!userId) return res.status(401).json({ success: false, error: 'Not authenticated' });
        // Get followed subjects
        const followedRows = await Followers.findAll({ where: { follower_id: viewerId }, attributes: ['feed_id'], raw: true });
        const followedFeedIds = followedRows.map(r => r.feed_id);
        const subjects = await Feeds.findAll({
            where: { feed_id: { [Op.in]: followedFeedIds }, is_group: true },
            attributes: ['feed_id', 'feed_name'],
            raw: true
        });
        if (!subjects.length) return res.json({ success: true, nodes: [] });
        // Find graphs for followed subjects
        const graphs = await KnowledgeGraphs.findAll({
            where: { feed_id: { [Op.in]: subjects.map(s => s.feed_id) } },
            include: [{ model: KnowledgeNodes, as: 'nodes', where: { post_id: null, is_generating: false }, required: false }]
        });
        // Get already-generating nodes to exclude
        const generatingNodes = await KnowledgeNodes.findAll({
            where: { is_generating: true },
            attributes: ['node_id'],
            raw: true
        });
        const generatingIds = new Set(generatingNodes.map(n => n.node_id));
        // Pick up to 5 nodes across all graphs (shallowest first per graph)
        const TARGET = 5;
        const result = [];
        const subjectMap = {};
        for (const s of subjects) subjectMap[s.feed_id] = s;
        for (const graph of graphs) {
            if (result.length >= TARGET) break;
            const emptyNodes = (graph.nodes || []).filter(n => !generatingIds.has(n.node_id));
            if (!emptyNodes.length) continue;
            emptyNodes.sort((a, b) => (a.depth || 0) - (b.depth || 0));
            for (const node of emptyNodes.slice(0, TARGET - result.length)) {
                result.push({
                    node_id: node.node_id,
                    graph_id: graph.graph_id,
                    title: node.title,
                    feed_id: graph.feed_id,
                    feed_name: subjectMap[graph.feed_id]?.feed_name || null
                });
            }
        }
        res.json({ success: true, nodes: result });
    } catch (error) {
        console.error('/knowledge/generate_more error:', error);
        res.status(500).json({ success: false, error: error.message });
    }
});

// ============================================================
// POST /widget/submit — Submit widget result and update mastery
// ============================================================
router.post('/widget/submit', authenticateCheck, async (req, res) => {
    try {
        const { widget_id, score, total, questionResults } = req.body;
        const userId = req.session.user_id;
        if (!userId) return res.status(401).json({ success: false, error: 'Not authenticated' });
        if (!widget_id) return res.status(400).json({ success: false, error: 'widget_id is required' });
        const widget = await FeedWidgets.findOne({ where: { widget_id, user_id: userId } });
        if (!widget) return res.status(404).json({ success: false, error: 'Widget not found' });
        // Update widget status — mastered if correct, pending (review) if wrong. A wrong answer is
        // spaced ~24h ahead via next_review_at so it doesn't resurface in the same session.
        // Written answers are LLM-graded 0-1; treat >=0.7 as mastered rather than requiring a perfect score.
        const widgetScore = (score || 0) / (total || 1);
        const passThreshold = widget.widget_type === 'standalone_written' ? 0.7 : 1.0;
        const correct = widgetScore >= passThreshold;
        await widget.update({
            status: correct ? 'mastered' : 'pending',
            score: widgetScore,
            next_review_at: correct ? null : new Date(Date.now() + 24 * 60 * 60 * 1000),
            completed_at: new Date()
        });
        // Record result
        await WidgetResults.create({
            result_id: v4(),
            widget_id,
            user_id: userId,
            concept_id: widget.concept_id,
            score: score || 0,
            details: questionResults || null
        });
        // Update concept mastery using the same logic as lessons
        if (widget.concept_id && total > 0) {
            const rawMastery = (score || 0) / total;
            const existing = await UserConceptMastery.findOne({
                where: { user_id: userId, concept_id: widget.concept_id },
                raw: false
            });
            if (existing) {
                const newMastery = (existing.mastery * 0.3) + (rawMastery * 0.7);
                await existing.update({
                    mastery: Math.min(1, Math.max(0, newMastery)),
                    attempts: existing.attempts + 1,
                    last_tested_at: new Date()
                });
            } else {
                await UserConceptMastery.create({
                    mastery_id: v4(),
                    user_id: userId,
                    concept_id: widget.concept_id,
                    mastery: rawMastery,
                    attempts: 1,
                    last_tested_at: new Date()
                });
            }
        }
        // Also handle per-question concept results (same as updateConceptMastery)
        if (Array.isArray(questionResults) && questionResults.length > 0) {
            const conceptScores = {};
            for (const qr of questionResults) {
                if (!Array.isArray(qr.concepts)) continue;
                for (const name of qr.concepts) {
                    const slug = name.toLowerCase().trim().replace(/\s+/g, ' ');
                    if (!conceptScores[slug]) conceptScores[slug] = { correct: 0, total: 0 };
                    conceptScores[slug].total += 1;
                    if (qr.correct) conceptScores[slug].correct += 1;
                }
            }
            const slugs = Object.keys(conceptScores);
            if (slugs.length) {
                const conceptRows = await Concepts.findAll({
                    where: { slug: { [Op.in]: slugs } },
                    attributes: ['concept_id', 'slug'],
                    raw: true
                });
                const slugToId = {};
                for (const c of conceptRows) slugToId[c.slug] = c.concept_id;
                for (const [slug, scores] of Object.entries(conceptScores)) {
                    const conceptId = slugToId[slug];
                    if (!conceptId) continue;
                    const rawM = scores.correct / scores.total;
                    const existing = await UserConceptMastery.findOne({
                        where: { user_id: userId, concept_id: conceptId },
                        raw: false
                    });
                    if (existing) {
                        const newMastery = (existing.mastery * 0.3) + (rawM * 0.7);
                        await existing.update({
                            mastery: Math.min(1, Math.max(0, newMastery)),
                            attempts: existing.attempts + 1,
                            last_tested_at: new Date()
                        });
                    } else {
                        await UserConceptMastery.create({
                            mastery_id: v4(),
                            user_id: userId,
                            concept_id: conceptId,
                            mastery: rawM,
                            attempts: 1,
                            last_tested_at: new Date()
                        });
                    }
                }
            }
        }
        res.json({ success: true });
    } catch (error) {
        console.error('/widget/submit error:', error);
        res.status(500).json({ success: false, error: error.message });
    }
});

// ============================================================
// POST /widget/dismiss — Batch dismiss widgets
// ============================================================
router.post('/widget/dismiss', authenticateCheck, async (req, res) => {
    try {
        const { widgetIds } = req.body;
        const userId = req.session.user_id;
        if (!userId || !Array.isArray(widgetIds) || !widgetIds.length) return res.json({ success: true });
        await FeedWidgets.update(
            { status: 'dismissed' },
            { where: { widget_id: { [Op.in]: widgetIds }, user_id: userId } }
        );
        res.json({ success: true });
    } catch (error) {
        console.error('/widget/dismiss error:', error);
        res.status(500).json({ success: false, error: error.message });
    }
});

// ============================================================
// GET /knowledge/:graphId — Full graph + user progress
// ============================================================
// ============================================================
// POST /knowledge/:graphId/generate_all — Kick off background generation for all ungenerated nodes
// ============================================================
router.post('/knowledge/:graphId/generate_all', authenticateCheck, async (req, res) => {
    try {
        const { graphId } = req.params;
        const userId = req.session.user_id;
        const graph = await KnowledgeGraphs.findByPk(graphId, { attributes: ['graph_id', 'feed_id'] });
        if (!graph) return res.status(404).json({ success: false, error: 'Graph not found' });
        const feed = await Feeds.findByPk(graph.feed_id, { attributes: ['feed_owner'] });
        const siteRole = await getSiteRole(userId);
        if (feed?.feed_owner !== userId && !isSiteMod(siteRole)) {
            return res.status(403).json({ success: false, error: 'Not authorized' });
        }
        const ungenerated = await KnowledgeNodes.count({ where: { graph_id: graphId, post_id: null, is_generating: false } });
        if (ungenerated === 0) return res.json({ success: true, queued: 0 });
        generateGraphLessons(graphId, graph.feed_id, grok, [], '');
        res.json({ success: true, queued: ungenerated });
    } catch (error) {
        console.error('/knowledge/:graphId/generate_all error:', error);
        res.status(500).json({ success: false, error: error.message });
    }
});

router.get('/knowledge/:graphId', authenticateCheck, async (req, res) => {
    try {
        const { graphId } = req.params;
        const userId = req.session.user_id;
        const graph = await KnowledgeGraphs.findByPk(graphId, {
            include: [
                { model: KnowledgeNodes, as: 'nodes' },
                { model: Users, as: 'creator', attributes: ['username'] }
            ]
        });
        if (!graph) return res.status(404).json({ success: false, error: 'Graph not found' });
        const graphData = await buildGraphWithProgress(graph, userId);
        res.json({ success: true, graph: graphData, progress: graphData.progress });
    } catch (error) {
        console.error('/knowledge/:graphId error:', error);
        res.status(500).json({ success: false, error: error.message });
    }
});

// ============================================================
// POST /knowledge/:nodeId/complete — Mark node completed + unlock dependents
// ============================================================
router.post('/knowledge/:nodeId/complete', authenticateCheck, async (req, res) => {
    try {
        const { nodeId } = req.params;
        const userId = req.session.user_id;
        if (!userId) return res.status(401).json({ success: false, error: 'Not authenticated' });
        const node = await KnowledgeNodes.findByPk(nodeId);
        if (!node) return res.status(404).json({ success: false, error: 'Node not found' });
        // Mark as completed
        await UserNodeProgress.update(
            { status: 'completed', completed_at: new Date(), score: req.body.score || null },
            { where: { user_id: userId, node_id: nodeId } }
        );
        // Find dependent nodes (those that list this node in prerequisites)
        const allNodes = await KnowledgeNodes.findAll({ where: { graph_id: node.graph_id } });
        const dependents = allNodes.filter(n =>
            Array.isArray(n.prerequisites) && n.prerequisites.includes(nodeId)
        );
        // Get all user progress for this graph
        const allProgress = await UserNodeProgress.findAll({
            where: { user_id: userId, graph_id: node.graph_id }
        });
        const progressByNode = {};
        for (const p of allProgress) {
            progressByNode[p.node_id] = p.status;
        }
        progressByNode[nodeId] = 'completed'; // Include current update
        // Unlock dependents where all prerequisites are completed
        const unlockedNodeIds = [];
        for (const dep of dependents) {
            const allPrereqsMet = (dep.prerequisites || []).every(
                prereqId => progressByNode[prereqId] === 'completed'
            );
            if (allPrereqsMet) {
                await UserNodeProgress.update(
                    { status: 'available' },
                    { where: { user_id: userId, node_id: dep.node_id, status: 'locked' } }
                );
                unlockedNodeIds.push(dep.node_id);
            }
        }
        res.json({
            success: true,
            completed_node_id: nodeId,
            unlocked_node_ids: unlockedNodeIds
        });
    } catch (error) {
        console.error('/knowledge/complete error:', error);
        res.status(500).json({ success: false, error: error.message });
    }
});

// ============================================================
// GET /knowledge/node/:nodeId/preview — Lesson preview for a node
// ============================================================
router.get('/knowledge/node/:nodeId/preview', async (req, res) => {
    try {
        const { nodeId } = req.params;
        const node = await KnowledgeNodes.findByPk(nodeId);
        if (!node?.post_id) return res.json({ success: true, lesson: null });
        const post = await Posts.findByPk(node.post_id, { attributes: ['title', 'lesson_content'] });
        if (!post) return res.json({ success: true, lesson: null });
        const sections = post.lesson_content?.sections || [];
        const firstContent = sections.find(s => s.type === 'content');
        const preview = firstContent?.body
            ? firstContent.body.split('\n\n')[0].slice(0, 300)
            : null;
        res.json({ success: true, lesson: { title: post.title, preview } });
    } catch (error) {
        console.error('/knowledge/node/preview error:', error);
        res.status(500).json({ success: false, error: 'Failed to load preview' });
    }
});

// ============================================================
// GET /knowledge/topic/:channelId — Get graph for a topic (returns subject graph with highlight info)
// ============================================================
router.get('/knowledge/topic/:channelId', async (req, res) => {
    try {
        const { channelId } = req.params;
        // Look up the channel's feed_id, then find the subject-level graph
        const channel = await FeedChannels.findByPk(channelId, { attributes: ['feed_id'] });
        if (!channel) return res.json({ success: true, graph: null });
        const graph = await KnowledgeGraphs.findOne({ where: { feed_id: channel.feed_id } });
        if (!graph) return res.json({ success: true, graph: null });
        res.json({
            success: true,
            graph: {
                graph_id: graph.graph_id,
                title: graph.title,
                description: graph.description,
                node_count: graph.node_count
            },
            highlightTopicId: channelId
        });
    } catch (error) {
        console.error('/knowledge/topic/:channelId error:', error);
        res.status(500).json({ success: false, error: error.message });
    }
});

// ============================================================
// GET /knowledge/next_lessons/:postId — Poll updated next-lesson states
// ============================================================
router.get('/knowledge/next_lessons/:postId', async (req, res) => {
    try {
        const { postId } = req.params;
        const currentNode = await KnowledgeNodes.findOne({ where: { post_id: postId } });
        if (!currentNode) return res.json({ success: true, next_lessons: [] });
        const allNodes = await KnowledgeNodes.findAll({
            where: { graph_id: currentNode.graph_id, node_id: { [Op.ne]: currentNode.node_id } },
            attributes: ['node_id', 'graph_id', 'title', 'description', 'topic_id', 'post_id', 'depth', 'prerequisites', 'is_generating']
        });
        const successors = allNodes.filter(n => Array.isArray(n.prerequisites) && n.prerequisites.includes(currentNode.node_id));
        if (!successors.length) return res.json({ success: true, next_lessons: [] });
        const graph = await KnowledgeGraphs.findByPk(currentNode.graph_id, { attributes: ['feed_id'] });
        let feedInfo = null;
        if (graph?.feed_id) {
            const feed = await Feeds.findByPk(graph.feed_id, { attributes: ['feed_id', 'feed_name', 'feed_photo', 'is_group'] });
            if (feed) feedInfo = { feed_id: graph.feed_id, feed_name: feed.feed_name, feed_photo: feed.feed_photo || null, is_group: feed.is_group, urlLetter: feed.is_group ? 'g' : 'u' };
        }
        // Build URLs using each successor node's topic_id
        const topicIds = [...new Set(successors.map(n => n.topic_id).filter(Boolean))];
        const topicChannels = topicIds.length > 0
            ? await FeedChannels.findAll({ where: { channel_id: topicIds }, attributes: ['channel_id', 'channel_name'] })
            : [];
        const topicNameMap = {};
        for (const tc of topicChannels) topicNameMap[tc.channel_id] = tc.channel_name;
        const next_lessons = successors.sort((a, b) => a.depth - b.depth).slice(0, 3).map(n => {
            const channelName = n.topic_id ? topicNameMap[n.topic_id] : null;
            const channelUrl = feedInfo && channelName ? `/${feedInfo.urlLetter}/${feedInfo.feed_name}/${channelName}` : null;
            return {
                node_id: n.node_id,
                graph_id: n.graph_id,
                title: n.title,
                description: n.description,
                post_id: n.post_id,
                is_generating: n.is_generating,
                channel_url: channelUrl,
                url: n.post_id && channelUrl ? `${channelUrl}/${n.post_id}` : null,
                feed_id: feedInfo?.feed_id || null,
                feed_name: feedInfo?.feed_name || null,
                feed_photo: feedInfo?.feed_photo || null,
                channel_id: n.topic_id || null,
                channel_name: channelName || null
            };
        });
        res.json({ success: true, next_lessons });
    } catch (err) {
        console.error('/knowledge/next_lessons error:', err);
        res.status(500).json({ success: false, error: err.message });
    }
});

// ============================================================
// GET /knowledge/lesson_post/:postId — Full post data for feed insertion
// ============================================================
router.get('/knowledge/lesson_post/:postId', authenticateCheck, async (req, res) => {
    try {
        const viewerId = req.session.viewer_id;
        const rawPost = await Posts.findByPk(req.params.postId, {
            include: [
                { model: Feeds, as: 'poster' },
                { model: FeedChannels, as: 'parentChannel', include: [{ model: Feeds }] }
            ]
        });
        if (!rawPost) return res.status(404).json({ success: false });
        const [enrichedPost] = await enrichPosts([rawPost], viewerId, [
            { model: Feeds, as: 'poster' },
            { model: FeedChannels, as: 'parentChannel', include: [{ model: Feeds }] }
        ]);
        const postData = enrichedPost;
        const [next_lessons, prev_lessons] = await Promise.all([
            getNextLessons(req.params.postId),
            getPrevLessons(req.params.postId)
        ]);
        postData.next_lessons = next_lessons;
        postData.prev_lessons = prev_lessons;
        res.json({ success: true, post: postData });
    } catch (err) {
        console.error('/knowledge/lesson_post error:', err);
        res.status(500).json({ success: false, error: err.message });
    }
});

// ============================================================
// Middleware: require site mod/admin
// ============================================================
async function requireModOrAdmin(req, res, next) {
    const siteRole = await getSiteRole(req.session.user_id);
    if (!isSiteMod(siteRole)) return res.status(403).json({ success: false, error: 'Not authorized' });
    next();
}

// ============================================================
// PUT /knowledge/:graphId — Update graph title/description
// ============================================================
router.put('/knowledge/:graphId', authenticateCheck, requireModOrAdmin, async (req, res) => {
    try {
        const { graphId } = req.params;
        const { title, description } = req.body;
        const graph = await KnowledgeGraphs.findByPk(graphId);
        if (!graph) return res.status(404).json({ success: false, error: 'Graph not found' });
        if (title !== undefined) graph.title = title.slice(0, 200);
        if (description !== undefined) graph.description = description || null;
        await graph.save();
        res.json({ success: true });
    } catch (error) {
        console.error('/knowledge/:graphId PUT error:', error);
        res.status(500).json({ success: false, error: error.message });
    }
});

// ============================================================
// DELETE /knowledge/:graphId — Delete entire graph
// ============================================================
router.delete('/knowledge/:graphId', authenticateCheck, requireModOrAdmin, async (req, res) => {
    try {
        const { graphId } = req.params;
        const graph = await KnowledgeGraphs.findByPk(graphId);
        if (!graph) return res.status(404).json({ success: false, error: 'Graph not found' });
        await UserNodeProgress.destroy({ where: { graph_id: graphId } });
        await KnowledgeNodes.destroy({ where: { graph_id: graphId } });
        await KnowledgeGraphs.destroy({ where: { graph_id: graphId } });
        res.json({ success: true });
    } catch (error) {
        console.error('/knowledge/:graphId DELETE error:', error);
        res.status(500).json({ success: false, error: error.message });
    }
});

// ============================================================
// POST /knowledge/:graphId/nodes — Add a new node
// ============================================================
router.post('/knowledge/:graphId/nodes', authenticateCheck, requireModOrAdmin, async (req, res) => {
    try {
        const { graphId } = req.params;
        const { title, description, topic_id, prerequisites, depth } = req.body;
        const graph = await KnowledgeGraphs.findByPk(graphId);
        if (!graph) return res.status(404).json({ success: false, error: 'Graph not found' });
        if (!title) return res.status(400).json({ success: false, error: 'Title is required' });
        const nodeId = v4();
        await KnowledgeNodes.create({
            node_id: nodeId,
            graph_id: graphId,
            title: title.slice(0, 200),
            description: (description || '').slice(0, 1000),
            topic_id: topic_id || null,
            depth: depth || 0,
            prerequisites: prerequisites || [],
            position_x: 0,
            position_y: 0,
            is_generating: false
        });
        await KnowledgeGraphs.update({ node_count: graph.node_count + 1 }, { where: { graph_id: graphId } });
        res.status(201).json({ success: true, node_id: nodeId });
    } catch (error) {
        console.error('/knowledge/:graphId/nodes POST error:', error);
        res.status(500).json({ success: false, error: error.message });
    }
});

// ============================================================
// PUT /knowledge/:graphId/nodes/:nodeId — Update a node
// ============================================================
router.put('/knowledge/:graphId/nodes/:nodeId', authenticateCheck, requireModOrAdmin, async (req, res) => {
    try {
        const { graphId, nodeId } = req.params;
        const { title, description, topic_id, prerequisites, depth } = req.body;
        const node = await KnowledgeNodes.findOne({ where: { node_id: nodeId, graph_id: graphId } });
        if (!node) return res.status(404).json({ success: false, error: 'Node not found' });
        if (title !== undefined) node.title = title.slice(0, 200);
        if (description !== undefined) node.description = (description || '').slice(0, 1000);
        if (topic_id !== undefined) node.topic_id = topic_id || null;
        if (prerequisites !== undefined) node.prerequisites = prerequisites;
        if (depth !== undefined) node.depth = depth;
        await node.save();
        res.json({ success: true });
    } catch (error) {
        console.error('/knowledge/:graphId/nodes/:nodeId PUT error:', error);
        res.status(500).json({ success: false, error: error.message });
    }
});

// ============================================================
// DELETE /knowledge/:graphId/nodes/:nodeId — Delete a node
// ============================================================
router.delete('/knowledge/:graphId/nodes/:nodeId', authenticateCheck, requireModOrAdmin, async (req, res) => {
    try {
        const { graphId, nodeId } = req.params;
        const node = await KnowledgeNodes.findOne({ where: { node_id: nodeId, graph_id: graphId } });
        if (!node) return res.status(404).json({ success: false, error: 'Node not found' });
        // Remove this node from other nodes' prerequisites
        const allNodes = await KnowledgeNodes.findAll({ where: { graph_id: graphId } });
        for (const n of allNodes) {
            if (Array.isArray(n.prerequisites) && n.prerequisites.includes(nodeId)) {
                n.prerequisites = n.prerequisites.filter(id => id !== nodeId);
                await n.save();
            }
        }
        await UserNodeProgress.destroy({ where: { node_id: nodeId } });
        await KnowledgeNodes.destroy({ where: { node_id: nodeId } });
        await KnowledgeGraphs.decrement('node_count', { where: { graph_id: graphId } });
        res.json({ success: true });
    } catch (error) {
        console.error('/knowledge/:graphId/nodes/:nodeId DELETE error:', error);
        res.status(500).json({ success: false, error: error.message });
    }
});

export default router;
