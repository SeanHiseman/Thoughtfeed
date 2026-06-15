import { Posts } from '../../models/relationships.js';
import { safeJsonRepair } from './lessonUtils.js';
import { validateWidgetSection, WIDGET_TYPES } from './widgetValidation.js';

const WIKI_HEADERS = { 'User-Agent': 'Thoughtfeed/1.0 (educational platform; contact@thoughtfeed.com)', 'Accept': 'application/json' };

// ============================================================
// Relevance scoring helpers
// ============================================================

const relevanceScore = (candidateTitle, query) => {
    const words = query.toLowerCase().split(/\s+/).filter(w => w.length > 2);
    if (!words.length) return 0;
    const title = candidateTitle.toLowerCase();
    return words.filter(w => title.includes(w)).length / words.length;
};

/** Score how well an image title matches the query (0–1). */
const titleRelevance = (title, queryWords) => {
    if (!title || !queryWords.length) return 0;
    const t = title.toLowerCase();
    return queryWords.filter(w => t.includes(w)).length / queryWords.length;
};

/** Build query variants and meaningful words for relevance scoring. */
const buildQueries = (query) => {
    const cleaned = query.replace(/\([\d\s–-]+\)/g, '').replace(/[^\w\s]/g, ' ').replace(/\s+/g, ' ').trim();
    const words = cleaned.split(/\s+/);
    const queries = [cleaned];
    if (words.length > 4) queries.push(words.slice(0, 4).join(' '));
    if (words.length > 3) queries.push(words.slice(0, 3).join(' '));
    // Meaningful words: >3 chars. If none qualify, fall back to all words >1 char.
    let scoreWords = words.filter(w => w.length > 3).map(w => w.toLowerCase());
    if (!scoreWords.length) scoreWords = words.filter(w => w.length > 1).map(w => w.toLowerCase());
    return { queries, scoreWords };
};

// ============================================================
// Media fetchers
// ============================================================

const fetchYouTubeVideo = async (query) => {
    try {
        const apiKey = process.env.YOUTUBE_API_KEY;
        if (!apiKey) { console.error('[fetchYouTubeVideo] YOUTUBE_API_KEY not set'); return null; }
        //console.log(`[fetchYouTubeVideo] Searching YouTube for: "${query}"`);
        const params = new URLSearchParams({
            part: 'snippet',
            type: 'video',
            maxResults: '5',
            q: query,
            videoEmbeddable: 'true',
            key: apiKey
        });
        const resp = await fetch(`https://www.googleapis.com/youtube/v3/search?${params}`);
        if (!resp.ok) {
            //console.error(`[fetchYouTubeVideo] YouTube API responded ${resp.status} for query: "${query}"`);
            return null;
        }
        const data = await resp.json();
        const items = data?.items || [];
        if (!items.length) {
            //console.log(`[fetchYouTubeVideo] No results for query: "${query}"`);
            return null;
        }
        // Pick the result whose title best matches the query
        let best = items[0], bestScore = -1;
        for (const item of items) {
            const score = relevanceScore(item.snippet?.title || '', query);
            if (score > bestScore) { bestScore = score; best = item; }
        }
        const item = best;
        //console.log(`[fetchYouTubeVideo] Found: "${item.snippet?.title}" (${item.id?.videoId}) score=${bestScore.toFixed(2)}`);
        return {
            videoId: item.id?.videoId,
            title: item.snippet?.title || '',
            channelTitle: item.snippet?.channelTitle || '',
            thumbnail: item.snippet?.thumbnails?.high?.url || item.snippet?.thumbnails?.default?.url || ''
        };
    } catch (err) {
        console.error('[fetchYouTubeVideo] error:', err.message);
        return null;
    }
};

/** Fetch the lead image from the most relevant Wikipedia article.
 *  Wikipedia editors choose lead images to directly represent the subject — far more reliable than tag-based search.
 *  Scores articles by snippet relevance to avoid disambiguation mismatches. */
