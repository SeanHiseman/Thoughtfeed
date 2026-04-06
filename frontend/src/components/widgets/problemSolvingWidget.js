import api from '../../api';
import { MathText } from '../mathText';
import MembershipModal from '../modals/membershipModal';
import { FaCheckCircle, FaLightbulb } from 'react-icons/fa';
import { useCallback, useState } from 'react';
import '../../css/stemWidget.css';

const ProblemSolvingWidget = ({ widget, onComplete }) => {
    const data = widget.widget_data;
    const user = JSON.parse(localStorage.getItem('user') || '{}');
    const hasMembership = user?.has_membership;
    const [answers, setAnswers] = useState([]);
    const [completed, setCompleted] = useState(false);
    const [grading, setGrading] = useState(null);
    const [loading, setLoading] = useState(!data.problem);
    const [problem, setProblem] = useState(data.problem ? data : null);
    const [showHints, setShowHints] = useState({});
    const [showMembershipModal, setShowMembershipModal] = useState(false);
    const [submitting, setSubmitting] = useState(false);

    // Generate problem on first interaction
    const generateProblem = useCallback(async () => {
        if (problem) return;
        setLoading(true);
        try {
            const res = await api.post('/widget/generate_problem', {
                widgetId: widget.widget_id,
                subjectName: widget.feed_name || '',
                topicName: widget.channel_name || ''
            });
            if (res.data?.success) {
                setProblem(res.data.problem);
                setAnswers(new Array(res.data.problem.steps?.length || 0).fill(''));
            }
        } catch (err) {
            console.error('Generate problem error:', err);
        } finally {
            setLoading(false);
        }
    }, [problem, widget.widget_id, widget.feed_name, widget.channel_name]);

    // Auto-generate on mount if not already generated
    useState(() => {
        if (!data.problem) generateProblem();
        else setAnswers(new Array(data.steps?.length || 0).fill(''));
    });

    const toggleHint = (idx) => {
        setShowHints(prev => ({ ...prev, [idx]: !prev[idx] }));
    };

    const updateAnswer = (idx, value) => {
        setAnswers(prev => {
            const copy = [...prev];
            copy[idx] = value;
            return copy;
        });
    };

    const handleSubmit = useCallback(async () => {
        if (!hasMembership) { setShowMembershipModal(true); return; }
        if (submitting || completed) return;
        const hasAnswer = answers.some(a => a.trim());
        if (!hasAnswer) return;

        setSubmitting(true);
        window.dispatchEvent(new CustomEvent('lessonInteraction', { detail: { post_id: widget.widget_id } }));
        try {
            const res = await api.post('/widget/grade_response', {
                widgetId: widget.widget_id,
                answers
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
    }, [hasMembership, submitting, completed, answers, widget.widget_id, onComplete]);

    if (loading) {
        return (
            <div className="stem-widget">
                <p className="stem-widget-loading">Creating problem...</p>
            </div>
        );
    }

    if (!problem) {
        return (
            <div className="stem-widget">
                <p className="stem-widget-loading">Could not load problem.</p>
            </div>
        );
    }

    const steps = problem.steps || [];

    return (
        <div className="stem-widget">
            <p className="stem-widget-problem"><MathText text={problem.problem} /></p>
            <div className="stem-widget-steps">
                {steps.map((step, idx) => {
                    const stepGrade = grading?.step_scores?.[idx];
                    return (
                        <div key={idx} className={`stem-widget-step ${stepGrade ? (stepGrade.correct ? 'step-correct' : 'step-incorrect') : ''}`}>
                            <div className="stem-widget-step-header">
                                <span className="stem-widget-step-num">Step {idx + 1}</span>
                                {step.hint && !completed && (
                                    <button className="stem-widget-hint-btn" onClick={() => toggleHint(idx)} title="Show hint">
                                        <FaLightbulb />
                                    </button>
                                )}
                                {stepGrade && (
                                    <span className={`stem-widget-step-result ${stepGrade.correct ? 'correct' : 'incorrect'}`}>
                                        {stepGrade.correct ? 'Correct' : 'Incorrect'}
                                    </span>
                                )}
                            </div>
                            <p className="stem-widget-step-instruction"><MathText text={step.instruction} /></p>
                            {showHints[idx] && step.hint && (
                                <p className="stem-widget-hint"><MathText text={step.hint} /></p>
                            )}
                            {completed ? (
                                <div className="stem-widget-step-review">
                                    <p className="stem-widget-your-answer">Your answer: {answers[idx] || '(empty)'}</p>
                                    {!stepGrade?.correct && <p className="stem-widget-expected">Expected: <MathText text={step.expected} /></p>}
                                    {stepGrade?.feedback && <p className="stem-widget-step-feedback">{stepGrade.feedback}</p>}
                                </div>
                            ) : (
                                <textarea
                                    className="stem-widget-input"
                                    value={answers[idx] || ''}
                                    onChange={e => updateAnswer(idx, e.target.value)}
                                    placeholder="Your answer..."
                                    rows={2}
                                />
                            )}
                        </div>
                    );
                })}
            </div>
            {completed && grading ? (
                <div className="stem-widget-result">
                    <div className="stem-widget-result-header">
                        <FaCheckCircle className="stem-widget-result-icon" />
                        <span>Score: {Math.round((grading.overall || 0) * 100)}%</span>
                    </div>
                    {grading.feedback && <p className="stem-widget-feedback">{grading.feedback}</p>}
                </div>
            ) : (
                <button
                    className="stem-widget-submit-btn"
                    onClick={handleSubmit}
                    disabled={submitting || !answers.some(a => a.trim())}
                >
                    {submitting ? 'Grading...' : <span>Submit answers <span className="xp-hint">+5 XP</span></span>}
                </button>
            )}
            {showMembershipModal && (
                <MembershipModal
                    isOpen={showMembershipModal}
                    message="Get membership to submit answers and receive feedback."
                    onClose={() => setShowMembershipModal(false)}
                />
            )}
        </div>
    );
};

export default ProblemSolvingWidget;
