import { useMemo, useState } from 'react';
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { compileExpression } from '../../../functions/mathExpression';

/**
 * Interactive function plot. Functions are evaluated by a safe parser (no eval);
 * any expression that fails to compile is dropped. Optional parameters render as
 * sliders that re-evaluate the curves live.
 */
const COLORS = ['var(--color-accent-green)', 'var(--color-accent-blue)', 'var(--color-accent-orange)', 'var(--color-accent-cyan)'];
const TOOLTIP_STYLE = { background: 'var(--dark)', border: 'none', borderRadius: '8px', color: 'var(--lightest)' };
const TICK = { fontSize: 12, fill: 'var(--lightest)' };
const SAMPLES = 120;

const LessonPlot = ({ section }) => {
    const compiled = useMemo(
        () => (section.functions || []).map(f => ({ label: f.label, fn: compileExpression(f.expr) })).filter(f => f.fn),
        [section]
    );
    const [params, setParams] = useState(() => {
        const init = {};
        (section.parameters || []).forEach(p => { init[p.name] = p.default; });
        return init;
    });

    const data = useMemo(() => {
        const xMin = section.x_min;
        const xMax = section.x_max;
        const rows = [];
        for (let i = 0; i <= SAMPLES; i++) {
            const x = xMin + (xMax - xMin) * (i / SAMPLES);
            const row = { x: Number(x.toFixed(4)) };
            compiled.forEach((f, idx) => {
                let y = null;
                try {
                    const out = f.fn({ x, ...params });
                    if (Number.isFinite(out)) y = out;
                } catch { /* leave gap */ }
                row[`y${idx}`] = y;
            });
            rows.push(row);
        }
        return rows;
    }, [compiled, params, section]);

    if (!compiled.length) return null;

    return (
        <div className="lesson-content-section">
            <h2 className="lesson-section-title">{section.title}</h2>
            <div className="lesson-widget">
                <ResponsiveContainer width="100%" height={300}>
                    <LineChart data={data} margin={{ top: 8, right: 16, bottom: 8, left: 0 }}>
                        <CartesianGrid stroke="var(--medium)" />
                        <XAxis dataKey="x" type="number" domain={[section.x_min, section.x_max]} stroke="var(--light)" tick={TICK} />
                        <YAxis stroke="var(--light)" tick={TICK} />
                        <Tooltip contentStyle={TOOLTIP_STYLE} />
                        {compiled.map((f, idx) => (
                            <Line key={idx} type="monotone" dataKey={`y${idx}`} name={f.label}
                                stroke={COLORS[idx % COLORS.length]} dot={false} strokeWidth={2} connectNulls isAnimationActive={false} />
                        ))}
                    </LineChart>
                </ResponsiveContainer>
                {(section.parameters || []).length > 0 && (
                    <div className="lesson-plot-controls">
                        {section.parameters.map(p => (
                            <label key={p.name} className="lesson-plot-control">
                                <span className="lesson-plot-control-name">{p.name} = {Number(params[p.name]).toPrecision(3) / 1}</span>
                                <input
                                    type="range" min={p.min} max={p.max} step={p.step} value={params[p.name]}
                                    onChange={e => setParams(prev => ({ ...prev, [p.name]: Number(e.target.value) }))}
                                />
                            </label>
                        ))}
                    </div>
                )}
            </div>
        </div>
    );
};

export default LessonPlot;
