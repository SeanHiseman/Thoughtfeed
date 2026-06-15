import { v4 as uuidv4 } from 'uuid';
import { createTestUser, createTestPost } from '../helpers.js';
import { Concepts, LessonConcepts, LessonScores, UserConceptMastery, UserLessonHistory } from '../../models/relationships.js';
import { nextReviewSchedule } from '../../functions/lessons/concepts.js';
import { getDueReviewItems } from '../../functions/lessons/reviewQueue.js';

const daysAgo = (n) => new Date(Date.now() - n * 24 * 60 * 60 * 1000);

describe('nextReviewSchedule', () => {
    test('resets the interval to 1 day on a miss', () => {
        const { interval } = nextReviewSchedule(30, 0.2);
        expect(interval).toBe(1);
    });

    test('grows the interval on a pass', () => {
        const { interval } = nextReviewSchedule(4, 1);
        expect(interval).toBeGreaterThan(4);
    });

    test('stronger performance lengthens the interval more', () => {
        const strong = nextReviewSchedule(4, 1).interval;
        const weak = nextReviewSchedule(4, 0.6).interval;
        expect(strong).toBeGreaterThan(weak);
    });

    test('caps the interval at 90 days', () => {
        const { interval } = nextReviewSchedule(1000, 1);
        expect(interval).toBeLessThanOrEqual(90);
    });

    test('sets next_review_at the interval ahead of now', () => {
        const now = new Date('2026-01-01T00:00:00Z');
        const { interval, nextReviewAt } = nextReviewSchedule(1, 0.8, now);
        expect(nextReviewAt.getTime()).toBe(now.getTime() + interval * 24 * 60 * 60 * 1000);
    });
});

describe('getDueReviewItems', () => {
    async function seedConceptLesson(user, { name = 'test concept', nextReviewAt, completed = true } = {}) {
        const postId = await createTestPost(user, { is_lesson: true });
        const conceptId = uuidv4();
        await Concepts.create({ concept_id: conceptId, name, slug: name.toLowerCase(), channel_id: user.channel_id });
        await LessonConcepts.create({ id: uuidv4(), post_id: postId, concept_id: conceptId });
        if (completed) {
            await LessonScores.create({ score_id: uuidv4(), post_id: postId, user_id: user.user_id, score: 8, total: 10 });
        }
        await UserConceptMastery.create({
            mastery_id: uuidv4(), user_id: user.user_id, concept_id: conceptId,
            mastery: 0.8, attempts: 1, last_tested_at: daysAgo(5),
            review_interval_days: 4, next_review_at: nextReviewAt
        });
        return { postId, conceptId };
    }

    test('surfaces a completed lesson whose concept is due for review', async () => {
        const user = await createTestUser();
        const { postId } = await seedConceptLesson(user, { nextReviewAt: daysAgo(1) });
        const items = await getDueReviewItems(user.user_id, user.feed_id);
        expect(items).toHaveLength(1);
        expect(items[0].post_id).toBe(postId);
        expect(items[0].is_review).toBe(true);
        expect(items[0].review_reason).toBe('review');
        expect(items[0].review_concepts).toContain('test concept');
    });

    test('does not surface a concept that is not yet due', async () => {
        const user = await createTestUser();
        await seedConceptLesson(user, { nextReviewAt: new Date(Date.now() + 5 * 24 * 60 * 60 * 1000) });
        const items = await getDueReviewItems(user.user_id, user.feed_id);
        expect(items).toHaveLength(0);
    });

    test('does not surface a due concept whose lesson was never completed', async () => {
        const user = await createTestUser();
        await seedConceptLesson(user, { nextReviewAt: daysAgo(1), completed: false });
        const items = await getDueReviewItems(user.user_id, user.feed_id);
        expect(items).toHaveLength(0);
    });

    test('resurfaces a dismissed lesson older than the cutoff that was not completed', async () => {
        const user = await createTestUser();
        const postId = await createTestPost(user, { is_lesson: true });
        await UserLessonHistory.create({ history_id: uuidv4(), user_id: user.user_id, post_id: postId, action: 'dismissed', created_at: daysAgo(5) });
        const items = await getDueReviewItems(user.user_id, user.feed_id);
        expect(items).toHaveLength(1);
        expect(items[0].post_id).toBe(postId);
        expect(items[0].review_reason).toBe('revisit');
    });

    test('does not resurface a recently dismissed lesson', async () => {
        const user = await createTestUser();
        const postId = await createTestPost(user, { is_lesson: true });
        await UserLessonHistory.create({ history_id: uuidv4(), user_id: user.user_id, post_id: postId, action: 'dismissed', created_at: daysAgo(1) });
        const items = await getDueReviewItems(user.user_id, user.feed_id);
        expect(items).toHaveLength(0);
    });

    test('does not resurface a dismissed lesson that has since been completed', async () => {
        const user = await createTestUser();
        const postId = await createTestPost(user, { is_lesson: true });
        await UserLessonHistory.create({ history_id: uuidv4(), user_id: user.user_id, post_id: postId, action: 'dismissed', created_at: daysAgo(5) });
        await UserLessonHistory.create({ history_id: uuidv4(), user_id: user.user_id, post_id: postId, action: 'completed', created_at: daysAgo(2) });
        const items = await getDueReviewItems(user.user_id, user.feed_id);
        expect(items).toHaveLength(0);
    });
});
