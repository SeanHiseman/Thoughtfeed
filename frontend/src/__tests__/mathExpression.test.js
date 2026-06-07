import { compileExpression } from '../functions/mathExpression';

describe('compileExpression', () => {
    const evalAt = (expr, scope) => compileExpression(expr)(scope);

    test('evaluates arithmetic with correct precedence', () => {
        expect(evalAt('2 + 3 * 4', {})).toBe(14);
        expect(evalAt('(2 + 3) * 4', {})).toBe(20);
        expect(evalAt('2 ^ 3 ^ 2', {})).toBe(512); // right-associative
    });

    test('handles unary minus and division', () => {
        expect(evalAt('-3 + 1', {})).toBe(-2);
        expect(evalAt('10 / 4', {})).toBe(2.5);
    });

    test('resolves the x variable and parameters from scope', () => {
        expect(evalAt('k * x + b', { x: 2, k: 3, b: 1 })).toBe(7);
    });

    test('supports functions and constants', () => {
        expect(evalAt('sin(0)', {})).toBe(0);
        expect(evalAt('sqrt(16)', {})).toBe(4);
        expect(evalAt('max(1, 5, 3)', {})).toBe(5);
        expect(evalAt('cos(pi)', {})).toBeCloseTo(-1, 10);
    });

    test('returns null for malformed or unsafe input', () => {
        expect(compileExpression('')).toBeNull();
        expect(compileExpression('2 +')).toBeNull();
        expect(compileExpression('(1 + 2')).toBeNull();
        expect(compileExpression('1 2 3')).toBeNull();
        expect(compileExpression('bogus(1)')).toBeNull(); // unknown function
        expect(compileExpression('window.alert(1)')).toBeNull(); // not real math, rejected
        expect(compileExpression('x = 1')).toBeNull();
    });

    test('compiled function evaluates lazily so unknown variables only fail at call time', () => {
        const fn = compileExpression('a * x');
        expect(typeof fn).toBe('function');
        expect(fn({ a: 2, x: 5 })).toBe(10);
        expect(() => fn({ x: 5 })).toThrow(); // missing parameter throws (caller guards)
    });
});
