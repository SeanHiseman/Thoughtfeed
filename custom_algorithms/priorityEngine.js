import { LessonConcepts, UserConceptMastery } from '../models/relationships.js';
import { Op } from 'sequelize';

/** Exponential decay: half-life ~23 days (lambda = 0.03) */
const calcEffective = (mastery, lastTestedAt) => {
    if (!lastTestedAt) return 0;
    const days = (Date.now() - new Date(lastTestedAt).getTime()) / (1000 * 60 * 60 * 24);
    return mastery * Math.exp(-0.03 * days);
};

/**
 * Score and re-sort lesson posts by concept mastery priority.
 * Only operates on lesson posts (is_lesson=true). Non-lesson posts keep original order.
 * In-progress courses always sort above everything else.
 *
 * @param {Array} posts - posts already fetched and enriched with course_progress
 * @param {string} userId - the authenticated user's user_id
 * @returns {Array} re-sorted posts
 */
export async function scoreLessonPriority(posts, userId) {
    if (!userId || !posts.length) return posts;

    const lessonPosts = posts.filter(p => p.is_lesson);
    const nonLessonPosts = posts.filter(p => !p.is_lesson);
    if (!lessonPosts.length) return posts;

    const postIds = lessonPosts.map(p => p.post_id);

    // Two queries: user mastery + lesson-concept mappings for this batch
    const [masteryRows, lcRows] = await Promise.all([
        UserConceptMastery.findAll({
            where: { user_id: userId },
            attributes: ['concept_id', 'mastery', 'last_tested_at'],
            raw: true
        }),
        LessonConcepts.findAll({
            where: { post_id: { [Op.in]: postIds } },
            attributes: ['post_id', 'concept_id'],
            raw: true
        })
    ]);

    // Build mastery lookup: concept_id -> { mastery, last_tested_at }
    const masteryMap = new Map();
    for (const row of masteryRows) {
        masteryMap.set(row.concept_id, row);
    }

    // Build post -> concepts lookup
    const postConceptsMap = new Map();
    for (const row of lcRows) {
        if (!postConceptsMap.has(row.post_id)) postConceptsMap.set(row.post_id, []);
        postConceptsMap.get(row.post_id).push(row.concept_id);
    }

    // Score each lesson post
    for (const post of lessonPosts) {
        const conceptIds = postConceptsMap.get(post.post_id);

        if (!conceptIds || !conceptIds.length) {
            // Legacy lesson with no concepts extracted — default mid-priority
            post._priority = 0.5;
            continue;
        }

        let totalScore = 0;
        for (const cid of conceptIds) {
            const m = masteryMap.get(cid);
            let baseScore;

            if (!m) {
                // Never tested — new material, high priority
                baseScore = 1.0;
            } else {
                const effective = calcEffective(m.mastery, m.last_tested_at);
                if (effective < 0.5) baseScore = 0.9;       // weak
                else if (effective < 0.7) baseScore = 0.6;   // moderate
                else baseScore = 0.2;                         // strong

                // Decay bonus: if stored mastery is decaying, boost priority
                const decayBonus = (m.mastery - effective) * 2.0;
                baseScore = Math.min(1.0, baseScore + decayBonus);
            }
            totalScore += baseScore;
        }
        post._priority = totalScore / conceptIds.length;
    }

    // Sort: in-progress courses first, then by priority descending
    lessonPosts.sort((a, b) => {
        const aInProgress = a.course_progress && !a.course_progress.is_completed ? 1 : 0;
        const bInProgress = b.course_progress && !b.course_progress.is_completed ? 1 : 0;
        if (aInProgress !== bInProgress) return bInProgress - aInProgress;
        return (b._priority || 0) - (a._priority || 0);
    });

    // Clean up internal field
    for (const post of lessonPosts) {
        delete post._priority;
    }

    return [...lessonPosts, ...nonLessonPosts];
}
