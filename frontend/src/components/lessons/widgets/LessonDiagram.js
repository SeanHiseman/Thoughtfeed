import { useEffect, useRef, useState } from 'react';
import mermaid from 'mermaid';

/**
 * Renders a validated diagram section as a mermaid flowchart. The mermaid
 * definition is built deterministically from sanitised nodes/edges (safe ids,
 * escaped labels) — the model never authors mermaid syntax. Render runs in a
 * try/catch; on any failure the section renders nothing rather than breaking the
 * lesson.
 */
let mermaidReady = false;
const initMermaid = () => {
    if (mermaidReady) return;
    mermaid.initialize({ startOnLoad: false, theme: 'dark', securityLevel: 'strict', flowchart: { curve: 'basis' } });
    mermaidReady = true;
};

const esc = (label) => String(label).replace(/"/g, '&quot;').replace(/[\n\r]/g, ' ');

const buildDefinition = (section) => {
    const dir = ['TD', 'LR', 'BT', 'RL'].includes(section.direction) ? section.direction : 'TD';
    const lines = [`flowchart ${dir}`];
    for (const n of section.nodes) lines.push(`  ${n.id}["${esc(n.label)}"]`);
    for (const e of section.edges) {
        lines.push(e.label ? `  ${e.from} -->|"${esc(e.label)}"| ${e.to}` : `  ${e.from} --> ${e.to}`);
    }
    return lines.join('\n');
};

const LessonDiagram = ({ section }) => {
    const [svg, setSvg] = useState('');
    const [failed, setFailed] = useState(false);
    const idRef = useRef(`ld-${Math.random().toString(36).slice(2)}`);

    useEffect(() => {
        let cancelled = false;
        (async () => {
            try {
                initMermaid();
                const { svg: rendered } = await mermaid.render(idRef.current, buildDefinition(section));
                if (!cancelled) setSvg(rendered);
            } catch {
                if (!cancelled) setFailed(true);
            }
        })();
        return () => { cancelled = true; };
    }, [section]);

    if (failed || !(section.nodes?.length >= 2)) return null;

    return (
        <div className="lesson-content-section">
            <h2 className="lesson-section-title">{section.title}</h2>
            <div className="lesson-widget lesson-diagram" dangerouslySetInnerHTML={{ __html: svg }} />
        </div>
    );
};

export default LessonDiagram;
