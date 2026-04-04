import authenticateCheck from '../functions/checks/authenticateCheck.js';
import { getSiteRole, isSiteMod } from '../functions/checks/permissionCheck.js';
import { standardLimiter } from '../functions/checks/limiters.js';
import { Concepts, CourseProgress, Feeds, FeedChannels, FeedWidgets, Followers, KnowledgeGraphs, KnowledgeNodes, LessonScores, Posts, PostVotes, UserConceptMastery, UserLessonHistory, UserNodeProgress, Users, WidgetResults, WidgetTemplates } from '../models/relationships.js';
import { callGrok } from './lessons.js';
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
- Generate 12-40 nodes spread across all topics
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
// GET /knowledge/lessons_queue — Personalised lesson queue from followed subjects' knowledge graphs
// ============================================================
router.get('/knowledge/lessons_queue', authenticateCheck, async (req, res) => {
    try {
        const userId = req.session.user_id;
        const viewerId = req.session.viewer_id;
        if (!userId) return res.status(401).json({ success: false, error: 'Not authenticated' });
        // 1. Get followed subjects
        const followedRows = await Followers.findAll({
            where: { follower_id: viewerId },
            attributes: ['feed_id'],
            raw: true
        });
        const followedFeedIds = followedRows.map(r => r.feed_id);
        const subjects = await Feeds.findAll({
            where: { feed_id: { [Op.in]: followedFeedIds }, is_group: true },
            attributes: ['feed_id', 'feed_name', 'feed_photo', 'category'],
            raw: true
        });
        if (!subjects.length) return res.json({ success: true, feed_items: [], posts: [], generated_at: Date.now() });
        // Auto-classify subjects that have no category, then persist
        const classifySubjectCategory = (name) => {
            const n = name.toLowerCase();
            const languageKeywords = ['french', 'spanish', 'german', 'italian', 'portuguese', 'mandarin', 'chinese', 'japanese', 'korean', 'arabic', 'russian', 'hindi', 'latin', 'greek', 'dutch', 'swedish', 'language', 'linguistics', 'grammar', 'vocabulary', 'pronunciation'];
            const stemKeywords = ['math', 'mathematics', 'algebra', 'calculus', 'geometry', 'statistics', 'physics', 'chemistry', 'biology', 'science', 'programming', 'coding', 'computer', 'engineering', 'robotics', 'data', 'algorithm', 'astronomy', 'geology', 'ecology', 'genetics', 'neuroscience', 'biochemistry', 'thermodynamics', 'electromagnetism'];
            const humanitiesKeywords = ['history', 'literature', 'philosophy', 'psychology', 'sociology', 'anthropology', 'economics', 'politics', 'art', 'music', 'religion', 'theology', 'law', 'ethics', 'geography', 'culture', 'media', 'journalism', 'writing', 'poetry', 'drama', 'film', 'archaeology'];
            if (languageKeywords.some(k => n.includes(k))) return 'language';
            if (stemKeywords.some(k => n.includes(k))) return 'stem';
            if (humanitiesKeywords.some(k => n.includes(k))) return 'humanities';
            return null;
        };
        const uncategorised = subjects.filter(s => !s.category);
        if (uncategorised.length > 0) {
            const updates = [];
            for (const s of uncategorised) {
                const inferred = classifySubjectCategory(s.feed_name);
                if (inferred) {
                    s.category = inferred;
                    updates.push(Feeds.update({ category: inferred }, { where: { feed_id: s.feed_id } }));
                }
            }
            if (updates.length) await Promise.all(updates);
        }
        const subjectMap = {};
        for (const s of subjects) subjectMap[s.feed_id] = s;
        console.log(`[lessons_queue] ${subjects.length} followed subjects:`, subjects.map(s => `${s.feed_name} (category=${s.category || 'none'})`));
        // 2. Get all graphs for followed subjects
        const subjectFeedIds = subjects.map(s => s.feed_id);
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
                    status: 'available'
                }));
                await UserNodeProgress.bulkCreate(bulk);
                progressRecords = bulk;
            }
            const progressByNode = {};
            for (const p of progressRecords) progressByNode[p.node_id] = p.status;
            const subject = subjectMap[graph.feed_id];
            for (const node of nodes) {
                if (!node.post_id) continue;
                if (historyPostIds.has(node.post_id)) continue;
                const status = progressByNode[node.node_id];
                if (status === 'completed' || status === 'locked') continue;
                eligibleNodes.push({
                    node_id: node.node_id,
                    graph_id: graphId,
                    post_id: node.post_id,
                    depth: node.depth || 0,
                    status: status || 'available',
                    feed_id: graph.feed_id,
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
        const posts = postIds.length ? await Posts.findAll({
            where: { post_id: { [Op.in]: postIds } },
            include: [
                { model: Feeds, as: 'poster' },
                { model: FeedChannels, as: 'parentChannel', include: [{ model: Feeds }] },
                { model: PostVotes, as: 'votes', required: false, where: { voter_id: viewerId } }
            ]
        }) : [];
        const postMap = {};
        for (const p of posts) postMap[p.post_id] = p.toJSON();
        // 6. Fetch course progress
        const courseProgressRows = postIds.length ? await CourseProgress.findAll({
            where: { post_id: { [Op.in]: postIds }, user_id: userId },
            raw: true
        }) : [];
        const cpMap = {};
        for (const cp of courseProgressRows) cpMap[cp.post_id] = cp;
        // 7. Build lesson feed items
        const lessonItems = [];
        for (const node of interleaved) {
            const post = postMap[node.post_id];
            if (!post) continue;
            const cp = cpMap[node.post_id];
            const partCount = post.lesson_content?.part_count || 0;
            lessonItems.push({
                feed_item_type: 'lesson',
                ...post,
                lesson_content: undefined,
                node_id: node.node_id,
                graph_id: node.graph_id,
                node_status: node.status,
                has_upvoted: post.votes?.[0]?.upvotes > 0 || false,
                has_downvoted: post.votes?.[0]?.downvotes > 0 || false,
                course_progress: cp ? {
                    current_part: cp.current_part,
                    completed_parts: cp.completed_parts || [],
                    total_parts: partCount,
                    is_completed: cp.is_completed
                } : { current_part: 1, completed_parts: [], total_parts: partCount, is_completed: false }
            });
        }
        // 8. Generate standalone quiz widgets from completed lessons
        const widgets = [];
        try {
            // Find existing pending standalone_quiz widgets for this user
            const existingWidgets = await FeedWidgets.findAll({
                where: { user_id: userId, widget_type: 'standalone_quiz', status: 'pending' },
                raw: true
            });
            console.log(`[lessons_queue] existing standalone_quiz widgets: ${existingWidgets.length}`);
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
                // Generate new quiz widgets from completed lessons' unused questions
                const completedScores = await LessonScores.findAll({
                    where: { user_id: userId },
                    attributes: ['post_id'],
                    raw: true
                });
                const completedPostIds = completedScores.map(s => s.post_id);
                if (completedPostIds.length > 0) {
                    // Fetch lesson_content for completed lessons (need question_banks)
                    const completedPosts = await Posts.findAll({
                        where: { post_id: { [Op.in]: completedPostIds }, is_lesson: true },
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
                            for (const s of sections) {
                                if (s.type === 'quiz' && Array.isArray(s.question_bank) && s.question_bank.length > 1) {
                                    for (const q of s.question_bank.slice(1)) {
                                        if (!q.question || !Array.isArray(q.options) || q.correct === undefined) continue;
                                        const slug = q.concepts?.[0]?.toLowerCase().trim().replace(/\s+/g, ' ') || null;
                                        if (slug) allConceptSlugs.add(slug);
                                        rawQuestions.push({ q, slug, post: cp, lessonTitle: cp.title || lc.title });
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
                    // Build widget objects
                    const newWidgets = rawQuestions.map(({ q, slug, post, lessonTitle }) => ({
                        widget_id: v4(),
                        user_id: userId,
                        widget_type: 'standalone_quiz',
                        source_post_id: post.post_id,
                        concept_id: slug ? (slugToId[slug] || null) : null,
                        channel_id: post.channel_id,
                        feed_id: post.feed_id,
                        widget_data: {
                            question: q.question,
                            options: q.options,
                            correct: q.correct,
                            explanation: q.explanation,
                            concepts: q.concepts || [],
                            source_lesson_title: lessonTitle
                        },
                        status: 'pending'
                    }));
                    // Shuffle and cap at 20 widgets
                    for (let i = newWidgets.length - 1; i > 0; i--) {
                        const j = Math.floor(Math.random() * (i + 1));
                        [newWidgets[i], newWidgets[j]] = [newWidgets[j], newWidgets[i]];
                    }
                    const capped = newWidgets.slice(0, 20);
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
        // 8b. Generate conversation practice widgets for language subjects
        try {
            const languageSubjects = subjects.filter(s => s.category === 'language');
            console.log(`[lessons_queue] language subjects: ${languageSubjects.length}`);
            if (languageSubjects.length > 0) {
                // Check for existing pending conversation widgets
                const existingConvWidgets = await FeedWidgets.findAll({
                    where: { user_id: userId, widget_type: 'conversation_practice', status: 'pending' },
                    raw: true
                });
                console.log(`[lessons_queue] existing conversation_practice widgets: ${existingConvWidgets.length}`);
                if (existingConvWidgets.length > 0) {
                    for (const w of existingConvWidgets) {
                        const subject = subjectMap[w.feed_id];
                        widgets.push({
                            feed_item_type: 'widget',
                            widget_id: w.widget_id,
                            widget_type: w.widget_type,
                            widget_data: w.widget_data,
                            concept_id: w.concept_id,
                            feed_id: w.feed_id,
                            feed_name: subject?.feed_name || null,
                            feed_photo: subject?.feed_photo || null
                        });
                    }
                } else {
                    // Fetch conversation templates
                    const templates = await WidgetTemplates.findAll({
                        where: { widget_type: 'conversation_practice', category: 'language', is_active: true },
                        raw: true
                    });
                    console.log(`[lessons_queue] conversation_practice templates found: ${templates.length}`);
                    if (templates.length > 0) {
                        // Pick templates for each language subject (up to 3 per subject)
                        const newConvWidgets = [];
                        for (const subject of languageSubjects) {
                            // Shuffle templates and pick up to 3
                            const shuffled = [...templates];
                            for (let i = shuffled.length - 1; i > 0; i--) {
                                const j = Math.floor(Math.random() * (i + 1));
                                [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
                            }
                            const picked = shuffled.slice(0, 3);
                            // Get a topic from this subject to link concept
                            const subjectChannels = await FeedChannels.findAll({
                                where: { feed_id: subject.feed_id, channel_name: { [Op.ne]: 'Main' } },
                                attributes: ['channel_id'],
                                limit: 1,
                                raw: true
                            });
                            const channelId = subjectChannels[0]?.channel_id || null;
                            for (const tmpl of picked) {
                                const td = tmpl.template_data;
                                // Localise the starter message for the target language
                                const starterMessage = td.starter_message || 'Hello! Let us begin our conversation.';
                                newConvWidgets.push({
                                    widget_id: v4(),
                                    user_id: userId,
                                    widget_type: 'conversation_practice',
                                    template_id: tmpl.template_id,
                                    channel_id: channelId,
                                    feed_id: subject.feed_id,
                                    widget_data: {
                                        ...td,
                                        starter_message: starterMessage,
                                        template_title: tmpl.title
                                    },
                                    status: 'pending'
                                });
                            }
                        }
                        // Cap at 10 conversation widgets total
                        const capped = newConvWidgets.slice(0, 10);
                        if (capped.length > 0) {
                            await FeedWidgets.bulkCreate(capped);
                            for (const w of capped) {
                                const subject = subjectMap[w.feed_id];
                                widgets.push({
                                    feed_item_type: 'widget',
                                    widget_id: w.widget_id,
                                    widget_type: w.widget_type,
                                    widget_data: w.widget_data,
                                    concept_id: w.concept_id || null,
                                    feed_id: w.feed_id,
                                    feed_name: subject?.feed_name || null,
                                    feed_photo: subject?.feed_photo || null
                                });
                            }
                        }
                    }
                }
            }
        } catch (convErr) {
            console.error('[lessons_queue] conversation widget generation error:', convErr.message);
        }

        // 8c. Generate STEM problem-solving widgets for stem-category subjects
        try {
            const stemSubjects = subjects.filter(s => s.category === 'stem');
            console.log(`[lessons_queue] stem subjects: ${stemSubjects.length}`);
            if (stemSubjects.length > 0) {
                const existingStemWidgets = await FeedWidgets.findAll({
                    where: { user_id: userId, widget_type: 'problem_solving', status: 'pending' },
                    raw: true
                });
                console.log(`[lessons_queue] existing problem_solving widgets: ${existingStemWidgets.length}`);
                if (existingStemWidgets.length > 0) {
                    for (const w of existingStemWidgets) {
                        const subject = subjectMap[w.feed_id];
                        widgets.push({
                            feed_item_type: 'widget',
                            widget_id: w.widget_id,
                            widget_type: w.widget_type,
                            widget_data: w.widget_data,
                            concept_id: w.concept_id,
                            feed_id: w.feed_id,
                            feed_name: subject?.feed_name || null,
                            feed_photo: subject?.feed_photo || null
                        });
                    }
                } else {
                    const templates = await WidgetTemplates.findAll({
                        where: { widget_type: 'problem_solving', category: 'stem', is_active: true },
                        raw: true
                    });
                    console.log(`[lessons_queue] problem_solving templates found: ${templates.length}`);
                    if (templates.length > 0) {
                        const newStemWidgets = [];
                        for (const subject of stemSubjects) {
                            const shuffled = [...templates];
                            for (let i = shuffled.length - 1; i > 0; i--) {
                                const j = Math.floor(Math.random() * (i + 1));
                                [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
                            }
                            const picked = shuffled.slice(0, 2);

                            const subjectChannels = await FeedChannels.findAll({
                                where: { feed_id: subject.feed_id, channel_name: { [Op.ne]: 'Main' } },
                                attributes: ['channel_id'],
                                limit: 1,
                                raw: true
                            });
                            const channelId = subjectChannels[0]?.channel_id || null;

                            for (const tmpl of picked) {
                                newStemWidgets.push({
                                    widget_id: v4(),
                                    user_id: userId,
                                    widget_type: 'problem_solving',
                                    template_id: tmpl.template_id,
                                    channel_id: channelId,
                                    feed_id: subject.feed_id,
                                    widget_data: {
                                        ...tmpl.template_data,
                                        template_title: tmpl.title
                                    },
                                    status: 'pending'
                                });
                            }
                        }

                        const capped = newStemWidgets.slice(0, 10);
                        if (capped.length > 0) {
                            await FeedWidgets.bulkCreate(capped);
                            for (const w of capped) {
                                const subject = subjectMap[w.feed_id];
                                widgets.push({
                                    feed_item_type: 'widget',
                                    widget_id: w.widget_id,
                                    widget_type: w.widget_type,
                                    widget_data: w.widget_data,
                                    concept_id: w.concept_id || null,
                                    feed_id: w.feed_id,
                                    feed_name: subject?.feed_name || null,
                                    feed_photo: subject?.feed_photo || null
                                });
                            }
                        }
                    }
                }
            }
        } catch (stemErr) {
            console.error('[lessons_queue] STEM widget generation error:', stemErr.message);
        }

        // 8d. Generate humanities discussion prompt widgets
        try {
            const humSubjects = subjects.filter(s => s.category === 'humanities');
            console.log(`[lessons_queue] humanities subjects: ${humSubjects.length}`);
            if (humSubjects.length > 0) {
                const existingHumWidgets = await FeedWidgets.findAll({
                    where: { user_id: userId, widget_type: 'discussion_prompt', status: 'pending' },
                    raw: true
                });
                console.log(`[lessons_queue] existing discussion_prompt widgets: ${existingHumWidgets.length}`);

                if (existingHumWidgets.length > 0) {
                    for (const w of existingHumWidgets) {
                        const subject = subjectMap[w.feed_id];
                        widgets.push({
                            feed_item_type: 'widget',
                            widget_id: w.widget_id,
                            widget_type: w.widget_type,
                            widget_data: w.widget_data,
                            concept_id: w.concept_id,
                            feed_id: w.feed_id,
                            feed_name: subject?.feed_name || null,
                            feed_photo: subject?.feed_photo || null
                        });
                    }
                } else {
                    const templates = await WidgetTemplates.findAll({
                        where: { widget_type: 'discussion_prompt', category: 'humanities', is_active: true },
                        raw: true
                    });
                    console.log(`[lessons_queue] discussion_prompt templates found: ${templates.length}`);
                    if (templates.length > 0) {
                        const newHumWidgets = [];
                        for (const subject of humSubjects) {
                            const shuffled = [...templates];
                            for (let i = shuffled.length - 1; i > 0; i--) {
                                const j = Math.floor(Math.random() * (i + 1));
                                [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
                            }
                            const picked = shuffled.slice(0, 2);

                            const subjectChannels = await FeedChannels.findAll({
                                where: { feed_id: subject.feed_id, channel_name: { [Op.ne]: 'Main' } },
                                attributes: ['channel_id'],
                                limit: 1,
                                raw: true
                            });
                            const channelId = subjectChannels[0]?.channel_id || null;

                            for (const tmpl of picked) {
                                newHumWidgets.push({
                                    widget_id: v4(),
                                    user_id: userId,
                                    widget_type: 'discussion_prompt',
                                    template_id: tmpl.template_id,
                                    channel_id: channelId,
                                    feed_id: subject.feed_id,
                                    widget_data: {
                                        ...tmpl.template_data,
                                        template_title: tmpl.title
                                    },
                                    status: 'pending'
                                });
                            }
                        }

                        const capped = newHumWidgets.slice(0, 10);
                        if (capped.length > 0) {
                            await FeedWidgets.bulkCreate(capped);
                            for (const w of capped) {
                                const subject = subjectMap[w.feed_id];
                                widgets.push({
                                    feed_item_type: 'widget',
                                    widget_id: w.widget_id,
                                    widget_type: w.widget_type,
                                    widget_data: w.widget_data,
                                    concept_id: w.concept_id || null,
                                    feed_id: w.feed_id,
                                    feed_name: subject?.feed_name || null,
                                    feed_photo: subject?.feed_photo || null
                                });
                            }
                        }
                    }
                }
            }
        } catch (humErr) {
            console.error('[lessons_queue] humanities widget generation error:', humErr.message);
        }

        // 9. Interleave widgets into the lesson feed
        console.log(`[lessons_queue] total widgets: ${widgets.length} (by type: ${[...new Set(widgets.map(w => w.widget_type))].map(t => `${t}=${widgets.filter(w => w.widget_type === t).length}`).join(', ') || 'none'})`);
        // Insert a widget after every 2 lessons
        const feedItems = [];
        let widgetIdx = 0;
        for (let i = 0; i < lessonItems.length; i++) {
            feedItems.push(lessonItems[i]);
            if ((i + 1) % 2 === 0 && widgetIdx < widgets.length) {
                feedItems.push(widgets[widgetIdx++]);
            }
        }
        // Append remaining widgets at the end
        while (widgetIdx < widgets.length) {
            feedItems.push(widgets[widgetIdx++]);
        }
        // Backward-compatible: also return posts array (lessons only)
        const postsOnly = feedItems.filter(item => item.feed_item_type === 'lesson');
        res.json({ success: true, feed_items: feedItems, posts: postsOnly, generated_at: Date.now() });
    } catch (error) {
        console.error('/knowledge/lessons_queue error:', error);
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
        // Pick up to 1 node per subject graph, max 3 total
        const result = [];
        const subjectMap = {};
        for (const s of subjects) subjectMap[s.feed_id] = s;
        for (const graph of graphs) {
            if (result.length >= 3) break;
            const emptyNodes = (graph.nodes || []).filter(n => !generatingIds.has(n.node_id));
            if (!emptyNodes.length) continue;
            // Pick the shallowest empty node
            emptyNodes.sort((a, b) => (a.depth || 0) - (b.depth || 0));
            const node = emptyNodes[0];
            result.push({
                node_id: node.node_id,
                graph_id: graph.graph_id,
                title: node.title,
                feed_id: graph.feed_id,
                feed_name: subjectMap[graph.feed_id]?.feed_name || null
            });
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
        // Update widget status
        await widget.update({
            status: 'completed',
            score: score || 0,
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
            // Fetch course progress for nodes that have lessons
            const postIds = graph.nodes.filter(n => n.post_id).map(n => n.post_id);
            if (postIds.length > 0) {
                const courseProgressRecords = await CourseProgress.findAll({
                    where: { post_id: postIds, user_id: userId },
                    attributes: ['post_id', 'current_part', 'completed_parts', 'is_completed']
                });
                const cpByPostId = {};
                for (const cp of courseProgressRecords) cpByPostId[cp.post_id] = cp;
                for (const node of graph.nodes) {
                    if (node.post_id && cpByPostId[node.post_id] && progressMap[node.node_id]) {
                        const cp = cpByPostId[node.post_id];
                        // Get part_count from the lesson content
                        const post = await Posts.findByPk(node.post_id, { attributes: ['lesson_content'] });
                        const partCount = post?.lesson_content?.part_count || 0;
                        progressMap[node.node_id].course_progress = {
                            current_part: cp.current_part,
                            completed_parts: cp.completed_parts?.length || 0,
                            total_parts: partCount,
                            is_completed: cp.is_completed
                        };
                    }
                }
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