const fetchWikipediaLeadImage = async (query) => {
    const { queries, scoreWords } = buildQueries(query);
    for (const q of queries) {
        try {
            // Find matching Wikipedia articles
            const searchParams = new URLSearchParams({
                action: 'query', list: 'search', srsearch: q, srlimit: '5',
                format: 'json', origin: '*'
            });
            const searchResp = await fetch(`https://en.wikipedia.org/w/api.php?${searchParams}`, { headers: WIKI_HEADERS });
            if (!searchResp.ok) continue;
            const searchData = await searchResp.json();
            const articles = searchData?.query?.search || [];
            if (!articles.length) continue;
            // Score articles by how well their title+snippet match the query context
            const scored = articles.map(a => {
                const text = `${a.title} ${(a.snippet || '').replace(/<[^>]*>/g, '')}`.toLowerCase();
                const matches = scoreWords.filter(w => text.includes(w)).length;
                return { title: a.title, score: scoreWords.length ? matches / scoreWords.length : 0 };
            }).sort((a, b) => b.score - a.score);
            const titles = scored.map(s => s.title);
            // Get the lead image (thumbnail) for the top articles, in relevance order
            const imgParams = new URLSearchParams({
                action: 'query', titles: titles.slice(0, 5).join('|'),
                prop: 'pageimages', pithumbsize: '1200', piprop: 'thumbnail|name',
                format: 'json', origin: '*'
            });
            const imgResp = await fetch(`https://en.wikipedia.org/w/api.php?${imgParams}`, { headers: WIKI_HEADERS });
            if (!imgResp.ok) continue;
            const imgData = await imgResp.json();
            const pagesMap = imgData?.query?.pages || {};
            // Return the first page (in relevance order) that has a thumbnail
            for (const title of titles) {
                const page = Object.values(pagesMap).find(p => p.title === title && p.thumbnail?.source);
                if (page) {
                    //console.log(`[fetchWikipediaLeadImage] "${page.title}": ${page.thumbnail.source}`);
                    return {
                        url: page.thumbnail.source,
                        alt: page.title,
                        source: 'Wikipedia',
                        sourceUrl: `https://en.wikipedia.org/wiki/${encodeURIComponent(page.title.replace(/ /g, '_'))}`
                    };
                }
            }
        } catch (err) { /* try next query */ }
    }
    return null;
};

/** Search Openverse and return the best-matching result by title relevance.
 *  Requires ≥50% of meaningful query words to appear in the image title. */
const searchOpenverse = async (q, scoreWords, extraParams = {}) => {
    try {
        const params = new URLSearchParams({ q, page_size: '10', ...extraParams });
        const resp = await fetch(`https://api.openverse.org/v1/images/?${params}`, { headers: { 'Accept': 'application/json' } });
        if (!resp.ok) return null;
        const data = await resp.json();
        const results = data?.results || [];
        if (!results.length) return null;
        const scored = results
            .map(r => ({ r, score: titleRelevance(r.title, scoreWords) }))
            .filter(x => x.score >= 0.5)
            .sort((a, b) => b.score - a.score);
        return scored.length ? scored[0].r : null;
    } catch (err) { return null; }
};

const toImageResult = (item, query, sourceName) => ({
    url: item.url,
    alt: item.title || query,
    source: sourceName || item.source || 'Openverse',
    sourceUrl: item.foreign_landing_url || null
});

/** Search for a general photo/image — Wikipedia lead image first, then Wikimedia Commons, then all Openverse. */
const fetchOpenverseImage = async (query) => {
    // Wikipedia lead images are editorially chosen to represent the subject — most reliable
    const wikiLead = await fetchWikipediaLeadImage(query);
    if (wikiLead) return wikiLead;
    const { queries, scoreWords } = buildQueries(query);
    if (!scoreWords.length) return null;
    for (const q of queries) {
        const wikiItem = await searchOpenverse(q, scoreWords, { source: 'wikimedia' });
        if (wikiItem) {
            //console.log(`[fetchOpenverseImage] Wikimedia match for "${q}": "${wikiItem.title}"`);
            return toImageResult(wikiItem, query, 'Wikimedia Commons');
        }
    }
    for (const q of queries) {
        const item = await searchOpenverse(q, scoreWords);
        if (item) {
            //console.log(`[fetchOpenverseImage] Openverse match for "${q}": "${item.title}" (${item.source})`);
            return toImageResult(item, query);
        }
    }
    //console.log(`[fetchOpenverseImage] no relevant result for "${query}"`);
    return null;
};

