import api from '../../api';
import { MathText } from '../mathText';
import MembershipModal from '../modals/membershipModal';
import { FaCheckCircle } from 'react-icons/fa';
import { useCallback, useState } from 'react';
import '../../css/humanitiesWidget.css';

const DiscussionWidget = ({ widget, onComplete }) => {
    const data = widget.widget_data;
    const user = JSON.parse(localStorage.getItem('user') || '{}');
    const hasMembership = user?.has_membership;
    const [completed, setCompleted] = useState(false);
    const [discussion, setDiscussion] = useState(data.passage ? data : null);
    const [grading, setGrading] = useState(null);
    const [loading, setLoading] = useState(!data.passage);
    const [response, setResponse] = useState('');
    const [showMembershipModal, setShowMembershipModal] = useState(false);
    const [submitting, setSubmitting] = useState(false);

    const minWords = data.min_words || 30;
    const maxWords = data.max_words || 300;
    const wordCount = response.trim() ? response.trim().split(/\s+/).length : 0;
    const canSubmit = wordCount >= minWords && wordCount <= maxWords;

    // Generate discussion on mount if not already generated
    const generateDiscussion = useCallback(async () => {
        if (discussion) return;
        setLoading(true);
        try {
            const res = await api.post('/widget/generate_discussion', {
                widgetId: widget.widget_id,
                subjectName: widget.feed_name || '',
                topicName: widget.channel_name || ''
            });
            if (res.data?.success) {
                setDiscussion(res.data.discussion);
            }
        } catch (err) {
            console.error('Generate discussion error:', err);
        } finally {
            setLoading(false);
        }
    }, [discussion, widget.widget_id, widget.feed_name, widget.channel_name]);

    useState(() => {
        if (!data.passage) generateDiscussion();
    });

    const handleSubmit = useCallback(async () => {
        if (!hasMembership) { setShowMembershipModal(true); return; }
        if (submitting || completed || !canSubmit) return;

        setSubmitting(true);
        window.dispatchEvent(new CustomEvent('lessonInteraction', { detail: { post_id: widget.widget_id } }));
        try {
            const res = await api.post('/widget/grade_response', {
                widgetId: widget.widget_id,
                response
            });
            if (res.data?.success) {
                setCompleted(true);
                setGrading(res.data.grading);
                if (onComplete) onComplete({ score: res.data.score, grading: res.data.grading });
            }
        } catch (err) {
            console.error('Grade error:', err);
        } finally {
            setSubmitting(false);
        }
    }, [hasMembership, submitting, completed, canSubmit, response, widget.widget_id, onComplete]);

    if (loading) {
        return (
            <div className="hum-widget">
                <p className="hum-widget-loading">Creating discussion prompt...</p>
            </div>
        );
    }

    if (!discussion) {
        return (
            <div className="hum-widget">
                <p className="hum-widget-loading">Could not load discussion.</p>
            </div>
        );
    }

    return (
        <div className="hum-widget">
            <blockquote className="hum-widget-passage"><MathText text={discussion.passage} /></blockquote>
            <p className="hum-widget-question"><MathText text={discussion.question} /></p>
            {completed && grading ? (
                <div className="hum-widget-result">
                    <div className="hum-widget-result-header">
                        <FaCheckCircle className="hum-widget-result-icon" />
                        <span>Score: {Math.round((grading.overall || 0) * 100)}%</span>
                    </div>
                    {grading.feedback && <p className="hum-widget-feedback">{grading.feedback}</p>}
                    {grading.scores && (
                        <div className="hum-widget-scores">
                            {Object.entries(grading.scores).map(([category, score]) => (
                                <div key={category} className="hum-widget-score-row">
                                    <span className="hum-widget-score-label">{category}</span>
                                    <div className="hum-widget-score-bar">
                                        <div className="hum-widget-score-fill" style={{ width: `${Math.round(score * 100)}%` }} />
                                    </div>
                                    <span className="hum-widget-score-value">{Math.round(score * 100)}%</span>
                                </div>
                            ))}
                        </div>
                    )}
                    <div className="hum-widget-your-response">
                        <p className="hum-widget-your-response-label">Your response:</p>
                        <p className="hum-widget-your-response-text">{response}</p>
                    </div>
                </div>
            ) : (
                <div className="hum-widget-input-area">
                    <textarea
                        className="hum-widget-input"
                        value={response}
                        onChange={e => setResponse(e.target.value)}
                        placeholder="Write your response..."
                        rows={5}
                    />
                    <div className="hum-widget-input-footer">
                        <span className={`hum-widget-word-count ${wordCount < minWords ? 'too-few' : wordCount > maxWords ? 'too-many' : ''}`}>
                            {wordCount}/{minWords}-{maxWords} words
                        </span>
                        <button
                            className="hum-widget-submit-btn"
                            onClick={handleSubmit}
                            disabled={submitting || !canSubmit}
                        >
                            {submitting ? 'Grading...' : <span>Submit <span className="xp-hint">+5 XP</span></span>}
                        </button>
                    </div>
                </div>
            )}
            {showMembershipModal && (
                <MembershipModal
                    isOpen={showMembershipModal}
                    message="Get membership to submit responses and receive feedback."
                    onClose={() => setShowMembershipModal(false)}
                />
            )}
        </div>
    );
};

export default DiscussionWidget;
