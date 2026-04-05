import api from '../../api';
import ConversationWidget from './conversationWidget';
import DiscussionWidget from './discussionWidget';
import ProblemSolvingWidget from './problemSolvingWidget';
import QuizQuestion from './quizQuestion';
import { FaCheckCircle } from 'react-icons/fa';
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
    tech_problem:          'Technology',
};

const CONVERSATION_TYPES = new Set(['conversation_practice', 'health_practice']);
const DISCUSSION_TYPES   = new Set(['arts_critique', 'discussion_prompt', 'geo_analysis', 'law_analysis', 'social_analysis']);
const PROBLEM_TYPES      = new Set(['business_case', 'problem_solving', 'tech_problem']);

const WidgetCard = ({ widget }) => {
    const [completed, setCompleted] = useState(false);

    const handleConversationComplete = useCallback(() => {
        setCompleted(true);
        window.dispatchEvent(new CustomEvent('lessonInteraction', { detail: { post_id: widget.widget_id } }));
    }, [widget.widget_id]);

    const handleQuizAnswer = useCallback(async (result) => {
        setCompleted(true);
        window.dispatchEvent(new CustomEvent('lessonInteraction', { detail: { post_id: widget.widget_id } }));
        try {
            await api.post('/widget/submit', {
                widget_id: widget.widget_id,
                score: result.correct ? 1 : 0,
                total: 1,
                questionResults: [{ concepts: result.concepts, correct: result.correct }]
            });
        } catch (err) {
            console.error('[widgetCard] submit error:', err.message);
        }
    }, [widget.widget_id]);

    const data = widget.widget_data;
    const typeLabel = WIDGET_TYPE_LABELS[widget.widget_type] || widget.widget_type;

    return (
        <div className={`widget-card ${completed ? 'widget-completed' : ''}`}>
            <div className="widget-card-header">
                {widget.feed_photo && (
                    <img
                        className="widget-card-photo"
                        src={widget.feed_photo}
                        onError={e => e.currentTarget.src = '/media/site_images/blank-profile.png'}
                    />
                )}
                <div className="widget-card-meta">
                    <span className="widget-card-subject">{widget.feed_name}</span>
                    <span className="widget-card-type">{typeLabel}</span>
                </div>
                {completed && <FaCheckCircle className="widget-card-done-icon" />}
            </div>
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
                    <QuizQuestion
                        concepts={data.concepts}
                        correct={data.correct}
                        explanation={data.explanation}
                        onAnswer={handleQuizAnswer}
                        options={data.options}
                        question={data.question}
                    />
                )}
            </div>
        </div>
    );
};

export default WidgetCard;