const fetchNASAImage = async (query) => {
    const tryQuery = async (q) => {
        try {
            const params = new URLSearchParams({ q, media_type: 'image', page_size: '5' });
            //console.log(`[fetchNASAImage] Searching for: "${q}"`);
            const resp = await fetch(`https://images-api.nasa.gov/search?${params}`);
            if (!resp.ok) { console.log(`[fetchNASAImage] HTTP ${resp.status} for "${q}"`); return null; }
            const data = await resp.json();
            const items = data?.collection?.items || [];
            if (!items.length) { console.log(`[fetchNASAImage] no results for "${q}"`); return null; }
            const item = items[0];
            const imgUrl = item.links?.find(l => l.rel === 'preview')?.href;
            if (!imgUrl) return null;
            const nasaId = item.data?.[0]?.nasa_id;
            return {
                url: imgUrl, alt: item.data?.[0]?.title || query,
                caption: item.data?.[0]?.description?.slice(0, 200) || null,
                source: 'NASA', sourceUrl: nasaId ? `https://images.nasa.gov/details/${nasaId}` : 'https://images.nasa.gov'
            };
        } catch (err) { console.error('[fetchNASAImage] error:', err.message); return null; }
    };
    const words = query.trim().split(/\s+/);
    const queries = [query];
    if (words.length > 3) queries.push(words.slice(0, 3).join(' '));
    if (words.length > 2) queries.push(words.slice(0, 2).join(' '));
    for (const q of queries) {
        const result = await tryQuery(q);
        if (result) return result;
    }
    return null;
};

const fetchMetImage = async (query) => {
    try {
        const searchParams = new URLSearchParams({ q: query, hasImages: 'true' });
        const searchResp = await fetch(`https://collectionapi.metmuseum.org/public/collection/v1/search?${searchParams}`);
        if (!searchResp.ok) return null;
        const searchData = await searchResp.json();
        const objectIds = (searchData?.objectIDs || []).slice(0, 5);
        for (const id of objectIds) {
            const objResp = await fetch(`https://collectionapi.metmuseum.org/public/collection/v1/objects/${id}`);
            if (!objResp.ok) continue;
            const obj = await objResp.json();
            if (!obj.primaryImage) continue;
            const caption = [obj.artistDisplayName, obj.objectDate, obj.medium].filter(Boolean).join(' · ').slice(0, 200) || null;
            return {
                url: obj.primaryImage, alt: obj.title || query, caption,
                source: 'The Metropolitan Museum of Art', sourceUrl: obj.objectURL
            };
        }
        return null;
    } catch (err) { console.error('[fetchMetImage] error:', err.message); return null; }
};

const IMAGE_FETCHERS = { nasa: fetchNASAImage, met: fetchMetImage, wikimedia: fetchOpenverseImage };

// ============================================================
// Section resolution
// ============================================================

/** Resolve all image and video sections in parallel. Interactive HTML is generated separately in the background. */
// Matches inline markdown links to English Wikipedia articles in content body text.
const WIKI_LINK_PATTERN = '\\[([^\\]]+)\\]\\((https?:\\/\\/en\\.wikipedia\\.org\\/wiki\\/([^)\\s]+))\\)';

const titleFromWikiUrl = (encoded) => {
    try { return decodeURIComponent(encoded.split('#')[0]).replace(/_/g, ' '); }
    catch { return encoded.split('#')[0].replace(/_/g, ' '); }
};

/**
 * The model invents Wikipedia URLs from memory, so many 404. Verify every inline
 * en.wikipedia.org link against the API in batches: rewrite to the canonical
 * (normalized/redirected) title, and strip dead links (keeping the link text).
 * Mutates content section bodies in place. Network failures leave links untouched.
 */
