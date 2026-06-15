import { MathText } from '../mathText';
import { useState } from 'react';

// Collapsible "Review context" block shown above a quiz/input question, sourced from the
// preceding lesson content. Shared by quizQuestion and inputQuestion.
const QuizContext = ({ sourceContent }) => {
    const [showContext, setShowContext] = useState(false);
    if (!sourceContent) return null;
    return (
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
    );
};

export default QuizContext;
