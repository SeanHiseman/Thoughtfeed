import api from '../api';

const CACHE_KEY_PREFIX = 'conceptMastery_';
const CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes

/** Get cached mastery data from localStorage, or fetch from API if stale/missing. */
export async function getConceptMastery(userId) {
    const cacheKey = CACHE_KEY_PREFIX + userId;
    const tsKey = cacheKey + '_ts';

    try {
        const cached = localStorage.getItem(cacheKey);
        const ts = localStorage.getItem(tsKey);
        if (cached && ts && (Date.now() - Number(ts)) < CACHE_TTL_MS) {
            return JSON.parse(cached);
        }
    } catch {}

    // Fetch fresh data
    try {
        const { data } = await api.get('/my_concept_mastery');
        if (data.success && data.mastery) {
            setConceptMasteryCache(userId, data.mastery);
            return data.mastery;
        }
    } catch (err) {
        console.error('[conceptMastery] fetch failed:', err.message);
    }

    return [];
}

/** Update the localStorage cache directly (optimistic update after score submission). */
export function setConceptMasteryCache(userId, mastery) {
    const cacheKey = CACHE_KEY_PREFIX + userId;
    try {
        localStorage.setItem(cacheKey, JSON.stringify(mastery));
        localStorage.setItem(cacheKey + '_ts', String(Date.now()));
    } catch {}
}

/** Invalidate the cache so the next read triggers a fresh fetch. */
export function invalidateConceptMasteryCache(userId) {
    try {
        localStorage.removeItem(CACHE_KEY_PREFIX + userId);
        localStorage.removeItem(CACHE_KEY_PREFIX + userId + '_ts');
    } catch {}
}
