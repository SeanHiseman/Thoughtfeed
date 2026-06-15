import { AuthContext } from '../authContext';
import { MathText } from '../mathText';
import MembershipModal from '../modals/membershipModal';
import QuizContext from './quizContext';
import api from '../../api';
import { FaCheck, FaTimes } from 'react-icons/fa';
import { useContext, useState } from 'react';

// Standalone written-answer widget: LLM-assessed short answer. Shown to everyone; free users
// are prompted to upgrade when they try to answer. Calls /assess_answer for grading + XP, then
// reports the 0-10 score to the parent (which records mastery via /widget/submit).
const WrittenWidget = ({ widget, onComplete }) => {
    const { user } = useContext(AuthContext) || {};
    const data = widget.widget_data;
    const [value, setValue] = useState('');
    const [busy, setBusy] = useState(false);
    const [result, setResult] = useState(null);
    const [showMembershipModal, setShowMembershipModal] = useState(false);
    const answered = result !== null;
    const passed = (result?.score ?? 0) >= 7;

    const submit = async () => {
        if (busy || answered || !value.trim()) return;
        if (!user?.has_membership) { setShowMembershipModal(true); return; }
        setBusy(true);
        try {
            const { data: res } = await api.post('/assess_answer', {
                question: data.question,
                expectedAnswer: data.expected_answer,
                userAnswer: value,
                lessonTitle: data.source_lesson_title || ''
            });
            const score = res?.assessment?.score ?? 0;
            setResult({ score, feedback: res?.assessment?.feedback || '' });
            if (res?.xpEarned) window.dispatchEvent(new CustomEvent('xpEarned', { detail: { amount: res.xpEarned } }));
            if (onComplete) onComplete({ score });
        } catch {
            setResult({ score: 0, feedback: 'Could not assess your answer. Please try again.' });
            if (onComplete) onComplete({ score: 0 });
        } finally {
            setBusy(false);
        }
    };

    return (
        <div className="lesson-quiz-section">
            <MembershipModal
                isOpen={showMembershipModal}
                onClose={() => setShowMembershipModal(false)}
                message="Written answers are assessed for you as a membership feature. Multiple-choice and short-answer questions are always free."
            />
            <QuizContext sourceContent={data.source_content || null} />
            <p className="lesson-question">
                <MathText text={data.question} />
                {!answered && <span className="xp-hint">Up to +10 XP</span>}
            </p>
            {!answered ? (
                <div className="lesson-written-input">
                    <textarea
                        className="lesson-written-textarea"
                        placeholder="Type your answer (1-2 sentences)..."
                        value={value}
                        onChange={(e) => { if (e.target.value.length <= 2000) setValue(e.target.value); }}
                        rows={3}
                        disabled={busy}
                    />
                    <div className="lesson-written-actions">
                        <button className="lesson-submit-button" onClick={submit} disabled={!value.trim() || busy}>
                            {busy ? 'Assessing...' : 'Submit answer'}
                        </button>
                    </div>
                </div>
            ) : (
                <div className={`lesson-explanation ${passed ? 'explanation-correct' : 'explanation-incorrect'}`}>
                    <div className="lesson-written-score">
                        <span className={passed ? 'correct-text' : 'incorrect-text'}>
                            {passed ? <FaCheck /> : <FaTimes />} {result.score}/10
                        </span>
                    </div>
                    {result.feedback && <p className="lesson-explanation-text">{result.feedback}</p>}
                </div>
            )}
        </div>
    );
};

export default WrittenWidget;