const validateWikipediaLinks = async (sections) => {
    if (!Array.isArray(sections)) return sections;
    const wanted = new Set();
    for (const s of sections) {
        if (s?.type === 'content' && typeof s.body === 'string') {
            for (const m of s.body.matchAll(new RegExp(WIKI_LINK_PATTERN, 'g'))) wanted.add(titleFromWikiUrl(m[3]));
        }
    }
    if (!wanted.size) return sections;
    const canonical = new Map(); // input title -> canonical title, or null if the article is missing
    const titles = [...wanted];
    for (let i = 0; i < titles.length; i += 50) {
        const batch = titles.slice(i, i + 50);
        try {
            const params = new URLSearchParams({ action: 'query', titles: batch.join('|'), redirects: '1', format: 'json', origin: '*' });
            const resp = await fetch(`https://en.wikipedia.org/w/api.php?${params}`, { headers: WIKI_HEADERS });
            if (!resp.ok) { batch.forEach(t => canonical.set(t, t)); continue; }
            const q = (await resp.json())?.query || {};
            const remap = new Map();
            for (const n of (q.normalized || [])) remap.set(n.from, n.to);
            for (const r of (q.redirects || [])) remap.set(r.from, r.to);
            const pagesByTitle = {};
            for (const p of Object.values(q.pages || {})) pagesByTitle[p.title] = p;
            for (const t of batch) {
                let resolved = t, guard = 0;
                while (remap.has(resolved) && guard++ < 5) resolved = remap.get(resolved);
                const page = pagesByTitle[resolved];
                canonical.set(t, (!page || page.missing !== undefined) ? null : page.title);
            }
        } catch { batch.forEach(t => canonical.set(t, t)); }
    }
    let stripped = 0;
    for (const s of sections) {
        if (s?.type !== 'content' || typeof s.body !== 'string') continue;
        s.body = s.body.replace(new RegExp(WIKI_LINK_PATTERN, 'g'), (full, text, _url, encoded) => {
            const canon = canonical.get(titleFromWikiUrl(encoded));
            if (canon === undefined) return full;
            if (canon === null) { stripped++; return text; }
            return `[${text}](https://en.wikipedia.org/wiki/${encodeURIComponent(canon.replace(/ /g, '_'))})`;
        });
    }
    if (stripped) console.log(`[validateWikipediaLinks] stripped ${stripped} dead link(s)`);
    return sections;
};

const resolveAllSections = async (sections, lessonTitle) => {
    if (!Array.isArray(sections) || sections.length === 0) return sections;
    const _start = Date.now();
    await validateWikipediaLinks(sections);
    const videoSections = sections.filter(s => s.type === 'video').length;
    const imageSections = sections.filter(s => s.type === 'image').length;
    console.log(`[resolveAllSections] START: ${sections.length} sections (${videoSections} video, ${imageSections} image)`);
    const results = await Promise.all(sections.map(async (section) => {
        const _t = Date.now();
        // Interactive widgets (chart/diagram/plot) are validated and sanitised here;
        // malformed config is dropped (returns null) so a broken widget can never
        // reach the client.
        if (WIDGET_TYPES.has(section.type)) return validateWidgetSection(section);
        if (section.type === 'image') {
            const hint = section.source_hint || 'wikimedia';
            const primary = IMAGE_FETCHERS[hint] || fetchOpenverseImage;
            let result = await primary(section.search_query || section.title || '');
            if (!result && hint !== 'wikimedia') {
                result = await fetchOpenverseImage(section.search_query || section.title || '');
            }
            console.log(`[resolveAllSections] image "${section.title?.slice(0, 40)}" — ${Date.now() - _t}ms${result ? '' : ' (no result, dropped)'}`);
            if (!result) return null;
            // Preserve Grok's caption; use result fields for url/alt/source
            return { ...section, url: result.url, alt: result.alt, source: result.source, sourceUrl: result.sourceUrl };
        }
        if (section.type === 'video') {
            const searchTerm = section.search_query || section.title || '';
            const result = await fetchYouTubeVideo(searchTerm);
            console.log(`[resolveAllSections] video "${searchTerm.slice(0, 40)}" — ${Date.now() - _t}ms${result ? ` (${result.videoId})` : ' (no result, dropped)'}`);
            if (result) {
                section.videoId = result.videoId;
                section.channelTitle = result.channelTitle;
                section.thumbnail = result.thumbnail;
                return section;
            }
            return null;
        }
        return section; // interactive sections passed through with html: null, generated in background
    }));

    console.log(`[resolveAllSections] DONE — ${Date.now() - _start}ms`);
    return results.filter(Boolean);
};

// ============================================================
// Source resolution
// ============================================================

