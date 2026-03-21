import authenticateCheck from '../functions/checks/authenticateCheck.js';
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
        const { channel_id } = req.body;
        const userId = req.session.user_id;
        if (!userId) return res.status(401).json({ success: false, error: 'Not authenticated' });
        if (!channel_id) return res.status(400).json({ success: false, error: 'channel_id is required' });

        // Return existing graph if one already exists for this topic
        const existingGraph = await KnowledgeGraphs.findOne({ where: { topic_id: channel_id } });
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

        // Look up topic to get name/description
        const topic = await FeedChannels.findByPk(channel_id);
        if (!topic) return res.status(404).json({ success: false, error: 'Topic not found' });

        const subject = topic.channel_name;
        const hasMembership = req.session.has_membership || false;

        const systemPrompt = `You are an expert curriculum designer. Given a subject, generate a knowledge graph — a structured learning map of topics.

Return JSON with this exact structure:
{
  "title": "Short title for the knowledge graph",
  "description": "1-2 sentence summary of what this graph covers",
  "nodes": [
    {
      "id": "temp_1",
      "title": "Topic Name",
      "description": "Brief description of what this topic covers",
      "prerequisites": [],
      "depth": 0
    },
    {
      "id": "temp_2",
      "title": "Another Topic",
      "description": "Brief description",
      "prerequisites": ["temp_1"],
      "depth": 1
    }
  ]
}

Rules:
- For broad subjects, generate 12-18 nodes. For narrow topics, generate 5-10 nodes.
- Each node must have a unique temporary id (temp_1, temp_2, etc.)
- Prerequisites array contains ids of nodes that must be learned first
- Depth is the longest path from a root node (nodes with no prerequisites have depth 0)
- The graph must be a valid DAG (directed acyclic graph) — no circular dependencies
- Order topics from foundational to advanced
- Make descriptions concise but informative (1-2 sentences)
- Title should be clear and descriptive (max 200 chars)`;

        const userPrompt = `Create a knowledge graph for: ${subject}`;

        const { parsed } = await callGrok(systemPrompt, userPrompt, hasMembership, null, 8192);

        if (!parsed.nodes || !Array.isArray(parsed.nodes) || parsed.nodes.length === 0) {
            return res.status(500).json({ success: false, error: 'AI returned invalid graph structure' });
        }

        // Map temp IDs to real UUIDs
        const idMap = {};
        for (const node of parsed.nodes) {
            idMap[node.id] = v4();
        }

        // Compute layout positions from depth
        const depthGroups = {};
        for (const node of parsed.nodes) {
            const d = node.depth || 0;
            if (!depthGroups[d]) depthGroups[d] = [];
            depthGroups[d].push(node);
        }

        const graphId = v4();
        const nodeRecords = [];
        for (const node of parsed.nodes) {
            const d = node.depth || 0;
            const group = depthGroups[d];
            const indexInGroup = group.indexOf(node);
            const totalInGroup = group.length;

            nodeRecords.push({
                node_id: idMap[node.id],
                graph_id: graphId,
                title: (node.title || 'Untitled').slice(0, 200),
                description: (node.description || '').slice(0, 1000),
                position_x: (indexInGroup - (totalInGroup - 1) / 2) * 250,
                position_y: d * 150,
                depth: d,
                prerequisites: (node.prerequisites || []).map(pid => idMap[pid]).filter(Boolean),
                is_generating: false
            });
        }

        // Create graph + bulk create nodes (creator_id is null for global graphs)
        await KnowledgeGraphs.create({
            graph_id: graphId,
            title: (parsed.title || subject).slice(0, 200),
            description: parsed.description || null,
            subject: subject.slice(0, 500),
            creator_id: null,
            topic_id: channel_id,
            node_count: nodeRecords.length,
            is_public: true
        });

        await KnowledgeNodes.bulkCreate(nodeRecords);
        // Note: UserNodeProgress is initialized on first GET /knowledge/:graphId

        res.status(201).json({
            success: true,
            graph_id: graphId,
            title: parsed.title || subject,
            description: parsed.description || null,
            node_count: nodeRecords.length,
            nodes: nodeRecords.map(n => ({
                node_id: n.node_id,
                title: n.title,
                description: n.description,
                position_x: n.position_x,
                position_y: n.position_y,
                depth: n.depth,
                prerequisites: n.prerequisites
            }))
        });
    } catch (error) {
        console.error('/knowledge/create error:', error);
        if (!res.headersSent) res.status(500).json({ success: false, error: error.message });
    }
});

