import OpenAI from 'openai';
import { FeedChannels, Feeds, Posts, KnowledgeNodes } from '../../models/relationships.js';
import { CONCEPTS_RULE, estimateTokenBudget, LATEX_RULE, LESSON_LENGTH_MAP, NO_EMOJI_RULE, SECTION_LENGTH_MAP, SECTION_TYPES_DOC, STRUCTURE_RULES, WIKIPEDIA_LINKS_RULE, WRITING_STYLE_DOC } from './lessonPrompts.js';
import { generateLessonExtras } from './audioFlashcards.js';
import { callGrok } from './api.js';
import { v4 } from 'uuid';

const grok = new OpenAI({ apiKey: process.env.XAI_API_KEY, baseURL: 'https://api.x.ai/v1' });

const NODE_SECTION_COUNT = LESSON_LENGTH_MAP['Medium'];
const NODE_SECTION_LENGTH = SECTION_LENGTH_MAP['Medium'];
const NODE_TOKEN_BUDGET = estimateTokenBudget(NODE_SECTION_COUNT, 'Medium');

const GRAPH_SYSTEM_PROMPT = `Generate educational JSON lessons. The JSON response MUST include a top-level "concepts" array — this is mandatory, not optional. Advanced difficulty. Body: ${NODE_SECTION_LENGTH}, plain text, no markdown except Wikipedia links.
${CONCEPTS_RULE}
Stay strictly within the practical domain of the topic — teach only what is directly relevant and useful to the learner for that subject.
${LATEX_RULE}
${WIKIPEDIA_LINKS_RULE}
${NO_EMOJI_RULE}
${WRITING_STYLE_DOC['Formal']}
${STRUCTURE_RULES}
${SECTION_TYPES_DOC}
For video search_query fields: use 2-4 specific words that uniquely identify the subject. Include disambiguating context.
further_learning: include 3-5 topics the learner could explore next. Each needs a short title and a 1-2 sentence description.`;

export const generateLessonFromNode = async ({ grok, node, feedId, channelId, isPrivate = false, callGrok, logPrefix = '[lesson]', attachmentContent = ''
}) => {
    try {
        const sourceSection = attachmentContent
            ? `\n\nSource material for this subject (ground the lesson in this content where relevant):\n---\n${attachmentContent.slice(0, 6000)}\n---`
            : '';
        const userPrompt = `"${node.title}"${sourceSection}
{"title":"...","sections":[<${NODE_SECTION_COUNT} sections: mix of content, video where appropriate, quiz — LAST section MUST be takeaways>],"further_learning":[{"title":"...","description":"..."}],"concepts":["specific concept 1","specific concept 2","..."]}`;
        const { parsed: lesson } = await callGrok({
            client: grok,
            systemPrompt: GRAPH_SYSTEM_PROMPT,
            userPrompt,
            imageAttachment: null,
            maxTokensOverride: NODE_TOKEN_BUDGET
        });
        if (!lesson?.sections) {
            throw new Error('Invalid lesson structure');
        }
        const postId = v4();
        await Posts.create({
            post_id: postId,
            feed_id: feedId,
            channel_id: channelId,
            poster_id: null,
            title: lesson.title || node.title,
            content: "",
            text_body: "",
            is_lesson: true,
            is_private: isPrivate,
            lesson_content: lesson,
            rank_hotness: 0.1,
            boost_amount: 1.0
        });
        await KnowledgeNodes.update(
            { post_id: postId, is_generating: false },
            { where: { node_id: node.node_id } }
        );
        generateLessonExtras(postId, lesson, lesson.title || node.title, feedId, channelId).catch(() => {});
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
    const [feed, mainChannel] = await Promise.all([
        Feeds.findByPk(feedId, { attributes: ['type'], raw: true }),
        FeedChannels.findOne({ where: { feed_id: feedId, channel_name: 'Main' }, attributes: ['channel_id'], raw: true })
    ]);
    const isPrivate = feed?.type === 'private';
    const fallbackChannelId = mainChannel?.channel_id || null;
    let processed = 0;
    let failed = 0;
    await KnowledgeNodes.update(
        { is_generating: true },
        { where: { node_id: nodes.map(n => n.node_id) } }
    );
    for (const node of nodes) {
        const postId = await generateLessonFromNode({
            grok,
            node,
            feedId,
            channelId: node.topic_id || fallbackChannelId,
            isPrivate,
            callGrok,
            logPrefix: '[batch]'
        });
        if (postId) processed++; else failed++;
    }
    return { processed, failed };
};
