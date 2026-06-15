import { Op } from 'sequelize';
import { Concepts, FeedChannels, Feeds, KnowledgeNodes, LessonConcepts, LessonScores, Posts, UserConceptMastery, UserLessonHistory } from '../../models/relationships.js';
import { enrichPosts } from '../enrichPosts.js';

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Build spaced-repetition feed items for a user:
 *   - "review" items: lessons the user has completed that teach a concept now due
 *     for review (next_review_at has passed).
 *   - "revisit" items: lessons the user dismissed at least resurfaceAfterDays ago and
 *     has not since completed.
 * Returns an array of feed items shaped like the lessons_queue 'lesson' items, with the
 * extra fields is_review, review_reason and review_concepts. Newest-due first, capped at limit.
 */
export const getDueReviewItems = async (userId, viewerId, { limit = 5, resurfaceAfterDays = 3 } = {}) => {
    if (!userId) return [];
    const now = new Date();

    // 1. Concepts that are due, mapped to a completed lesson that teaches them.
    const dueMastery = await UserConceptMastery.findAll({
        where: { user_id: userId, next_review_at: { [Op.lte]: now } },
        order: [['next_review_at', 'ASC']],
        attributes: ['concept_id'],
        limit: limit * 4,
        raw: true
    });
    const reviewConceptsByPost = new Map(); // post_id -> Set(concept name)
    const dueConceptIds = dueMastery.map(m => m.concept_id);
    if (dueConceptIds.length) {
        const [conceptRows, links] = await Promise.all([
            Concepts.findAll({ where: { concept_id: { [Op.in]: dueConceptIds } }, attributes: ['concept_id', 'name'], raw: true }),
            LessonConcepts.findAll({ where: { concept_id: { [Op.in]: dueConceptIds } }, attributes: ['post_id', 'concept_id'], raw: true })
        ]);
        const conceptNameById = {};
        for (const c of conceptRows) conceptNameById[c.concept_id] = c.name;
        const linkPostIds = [...new Set(links.map(l => l.post_id))];
        // Only resurface lessons the user has actually completed before.
        const completed = linkPostIds.length
            ? await LessonScores.findAll({ where: { user_id: userId, post_id: { [Op.in]: linkPostIds } }, attributes: ['post_id'], raw: true })
            : [];
        const completedSet = new Set(completed.map(c => c.post_id));
        for (const link of links) {
            if (!completedSet.has(link.post_id)) continue;
            if (!reviewConceptsByPost.has(link.post_id)) reviewConceptsByPost.set(link.post_id, new Set());
            const name = conceptNameById[link.concept_id];
            if (name) reviewConceptsByPost.get(link.post_id).add(name);
        }
    }
    const reviewPostIds = [...reviewConceptsByPost.keys()].slice(0, limit);

    // 2. Dismissed lessons old enough to resurface and not since completed.
    const remaining = limit - reviewPostIds.length;
    let revisitPostIds = [];
    if (remaining > 0) {
        const cutoff = new Date(now.getTime() - resurfaceAfterDays * DAY_MS);
        const dismissed = await UserLessonHistory.findAll({
            where: { user_id: userId, action: 'dismissed', created_at: { [Op.lte]: cutoff } },
            attributes: ['post_id'],
            order: [['created_at', 'ASC']],
            raw: true
        });
        const candidateIds = [...new Set(dismissed.map(d => d.post_id))].filter(id => !reviewConceptsByPost.has(id));
        if (candidateIds.length) {
            const [completedRows, completedAgain] = await Promise.all([
                UserLessonHistory.findAll({ where: { user_id: userId, action: 'completed', post_id: { [Op.in]: candidateIds } }, attributes: ['post_id'], raw: true }),
                LessonScores.findAll({ where: { user_id: userId, post_id: { [Op.in]: candidateIds } }, attributes: ['post_id'], raw: true })
            ]);
            const done = new Set([...completedRows, ...completedAgain].map(r => r.post_id));
            revisitPostIds = candidateIds.filter(id => !done.has(id)).slice(0, remaining);
        }
    }

    const allPostIds = [...reviewPostIds, ...revisitPostIds];
    if (!allPostIds.length) return [];

    // 3. Load the posts (must still exist and be lessons) and their graph nodes.
    const [rawPosts, nodes] = await Promise.all([
        Posts.findAll({
            where: { post_id: { [Op.in]: allPostIds }, is_lesson: true },
            include: [
                { model: Feeds, as: 'poster' },
                { model: FeedChannels, as: 'parentChannel', include: [{ model: Feeds }] }
            ]
        }),
        KnowledgeNodes.findAll({ where: { post_id: { [Op.in]: allPostIds } }, attributes: ['post_id', 'node_id', 'graph_id', 'depth'], raw: true })
    ]);
    const posts = await enrichPosts(rawPosts, viewerId, [
        { model: Feeds, as: 'poster' },
        { model: FeedChannels, as: 'parentChannel', include: [{ model: Feeds }] }
    ], { includeVotes: false });
    const postMap = {};
    for (const p of posts) postMap[p.post_id] = p;
    const nodeByPost = {};
    for (const n of nodes) nodeByPost[n.post_id] = n;

    const buildItem = (postId, reason) => {
        const post = postMap[postId];
        if (!post) return null;
        const node = nodeByPost[postId];
        return {
            feed_item_type: 'lesson',
            ...post,
            lesson_content: undefined,
            node_id: node?.node_id || null,
            node_depth: node?.depth || 0,
            graph_id: node?.graph_id || null,
            node_status: 'completed',
            has_upvoted: false,
            has_downvoted: false,
            is_review: true,
            review_reason: reason,
            review_concepts: reviewConceptsByPost.has(postId) ? [...reviewConceptsByPost.get(postId)] : []
        };
    };

    const items = [];
    for (const id of reviewPostIds) { const it = buildItem(id, 'review'); if (it) items.push(it); }
    for (const id of revisitPostIds) { const it = buildItem(id, 'revisit'); if (it) items.push(it); }
    return items;
};
