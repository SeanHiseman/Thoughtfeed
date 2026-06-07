/**
 * Tiny safe math expression evaluator for interactive lesson plots.
 *
 * No eval / new Function — a recursive-descent parser over a fixed grammar, so it
 * can never execute arbitrary code. compileExpression returns an evaluator
 * fn(scope) -> number, or null when the expression is invalid (the caller then
 * drops that function so a bad expression can never break the plot).
 *
 * Grammar (lowest to highest precedence):
 *   expr   := term (('+' | '-') term)*
 *   term   := factor (('*' | '/') factor)*
 *   factor := unary ('^' factor)?          // right-associative
 *   unary  := '-' unary | primary
 *   primary := number | const | variable | func '(' args ')' | '(' expr ')'
 */

const FUNCS = {
    abs: Math.abs, acos: Math.acos, asin: Math.asin, atan: Math.atan,
    ceil: Math.ceil, cos: Math.cos, cosh: Math.cosh, exp: Math.exp,
    floor: Math.floor, ln: Math.log, log: Math.log, log10: Math.log10,
    max: Math.max, min: Math.min, pow: Math.pow, round: Math.round,
    sign: Math.sign, sin: Math.sin, sinh: Math.sinh, sqrt: Math.sqrt,
    tan: Math.tan, tanh: Math.tanh,
};
const CONSTS = { e: Math.E, pi: Math.PI };

const tokenize = (input) => {
    const tokens = [];
    let i = 0;
    while (i < input.length) {
        const c = input[i];
        if (/\s/.test(c)) { i++; continue; }
        if (/[0-9.]/.test(c)) {
            let num = '';
            while (i < input.length && /[0-9.]/.test(input[i])) num += input[i++];
            const v = parseFloat(num);
            if (!Number.isFinite(v)) return null;
            tokens.push({ t: 'num', v });
            continue;
        }
        if (/[a-zA-Z_]/.test(c)) {
            let id = '';
            while (i < input.length && /[a-zA-Z0-9_]/.test(input[i])) id += input[i++];
            tokens.push({ t: 'id', v: id });
            continue;
        }
        if ('+-*/^(),'.includes(c)) { tokens.push({ t: 'op', v: c }); i++; continue; }
        return null; // invalid character
    }
    return tokens;
};

const parse = (tokens) => {
    let pos = 0;
    const peek = () => tokens[pos];
    const next = () => tokens[pos++];
    const eat = (v) => { const t = next(); if (!t || t.v !== v) throw new Error(`expected ${v}`); };

    const parseExpr = () => {
        let left = parseTerm();
        while (peek() && peek().t === 'op' && (peek().v === '+' || peek().v === '-')) {
            const op = next().v;
            const right = parseTerm();
            const l = left;
            left = op === '+' ? (s) => l(s) + right(s) : (s) => l(s) - right(s);
        }
        return left;
    };
    const parseTerm = () => {
        let left = parseFactor();
        while (peek() && peek().t === 'op' && (peek().v === '*' || peek().v === '/')) {
            const op = next().v;
            const right = parseFactor();
            const l = left;
            left = op === '*' ? (s) => l(s) * right(s) : (s) => l(s) / right(s);
        }
        return left;
    };
    const parseFactor = () => {
        const base = parseUnary();
        if (peek() && peek().t === 'op' && peek().v === '^') {
            next();
            const exp = parseFactor(); // right-associative
            return (s) => Math.pow(base(s), exp(s));
        }
        return base;
    };
    const parseUnary = () => {
        if (peek() && peek().t === 'op' && peek().v === '-') {
            next();
            const u = parseUnary();
            return (s) => -u(s);
        }
        return parsePrimary();
    };
    const parsePrimary = () => {
        const t = next();
        if (!t) throw new Error('unexpected end');
        if (t.t === 'num') { const v = t.v; return () => v; }
        if (t.t === 'op' && t.v === '(') {
            const e = parseExpr();
            eat(')');
            return e;
        }
        if (t.t === 'id') {
            if (peek() && peek().t === 'op' && peek().v === '(') {
                next(); // '('
                const args = [];
                if (!(peek() && peek().v === ')')) {
                    args.push(parseExpr());
                    while (peek() && peek().v === ',') { next(); args.push(parseExpr()); }
                }
                eat(')');
                const fn = FUNCS[t.v];
                if (!fn) throw new Error(`unknown function ${t.v}`);
                return (s) => fn(...args.map((a) => a(s)));
            }
            if (t.v in CONSTS) { const v = CONSTS[t.v]; return () => v; }
            const name = t.v;
            return (s) => {
                const val = s[name];
                if (typeof val !== 'number') throw new Error(`unknown variable ${name}`);
                return val;
            };
        }
        throw new Error('unexpected token');
    };

    const result = parseExpr();
    if (pos !== tokens.length) throw new Error('trailing tokens');
    return result;
};

const compileExpression = (expr) => {
    try {
        const tokens = tokenize(expr);
        if (!tokens || tokens.length === 0) return null;
        const fn = parse(tokens);
        // Smoke test against a scope that resolves any variable, so parameter names
        // (unknown at compile time) don't cause a false rejection.
        const probe = new Proxy({}, { get: () => 1 });
        if (typeof fn(probe) !== 'number') return null;
        return fn;
    } catch {
        return null;
    }
};

export { compileExpression };
