import { Posts, KnowledgeNodes } from '../../models/relationships.js';
import { CONCEPTS_RULE, LATEX_RULE, NO_EMOJI_RULE, SECTION_TYPES_DOC, STRUCTURE_RULES, WIKIPEDIA_LINKS_RULE, WRITING_STYLE_DOC } from './lessonPrompts.js';
import { v4 } from 'uuid';

const GRAPH_SYSTEM_PROMPT = `Generate educational JSON lessons. The JSON response MUST include a top-level "concepts" array — this is mandatory, not optional. Advanced difficulty. Body: 1-2 short paragraphs (3-4 sentences each), plain text, no markdown except Wikipedia links.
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

export const generateLessonFromNode = async ({ grok, node, feedId, channelId, isPrivate = false, callGrok, logPrefix = '[lesson]'
}) => {
    try {
        const userPrompt = `"${node.title}"
{"title":"...","sections":[<5 sections: mix of content, video where appropriate, quiz — LAST section MUST be takeaways>],"further_learning":[{"title":"...","description":"..."}],"concepts":["specific concept 1","specific concept 2","..."]}`;
        const { parsed: lesson } = await callGrok({
            client: grok,
            systemPrompt: GRAPH_SYSTEM_PROMPT,
            userPrompt,
            imageAttachment: null,
            maxTokensOverride: 6000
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
