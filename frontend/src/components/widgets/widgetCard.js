import api from '../../api';
import ConversationWidget from './conversationWidget';
import DiscussionWidget from './discussionWidget';
import ProblemSolvingWidget from './problemSolvingWidget';
import QuizQuestion from './quizQuestion';
import { FaCheckCircle } from 'react-icons/fa';
import { useCallback, useState } from 'react';
import '../../css/widgetCard.css';

const WidgetCard = ({ widget }) => {
    const [completed, setCompleted] = useState(false);

    const handleConversationComplete = useCallback(() => {
        setCompleted(true);
    }, []);

    const handleQuizAnswer = useCallback(async (result) => {
        setCompleted(true);
        // Mark widget as interacted so it won't be dismissed on scroll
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
                    <span className="widget-card-type">
                        {widget.widget_type === 'conversation_practice' ? 'Conversation practice'
                            : widget.widget_type === 'discussion_prompt' ? 'Discussion'
                            : widget.widget_type === 'problem_solving' ? 'Problem solving'
                            : widget.widget_type === 'standalone_quiz' ? 'Quick quiz'
                            : widget.widget_type}
                    </span>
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
                {widget.widget_type === 'conversation_practice' && (
                    <ConversationWidget
                        onComplete={handleConversationComplete}
                        widget={widget}
                    />
                )}
                {widget.widget_type === 'discussion_prompt' && (
                    <DiscussionWidget
                        onComplete={handleConversationComplete}
                        widget={widget}
                    />
                )}
                {widget.widget_type === 'problem_solving' && (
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
