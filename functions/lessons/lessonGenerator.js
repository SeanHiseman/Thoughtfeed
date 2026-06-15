import OpenAI from 'openai';
import { FeedChannels, Feeds, KnowledgeNodes, Posts } from '../../models/relationships.js';
import { buildLessonContextNote, buildLessonSystemPrompt, buildSectionsDescriptor, estimateTokenBudget, LESSON_LENGTH_MAP, SECTION_LENGTH_MAP } from './lessonPrompts.js';
import { generateLessonExtras } from './audioFlashcards.js';
import { callGrok } from './api.js';
import { generateAndStoreNodeConcepts } from './concepts.js';
import { validateLessonSections } from './quizValidation.js';
import { v4 } from 'uuid';

const grok = new OpenAI({ apiKey: process.env.XAI_API_KEY, baseURL: 'https://api.x.ai/v1' });

const NODE_SECTION_COUNT = LESSON_LENGTH_MAP['Medium'];
const NODE_SECTION_LENGTH = SECTION_LENGTH_MAP['Medium'];
const NODE_TOKEN_BUDGET = estimateTokenBudget(NODE_SECTION_COUNT, 'Medium');

const buildGraphSystemPrompt = (difficulty = 'intermediate') =>
    buildLessonSystemPrompt({ difficulty, sectionLength: NODE_SECTION_LENGTH });

export const generateLessonFromNode = async ({ grok, node, feedId, channelId, isPrivate = false, callGrok, logPrefix = '[lesson]', attachmentContent = '', difficulty = 'intermediate', subjectName = '', topicName = '', prerequisiteNodes = [], subsequentNodes = [], prerequisiteConceptsList = [], targetConcepts = []
}) => {
    try {
        const contextNote = buildLessonContextNote({
            subjectName,
            topicName,
            targetConcepts,
            prereqTitles: prerequisiteNodes,
            prereqConcepts: prerequisiteConceptsList,
            subsequentTitles: subsequentNodes
        });
        const sourceSection = attachmentContent
            ? `\n\nSource material for this subject (ground the lesson in this content where relevant):\n---\n${attachmentContent.slice(0, 6000)}\n---`
            : '';
        const userPrompt = `"${node.title}"${contextNote}${sourceSection}
{"title":"...","sections":[${buildSectionsDescriptor(NODE_SECTION_COUNT)}],"further_learning":[{"title":"...","description":"..."}],"concepts":["specific concept 1","specific concept 2","..."]}`;
        const { parsed: lesson } = await callGrok({
            client: grok,
            systemPrompt: buildGraphSystemPrompt(difficulty),
            userPrompt,
            imageAttachment: null,
            maxTokensOverride: NODE_TOKEN_BUDGET
        });
        if (!lesson?.sections) {
            throw new Error('Invalid lesson structure');
        }
        lesson.sections = validateLessonSections(lesson.sections, ` node ${node.node_id}`);
        // The node IS the lesson: the node title is authoritative so node and lesson titles stay in sync.
        lesson.title = node.title;
        const postId = v4();
        await Promise.all([
            Posts.create({
                post_id: postId,
                feed_id: feedId,
                channel_id: channelId,
                poster_id: null,
                title: node.title,
                content: "",
                text_body: "",
                is_lesson: true,
                is_private: isPrivate,
                lesson_content: lesson,
                rank_hotness: 0.1,
                boost_amount: 1.0
            }),
            Feeds.increment('post_count', { by: 1, where: { feed_id: feedId } }),
            FeedChannels.increment('post_count', { by: 1, where: { channel_id: channelId } }),
        ]);
        await KnowledgeNodes.update(
            { post_id: postId, is_generating: false },
            { where: { node_id: node.node_id } }
        );
        generateLessonExtras(postId, lesson, node.title, feedId, channelId).catch(() => {});
        console.log(`${logPrefix} ✓ ${node.node_id} -> ${postId}`);
        return postId;
    } catch (err) {
        console.error(`${logPrefix} ✗ ${node.node_id}:`, err.message);
        await KnowledgeNodes.update(
            { is_generating: false },
            { where: { node_id: node.node_id } }
        ).catch(() => {});
        return null;
    }
};

/**
 * Generate lessons for an array of graph nodes sequentially.
 * Used by the populateGraphNodeLessons script.
 * Returns { processed, failed }.
 */
export const submitBatchJob = async (nodes, feedId, graphId) => {
    const [feed, mainChannel, allGraphNodes] = await Promise.all([
        Feeds.findByPk(feedId, { attributes: ['type', 'feed_name'], raw: true }),
        FeedChannels.findOne({ where: { feed_id: feedId, channel_name: 'Main' }, attributes: ['channel_id'], raw: true }),
        KnowledgeNodes.findAll({ where: { graph_id: graphId }, attributes: ['node_id', 'title', 'topic_id', 'prerequisites'], raw: true })
    ]);
    const isPrivate = feed?.type === 'private';
    const subjectName = feed?.feed_name || '';
    const fallbackChannelId = mainChannel?.channel_id || null;
    const nodeById = {};
    for (const n of allGraphNodes) nodeById[n.node_id] = n;
    const topicIds = [...new Set(allGraphNodes.map(n => n.topic_id).filter(Boolean))];
    const topicChannels = topicIds.length
        ? await FeedChannels.findAll({ where: { channel_id: topicIds }, attributes: ['channel_id', 'channel_name'], raw: true })
        : [];
    const topicNameMap = {};
    for (const tc of topicChannels) topicNameMap[tc.channel_id] = tc.channel_name;
    // Pre-generate concepts for all nodes before any lesson starts
    const nodeConceptsMap = await generateAndStoreNodeConcepts(graphId, allGraphNodes, subjectName, topicNameMap, grok, callGrok);
    let processed = 0;
    let failed = 0;
    await KnowledgeNodes.update(
        { is_generating: true },
        { where: { node_id: nodes.map(n => n.node_id) } }
    );
    for (const node of nodes) {
        const prereqIds = node.prerequisites || [];
        const prereqTitles = prereqIds.map(id => nodeById[id]?.title).filter(Boolean);
        const prereqConcepts = [...new Set(prereqIds.flatMap(id => nodeConceptsMap[id] || []))];
        const subsequentTitles = allGraphNodes
            .filter(n => Array.isArray(n.prerequisites) && n.prerequisites.includes(node.node_id))
            .map(n => n.title);
        const postId = await generateLessonFromNode({
            grok,
            node,
            feedId,
            channelId: node.topic_id || fallbackChannelId,
            isPrivate,
            callGrok,
            logPrefix: '[batch]',
            subjectName,
            topicName: node.topic_id ? (topicNameMap[node.topic_id] || '') : '',
            prerequisiteNodes: prereqTitles,
            subsequentNodes: subsequentTitles,
            prerequisiteConceptsList: prereqConcepts
        });
        if (postId) processed++; else failed++;
    }
    return { processed, failed };
};
