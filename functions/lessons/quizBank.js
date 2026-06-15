import { v4 } from 'uuid';
import { Op } from 'sequelize';
import { FeedWidgets, WidgetBank } from '../../models/relationships.js';

// Wrong answers resurface in the feed after this delay (matches /widget/submit spacing).
const WRONG_REVIEW_DELAY_MS = 24 * 60 * 60 * 1000;

// Build the widget_data for a standalone_quiz bank entry from a generation-schema
// question (q.correct is the 0-based option index for multiple choice).
const buildBankWidgetData = (q, sourceLessonTitle = '', sourceContent = null) => ({
    concepts: q.concepts || [],
    explanation: q.explanation || '',
    question: q.question,
    source_content: sourceContent,
    source_lesson_title: sourceLessonTitle,
    ...(q.format === 'input'
        ? { format: 'input', accepted_answers: q.accepted_answers || [] }
        : { correct: q.correct, options: q.options || [] })
});

// Record the quiz questions a learner actually answered inside a lesson so the feed
// serves the *remaining* bank questions instead of repeating what they've already seen.
// Correct answers are stored as mastered; wrong ones as pending so they resurface later.
// `items` are enriched questionResults: { question, concepts, correct, format, options,
// correct_index, accepted_answers, explanation, source_content }.
const registerAnsweredQuizQuestions = async (userId, post, items) => {
    const answered = (items || []).filter(it => it && it.question);
    if (!answered.length) return;
    const postId = post.post_id;
    // Bank entries are usually created at lesson-generation time — reuse them by question
    // text so the bank_id matches what the feed builder computes (key: source_post_id + question).
    const existing = await WidgetBank.findAll({
        where: { source_post_id: postId, widget_type: 'standalone_quiz' },
        raw: true
    });
    const bankByQuestion = {};
    for (const b of existing) {
        // raw rows may return widget_data as a JSON string (e.g. SQLite) — parse to read the question.
        const wd = typeof b.widget_data === 'string' ? JSON.parse(b.widget_data) : b.widget_data;
        if (wd?.question) bankByQuestion[wd.question] = { ...b, widget_data: wd };
    }

    const newBank = [];
    const feedRows = [];
    const now = new Date();
    const seen = new Set();
    for (const it of answered) {
        if (seen.has(it.question)) continue;
        seen.add(it.question);
        let bank = bankByQuestion[it.question];
        if (!bank) {
            const widgetData = buildBankWidgetData(
                {
                    question: it.question,
                    concepts: it.concepts,
                    explanation: it.explanation,
                    format: it.format,
                    options: it.options,
                    accepted_answers: it.accepted_answers,
                    correct: it.correct_index
                },
                post.title || '',
                it.source_content || null
            );
            bank = {
                bank_id: v4(),
                source_post_id: postId,
                widget_type: 'standalone_quiz',
                feed_id: post.feed_id || null,
                channel_id: post.channel_id || null,
                widget_data: widgetData
            };
            newBank.push(bank);
            bankByQuestion[it.question] = bank;
        }
        feedRows.push({
            widget_id: v4(),
            user_id: userId,
            widget_type: 'standalone_quiz',
            source_post_id: postId,
            content_id: bank.bank_id,
            channel_id: bank.channel_id || post.channel_id || null,
            feed_id: bank.feed_id || post.feed_id || null,
            widget_data: bank.widget_data,
            status: it.correct ? 'mastered' : 'pending',
            completed_at: it.correct ? now : null,
            next_review_at: it.correct ? null : new Date(now.getTime() + WRONG_REVIEW_DELAY_MS),
            score: it.correct ? 1 : 0
        });
    }
    if (newBank.length) await WidgetBank.bulkCreate(newBank, { ignoreDuplicates: true });
    // Don't create a second feed row for a bank entry the learner already has.
    const existingFw = await FeedWidgets.findAll({
        where: { user_id: userId, content_id: { [Op.in]: feedRows.map(r => r.content_id) } },
        attributes: ['content_id'],
        raw: true
    });
    const have = new Set(existingFw.map(r => r.content_id));
    const toCreate = feedRows.filter(r => !have.has(r.content_id));
    if (toCreate.length) await FeedWidgets.bulkCreate(toCreate, { ignoreDuplicates: true });
};

export { buildBankWidgetData, registerAnsweredQuizQuestions };