/** Use xAI Agent Tools web search to find real verified sources for a topic. Returns array or null on failure. */
const resolveSourcesWithSearch = async (topic) => {
    try {
        const resp = await fetch('https://api.x.ai/v1/responses', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${process.env.XAI_API_KEY}`
            },
            body: JSON.stringify({
                model: 'grok-4-1-fast-non-reasoning',
                stream: false,
                input: [{
                    role: 'user',
                    content: `Search the web and find 3-4 authoritative online sources for learning about: "${topic}". Return ONLY a JSON array with no markdown fences: [{"title":"...","url":"https://..."}]. Every URL must be a real page you have confirmed exists.`
                }],
                tools: [{ type: 'web_search' }]
            })
        });
        if (!resp.ok) throw new Error(`${resp.status} ${await resp.text()}`);
        const data = await resp.json();
        // Response structure: output[n].content[n] where type === 'output_text'
        const allContent = (data.output || []).flatMap(o => o.content || []);
        const textItem = allContent.find(c => c.type === 'output_text');
        const text = textItem?.text?.trim();
        // Annotations contain url_citation entries: { type: 'url_citation', url, start_index, end_index, title (citation number) }
        // title is just "1","2" etc — extract real titles from inline markdown links [[N]](url) in text
        const annotations = allContent.flatMap(c => c.annotations || []).filter(c => c?.type === 'url_citation' && c.url?.startsWith('http'));
        if (annotations.length >= 1) {
            return annotations.slice(0, 4).map(c => {
                // Try to find a page title from the text around this citation
                const inlineMatch = text?.match(new RegExp(`\\[([^\\]]+)\\]\\(${c.url.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\)`));
                const title = inlineMatch?.[1] || new URL(c.url).hostname.replace(/^www\./, '');
                return { title, url: c.url };
            });
        }
        // Fall back to parsing the model's JSON text response
        if (!text) return null;
        const cleaned = text.replace(/^```json?\s*/i, '').replace(/\s*```$/i, '').trim();
        const parsed = JSON.parse(safeJsonRepair(cleaned, 'sources'));
        const arr = Array.isArray(parsed) ? parsed : (parsed.sources || parsed.references || []);
        const valid = arr.filter(s => s?.title && typeof s.url === 'string' && s.url.startsWith('http'));
        return valid.length >= 1 ? valid : null;
    } catch (err) {
        console.error(`[resolveSourcesWithSearch] failed for "${topic}":`, err.message);
        return null;
    }
};

/** Resolve sources for a saved lesson in the background and patch the DB record. */
const resolveSourcesBackground = (postId, lessonTitle, isCourse) => {
    (async () => {
        try {
            const post = await Posts.findByPk(postId, { attributes: ['lesson_content'] });
            if (!post?.lesson_content) return;
            const lc = post.lesson_content;
            if (!isCourse) {
                const sources = await resolveSourcesWithSearch(lessonTitle);
                if (!sources) return;
                const cur = await Posts.findByPk(postId, { attributes: ['lesson_content'] });
                if (!cur) return;
                await Posts.update({ lesson_content: { ...cur.lesson_content, sources } }, { where: { post_id: postId } });
                //console.log(`[sources] Resolved ${sources.length} sources for post ${postId}`);
            } else {
                const partKeys = Object.keys(lc.parts || {}).sort((a, b) => Number(a) - Number(b));
                const results = await Promise.all(
                    partKeys.map(key => resolveSourcesWithSearch(`${lessonTitle} — ${lc.parts[key]?.title || ''}`))
                );
                const cur = await Posts.findByPk(postId, { attributes: ['lesson_content'] });
                if (!cur) return;
                const content = { ...cur.lesson_content, parts: { ...cur.lesson_content.parts } };
                for (let i = 0; i < partKeys.length; i++) {
                    if (results[i]) {
                        content.parts[partKeys[i]] = { ...content.parts[partKeys[i]], sources: results[i] };
                    }
                }
                const resolved = results.filter(Boolean).length;
                if (!resolved) return;
                await Posts.update({ lesson_content: content }, { where: { post_id: postId } });
                //console.log(`[sources] Resolved sources for ${resolved}/${partKeys.length} parts of post ${postId}`);
            }
        } catch (err) {
            console.error(`[resolveSourcesBackground] failed for post ${postId}:`, err.message);
        }
    })();
};

export {
    buildQueries,
    fetchMetImage,
    fetchNASAImage,
    fetchOpenverseImage,
    fetchWikipediaLeadImage,
    fetchYouTubeVideo,
    IMAGE_FETCHERS,
    relevanceScore,
    resolveAllSections,
    resolveSourcesBackground,
    resolveSourcesWithSearch,
    searchOpenverse,
    titleRelevance,
    toImageResult,
    validateWikipediaLinks,
    WIKI_HEADERS,
};