// ============================================================
// Shared helper — create a knowledge graph for a topic channel
// ============================================================
export async function createGraphForChannel(channelId, hasMembership = false) {
    const existing = await KnowledgeGraphs.findOne({ where: { topic_id: channelId } });
    if (existing) return existing;

    const topic = await FeedChannels.findByPk(channelId);
    if (!topic) throw new Error(`Topic channel ${channelId} not found`);
    const subject = topic.channel_name;

    const systemPrompt = `You are an expert curriculum designer. Given a subject, generate a knowledge graph — a structured learning map of topics.

Return JSON with this exact structure:
{
  "title": "Short title for the knowledge graph",
  "description": "1-2 sentence summary of what this graph covers",
  "nodes": [
    { "id": "temp_1", "title": "Topic Name", "description": "Brief description", "prerequisites": [], "depth": 0 },
    { "id": "temp_2", "title": "Another Topic", "description": "Brief description", "prerequisites": ["temp_1"], "depth": 1 }
  ]
}

Rules:
- For broad subjects, generate 12-18 nodes. For narrow topics, generate 5-10 nodes.
- Each node must have a unique temporary id (temp_1, temp_2, etc.)
- Prerequisites array contains ids of nodes that must be learned first
- Depth is the longest path from a root node (nodes with no prerequisites have depth 0)
- The graph must be a valid DAG — no circular dependencies
- Order topics from foundational to advanced
- Make descriptions concise but informative (1-2 sentences)
- Title should be clear and descriptive (max 200 chars)`;

    const { parsed } = await callGrok(systemPrompt, `Create a knowledge graph for: ${subject}`, hasMembership, null, 8192);

    if (!parsed.nodes || !Array.isArray(parsed.nodes) || parsed.nodes.length === 0) {
        throw new Error('AI returned invalid graph structure');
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
        return {
            node_id: idMap[node.id],
            graph_id: graphId,
            title: (node.title || 'Untitled').slice(0, 200),
            description: (node.description || '').slice(0, 1000),
            position_x: (indexInGroup - (totalInGroup - 1) / 2) * 250,
            position_y: d * 150,
            depth: d,
            prerequisites: (node.prerequisites || []).map(pid => idMap[pid]).filter(Boolean),
            is_generating: false
        };
    });

    await KnowledgeGraphs.create({
        graph_id: graphId,
        title: (parsed.title || subject).slice(0, 200),
        description: parsed.description || null,
        subject: subject.slice(0, 500),
        creator_id: null,
        topic_id: channelId,
        node_count: nodeRecords.length,
        is_public: true
    });
    await KnowledgeNodes.bulkCreate(nodeRecords);
    return { graph_id: graphId, title: parsed.title || subject, node_count: nodeRecords.length };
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

        // Get topic feed/channel names for navigation
        let feed_name = null;
        let channel_name = null;
        if (graph.topic_id) {
            const topic = await FeedChannels.findByPk(graph.topic_id);
            channel_name = topic?.channel_name || null;
            if (topic?.feed_id) {
                const subjectFeed = await Feeds.findByPk(topic.feed_id, { attributes: ['feed_name'] });
                feed_name = subjectFeed?.feed_name || null;
            }
        }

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
                channel_name,
                creator_id: graph.creator_id,
                creator_username: graph.creator?.username || null,
                node_count: graph.node_count,
                is_public: graph.is_public,
                created_at: graph.created_at,
                nodes: graph.nodes.map(n => ({
                    node_id: n.node_id,
                    title: n.title,
                    description: n.description,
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

            // Look up topic to get feed_id for poster_id
            const topic = await FeedChannels.findByPk(graph.topic_id);
            if (!topic) throw new Error('Topic not found for graph');

            const postId = v4();
            const title = (parsed.title || node.title).slice(0, 120);
            parsed.audio_auto_generated = true;
            const hasInteractive = (parsed.sections || []).some(s => s.type === 'interactive' && !s.html);
            const hasDiagram = (parsed.sections || []).some(s => s.type === 'diagram' && !s.html && !s.url);
            if (hasInteractive) parsed._interactive_pending = true;
            if (hasDiagram) parsed._diagram_pending = true;
            await Posts.create({
                post_id: postId,
                feed_id: topic.feed_id,
                channel_id: graph.topic_id,
                title,
                content: title,
                text_body: title,
                is_lesson: true,
                lesson_content: parsed
            });

            // Increment post counts on both feed and channel
            await Promise.all([
                FeedChannels.increment('post_count', { where: { channel_id: graph.topic_id } }),
                Feeds.increment('post_count', { by: 1, where: { feed_id: topic.feed_id } })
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
            extractAndStoreConceptsBackground(postId, parsed, graph.topic_id);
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
// GET /knowledge/topic/:channelId — Get graph for a topic
// ============================================================
router.get('/knowledge/topic/:channelId', async (req, res) => {
    try {
        const { channelId } = req.params;
        const graph = await KnowledgeGraphs.findOne({ where: { topic_id: channelId } });
        if (!graph) return res.json({ success: true, graph: null });
        res.json({
            success: true,
            graph: {
                graph_id: graph.graph_id,
                title: graph.title,
                description: graph.description,
                node_count: graph.node_count
            }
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
            attributes: ['node_id', 'graph_id', 'title', 'description', 'post_id', 'depth', 'prerequisites', 'is_generating']
        });
        const successors = allNodes.filter(n => Array.isArray(n.prerequisites) && n.prerequisites.includes(currentNode.node_id));
        if (!successors.length) return res.json({ success: true, next_lessons: [] });

        const graph = await KnowledgeGraphs.findByPk(currentNode.graph_id, { attributes: ['topic_id'] });
        let channelUrl = null;
        if (graph?.topic_id) {
            const topic = await FeedChannels.findByPk(graph.topic_id, { attributes: ['channel_name', 'feed_id'] });
            if (topic?.feed_id) {
                const feed = await Feeds.findByPk(topic.feed_id, { attributes: ['feed_name', 'is_group'] });
                if (feed?.feed_name && topic.channel_name) {
                    const urlLetter = feed.is_group ? 'g' : 'u';
                    channelUrl = `/${urlLetter}/${feed.feed_name}/${topic.channel_name}`;
                }
            }
        }

        const next_lessons = successors.sort((a, b) => a.depth - b.depth).map(n => ({
            node_id: n.node_id,
            graph_id: n.graph_id,
            title: n.title,
            description: n.description,
            post_id: n.post_id,
            is_generating: n.is_generating,
            channel_url: channelUrl,
            url: n.post_id && channelUrl ? `${channelUrl}/${n.post_id}` : null
        }));

        res.json({ success: true, next_lessons });
    } catch (err) {
        console.error('/knowledge/next_lessons error:', err);
        res.status(500).json({ success: false, error: err.message });
    }
});

export default router;
