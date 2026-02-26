import { useCallback, useRef, useState } from 'react';
import { FaCheck, FaRedo, FaTimes } from 'react-icons/fa';
import api from '../../api';
import '../../css/lessonViewer.css';

const LessonContent = ({ lessonContent }) => {
    const [answers, setAnswers] = useState({});
    const [score, setScore] = useState(0);
    const [writtenAnswers, setWrittenAnswers] = useState({});
    const [assessments, setAssessments] = useState({});
    const [assessing, setAssessing] = useState({});
    const [showResults, setShowResults] = useState(false);

    const sections = lessonContent?.sections || [];
    const totalQuizzes = sections.filter(s => s.type === 'quiz' || s.type === 'written').length;
    const answeredCount = Object.keys(answers).length;
    const allAnswered = answeredCount === totalQuizzes;

    const handleAnswer = useCallback((sectionIdx, optionIdx) => {
        if (answers[sectionIdx] !== undefined) return;
        const section = sections[sectionIdx];
        const isCorrect = optionIdx === section.correct;
        setAnswers(prev => ({ ...prev, [sectionIdx]: optionIdx }));
        if (isCorrect) setScore(prev => prev + 1);
    }, [answers, sections]);

    const handleWrittenSubmit = async (sectionIdx) => {
        const text = writtenAnswers[sectionIdx]?.trim();
        if (!text || assessing[sectionIdx]) return;
        const section = sections[sectionIdx];
        setAssessing(prev => ({ ...prev, [sectionIdx]: true }));
        try {
            const { data } = await api.post('/assess_answer', {
                question: section.question,
                expectedAnswer: section.expected_answer,
                userAnswer: text,
                lessonTitle: lessonContent?.title
            });
            if (data.success) {
                setAssessments(prev => ({ ...prev, [sectionIdx]: data.assessment }));
                setAnswers(prev => ({ ...prev, [sectionIdx]: 'written' }));
                if (data.assessment.score >= 7) setScore(prev => prev + 1);
            }
        } catch (err) {
            setAssessments(prev => ({
                ...prev,
                [sectionIdx]: { score: 0, feedback: 'Failed to assess answer. Please try again.' }
            }));
        } finally {
            setAssessing(prev => ({ ...prev, [sectionIdx]: false }));
        }
    };

    const handleRedo = () => {
        setAnswers({});
        setWrittenAnswers({});
        setAssessments({});
        setScore(0);
        setShowResults(false);
    };

    if (!lessonContent || !sections.length) {
        return <p className="small-text faded-text">No lesson content available.</p>;
    }

    return (
        <div className="lesson-container">
            {/* Progress bar */}
            <div className="lesson-progress-bar">
                <div className="lesson-progress-fill" style={{ width: `${totalQuizzes > 0 ? (answeredCount / totalQuizzes) * 100 : 0}%` }} />
            </div>

            <h1 className="lesson-title">{lessonContent?.title}</h1>

            {/* All sections rendered continuously */}
            <div className="lesson-sections">
                {sections.map((section, idx) => (
                    <div key={idx} className="lesson-section">
                        {section.type === 'content' && (
                            <div className="lesson-content-section">
                                <div className="lesson-section-label">Reading</div>
                                <h2 className="lesson-section-title">{section.title}</h2>
                                <div className="lesson-body">
                                    {section.body.split('\n\n').map((para, i) => (
                                        <p key={i}>{para}</p>
                                    ))}
                                </div>
                            </div>
                        )}

                        {section.type === 'quiz' && (
                            <div className="lesson-quiz-section">
                                <div className="lesson-section-label quiz-label">Quiz</div>
                                <p className="lesson-question">{section.question}</p>
                                <div className="lesson-options">
                                    {section.options.map((option, i) => {
                                        const answered = answers[idx] !== undefined;
                                        const isSelected = answers[idx] === i;
                                        const isCorrect = i === section.correct;
                                        let optionClass = 'lesson-option';
                                        if (answered) {
                                            if (isCorrect) optionClass += ' correct';
                                            else if (isSelected) optionClass += ' incorrect';
                                            else optionClass += ' faded';
                                        }
                                        return (
                                            <button
                                                key={i}
                                                className={optionClass}
                                                onClick={() => handleAnswer(idx, i)}
                                                disabled={answered}
                                            >
                                                <span className="lesson-option-letter">{String.fromCharCode(65 + i)}</span>
                                                <span>{option}</span>
                                                {answered && isCorrect && <FaCheck className="lesson-option-icon correct-icon" />}
                                                {answered && isSelected && !isCorrect && <FaTimes className="lesson-option-icon incorrect-icon" />}
                                            </button>
                                        );
                                    })}
                                </div>
                                {answers[idx] !== undefined && (
                                    <div className={`lesson-explanation ${answers[idx] === section.correct ? 'explanation-correct' : 'explanation-incorrect'}`}>
                                        <p className={answers[idx] === section.correct ? 'correct-text' : 'incorrect-text'}>
                                            {answers[idx] === section.correct ? 'Correct!' : 'Incorrect'}
                                        </p>
                                        <p className="lesson-explanation-text">{section.explanation}</p>
                                    </div>
                                )}
                            </div>
                        )}

                        {section.type === 'written' && (
                            <div className="lesson-quiz-section">
                                <div className="lesson-section-label written-label">Written</div>
                                <p className="lesson-question">{section.question}</p>
                                {!assessments[idx] ? (
                                    <div className="lesson-written-input">
                                        <textarea
                                            className="lesson-written-textarea"
                                            placeholder="Type your answer..."
                                            value={writtenAnswers[idx] || ''}
                                            onChange={(e) => {
                                                if (e.target.value.length <= 2000) {
                                                    setWrittenAnswers(prev => ({ ...prev, [idx]: e.target.value }));
                                                }
                                            }}
                                            rows={4}
                                            disabled={assessing[idx]}
                                        />
                                        <button
                                            className="lesson-submit-button"
                                            onClick={() => handleWrittenSubmit(idx)}
                                            disabled={!writtenAnswers[idx]?.trim() || assessing[idx]}
                                        >
                                            {assessing[idx] ? 'Assessing...' : 'Submit answer'}
                                        </button>
                                    </div>
                                ) : (
                                    <div className={`lesson-explanation ${assessments[idx].score >= 7 ? 'explanation-correct' : 'explanation-incorrect'}`}>
                                        <div className="lesson-written-score">
                                            <span className={assessments[idx].score >= 7 ? 'correct-text' : 'incorrect-text'}>
                                                {assessments[idx].score}/10
                                            </span>
                                        </div>
                                        <p className="lesson-explanation-text">{assessments[idx].feedback}</p>
                                    </div>
                                )}
                            </div>
                        )}
                    </div>
                ))}
            </div>

            {/* Results section at bottom */}
            {allAnswered && (
                <div className="lesson-complete">
                    <div className="lesson-complete-card">
                        <div className="lesson-complete-score-ring">
                            <span className="lesson-complete-score-number">{score}</span>
                            <span className="lesson-complete-score-divider">/</span>
                            <span className="lesson-complete-score-total">{totalQuizzes}</span>
                        </div>
                        <h2>Lesson complete</h2>
                        <p className="faded-text">
                            {score === totalQuizzes ? 'Perfect score!' :
                             score >= totalQuizzes * 0.7 ? 'Great job!' :
                             'Keep learning!'}
                        </p>
                        <div className="lesson-complete-actions">
                            <button className="lesson-action-button review" onClick={handleRedo}>
                                <FaRedo />
                                <span>Redo lesson</span>
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};

export default LessonContent;
