import authenticateCheck from '../functions/checks/authenticateCheck.js';
import { getSiteRole, isSiteMod } from '../functions/checks/permissionCheck.js';
import { standardLimiter } from '../functions/checks/limiters.js';
import { Feeds, FeedChannels, KnowledgeGraphs, KnowledgeNodes, Posts, UserNodeProgress, Users } from '../models/relationships.js';
import { callGrok, SECTION_TYPES_DOC, VISUAL_MIX_DOC, STRUCTURE_RULES, CONCEPTS_RULE, resolveAllSections, extractAndStoreConceptsBackground, generateLessonAudio, generateLessonFlashcards, generateInteractiveSectionsBackground, generateDiagramSectionsBackground } from './lessons.js';
import { Router } from 'express';
import { v4 } from 'uuid';
import { Op } from 'sequelize';
import dotenv from 'dotenv';

dotenv.config();
const router = Router();

// ============================================================
// POST /knowledge/create — Generate a knowledge graph for a topic
// ============================================================
router.post('/knowledge/create', authenticateCheck, standardLimiter, async (req, res) => {
    try {
        const { feed_id } = req.body;
        const userId = req.session.user_id;
        if (!userId) return res.status(401).json({ success: false, error: 'Not authenticated' });
        if (!feed_id) return res.status(400).json({ success: false, error: 'feed_id is required' });

        // Return existing graph if one already exists for this subject
        const existingGraph = await KnowledgeGraphs.findOne({ where: { feed_id } });
        if (existingGraph) {
            return res.json({
                success: true,
                graph_id: existingGraph.graph_id,
                title: existingGraph.title,
                description: existingGraph.description,
                node_count: existingGraph.node_count,
                already_existed: true
            });
        }

        // Look up subject feed and its topics
        const feed = await Feeds.findByPk(feed_id, { attributes: ['feed_name'] });
        if (!feed) return res.status(404).json({ success: false, error: 'Subject not found' });
        const topics = await FeedChannels.findAll({
            where: { feed_id, channel_name: { [Op.ne]: 'Main' } },
            attributes: ['channel_id', 'channel_name'],
            order: [['display_order', 'ASC']]
        });

        const hasMembership = req.session.has_membership || false;
        const result = await createGraphForFeed(feed_id, feed.feed_name, topics, hasMembership);

        res.status(201).json({
            success: true,
            graph_id: result.graph_id,
            title: result.title,
            description: result.description,
            node_count: result.node_count,
            nodes: result.nodes
        });
    } catch (error) {
        console.error('/knowledge/create error:', error);
        if (!res.headersSent) res.status(500).json({ success: false, error: error.message });
    }
});

