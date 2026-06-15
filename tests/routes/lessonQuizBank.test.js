import { v4 as uuidv4 } from 'uuid';
import { createTestUser } from '../helpers.js';
import { FeedWidgets, WidgetBank } from '../../models/relationships.js';
import { buildBankWidgetData, registerAnsweredQuizQuestions } from '../../functions/lessons/quizBank.js';

// SQLite returns JSON columns as strings under raw:true.
const parseData = (d) => (typeof d === 'string' ? JSON.parse(d) : d);

describe('buildBankWidgetData', () => {
    test('builds multiple-choice widget_data with options and correct index', () => {
        const data = buildBankWidgetData(
            { question: 'Q1', concepts: ['c'], explanation: 'because', options: ['a', 'b', 'c', 'd'], correct: 2 },
            'Lesson Title',
            'source text'
        );
        expect(data).toMatchObject({
            question: 'Q1',
            concepts: ['c'],
            explanation: 'because',
            options: ['a', 'b', 'c', 'd'],
            correct: 2,
            source_content: 'source text',
            source_lesson_title: 'Lesson Title'
        });
        expect(data.format).toBeUndefined();
    });

    test('builds short-input widget_data with accepted_answers', () => {
        const data = buildBankWidgetData(
            { question: 'When?', format: 'input', accepted_answers: ['1453'] },
            'Lesson Title'
        );
        expect(data).toMatchObject({ format: 'input', accepted_answers: ['1453'], source_content: null });
        expect(data.options).toBeUndefined();
    });
});

describe('registerAnsweredQuizQuestions', () => {
    let user;
    let post;
    beforeEach(async () => {
        user = await createTestUser();
        post = { post_id: uuidv4(), feed_id: user.feed_id, channel_id: user.channel_id, title: 'Photosynthesis' };
    });

    const mcq = (over = {}) => ({
        question: 'What gas is released?',
        concepts: ['photosynthesis'],
        correct: true,
        format: null,
        options: ['oxygen', 'nitrogen', 'argon', 'helium'],
        correct_index: 0,
        explanation: 'Plants release oxygen.',
        source_content: 'Plants convert CO2 into oxygen.',
        ...over
    });

    test('records a correct answer as a mastered feed widget and creates a bank entry', async () => {
        await registerAnsweredQuizQuestions(user.user_id, post, [mcq()]);

        const banks = await WidgetBank.findAll({ where: { source_post_id: post.post_id }, raw: true });
        expect(banks).toHaveLength(1);
        const wd = parseData(banks[0].widget_data);
        expect(wd.question).toBe('What gas is released?');
        expect(wd.source_content).toBe('Plants convert CO2 into oxygen.');

        const widgets = await FeedWidgets.findAll({ where: { user_id: user.user_id }, raw: true });
        expect(widgets).toHaveLength(1);
        expect(widgets[0].status).toBe('mastered');
        expect(widgets[0].completed_at).not.toBeNull();
        expect(widgets[0].next_review_at).toBeNull();
        expect(widgets[0].content_id).toBe(banks[0].bank_id);
    });

    test('records a wrong answer as pending with a future review time', async () => {
        await registerAnsweredQuizQuestions(user.user_id, post, [mcq({ correct: false })]);

        const widgets = await FeedWidgets.findAll({ where: { user_id: user.user_id }, raw: true });
        expect(widgets).toHaveLength(1);
        expect(widgets[0].status).toBe('pending');
        expect(widgets[0].completed_at).toBeNull();
        expect(new Date(widgets[0].next_review_at).getTime()).toBeGreaterThan(Date.now());
    });

    test('reuses an existing bank entry instead of creating a duplicate', async () => {
        const bankId = uuidv4();
        await WidgetBank.create({
            bank_id: bankId,
            source_post_id: post.post_id,
            widget_type: 'standalone_quiz',
            feed_id: post.feed_id,
            channel_id: post.channel_id,
            widget_data: { question: 'What gas is released?', options: ['oxygen', 'nitrogen', 'argon', 'helium'], correct: 0, concepts: ['photosynthesis'] }
        });

        await registerAnsweredQuizQuestions(user.user_id, post, [mcq()]);

        const banks = await WidgetBank.findAll({ where: { source_post_id: post.post_id }, raw: true });
        expect(banks).toHaveLength(1);
        const widgets = await FeedWidgets.findAll({ where: { user_id: user.user_id }, raw: true });
        expect(widgets[0].content_id).toBe(bankId);
    });

    test('does not create a second feed widget for a question already recorded', async () => {
        await registerAnsweredQuizQuestions(user.user_id, post, [mcq()]);
        await registerAnsweredQuizQuestions(user.user_id, post, [mcq({ correct: false })]);

        const widgets = await FeedWidgets.findAll({ where: { user_id: user.user_id }, raw: true });
        expect(widgets).toHaveLength(1);
    });

    test('skips items without a question (e.g. written answers)', async () => {
        await registerAnsweredQuizQuestions(user.user_id, post, [{ concepts: ['x'], correct: true }]);
        const widgets = await FeedWidgets.findAll({ where: { user_id: user.user_id }, raw: true });
        expect(widgets).toHaveLength(0);
    });
});
