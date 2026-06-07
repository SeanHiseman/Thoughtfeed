import { validateWidgetSection, WIDGET_TYPES } from '../../functions/lessons/widgetValidation.js';

describe('validateWidgetSection', () => {
    test('exposes the supported widget types', () => {
        expect([...WIDGET_TYPES].sort()).toEqual(['chart', 'diagram', 'plot']);
    });

    test('returns null for non-widget or missing sections', () => {
        expect(validateWidgetSection(null)).toBeNull();
        expect(validateWidgetSection({ type: 'content', body: 'x' })).toBeNull();
    });

    describe('chart', () => {
        test('accepts a valid bar chart and coerces numeric values', () => {
            const out = validateWidgetSection({
                type: 'chart', title: 'GDP', chart: 'bar', x_label: 'Year', y_label: 'USD',
                data: [{ label: '2020', value: '1.5' }, { label: '2021', value: 2 }],
            });
            expect(out).toMatchObject({ type: 'chart', chart: 'bar', x_label: 'Year' });
            expect(out.data).toEqual([{ label: '2020', value: 1.5 }, { label: '2021', value: 2 }]);
        });

        test('rejects an unknown chart kind', () => {
            expect(validateWidgetSection({ type: 'chart', chart: 'pie', data: [{ label: 'a', value: 1 }, { label: 'b', value: 2 }] })).toBeNull();
        });

        test('rejects fewer than two valid points', () => {
            expect(validateWidgetSection({ type: 'chart', chart: 'line', data: [{ label: 'a', value: 1 }, { label: 'b', value: 'nope' }] })).toBeNull();
        });
    });

    describe('diagram', () => {
        test('remaps node ids to safe tokens and keeps valid edges', () => {
            const out = validateWidgetSection({
                type: 'diagram', direction: 'LR',
                nodes: [{ id: 'start node', label: 'Start' }, { id: 'end', label: 'End' }],
                edges: [{ from: 'start node', to: 'end', label: 'go' }],
            });
            expect(out.direction).toBe('LR');
            expect(out.nodes.map(n => n.id)).toEqual(['n0', 'n1']);
            expect(out.edges).toEqual([{ from: 'n0', to: 'n1', label: 'go' }]);
        });

        test('drops edges referencing unknown nodes; null if none remain', () => {
            expect(validateWidgetSection({
                type: 'diagram',
                nodes: [{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }],
                edges: [{ from: 'a', to: 'zzz' }],
            })).toBeNull();
        });

        test('defaults an invalid direction to TD', () => {
            const out = validateWidgetSection({
                type: 'diagram', direction: 'sideways',
                nodes: [{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }],
                edges: [{ from: 'a', to: 'b' }],
            });
            expect(out.direction).toBe('TD');
        });
    });

    describe('plot', () => {
        test('accepts safe expressions and clamps parameter defaults into range', () => {
            const out = validateWidgetSection({
                type: 'plot', x_min: -5, x_max: 5,
                functions: [{ expr: 'sin(k*x)', label: 'wave' }],
                parameters: [{ name: 'k', min: 5, max: 1, default: 99, step: 0 }],
            });
            expect(out.functions).toEqual([{ expr: 'sin(k*x)', label: 'wave' }]);
            const k = out.parameters[0];
            expect(k.min).toBe(1);
            expect(k.max).toBe(5);
            expect(k.default).toBe(5); // clamped to max
            expect(k.step).toBeGreaterThan(0); // invalid step replaced
        });

        test('rejects expressions with disallowed characters', () => {
            expect(validateWidgetSection({ type: 'plot', functions: [{ expr: 'x = 1' }] })).toBeNull();
            expect(validateWidgetSection({ type: 'plot', functions: [{ expr: 'a[0]' }] })).toBeNull();
            expect(validateWidgetSection({ type: 'plot', functions: [{ expr: 'x; drop' }] })).toBeNull();
        });

        test('repairs an inverted x domain', () => {
            const out = validateWidgetSection({ type: 'plot', x_min: 10, x_max: 10, functions: [{ expr: 'x' }] });
            expect(out.x_min).toBe(-10);
            expect(out.x_max).toBe(10);
        });
    });
});