// ============================================================
// Shared helper — create a knowledge graph for an entire subject (feed)
// ============================================================
export async function createGraphForFeed(feedId, feedName, topics, hasMembership = false) {
    const existing = await KnowledgeGraphs.findOne({ where: { feed_id: feedId } });
    if (existing) return existing;

    const topicList = topics.map(t => t.channel_name || t).filter(Boolean);
    const topicNames = topicList.join(', ');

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
- Generate 15-25 nodes spread across all topics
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

    const { parsed } = await callGrok(systemPrompt, `Create a knowledge graph for the subject "${feedName}" with these topics: ${topicNames}`, hasMembership, null, 8192);

    if (!parsed.nodes || !Array.isArray(parsed.nodes) || parsed.nodes.length === 0) {
        throw new Error('AI returned invalid graph structure');
    }

    // Build a lookup from topic name → channel_id
    const topicNameToId = {};
    for (const t of topics) {
        const name = t.channel_name || t;
        topicNameToId[name.toLowerCase()] = t.channel_id || null;
    }

    const idMap = {};
    for (const node of parsed.nodes) { idMap[node.id] = v4(); }

    const depthGroups = {};
    for (const node of parsed.nodes) {
        const d = node.depth || 0;
        if (!depthGroups[d]) depthGroups[d] = [];
        depthGroups[d].push(node);
    }

    const graphId = v4();
    const nodeRecords = parsed.nodes.map(node => {
        const d = node.depth || 0;
        const group = depthGroups[d];
        const indexInGroup = group.indexOf(node);
        const totalInGroup = group.length;
        // Resolve topic_id from the node's topic name
        const topicId = node.topic ? (topicNameToId[node.topic.toLowerCase()] || null) : null;
        return {
            node_id: idMap[node.id],
            graph_id: graphId,
            title: (node.title || 'Untitled').slice(0, 200),
            description: (node.description || '').slice(0, 1000),
            topic_id: topicId,
            position_x: (indexInGroup - (totalInGroup - 1) / 2) * 250,
            position_y: d * 150,
            depth: d,
            prerequisites: (node.prerequisites || []).map(pid => idMap[pid]).filter(Boolean),
            is_generating: false
        };
    });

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
    return { graph_id: graphId, title: parsed.title || feedName, node_count: nodeRecords.length, nodes: nodeRecords };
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

// ============================================================
// GET /knowledge/:graphId — Full graph + user progress
// ============================================================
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

        // Get subject feed name for navigation
        let feed_name = null;
        if (graph.feed_id) {
            const subjectFeed = await Feeds.findByPk(graph.feed_id, { attributes: ['feed_name'] });
            feed_name = subjectFeed?.feed_name || null;
        }

        // Build topic name lookup from node topic_ids
        const topicIds = [...new Set(graph.nodes.map(n => n.topic_id).filter(Boolean))];
        const topics = topicIds.length ? await FeedChannels.findAll({ where: { channel_id: topicIds }, attributes: ['channel_id', 'channel_name'] }) : [];
        const topicNameMap = {};
        for (const t of topics) topicNameMap[t.channel_id] = t.channel_name;

        // Get or initialize progress for this user
        let progressMap = {};
        if (userId) {
            let existing = await UserNodeProgress.findAll({
                where: { user_id: userId, graph_id: graphId }
            });

            if (existing.length === 0 && graph.nodes.length > 0) {
                // Initialize progress for new user
                const progressRecords = graph.nodes.map(node => ({
                    progress_id: v4(),
                    user_id: userId,
                    node_id: node.node_id,
                    graph_id: graphId,
                    status: 'available'
                }));
                await UserNodeProgress.bulkCreate(progressRecords);
                existing = await UserNodeProgress.findAll({
                    where: { user_id: userId, graph_id: graphId }
                });
            }

            for (const p of existing) {
                progressMap[p.node_id] = {
                    status: p.status,
                    score: p.score,
                    completed_at: p.completed_at
                };
            }
        }

        res.json({
            success: true,
            graph: {
                graph_id: graph.graph_id,
                title: graph.title,
                description: graph.description,
                subject: graph.subject,
                feed_name,
                feed_id: graph.feed_id,
                creator_id: graph.creator_id,
                creator_username: graph.creator?.username || null,
                node_count: graph.node_count,
                is_public: graph.is_public,
                created_at: graph.created_at,
                nodes: graph.nodes.map(n => ({
                    node_id: n.node_id,
                    title: n.title,
                    description: n.description,
                    topic_id: n.topic_id,
                    topic_name: n.topic_id ? topicNameMap[n.topic_id] || null : null,
                    post_id: n.post_id,
                    lesson_id: n.lesson_id,
                    position_x: n.position_x,
                    position_y: n.position_y,
                    depth: n.depth,
                    prerequisites: n.prerequisites || [],
                    is_generating: n.is_generating
                }))
            },
            progress: progressMap
        });
    } catch (error) {
        console.error('/knowledge/:graphId error:', error);
        res.status(500).json({ success: false, error: error.message });
    }
});

