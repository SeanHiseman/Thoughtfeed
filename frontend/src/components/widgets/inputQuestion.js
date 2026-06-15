import { MathText } from '../mathText';
import QuizContext from './quizContext';
import { FaCheck, FaTimes } from 'react-icons/fa';
import { useCallback, useState } from 'react';
import '../../css/lessonViewer.css';

// Mirror of the backend normalizeAnswer (functions/lessons/quizValidation.js): lowercase,
// strip punctuation and leading articles, collapse whitespace. Kept in sync manually since
// it spans the server/React boundary.
const normalizeAnswer = (s) => String(s ?? '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^(the|a|an)\s+/, '');

// Short-answer question with deterministic, frontend-only assessment against accepted_answers.
// Same onAnswer({ correct, concepts }) contract as QuizQuestion.
const InputQuestion = ({ acceptedAnswers = [], concepts, explanation, onAnswer, question, sourceContent }) => {
    const [value, setValue] = useState('');
    const [result, setResult] = useState(null);
    const answered = result !== null;

    const handleSubmit = useCallback((e) => {
        e.preventDefault();
        if (answered || !value.trim()) return;
        const v = normalizeAnswer(value);
        const correct = acceptedAnswers.some(a => normalizeAnswer(a) === v);
        setResult({ correct });
        if (onAnswer) onAnswer({ correct, concepts: concepts || [] });
    }, [answered, value, acceptedAnswers, onAnswer, concepts]);

    return (
        <div className="lesson-quiz-section">
            <QuizContext sourceContent={sourceContent} />
            <p className="lesson-question">
                <MathText text={question} />
                {!answered && <span className="xp-hint">+5 XP</span>}
            </p>
            <form className="lesson-input-form" onSubmit={handleSubmit}>
                <input
                    className={`lesson-input${answered ? (result.correct ? ' correct' : ' incorrect') : ''}`}
                    type="text"
                    value={value}
                    onChange={(e) => setValue(e.target.value)}
                    disabled={answered}
                    placeholder="Type your answer"
                    autoComplete="off"
                />
                {!answered && (
                    <button type="submit" className="lesson-input-submit" disabled={!value.trim()}>Submit</button>
                )}
            </form>
            {answered && (
                <div className={`lesson-explanation ${result.correct ? 'explanation-correct' : 'explanation-incorrect'}`}>
                    <p className={result.correct ? 'correct-text' : 'incorrect-text'}>
                        {result.correct ? <><FaCheck /> Correct!</> : <><FaTimes /> Incorrect</>}
                    </p>
                    {!result.correct && acceptedAnswers[0] && (
                        <p className="lesson-explanation-text">Answer: {acceptedAnswers[0]}</p>
                    )}
                    {explanation && <p className="lesson-explanation-text"><MathText text={explanation} /></p>}
                </div>
            )}
        </div>
    );
};

export default InputQuestion;
