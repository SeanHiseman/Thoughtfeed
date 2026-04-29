import { MathText } from '../mathText';
import { FaCheck, FaTimes } from 'react-icons/fa';
import { useCallback, useMemo, useState } from 'react';
import '../../css/lessonViewer.css';

// Reusable quiz question component used by both lessonViewer and standalone widgets
const QuizQuestion = ({ concepts, correct, explanation, onAnswer, options, question, sourceContent }) => {
    const [answer, setAnswer] = useState(null);
    const [showContext, setShowContext] = useState(false);
    const answered = answer !== null;

    // Fisher-Yates shuffle options once on mount
    const shuffled = useMemo(() => {
        const correctText = options[correct];
        const copy = [...options];
        for (let i = copy.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [copy[i], copy[j]] = [copy[j], copy[i]];
        }
        return { options: copy, correctIdx: copy.indexOf(correctText) };
    }, [options, correct]);

    const handleAnswer = useCallback((idx) => {
        if (answered) return;
        setAnswer(idx);
        const isCorrect = idx === shuffled.correctIdx;
        if (onAnswer) onAnswer({ correct: isCorrect, concepts: concepts || [] });
    }, [answered, shuffled.correctIdx, onAnswer, concepts]);

    return (
        <div className="lesson-quiz-section">
            {sourceContent && (
                <div className="quiz-context">
                    <button className="quiz-context-toggle" onClick={() => setShowContext(v => !v)}>
                        {showContext ? 'Hide context' : 'Review context'}
                    </button>
                    {showContext && (
                        <p className="quiz-context-text">
                            {sourceContent.split(/(\[[^\]]+\]\([^)]+\)|https?:\/\/[^\s]+)/g).map((part, i) => {
                                const mdMatch = part.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
                                if (mdMatch) {
                                    const [, linkText, target] = mdMatch;
                                    const href = /^https?:\/\//.test(target)
                                        ? target
                                        : `https://en.wikipedia.org/wiki/${encodeURIComponent(target.replace(/ /g, '_'))}`;
                                    return <a key={i} href={href} target="_blank" rel="noopener noreferrer" className="lesson-wiki-link">{linkText}</a>;
                                }
                                if (/^https?:\/\//.test(part)) {
                                    let label = part;
                                    try {
                                        const u = new URL(part);
                                        const segment = u.pathname.split('/').filter(Boolean).pop();
                                        label = segment
                                            ? decodeURIComponent(segment).replace(/[_-]+/g, ' ').replace(/\.\w+$/, '')
                                            : u.hostname.replace(/^www\./, '');
                                    } catch {}
                                    return <a key={i} href={part} target="_blank" rel="noopener noreferrer">{label}</a>;
                                }
                                return <MathText key={i} text={part} />;
                            })}
                        </p>
                    )}
                </div>
            )}
            <p className="lesson-question">
                <MathText text={question} />
                {!answered && <span className="xp-hint">+5 XP</span>}
            </p>
            <div className="lesson-options">
                {shuffled.options.map((option, i) => {
                    const isSelected = answer === i;
                    const isCorrect = i === shuffled.correctIdx;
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
                            disabled={answered}
                            onClick={() => handleAnswer(i)}
                        >
                            <span className="lesson-option-letter">{String.fromCharCode(65 + i)}</span>
                            <span><MathText text={option} /></span>
                            {answered && isCorrect && <FaCheck className="lesson-option-icon correct-icon" />}
                            {answered && isSelected && !isCorrect && <FaTimes className="lesson-option-icon incorrect-icon" />}
                        </button>
                    );
                })}
            </div>
            {answered && (
                <div className={`lesson-explanation ${answer === shuffled.correctIdx ? 'explanation-correct' : 'explanation-incorrect'}`}>
                    <p className={answer === shuffled.correctIdx ? 'correct-text' : 'incorrect-text'}>
                        {answer === shuffled.correctIdx ? 'Correct!' : 'Incorrect'}
                    </p>
                    <p className="lesson-explanation-text"><MathText text={explanation} /></p>
                </div>
            )}
        </div>
    );
};

export default QuizQuestion;
