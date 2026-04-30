import katex from 'katex';
import 'katex/dist/katex.min.css';

// Renders a string that may contain LaTeX: \(...\) inline, \[...\] block, $...$ inline, $$...$$ block
const MathText = ({ text }) => {
    if (!text && text !== 0) return null;
    const str = typeof text === 'string' ? text : String(text);
    const parts = str.split(/(\\\[[\s\S]*?\\\]|\\\([\s\S]*?\\\)|\$\$[\s\S]*?\$\$|\$[^$\n]+?\$)/g);
    return (
        <>
            {parts.map((part, i) => {
                let latex = null;
                let block = false;
                if (part.startsWith('\\[') && part.endsWith('\\]')) {
                    latex = part.slice(2, -2);
                    block = true;
                } else if (part.startsWith('\\(') && part.endsWith('\\)')) {
                    latex = part.slice(2, -2);
                } else if (part.startsWith('$$') && part.endsWith('$$')) {
                    latex = part.slice(2, -2);
                    block = true;
                } else if (part.startsWith('$') && part.endsWith('$')) {
                    latex = part.slice(1, -1);
                }
                if (latex !== null) {
                    try {
                        const html = katex.renderToString(latex, { throwOnError: false, displayMode: block });
                        return <span key={i} dangerouslySetInnerHTML={{ __html: html }} />;
                    } catch {
                        return <span key={i}>{part}</span>;
                    }
                }
                return <span key={i}>{part}</span>;
            })}
        </>
    );
};

// Renders markdown links [text](url) and LaTeX
const RichText = ({ text }) => {
    if (!text) return null;
    const parts = text.split(/(\[[^\]]+\]\(https?:\/\/[^)]+\))/g);
    return (
        <>
            {parts.map((part, i) => {
                const match = part.match(/^\[([^\]]+)\]\((https?:\/\/[^)]+)\)$/);
                if (match) {
                    return (
                        <a key={i} href={match[2]} target="_blank" rel="noopener noreferrer" className="lesson-wiki-link">
                            {match[1]}
                        </a>
                    );
                }
                return <MathText key={i} text={part} />;
            })}
        </>
    );
};

// Renders inline markdown (bold, italic, code, links) plus LaTeX
const ChatMarkdown = ({ text }) => {
    if (!text) return null;
    const str = typeof text === 'string' ? text : String(text);
    const tokenRegex = /(\*\*[\s\S]*?\*\*|\*[^*\n]+?\*|`[^`\n]+`|\[[^\]]+\]\(https?:\/\/[^)]+\)|\\\[[\s\S]*?\\\]|\\\([\s\S]*?\\\)|\$\$[\s\S]*?\$\$|\$[^$\n]+?\$)/g;
    const parts = str.split(tokenRegex);
    return (
        <>
            {parts.map((part, i) => {
                if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
                    return <strong key={i}>{part.slice(2, -2)}</strong>;
                }
                if (part.startsWith('*') && part.endsWith('*') && part.length > 2) {
                    return <em key={i}>{part.slice(1, -1)}</em>;
                }
                if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
                    return <code key={i} className="chat-inline-code">{part.slice(1, -1)}</code>;
                }
                const linkMatch = part.match(/^\[([^\]]+)\]\((https?:\/\/[^)]+)\)$/);
                if (linkMatch) {
                    return <a key={i} href={linkMatch[2]} target="_blank" rel="noopener noreferrer" className="lesson-wiki-link">{linkMatch[1]}</a>;
                }
                let latex = null, block = false;
                if (part.startsWith('\\[') && part.endsWith('\\]')) { latex = part.slice(2, -2); block = true; }
                else if (part.startsWith('\\(') && part.endsWith('\\)')) { latex = part.slice(2, -2); }
                else if (part.startsWith('$$') && part.endsWith('$$')) { latex = part.slice(2, -2); block = true; }
                else if (part.startsWith('$') && part.endsWith('$')) { latex = part.slice(1, -1); }
                if (latex !== null) {
                    try {
                        const html = katex.renderToString(latex, { throwOnError: false, displayMode: block });
                        return <span key={i} dangerouslySetInnerHTML={{ __html: html }} />;
                    } catch {
                        return <span key={i}>{part}</span>;
                    }
                }
                return <span key={i}>{part}</span>;
            })}
        </>
    );
};

export { ChatMarkdown, MathText, RichText };
