import { v4 } from 'uuid';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { UploadToS3 } from '../media_handling/s3Handling.js';
import { titleRelevance, WIKI_HEADERS } from './mediaFetchers.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const feedImagesDir = path.join(__dirname, '..', '..', 'media', 'feed_images');

/** Search Wikipedia for a relevant subject photo, download it, crop to square, and save.
 *  Returns the stored path/URL or null. */
const fetchSubjectPhoto = async (query, context = '') => {
    try {
        // Use context (e.g. lesson prompt) to disambiguate the search
        const searchQuery = context ? `${query} ${context}`.slice(0, 100) : query;
        const contextWords = (context || query).toLowerCase().split(/\s+/).filter(w => w.length > 2);
        // 1. Search Wikipedia for articles matching the subject
        const searchParams = new URLSearchParams({
            action: 'query', list: 'search', srsearch: searchQuery, srlimit: '5',
            format: 'json', origin: '*'
        });
        const searchResp = await fetch(`https://en.wikipedia.org/w/api.php?${searchParams}`, { headers: WIKI_HEADERS });
        if (!searchResp.ok) { console.log(`[subject-photo] Wikipedia search failed: ${searchResp.status}`); return null; }
        const articles = (await searchResp.json())?.query?.search || [];
        if (!articles.length) { console.log(`[subject-photo] No Wikipedia articles for "${searchQuery}"`); return null; }
        // 2. Score articles by relevance — check both title and snippet against context
        const scored = articles.map(a => {
            const text = `${a.title} ${(a.snippet || '').replace(/<[^>]*>/g, '')}`.toLowerCase();
            const matches = contextWords.filter(w => text.includes(w)).length;
            return { article: a, score: contextWords.length ? matches / contextWords.length : 0 };
        }).sort((a, b) => b.score - a.score);
        const candidates = scored.filter(s => s.score > 0).map(s => s.article);
        if (!candidates.length) candidates.push(articles[0]);
        //console.log(`[subject-photo] Candidates: ${candidates.map(a => a.title).join(', ')}`);
        // 3. Get lead images — try each candidate individually until one has a thumbnail
        let imageUrl = null;
        for (const candidate of candidates.slice(0, 3)) {
            const imgParams = new URLSearchParams({
                action: 'query', titles: candidate.title,
                prop: 'pageimages', pithumbsize: '400', piprop: 'thumbnail|name',
                format: 'json', origin: '*'
            });
            const imgResp = await fetch(`https://en.wikipedia.org/w/api.php?${imgParams}`, { headers: WIKI_HEADERS });
            if (!imgResp.ok) continue;
            const pages = Object.values((await imgResp.json())?.query?.pages || {}).filter(p => p.thumbnail?.source);
            if (pages.length) {
                imageUrl = pages[0].thumbnail.source;
                //console.log(`[subject-photo] Found image from "${candidate.title}"`);
                break;
            }
        }
        // 4. Fallback: Openverse/Wikimedia with relevance filtering
        if (!imageUrl) {
            //console.log(`[subject-photo] No Wikipedia thumbnails, trying Openverse`);
            const queryWords = query.toLowerCase().split(/\s+/).filter(w => w.length > 3);
            const ovParams = new URLSearchParams({ q: query, page_size: '10', source: 'wikimedia' });
            const ovResp = await fetch(`https://api.openverse.org/v1/images/?${ovParams}`, { headers: { 'Accept': 'application/json' } });
            if (ovResp.ok) {
                const results = (await ovResp.json())?.results || [];
                const scored = results
                    .filter(r => r.url && !/\.svg/i.test(r.url) && r.filetype !== 'svg')
                    .map(r => ({ r, score: titleRelevance(r.title, queryWords) }))
                    .filter(x => x.score >= 0.5)
                    .sort((a, b) => b.score - a.score);
                if (scored.length) {
                    imageUrl = scored[0].r.url;
                    //console.log(`[subject-photo] Openverse match: "${scored[0].r.title}" (score: ${scored[0].score})`);
                }
            }
        }
        if (!imageUrl) { console.log(`[subject-photo] No image found for "${query}"`); return null; }
        // 5. Download the image
        const dlResp = await fetch(imageUrl);
        if (!dlResp.ok) { console.log(`[subject-photo] Download failed: ${dlResp.status} for ${imageUrl}`); return null; }
        const rawBuffer = Buffer.from(await dlResp.arrayBuffer());
        const contentType = dlResp.headers.get('content-type') || 'image/jpeg';
        if (contentType.includes('svg') || rawBuffer.slice(0, 200).toString().trimStart().startsWith('<svg')) {
            //console.log(`[subject-photo] Skipping SVG image for "${query}"`);
            return null;
        }
        const ext = contentType.includes('png') ? '.png' : contentType.includes('webp') ? '.webp' : '.jpg';
        const fileName = `feed-image-${v4()}${ext}`;
        // 6. Save to S3 or local
        if (process.env.NODE_ENV === 'production') {
            const s3Key = `feed-images/${fileName}`;
            await UploadToS3(s3Key, rawBuffer, contentType);
            return `https://${process.env.CLOUDFRONT_DOMAIN}/${s3Key}`;
        } else {
            if (!fs.existsSync(feedImagesDir)) fs.mkdirSync(feedImagesDir, { recursive: true });
            const filePath = path.join(feedImagesDir, fileName);
            fs.writeFileSync(filePath, rawBuffer);
            //console.log(`[subject-photo] Saved ${rawBuffer.length} bytes to ${filePath}`);
            return `/media/feed_images/${fileName}`;
        }
    } catch (err) {
        console.error(`[subject-photo] Error for "${query}":`, err.message);
        return null;
    }
};

export { fetchSubjectPhoto };
