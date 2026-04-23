// Unit tests for DeepFeedGraph layout helper (mirrors the logic in deepFeedGraph.js)

const NODE_W = 140;
const COL_GAP = 175;
const DEPTH_GAP = 105;
const MAX_COLS = 4;
const PADDING = 40;

function computeLayout(nodes) {
    const byDepth = {};
    for (const n of nodes) {
        const d = n.depth ?? 0;
        (byDepth[d] = byDepth[d] || []).push(n);
    }
    const positions = {};
    let currentY = PADDING;
    for (const d of Object.keys(byDepth).map(Number).sort((a, b) => a - b)) {
        const group = byDepth[d];
        const numSubRows = Math.ceil(group.length / MAX_COLS);
        for (let row = 0; row < numSubRows; row++) {
            const sub = group.slice(row * MAX_COLS, (row + 1) * MAX_COLS);
            const totalW = (sub.length - 1) * COL_GAP;
            sub.forEach((n, i) => {
                positions[n.node_id] = { x: PADDING + i * COL_GAP - totalW / 2, y: currentY };
            });
        }
        currentY += DEPTH_GAP;
    }
    return positions;
}

describe('computeLayout', () => {
    test('returns empty object for empty input', () => {
        expect(computeLayout([])).toEqual({});
    });

    test('assigns a position to every node', () => {
        const nodes = [
            { node_id: 'a', depth: 0 },
            { node_id: 'b', depth: 1 },
            { node_id: 'c', depth: 1 },
        ];
        const pos = computeLayout(nodes);
        expect(Object.keys(pos)).toHaveLength(3);
        for (const id of ['a', 'b', 'c']) expect(pos[id]).toBeDefined();
    });

    test('nodes at higher depth have greater y than nodes at lower depth', () => {
        const nodes = [
            { node_id: 'root', depth: 0 },
            { node_id: 'child', depth: 1 },
        ];
        const pos = computeLayout(nodes);
        expect(pos['child'].y).toBeGreaterThan(pos['root'].y);
    });

    test('nodes from different subjects at same depth share depth row', () => {
        const nodes = [
            { node_id: 'a1', depth: 0, feed_id: 'feed1' },
            { node_id: 'b1', depth: 0, feed_id: 'feed2' },
        ];
        const pos = computeLayout(nodes);
        expect(pos['a1'].y).toBe(pos['b1'].y);
    });

    test('wraps to new row after MAX_COLS nodes in same depth', () => {
        const nodes = Array.from({ length: MAX_COLS + 1 }, (_, i) => ({ node_id: String(i), depth: 0 }));
        const pos = computeLayout(nodes);
        const ys = new Set(Object.values(pos).map(p => p.y));
        expect(ys.size).toBeGreaterThan(1);
    });
});
