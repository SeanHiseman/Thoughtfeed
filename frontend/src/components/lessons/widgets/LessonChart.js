import { Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

/**
 * Renders a validated chart section (bar or line) from explicit data points.
 * Data is sanitised server-side; this component only guards against an empty set.
 */
const TOOLTIP_STYLE = { background: 'var(--dark)', border: 'none', borderRadius: '8px', color: 'var(--lightest)' };
const TICK = { fontSize: 12, fill: 'var(--lightest)' };

const LessonChart = ({ section }) => {
    const data = (section.data || []).filter(d => d && Number.isFinite(Number(d.value)))
        .map(d => ({ label: d.label, value: Number(d.value) }));
    if (data.length < 2) return null;
    const isLine = section.chart === 'line';
    const Chart = isLine ? LineChart : BarChart;

    return (
        <div className="lesson-content-section">
            <h2 className="lesson-section-title">{section.title}</h2>
            <div className="lesson-widget">
                <ResponsiveContainer width="100%" height={300}>
                    <Chart data={data} margin={{ top: 8, right: 16, bottom: section.x_label ? 28 : 8, left: section.y_label ? 12 : 0 }}>
                        <CartesianGrid stroke="var(--medium)" vertical={false} />
                        <XAxis
                            dataKey="label" stroke="var(--light)" tick={TICK}
                            label={section.x_label ? { value: section.x_label, position: 'insideBottom', offset: -14, fill: 'var(--light)' } : undefined}
                        />
                        <YAxis
                            stroke="var(--light)" tick={TICK}
                            label={section.y_label ? { value: section.y_label, angle: -90, position: 'insideLeft', fill: 'var(--light)' } : undefined}
                        />
                        <Tooltip contentStyle={TOOLTIP_STYLE} cursor={{ fill: 'var(--color-accent-green-a8)' }} />
                        {isLine
                            ? <Line type="monotone" dataKey="value" name={section.y_label || 'Value'} stroke="var(--color-accent-green)" strokeWidth={2} dot={{ r: 3 }} isAnimationActive={false} />
                            : <Bar dataKey="value" name={section.y_label || 'Value'} fill="var(--color-accent-green)" radius={[4, 4, 0, 0]} isAnimationActive={false} />}
                    </Chart>
                </ResponsiveContainer>
            </div>
        </div>
    );
};

export default LessonChart;
