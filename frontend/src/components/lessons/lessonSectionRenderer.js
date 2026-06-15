import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FaCheck, FaTimes } from 'react-icons/fa';
import { Link } from 'react-router-dom';
import { MathText, RichText } from '../mathText';
import InputQuestion from '../widgets/inputQuestion';
import MembershipModal from '../modals/membershipModal';
import LessonChart from './widgets/LessonChart';
import LessonDiagram from './widgets/LessonDiagram';
import LessonPlot from './widgets/LessonPlot';
import api from '../../api';

// Per-lesson record of which bank questions a learner has already been shown, so a
// refresh draws a different unseen question instead of repeating the same one.
const SEEN_KEY = 'lessonQuizSeen';
const readSeen = () => {
    try { return JSON.parse(localStorage.getItem(SEEN_KEY)) || {}; } catch { return {}; }
};
const seenFor = (seen, postId, idx) => (postId && seen[postId] && seen[postId][idx]) || [];
const markSeen = (postId, idx, question) => {
    if (!postId || !question) return;
    const seen = readSeen();
    if (!seen[postId]) seen[postId] = {};
    const arr = seen[postId][idx] || [];
    if (!arr.includes(question)) arr.push(question);
    seen[postId][idx] = arr;
    try { localStorage.setItem(SEEN_KEY, JSON.stringify(seen)); } catch {}
};
// Pick a random question the learner hasn't seen yet; once the bank is exhausted, fall back to the full bank.
const pickUnseen = (bank, seenArr) => {
    const unseen = bank.filter(q => q.question && !seenArr.includes(q.question));
    const pool = unseen.length ? unseen : bank;
    return pool[Math.floor(Math.random() * pool.length)];
};

const SectionRenderer = ({ sections, lessonTitle, postId, answers, setAnswers, writtenAnswers, setWrittenAnswers, assessments, setAssessments, assessing, setAssessing, score, setScore, user, viewer, displaySectionsRef, maxSections }) => {

    const [showMembershipModal, setShowMembershipModal] = useState(false);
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
        // legacy image-based and freeform-html section types remain disabled
        const hiddenTypes = new Set(['image', 'interactive']);
        if (userSettings.includeQuiz === false) hiddenTypes.add('quiz');
        if (userSettings.includeWritten === false) hiddenTypes.add('written');
        if (userSettings.includeVideo === false) hiddenTypes.add('video');
        const seen = readSeen();
        const processed = sections.filter(s => {
            if (!s || !s.type) return false;
            if (s._loading) return !hiddenTypes.has(s.type); // show loading placeholder unless user hid that type
            if (hiddenTypes.has(s.type)) return false;
            if (s.type === 'content' && !s.body) return false;
            if (s.type === 'quiz' && !s.question && (!s.question_bank || !s.question_bank.length)) return false;
            if (s.type === 'written' && !s.question) return false;
            if (s.type === 'video' && !s.videoId) return false;
            if (s.type === 'chart' && !(s.data?.length >= 2)) return false;
            if (s.type === 'diagram' && !(s.nodes?.length >= 2)) return false;
            if (s.type === 'plot' && !s.functions?.length) return false;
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
                picked = pickUnseen(s.question_bank, seenFor(seen, postId, idx));
            } else {
                picked = { question: s.question, options: s.options, correct: s.correct, explanation: s.explanation, concepts: s.concepts, format: s.format, accepted_answers: s.accepted_answers };
            }
            markSeen(postId, idx, picked.question);
            // Short-input questions have no options to shuffle — pass them through.
            if (picked.format === 'input') {
                return { ...s, format: 'input', question: picked.question, accepted_answers: picked.accepted_answers || [], explanation: picked.explanation, concepts: picked.concepts || s.concepts || [], _srcIdx: idx };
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
        // Attach the preceding content body to each quiz section as source context for the feed.
        let lastBody = null;
        for (const sec of processed) {
            if (sec.type === 'content') lastBody = sec.body || null;
            else if (sec.type === 'quiz') {
                sec._sourceContent = lastBody
                    ? lastBody.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 600)
                    : null;
            }
        }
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

    const handleInputAnswer = useCallback(async (sectionIdx, { correct }) => {
        setAnswers(prev => prev[sectionIdx] !== undefined ? prev : { ...prev, [sectionIdx]: !!correct });
        if (correct) setScore(prev => prev + 1);
        try {
            const res = await api.post('/award_question_xp', { correct, postId: postId || null, source: 'quiz_question' });
            if (res.data?.xpEarned) window.dispatchEvent(new CustomEvent('xpEarned', { detail: { amount: res.data.xpEarned } }));
        } catch {}
    }, [setAnswers, setScore, postId]);

    const handleWrittenSubmit = async (sectionIdx) => {
        const text = writtenAnswers[sectionIdx]?.trim();
        if (!text || assessing[sectionIdx]) return;
        // Written answers are LLM-assessed — a membership feature. Prompt free users to upgrade.
        if (!user?.has_membership) { setShowMembershipModal(true); return; }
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

    // Interactive widgets (chart/diagram/plot) are a membership feature. Non-members
    // see a titled teaser with a membership prompt instead of the rendered widget.
    const gateWidget = (title, content) => {
        if (user?.has_membership) return content;
        return (
            <div className="lesson-content-section">
                {title && <h2 className="lesson-section-title">{title}</h2>}
                <div className="lesson-gated-widget">
                    <div className="lesson-gated-widget__content" aria-hidden="true">
                        {content}
                    </div>
                    <div className="lesson-gated-widget__overlay">
                        <p className="lesson-gate-message">
                            {user
                                ? 'Interactive visuals are a membership feature.'
                                : 'Sign in with membership to explore interactive visuals.'}
                        </p>
                        {user && (
                            <Link className="lesson-gate-button" to={`/settings/${viewer?.feed_name}/membership`}>
                                Get membership
                            </Link>
                        )}
                    </div>
                </div>
            </div>
        );
    };

    return (
        <div className="lesson-sections">
            <MembershipModal
                isOpen={showMembershipModal}
                onClose={() => setShowMembershipModal(false)}
                message="Written answers are assessed for you as a membership feature. Multiple-choice and short-answer questions are always free."
            />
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
                    {!section._loading && section.type === 'quiz' && section.format === 'input' && (
                        <InputQuestion
                            acceptedAnswers={section.accepted_answers}
                            concepts={section.concepts}
                            explanation={section.explanation}
                            onAnswer={(r) => handleInputAnswer(idx, r)}
                            question={section.question}
                        />
                    )}
                    {!section._loading && section.type === 'quiz' && section.format !== 'input' && (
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
                    {!section._loading && section.type === 'chart' && gateWidget(section.title, <LessonChart section={section} />)}
                    {!section._loading && section.type === 'diagram' && gateWidget(section.title, <LessonDiagram section={section} />)}
                    {!section._loading && section.type === 'plot' && gateWidget(section.title, <LessonPlot section={section} />)}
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
