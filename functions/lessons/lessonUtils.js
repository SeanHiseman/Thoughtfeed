import { jsonrepair as _jsonrepair } from 'jsonrepair';

/** Wrapper around jsonrepair that logs context on failure instead of crashing the process. */
const safeJsonRepair = (text, label = '') => {
    try {
        return _jsonrepair(text);
    } catch (err) {
        const pos = err.position || 0;
        const snippet = text.slice(Math.max(0, pos - 80), pos + 80);
        console.error(`[json-repair] Failed${label ? ` (${label})` : ''} at position ${pos}: ${err.message}\n  ...${snippet}...`);
        throw new Error(`JSON repair failed${label ? ` (${label})` : ''}: ${err.message} at position ${pos}`);
    }
};

export { safeJsonRepair };
