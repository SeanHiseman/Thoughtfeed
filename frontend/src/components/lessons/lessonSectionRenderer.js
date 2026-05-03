import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FaCheck, FaTimes } from 'react-icons/fa';
import { Link } from 'react-router-dom';
import { MathText, RichText } from '../mathText';
import api from '../../api';
// import { BarChart, Bar, LineChart, Line, PieChart, Pie, Cell, XAxis, YAxis, CartesianGrid, Tooltip, Legend, Label, ResponsiveContainer } from 'recharts'; // charts disabled
// import { FormatNumber } from '../../functions/formatNumber'; // used by charts only

// const CHART_COLORS = ['#5cb832', '#6a9eff', '#e89b3e', '#a855f7', '#ef4444', '#06b6d4', '#f97316', '#ec4899']; // charts disabled

// const DiagramIframe = ({ html, title }) => ( // diagrams disabled
//     <iframe sandbox="allow-scripts" srcDoc={html} style={{ border: 'none', width: '100%', height: '600px' }} title={title} />
// );

const SectionRenderer = ({ sections, lessonTitle, postId, answers, setAnswers, writtenAnswers, setWrittenAnswers, assessments, setAssessments, assessing, setAssessing, score, setScore, user, viewer, displaySectionsRef, maxSections }) => {

    // Track attempt number — increments when answers are fully cleared (redo)
    const [attemptKey, setAttemptKey] = useState(0);
    const prevAnswersEmpty = useRef(Object.keys(answers).length === 0);
    useEffect(() => {
        const isEmpty = Object.keys(answers).length === 0;
        if (isEmpty && !prevAnswersEmpty.current) setAttemptKey(k => k + 1);
        prevAnswersEmpty.current = isEmpty;
    }, [answers]);

    // Normalise quiz sections: pick question from bank, shuffle options (once per attempt)
    const shuffledRef = useRef(null);
    const attemptRef = useRef(attemptKey);
    const displaySections = useMemo(() => {
        const isNewAttempt = attemptKey !== attemptRef.current;
        attemptRef.current = attemptKey;
        const stripPrefix = (str) => str.replace(/^[A-Da-d][.)]\s*/, '');
        const normalizeOptions = (opts) => Array.isArray(opts)
            ? opts.map(o => stripPrefix(typeof o === 'string' ? o : (o?.text || o?.label || JSON.stringify(o))))
            : [];
        let userSettings = {};
        try { userSettings = JSON.parse(localStorage.getItem('user'))?.lesson_settings || {}; } catch {}
        // charts, diagrams, images, and interactives are disabled
        const hiddenTypes = new Set(['chart', 'diagram', 'image', 'interactive']);
        if (userSettings.includeQuiz === false) hiddenTypes.add('quiz');
        if (userSettings.includeWritten === false) hiddenTypes.add('written');
        if (userSettings.includeVideo === false) hiddenTypes.add('video');
        const processed = sections.filter(s => {
            if (!s || !s.type) return false;
            if (s._loading) return !hiddenTypes.has(s.type); // show loading placeholder unless user hid that type
            if (hiddenTypes.has(s.type)) return false;
            if (s.type === 'content' && !s.body) return false;
            if (s.type === 'quiz' && !s.question && (!s.question_bank || !s.question_bank.length)) return false;
            if (s.type === 'written' && !s.question) return false;
            if (s.type === 'video' && !s.videoId) return false;
            if (s.type === 'takeaways' && !s.items?.length && !s.body) return false;
            return true;
        }).map((s, idx) => {
            if (s._loading) return s;
            if (s.type !== 'quiz') return s;
            if (!isNewAttempt && shuffledRef.current?.[idx]?.type === 'quiz' && shuffledRef.current[idx]._srcIdx === idx) {
                return shuffledRef.current[idx];
            }
            let picked;
            if (Array.isArray(s.question_bank) && s.question_bank.length > 0) {
                picked = s.question_bank[Math.floor(Math.random() * s.question_bank.length)];
            } else {
                picked = { question: s.question, options: s.options, correct: s.correct, explanation: s.explanation, concepts: s.concepts };
            }
            const options = normalizeOptions(picked.options);
            const correctIdx = Number(picked.correct);
            const validCorrect = !isNaN(correctIdx) && correctIdx >= 0 && correctIdx < options.length ? correctIdx : 0;
            const correctText = options[validCorrect];
            const shuffled = [...options];
            for (let i = shuffled.length - 1; i > 0; i--) {
                const j = Math.floor(Math.random() * (i + 1));
                [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
            }
            return { ...s, question: picked.question, explanation: picked.explanation, concepts: picked.concepts || s.concepts || [], options: shuffled, correct: shuffled.indexOf(correctText), _srcIdx: idx };
        });
        shuffledRef.current = processed;
        if (displaySectionsRef) displaySectionsRef.current = processed;
        return maxSections ? processed.slice(0, maxSections) : processed;
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [sections, attemptKey, maxSections]);

    const handleAnswer = useCallback(async (sectionIdx,optionIdx) => {
        setAnswers(prev=>{
            if (prev[sectionIdx] !== undefined) return prev;
            return {
                ...prev,
                [sectionIdx]:optionIdx
            };
        });
        const section = displaySections[sectionIdx];
        const isCorrect = optionIdx === section.correct;
        setAnswers(prev=>({
            ...prev,
            [sectionIdx]:optionIdx
        }));
        if (isCorrect){
            setScore(prev=>prev + 1);
        }
        try{
            const res = await api.post(
                '/award_question_xp',
                {
                    correct:isCorrect,
                    postId:postId || null,
                    source:'quiz_question'
                }
            );
            if (res.data?.xpEarned){
                window.dispatchEvent(
                    new CustomEvent(
                        'xpEarned',
                        {
                            detail:{
                                amount:res.data.xpEarned
                            }
                        }
                    )
                );
            }

        }
        catch{}
    },[answers,displaySections,setAnswers,setScore,postId]);

    const handleWrittenSubmit = async (sectionIdx) => {
        const text = writtenAnswers[sectionIdx]?.trim();
        if (!text || assessing[sectionIdx]) return;
        const section = displaySections[sectionIdx];
        setAssessing(prev => ({ ...prev, [sectionIdx]: true }));
        try {
            const { data } = await api.post('/assess_answer', {
                question: section.question,
                expectedAnswer: section.expected_answer,
                userAnswer: text,
                lessonTitle
            });
            if (data.success) {
                setAssessments(prev => ({ ...prev, [sectionIdx]: data.assessment }));
                setAnswers(prev => ({ ...prev, [sectionIdx]: 'written' }));
                if (data.assessment.score >= 7) setScore(prev => prev + 1);
                if (data.xpEarned) window.dispatchEvent(new CustomEvent('xpEarned', { detail: { amount: data.xpEarned } }));
            }
        } catch {
            setAssessments(prev => ({ ...prev, [sectionIdx]: { score: 0, feedback: 'Failed to assess answer. Please try again.' } }));
        } finally {
            setAssessing(prev => ({ ...prev, [sectionIdx]: false }));
        }
    };

    return (
        <div className="lesson-sections">
            {displaySections.map((section, idx) => (
                <div key={idx} className={`lesson-section lesson-section--${section.type}`}>
                    {section._loading && (
                        <p className="small-text faded-text lesson-loading-placeholder">
                            {section.title && <strong>{section.title} — </strong>}
                            {section.type === 'quiz' ? 'Quiz loading...' :
                             section.type === 'video' ? 'Video loading...' :
                             section.type === 'written' ? 'Written question loading...' :
                             section.type === 'takeaways' ? 'Key takeaways loading...' : 'Loading...'}
                        </p>
                    )}
                    {!section._loading && section.type === 'content' && (
                        <div className="lesson-content-section">
                            <h2 className="lesson-section-title">{section.title}</h2>
                            <div className="lesson-body">
                                {section.body.split('\n\n').map((para, i) => (
                                    <p key={i}><RichText text={para} /></p>
                                ))}
                            </div>
                        </div>
                    )}
                    {!section._loading && section.type === 'quiz' && (
                        <div className="lesson-quiz-section">
                            <p className="lesson-question">
                                <MathText text={section.question} />
                                {answers[idx] === undefined && <span className="xp-hint">+5 XP</span>}
                            </p>
                            <div className="lesson-options">
                                {(section.options || []).map((option, i) => {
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
                                        <button key={i} className={optionClass} onClick={() => handleAnswer(idx, i)} disabled={answered}>
                                            <span className="lesson-option-letter">{String.fromCharCode(65 + i)}</span>
                                            <span><MathText text={option} /></span>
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
                                    <p className="lesson-explanation-text"><MathText text={section.explanation} /></p>
                                </div>
                            )}
                        </div>
                    )}
                    {!section._loading && section.type === 'written' && (
                        <div className="lesson-quiz-section">
                            <p className="lesson-question">
                                <MathText text={section.question} />
                                {answers[idx] === undefined && <span className="xp-hint">Up to +10 XP</span>}
                            </p>
                            {!user ? (
                                <p className="lesson-gate-message">Sign in to answer written questions.</p>
                            ) : !user.has_membership ? (
                                <p className="lesson-gate-message">
                                    Get <Link to={`/settings/${viewer?.feed_name}/membership`}>membership</Link> to answer written questions.
                                </p>
                            ) : answers[idx] === undefined ? (
                                <div className="lesson-written-input">
                                    <textarea
                                        className="lesson-written-textarea"
                                        placeholder="Type your answer..."
                                        value={writtenAnswers[idx] || ''}
                                        onChange={(e) => { if (e.target.value.length <= 2000) setWrittenAnswers(prev => ({ ...prev, [idx]: e.target.value })); }}
                                        rows={4}
                                        disabled={assessing[idx]}
                                    />
                                    <div className="lesson-written-actions">
                                        <button
                                            className="lesson-skip-button"
                                            onClick={() => {
                                                setAnswers(prev => ({ ...prev, [idx]: 'skipped' }));
                                                setAssessments(prev => ({ ...prev, [idx]: { score: 0, feedback: 'Skipped' } }));
                                            }}
                                            disabled={assessing[idx]}
                                        >
                                            Skip
                                        </button>
                                        <button
                                            className="lesson-submit-button"
                                            onClick={() => handleWrittenSubmit(idx)}
                                            disabled={!writtenAnswers[idx]?.trim() || assessing[idx]}
                                        >
                                            {assessing[idx] ? 'Assessing...' : 'Submit answer'}
                                        </button>
                                    </div>
                                </div>
                            ) : answers[idx] === 'skipped' ? (
                                <div className="lesson-explanation explanation-skipped">
                                    <div className="lesson-skipped-row">
                                        <p className="skipped-text">Skipped</p>
                                        <button
                                            className="lesson-undo-button"
                                            onClick={() => {
                                                setAnswers(prev => { const next = { ...prev }; delete next[idx]; return next; });
                                                setAssessments(prev => { const next = { ...prev }; delete next[idx]; return next; });
                                            }}
                                        >
                                            Undo
                                        </button>
                                    </div>
                                </div>
                            ) : (
                                <div className={`lesson-explanation ${assessments[idx]?.score >= 7 ? 'explanation-correct' : 'explanation-incorrect'}`}>
                                    <div className="lesson-written-score">
                                        <span className={assessments[idx]?.score >= 7 ? 'correct-text' : 'incorrect-text'}>
                                            {assessments[idx]?.score}/10
                                        </span>
                                    </div>
                                    <p className="lesson-explanation-text"><MathText text={assessments[idx]?.feedback} /></p>
                                </div>
                            )}
                        </div>
                    )}
                    {/* chart sections disabled
                    {section.type === 'chart' && (() => { ... })()}
                    */}
                    {/* image sections disabled
                    {section.type === 'image' && section.url && (
                        <div className="lesson-content-section">
                            <h2 className="lesson-section-title">{section.title}</h2>
                            <div className="lesson-image-wrapper">
                                <img src={section.url} alt={section.alt || section.title} className="lesson-image" />
                            </div>
                        </div>
                    )}
                    */}
                    {section.type === 'video' && section.videoId && (
                        <div className="lesson-content-section">
                            <h2 className="lesson-section-title">{section.title}</h2>
                            <div className="lesson-video-container" style={{ position: 'relative', width: '100%', paddingBottom: '56.25%' }}>
                                <iframe
                                    src={`https://www.youtube.com/embed/${section.videoId}`}
                                    title={section.title || 'Video'}
                                    style={{ position: 'absolute', top: 0, left: 0, width: '100%', height: '100%', border: 'none', borderRadius: '8px' }}
                                    allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                                    allowFullScreen
                                />
                            </div>
                            {section.channelTitle && (
                                <p className="lesson-image-credit">
                                    <span>{section.channelTitle}</span>
                                    <span> · YouTube</span>
                                </p>
                            )}
                        </div>
                    )}
                    {/* diagram sections disabled
                    {section.type === 'diagram' && (
                        <div className="lesson-content-section">
                            <h2 className="lesson-section-title">{section.title}</h2>
                            <div className="lesson-interactive-container">
                                {section.html
                                    ? <DiagramIframe html={section.html} title={section.title} />
                                    : <div className="lesson-audio-loading"><div className="lesson-audio-spinner" /><p className="small-text faded-text">Building diagram…</p></div>
                                }
                            </div>
                        </div>
                    )}
                    */}
                    {/* interactive sections disabled
                    {section.type === 'interactive' && (
                        <div className="lesson-content-section">
                            <h2 className="lesson-section-title">{section.title}</h2>
                            <div className="lesson-interactive-container">
                                {section.html
                                    ? <AutoResizeIframe html={section.html} title={section.title} />
                                    : <div className="lesson-audio-loading"><div className="lesson-audio-spinner" /><p className="small-text faded-text">Creating demo...</p></div>
                                }
                            </div>
                        </div>
                    )}
                    */}
                    {!section._loading && section.type === 'takeaways' && Array.isArray(section.items) && (
                        <div className="lesson-takeaways">
                            <h3 className="lesson-takeaways-title">Key Takeaways</h3>
                            <div className="lesson-takeaways-list">
                                {section.items.slice(0, 2).map((item, i) => (
                                    <div key={i} className="lesson-takeaway-item">
                                        <span className="lesson-takeaway-num">{i + 1}</span>
                                        <span><MathText text={item} /></span>
                                    </div>
                                ))}
                            </div>
                        </div>
                    )}
                </div>
            ))}
        </div>
    );
};

export default SectionRenderer;
