/**
 * Schema validation for interactive lesson widget sections (chart, diagram, plot).
 *
 * Reliability-first: the lesson generator may emit these section types, but only
 * sections that pass strict validation are kept. Anything malformed is dropped
 * before it is ever stored, so a broken widget can never reach the client. The
 * frontend components render pre-built, tested libraries (recharts / mermaid) from
 * this sanitised config — they never execute model-authored code.
 */

const WIDGET_TYPES = new Set(['chart', 'diagram', 'plot']);

const MAX_POINTS = 24;
const MAX_NODES = 16;
const MAX_EDGES = 32;
const MAX_FUNCS = 4;
const MAX_PARAMS = 4;

// Allowed characters in a plot expression: digits, identifiers, math operators,
// parentheses, comma, dot, whitespace. Blocks anything that could be code.
const EXPR_RE = /^[0-9a-zA-Z_+\-*/^().,\s]+$/;

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const isStr = (v) => typeof v === 'string' && v.trim().length > 0;
const clamp = (v, max) => String(v).slice(0, max);

const validateChart = (s) => {
    const kind = s.chart === 'line' ? 'line' : s.chart === 'bar' ? 'bar' : null;
    if (!kind || !Array.isArray(s.data)) return null;
    const data = s.data
        .filter((d) => d && isStr(d.label) && isNum(Number(d.value)))
        .slice(0, MAX_POINTS)
        .map((d) => ({ label: clamp(d.label, 60), value: Number(d.value) }));
    if (data.length < 2) return null;
    return {
        type: 'chart',
        title: clamp(s.title || 'Chart', 120),
        chart: kind,
        x_label: isStr(s.x_label) ? clamp(s.x_label, 40) : '',
        y_label: isStr(s.y_label) ? clamp(s.y_label, 40) : '',
        data,
    };
};

const validateDiagram = (s) => {
    if (!Array.isArray(s.nodes) || !Array.isArray(s.edges)) return null;
    // Remap node ids to safe, collision-free tokens (n0, n1, ...) so the rendered
    // mermaid definition can never be malformed by an awkward model-supplied id.
    const idMap = new Map();
    const nodes = [];
    for (const n of s.nodes) {
        if (!n || !isStr(n.id) || !isStr(n.label)) continue;
        if (nodes.length >= MAX_NODES) break;
        const orig = String(n.id);
        if (idMap.has(orig)) continue;
        const safe = `n${idMap.size}`;
        idMap.set(orig, safe);
        nodes.push({ id: safe, label: clamp(n.label, 80) });
    }
    if (nodes.length < 2) return null;
    const edges = [];
    for (const e of s.edges) {
        if (!e || !idMap.has(String(e.from)) || !idMap.has(String(e.to))) continue;
        if (edges.length >= MAX_EDGES) break;
        edges.push({
            from: idMap.get(String(e.from)),
            to: idMap.get(String(e.to)),
            label: isStr(e.label) ? clamp(e.label, 60) : '',
        });
    }
    if (edges.length < 1) return null;
    const direction = ['TD', 'LR', 'BT', 'RL'].includes(s.direction) ? s.direction : 'TD';
    return { type: 'diagram', title: clamp(s.title || 'Diagram', 120), direction, nodes, edges };
};

const validatePlot = (s) => {
    if (!Array.isArray(s.functions)) return null;
    const functions = s.functions
        .filter((f) => f && isStr(f.expr) && EXPR_RE.test(f.expr))
        .slice(0, MAX_FUNCS)
        .map((f) => ({
            expr: clamp(f.expr.trim(), 120),
            label: isStr(f.label) ? clamp(f.label, 60) : clamp(f.expr.trim(), 60),
        }));
    if (functions.length < 1) return null;
    let xMin = isNum(s.x_min) ? s.x_min : -10;
    let xMax = isNum(s.x_max) ? s.x_max : 10;
    if (xMax <= xMin) { xMin = -10; xMax = 10; }
    const parameters = (Array.isArray(s.parameters) ? s.parameters : [])
        .filter((p) => p && isStr(p.name) && /^[a-zA-Z]\w*$/.test(p.name) && p.name !== 'x')
        .slice(0, MAX_PARAMS)
        .map((p) => {
            const lo = Math.min(isNum(p.min) ? p.min : 0, isNum(p.max) ? p.max : 1);
            const hi = Math.max(isNum(p.min) ? p.min : 0, isNum(p.max) ? p.max : 1);
            const range = hi - lo;
            const def = isNum(p.default) ? Math.min(Math.max(p.default, lo), hi) : lo;
            const step = isNum(p.step) && p.step > 0 ? p.step : (range > 0 ? range / 100 : 0.1);
            return { name: p.name, min: lo, max: hi, default: def, step };
        });
    return { type: 'plot', title: clamp(s.title || 'Interactive plot', 120), x_min: xMin, x_max: xMax, functions, parameters };
};

/**
 * Validate and sanitise a widget section. Returns a clean section on success or
 * null when the config is malformed (caller drops null sections).
 */
const validateWidgetSection = (s) => {
    if (!s || !WIDGET_TYPES.has(s.type)) return null;
    try {
        if (s.type === 'chart') return validateChart(s);
        if (s.type === 'diagram') return validateDiagram(s);
        if (s.type === 'plot') return validatePlot(s);
    } catch {
        return null;
    }
    return null;
};

export { validateWidgetSection, WIDGET_TYPES };
