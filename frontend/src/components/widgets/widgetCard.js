import api from '../../api';
import FeedPhoto from '../common/FeedPhoto';
import ConversationWidget from './conversationWidget';
import DiscussionWidget from './discussionWidget';
import InputQuestion from './inputQuestion';
import ProblemSolvingWidget from './problemSolvingWidget';
import QuizQuestion from './quizQuestion';
import WrittenWidget from './writtenWidget';
import { FaCheckCircle, FaTimesCircle } from 'react-icons/fa';
import { useCallback, useState } from 'react';
import '../../css/widgetCard.css';

const WIDGET_TYPE_LABELS = {
    arts_critique:         'Arts critique',
    business_case:         'Business case',
    conversation_practice: 'Conversation practice',
    discussion_prompt:     'Discussion',
    geo_analysis:          'Geography',
    health_practice:       'Clinical practice',
    law_analysis:          'Legal analysis',
    problem_solving:       'Problem solving',
    social_analysis:       'Social sciences',
    standalone_quiz:       'Quick quiz',
    standalone_written:    'Written answer',
    tech_problem:          'Technology',
};

const CONVERSATION_TYPES = new Set(['conversation_practice', 'health_practice']);
const DISCUSSION_TYPES   = new Set(['arts_critique', 'discussion_prompt', 'geo_analysis', 'law_analysis', 'social_analysis']);
const PROBLEM_TYPES      = new Set(['business_case', 'problem_solving', 'tech_problem']);

const WidgetCard = ({ widget }) => {
    const [completed, setCompleted] = useState(false);
    const [needsReview, setNeedsReview] = useState(false);
    const [quizCorrect, setQuizCorrect] = useState(false);

    const handleConversationComplete = useCallback((result) => {
        const turns = result?.turnCount || 0;
        const score = result?.score ?? 0.5;
        setCompleted(true);
        setNeedsReview(score < 0.7);
        window.dispatchEvent(new CustomEvent('lessonInteraction', { detail: { post_id: widget.widget_id } }));
        api.post('/award_question_xp', { correct: true, postId: null, source: 'conversation', turns, score })
            .then(res => { if (res.data?.xpEarned) window.dispatchEvent(new CustomEvent('xpEarned', { detail: { amount: res.data.xpEarned } })); })
            .catch(() => {});
    }, [widget.widget_id]);

    const handleQuizAnswer = useCallback(async (result) => {
        setCompleted(true);
        setQuizCorrect(result.correct);
        setNeedsReview(!result.correct);
        window.dispatchEvent(new CustomEvent('lessonInteraction', { detail: { post_id: widget.widget_id } }));
        try {
            const [submitRes] = await Promise.all([
                api.post('/award_question_xp', { correct: result.correct, postId: null, source: 'widget_quiz' }),
                api.post('/widget/submit', {
                    widget_id: widget.widget_id,
                    score: result.correct ? 1 : 0,
                    total: 1,
                    questionResults: [{ concepts: result.concepts, correct: result.correct }]
                })
            ]);
            if (submitRes.data?.xpEarned) window.dispatchEvent(new CustomEvent('xpEarned', { detail: { amount: submitRes.data.xpEarned } }));
        } catch (err) {
            console.error('[widgetCard] submit error:', err.message);
        }
    }, [widget.widget_id]);

    const handleWrittenComplete = useCallback(async ({ score }) => {
        // score is 0-10 from /assess_answer; >=7 counts as mastered (matches /widget/submit threshold).
        setCompleted(true);
        setNeedsReview(score < 7);
        window.dispatchEvent(new CustomEvent('lessonInteraction', { detail: { post_id: widget.widget_id } }));
        try {
            await api.post('/widget/submit', { widget_id: widget.widget_id, score, total: 10 });
        } catch (err) {
            console.error('[widgetCard] written submit error:', err.message);
        }
    }, [widget.widget_id]);

    const data = widget.widget_data;
    const typeLabel = WIDGET_TYPE_LABELS[widget.widget_type] || widget.widget_type;
    const isQuiz = widget.widget_type === 'standalone_quiz';
    const showSuccess = completed && !needsReview;
    const showIncorrect = completed && needsReview;

    return (
        <div className={`widget-card ${showSuccess ? 'widget-completed' : showIncorrect ? 'widget-incorrect' : ''}`}>
            <div className="widget-card-header">
                {widget.feed_photo && (
                    <FeedPhoto className="small-feed-photo" photo={widget.feed_photo} />
                )}
                <div className="widget-card-meta">
                    <span className="widget-card-subject">{widget.feed_name}</span>
                    <span className="widget-card-type">{typeLabel}</span>
                </div>
                {showSuccess && <FaCheckCircle className="widget-card-done-icon" />}
                {showIncorrect && <FaTimesCircle className="widget-card-done-icon" style={{ color: 'var(--color-error)' }} />}
            </div>
            {completed && needsReview && (
                <p className="widget-card-review-notice">You'll see this again to help you improve.</p>
            )}
            {data.template_title && (
                <p className="widget-card-source">{data.template_title}</p>
            )}
            {data.source_lesson_title && !data.template_title && (
                <p className="widget-card-source">From: {data.source_lesson_title}</p>
            )}
            <div className="widget-card-body">
                {CONVERSATION_TYPES.has(widget.widget_type) && (
                    <ConversationWidget
                        onComplete={handleConversationComplete}
                        widget={widget}
                    />
                )}
                {DISCUSSION_TYPES.has(widget.widget_type) && (
                    <DiscussionWidget
                        onComplete={handleConversationComplete}
                        widget={widget}
                    />
                )}
                {PROBLEM_TYPES.has(widget.widget_type) && (
                    <ProblemSolvingWidget
                        onComplete={handleConversationComplete}
                        widget={widget}
                    />
                )}
                {widget.widget_type === 'standalone_quiz' && (
                    data.format === 'input' ? (
                        <InputQuestion
                            acceptedAnswers={data.accepted_answers}
                            concepts={data.concepts}
                            explanation={data.explanation}
                            onAnswer={handleQuizAnswer}
                            question={data.question}
                            sourceContent={data.source_content || null}
                        />
                    ) : (
                        <QuizQuestion
                            concepts={data.concepts}
                            correct={data.correct}
                            explanation={data.explanation}
                            onAnswer={handleQuizAnswer}
                            options={data.options}
                            question={data.question}
                            sourceContent={data.source_content || null}
                        />
                    )
                )}
                {widget.widget_type === 'standalone_written' && (
                    <WrittenWidget widget={widget} onComplete={handleWrittenComplete} />
                )}
            </div>
        </div>
    );
};

export default WidgetCard;