// ============================================================
// POST /knowledge/:graphId/generate_lesson/:nodeId — Lazy lesson generation
// ============================================================
router.post('/knowledge/:graphId/generate_lesson/:nodeId', authenticateCheck, standardLimiter, async (req, res) => {
    try {
        const { graphId, nodeId } = req.params;
        const userId = req.session.user_id;
        if (!userId) return res.status(401).json({ success: false, error: 'Not authenticated' });

        const node = await KnowledgeNodes.findOne({ where: { node_id: nodeId, graph_id: graphId } });
        if (!node) return res.status(404).json({ success: false, error: 'Node not found' });

        // If post already exists, return it
        if (node.post_id) {
            return res.json({ success: true, post_id: node.post_id });
        }

        // Legacy: if only lesson_id exists, return it
        if (node.lesson_id) {
            return res.json({ success: true, lesson_id: node.lesson_id });
        }

        // If already generating, return 409
        if (node.is_generating) {
            return res.status(409).json({ success: false, error: 'Lesson is currently being generated' });
        }

        // Set generating lock
        await KnowledgeNodes.update({ is_generating: true }, { where: { node_id: nodeId } });

        const timeoutMs = 120000;
        const timeout = setTimeout(() => {
            if (!res.headersSent) {
                KnowledgeNodes.update({ is_generating: false }, { where: { node_id: nodeId } });
                res.status(408).json({ success: false, error: 'Request timeout' });
            }
        }, timeoutMs);

        try {
            // Get graph context for better lesson generation
            const graph = await KnowledgeGraphs.findByPk(graphId);
            const prereqNodes = await KnowledgeNodes.findAll({
                where: { node_id: node.prerequisites || [], graph_id: graphId }
            });
            const prereqTitles = prereqNodes.map(n => n.title).join(', ');

            const hasMembership = req.session.has_membership || false;

            const systemPrompt = `You are an expert educator. Generate a focused lesson on the given topic.
This topic is part of a knowledge graph on "${graph?.subject || 'this subject'}".
${prereqTitles ? `The student has already learned: ${prereqTitles}.` : 'This is a foundational topic with no prerequisites.'}

Return JSON:
{
  "title": "Lesson title",
  "sections": [array of section objects]
}

${SECTION_TYPES_DOC}

${VISUAL_MIX_DOC}

${STRUCTURE_RULES}

Rules:
- Generate 5-8 sections for a focused, medium-length lesson
- Include at least 1 quiz and 1 content section
- Build on prerequisite knowledge — don't repeat what was already taught
- Make content specific and practical, not generic overviews
- Only use LaTeX if the topic genuinely involves mathematical or scientific notation. For non-scientific subjects write everything in plain text — no LaTeX. When appropriate, use $...$ for inline math and $$...$$ for block equations
${CONCEPTS_RULE}`;

            const userPrompt = `Create a lesson on: ${node.title}\n\nTopic description: ${node.description || node.title}`;

            const { parsed } = await callGrok(systemPrompt, userPrompt, hasMembership);

            // Resolve media sections
            if (parsed.sections) {
                parsed.sections = await resolveAllSections(parsed.sections, parsed.title || node.title);
            }

            // Use node's topic_id to determine which channel to create the post in
            const channelId = node.topic_id;
            if (!channelId) throw new Error('Node has no topic assignment');

            const postId = v4();
            const title = (parsed.title || node.title).slice(0, 120);
            parsed.audio_auto_generated = true;
            const hasInteractive = (parsed.sections || []).some(s => s.type === 'interactive' && !s.html);
            const hasDiagram = (parsed.sections || []).some(s => s.type === 'diagram' && !s.html && !s.url);
            if (hasInteractive) parsed._interactive_pending = true;
            if (hasDiagram) parsed._diagram_pending = true;
            await Posts.create({
                post_id: postId,
                feed_id: graph.feed_id,
                channel_id: channelId,
                title,
                content: title,
                text_body: title,
                is_lesson: true,
                lesson_content: parsed
            });

            // Increment post counts on both feed and channel
            await Promise.all([
                FeedChannels.increment('post_count', { where: { channel_id: channelId } }),
                Feeds.increment('post_count', { by: 1, where: { feed_id: graph.feed_id } })
            ]);

            // Link post to node and clear lock
            await KnowledgeNodes.update(
                { post_id: postId, is_generating: false },
                { where: { node_id: nodeId } }
            );

            // Update user progress to in_progress
            await UserNodeProgress.update(
                { status: 'in_progress' },
                { where: { user_id: userId, node_id: nodeId } }
            );

            clearTimeout(timeout);
            res.status(201).json({
                success: true,
                post_id: postId
            });

            generateLessonAudio(postId, parsed, title).catch(err =>
                console.error(`[lesson_audio_bg] KG lesson audio failed for ${postId}:`, err.message)
            );
            generateLessonFlashcards(postId, parsed, title).catch(err =>
                console.error(`[lesson_flashcards_bg] KG lesson flashcards failed for ${postId}:`, err.message)
            );
            if (hasInteractive) generateInteractiveSectionsBackground(postId, title);
            if (hasDiagram) generateDiagramSectionsBackground(postId, title);
            extractAndStoreConceptsBackground(postId, parsed, channelId);
        } catch (innerErr) {
            // Clear generating lock on error
            await KnowledgeNodes.update({ is_generating: false }, { where: { node_id: nodeId } });
            clearTimeout(timeout);
            throw innerErr;
        }
    } catch (error) {
        console.error('/knowledge/generate_lesson error:', error);
        if (!res.headersSent) res.status(500).json({ success: false, error: error.message });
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
            const feed = await Feeds.findByPk(graph.feed_id, { attributes: ['feed_name', 'is_group'] });
            if (feed) feedInfo = { feed_name: feed.feed_name, urlLetter: feed.is_group ? 'g' : 'u' };
        }

        // Build URLs using each successor node's topic_id
        const topicIds = [...new Set(successors.map(n => n.topic_id).filter(Boolean))];
        const topicChannels = topicIds.length > 0
            ? await FeedChannels.findAll({ where: { channel_id: topicIds }, attributes: ['channel_id', 'channel_name'] })
            : [];
        const topicNameMap = {};
        for (const tc of topicChannels) topicNameMap[tc.channel_id] = tc.channel_name;

        const next_lessons = successors.sort((a, b) => a.depth - b.depth).map(n => {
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
                url: n.post_id && channelUrl ? `${channelUrl}/${n.post_id}` : null
            };
        });

        res.json({ success: true, next_lessons });
    } catch (err) {
        console.error('/knowledge/next_lessons error:', err);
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
