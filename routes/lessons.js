import authenticateCheck from '../functions/checks/authenticateCheck.js';
import { ContentAnalyser } from '../functions/contentAnalyser.js';
import dotenv from 'dotenv';
import { fileURLToPath } from 'url';
import fs from 'fs';
import { GenerateFileName } from '../functions/media_handling/generateFileName.js';
import { CourseProgress, Feeds, FeedChannels, Posts, Users } from '../models/relationships.js';
import multer from 'multer';
import path from 'path';
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const { PDFParse } = require('pdf-parse');
import Anthropic from '@anthropic-ai/sdk/index.mjs';
import OpenAI from 'openai';
import { Router } from 'express';
import { standardLimiter, higherLimiter } from '../functions/checks/limiters.js';
import { UploadToS3 } from '../functions/media_handling/s3Handling.js';
import { v4 } from 'uuid';

dotenv.config();
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const postsDir = path.join(__dirname, '..', 'media', 'posts');
if (!fs.existsSync(postsDir)) fs.mkdirSync(postsDir, { recursive: true });
const contentAnalyser = new ContentAnalyser();
const router = Router();
const fileUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } });
const grok = new OpenAI({
    apiKey: process.env.XAI_API_KEY,
    baseURL: 'https://api.x.ai/v1'
});
const claude = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

// ============================================================
// Shared prompt fragments
// ============================================================

const SECTION_TYPES_DOC = `Section types (JSON schemas):
- content: {"type":"content","title":"...","body":"..."}
- quiz: {"type":"quiz","question":"...","options":["A","B","C","D"],"correct":0,"explanation":"..."}
- written: {"type":"written","question":"...","expected_answer":"..."} — focused, 1-3 sentence answers
- chart: {"type":"chart","chart_type":"bar|line|pie","title":"...","data":[5-10 objects with real data],"xKey":"name","dataKeys":["value"],"xLabel":"X axis label","yLabel":"Y axis label"} — use realistic numbers, never placeholders; always include xLabel and yLabel for bar/line charts
- image: {"type":"image","search_query":"3-5 Wikimedia keywords","title":"...","alt":"...","url":null}
- diagram: {"type":"diagram","title":"...","mermaid":"graph TD\\n A[...]-->B[...]"} — simple graph TD/LR, 4-8 nodes; node labels must use ASCII only — NO Unicode, symbols (★✦°²), subscripts, superscripts, parentheses with operators, or LaTeX; use plain words only (e.g. "Rp/Rstar" not "(Rp/R★)²")
- interactive: {"type":"interactive","title":"...","description":"detailed build spec: concept, interactions, visuals, formulas","html":null} — max 1 per lesson/part, only for technical/quantitative topics
- video: {"type":"video","search_query":"YouTube search phrase","title":"...","alt":"...","videoId":null}`;

const VISUAL_MIX_DOC = `Visual mix: include at least 1 image and 1 video per lesson/part. Add charts when data exists. Use diagrams for processes. Use interactive only for technical hands-on concepts (max 1). Vary section order — don't repeat content-then-quiz patterns. Start with content or a visual, never a question.`;

const STRUCTURE_RULES = `Vary structure — avoid rigid patterns. Mix content, visuals, and questions in unique order. Always start with content or visual.`;

const sectionSchemaExamples = () => `{ "type": "content", "title": "...", "body": "..." }, { "type": "quiz", "question": "...", "options": ["A","B","C","D"], "correct": 0, "explanation": "..." }`;

// ============================================================
// Shared helpers
// ============================================================

const fetchWikimediaImage = async (query) => {
    try {
        const params = new URLSearchParams({
            action: 'query',
            generator: 'search',
            gsrnamespace: '6',
            gsrsearch: query,
            gsrlimit: '5',
            prop: 'imageinfo',
            iiprop: 'url|extmetadata',
            iiurlwidth: '800',
            format: 'json',
            origin: '*'
        });
        const resp = await fetch(`https://commons.wikimedia.org/w/api.php?${params}`);
        if (!resp.ok) return null;
        const data = await resp.json();
        const pages = data?.query?.pages;
        if (!pages) return null;
        for (const page of Object.values(pages)) {
            const info = page.imageinfo?.[0];
            if (!info?.thumburl) continue;
            const meta = info.extmetadata || {};
            return {
                url: info.thumburl,
                title: page.title?.replace('File:', '') || '',
                artist: meta.Artist?.value?.replace(/<[^>]*>/g, '') || 'Unknown',
                license: meta.LicenseShortName?.value || 'Wikimedia Commons'
            };
        }
        return null;
    } catch (err) {
        console.error('[fetchWikimediaImage] error:', err.message);
        return null;
    }
};

const fetchYouTubeVideo = async (query) => {
    try {
        const apiKey = process.env.YOUTUBE_API_KEY;
        if (!apiKey) { console.error('[fetchYouTubeVideo] YOUTUBE_API_KEY not set'); return null; }
        console.log(`[fetchYouTubeVideo] Searching YouTube for: "${query}"`);
        const params = new URLSearchParams({
            part: 'snippet',
            type: 'video',
            maxResults: '1',
            q: query,
            videoEmbeddable: 'true',
            key: apiKey
        });
        const resp = await fetch(`https://www.googleapis.com/youtube/v3/search?${params}`);
        if (!resp.ok) {
            console.error(`[fetchYouTubeVideo] YouTube API responded ${resp.status} for query: "${query}"`);
            return null;
        }
        const data = await resp.json();
        const item = data?.items?.[0];
        if (!item) {
            console.log(`[fetchYouTubeVideo] No results for query: "${query}"`);
            return null;
        }
        console.log(`[fetchYouTubeVideo] Found: "${item.snippet?.title}" (${item.id?.videoId}) by ${item.snippet?.channelTitle}`);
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

/** Resolve all image, video, and interactive sections in parallel. */
const resolveAllSections = async (sections, lessonTitle) => {
    if (!Array.isArray(sections) || sections.length === 0) return sections;

    const results = await Promise.all(sections.map(async (section) => {
        if (section.type === 'image') {
            const query = section.search_query || section.title || '';
            const result = await fetchWikimediaImage(query);
            if (result) {
                section.url = result.url;
                section.artist = result.artist;
                section.license = result.license;
                return section;
            }
            console.log(`[resolveAll] Dropping image section "${section.title}" — no Wikimedia result`);
            return null; // drop
        }
        if (section.type === 'video') {
            const searchTerm = section.search_query || section.title || '';
            console.log(`[resolveAll] Resolving video: title="${section.title}", search_query="${section.search_query}"`);
            const result = await fetchYouTubeVideo(searchTerm);
            if (result) {
                section.videoId = result.videoId;
                section.channelTitle = result.channelTitle;
                section.thumbnail = result.thumbnail;
                return section;
            }
            console.log(`[resolveAll] Dropping video section "${section.title}" — no YouTube result`);
            return null; // drop
        }
        if (section.type === 'interactive' && !section.html) {
            try {
                const userPrompt = `Lesson: "${lessonTitle || 'Untitled'}"\n\nBuild this interactive: ${section.title}\n\n${section.description}`;
                console.log(`[resolveAll] Generating interactive "${section.title}" via Claude...`);
                console.log(`[resolveAll] Interactive prompt: ${userPrompt}`);
                const start = Date.now();
                const msg = await claude.messages.create({
                    model: 'claude-sonnet-4-6-20250627',
                    max_tokens: 16000,
                    messages: [{ role: 'user', content: userPrompt }],
                    system: INTERACTIVE_SYSTEM_PROMPT
                });
                const html = msg.content[0]?.text?.trim();
                console.log(`[resolveAll] Claude usage: input=${msg.usage?.input_tokens}, output=${msg.usage?.output_tokens}`);
                if (html && html.startsWith('<!DOCTYPE')) {
                    section.html = html;
                } else if (html) {
                    const match = html.match(/```html?\s*([\s\S]*?)```/);
                    section.html = match ? match[1].trim() : html;
                }
                console.log(`[resolveAll] Interactive done (${((Date.now() - start) / 1000).toFixed(1)}s, ${html?.length || 0} chars)`);
            } catch (err) {
                console.error(`[resolveAll] Interactive failed for "${section.title}":`, err.message);
            }
            return section;
        }
        return section;
    }));

    return results.filter(Boolean);
};

const INTERACTIVE_SYSTEM_PROMPT = `You are an expert front-end developer building educational interactive mini-apps. You will receive a lesson title and a description of what to build. Generate a single, complete, self-contained HTML page that will be rendered inside an iframe.

CRITICAL — your output MUST be working, bug-free code. Every button, slider, drag interaction, and visual must function correctly on first load. Test your logic mentally before writing — if a click handler references an element, make sure that element exists. If you draw on a canvas, make sure the canvas is sized. If you use requestAnimationFrame, make sure the loop is correct.

Rules:
- Return ONLY the raw HTML — no markdown fences, no explanation, no extra text. The response must start with <!DOCTYPE html> and end with </html>.
- All CSS and JS must be inline (no external libraries, no CDN imports).
- Design: dark background (#0f1117), light text (#ccc), subtle borders (#333), accent colors (#5cb832 green, #6a9eff blue, #f4a261 orange).
- Use system-ui, sans-serif font. Polished UI: border-radius, subtle box-shadows, smooth transitions/animations.
- Place ALL JavaScript in a single <script> tag at the end of <body>, wrapped in window.addEventListener('DOMContentLoaded', () => { ... }) to guarantee all elements exist before JS runs.
- Query elements by ID (document.getElementById) rather than relying on DOM order. Give every interactive element a unique id.
- For Canvas: set both the canvas element's width/height attributes AND its CSS size. Use getContext('2d') and verify it's not null.
- For drag interactions: use pointer events (pointerdown/pointermove/pointerup) not mouse events, and add touch-action: none in CSS for draggable elements.
- For sliders/inputs: use the 'input' event (not 'change') for real-time feedback.
- If any state changes, re-render/redraw immediately — never leave the display out of sync with state.
- Make it genuinely interactive — the user should be able to click, drag, type, or adjust controls and see immediate visual feedback.
- Ensure the interactive is educational — it should help the user understand the concept, not just look pretty.
- Use your judgement to determine the best UI approach: Canvas for simulations/visualizations, SVG for diagrams, DOM elements for forms/controls. Combine as needed.
- Include clear labels, instructions, or a brief help hint so the user immediately knows how to interact.
- If the description mentions formulas, algorithms, or data — implement them accurately. Correctness matters.
- Keep the implementation focused and simple enough to work reliably. A simpler interactive that works perfectly is far better than an ambitious one that breaks.`;


const LESSON_LENGTH_MAP = { Short: 3, Medium: 5, Long: 8 };
const SECTION_LENGTH_MAP = { Short: '1-2 short paragraphs (2-3 sentences each)', Medium: '1-2 paragraphs (3-4 sentences each)', Long: '2-3 paragraphs (3-4 sentences each)' };
const COURSE_LENGTH_MAP = { Short: 3, Medium: 5, Long: 8 };

// Tokens per section varies by detail level: Short ~150, Medium ~250, Long ~400
const TOKENS_PER_SECTION = { Short: 150, Medium: 250, Long: 400 };

/** Estimate a right-sized max_tokens budget for the generation. */
const estimateTokenBudget = (sectionCount, sectionLength, partCount) => {
    const perSection = TOKENS_PER_SECTION[sectionLength] || 250;
    if (partCount > 0) {
        // Course: sections per part × parts + final test (~500 tokens) + outline overhead (~200)
        const base = (sectionCount * perSection * partCount) + 700;
        return Math.min(Math.ceil(base * 1.5), 32768); // 1.5x headroom, cap at 32k
    }
    // Single lesson
    const base = sectionCount * perSection + 200;
    return Math.min(Math.ceil(base * 1.5), 16384);
};

const trackUsage = async (completion, session) => {
    const inputTokens = completion.usage?.prompt_tokens || 0;
    const outputTokens = completion.usage?.completion_tokens || 0;
    const hasMembership = session.has_membership || false;
    const inputMultiplier = hasMembership ? 3.0 : 0.25;
    const outputMultiplier = hasMembership ? 15.0 : 1.25;
    const totalTokens = (inputTokens * inputMultiplier) + (outputTokens * outputMultiplier);
    await Users.increment('usage_count', {
        by: totalTokens,
        where: { user_id: session.user_id }
    });
};

/** Call Grok, parse JSON response, resolve image + interactive sections. */
const callGrok = async (systemPrompt, userPrompt, hasMembership, imageAttachment, maxTokensOverride, modelOverride) => {
    // Build user message — either plain text or multimodal with image
    let userContent;
    if (imageAttachment?.base64 && imageAttachment?.mime) {
        userContent = [
            { type: 'image_url', image_url: { url: `data:${imageAttachment.mime};base64,${imageAttachment.base64}` } },
            { type: 'text', text: userPrompt }
        ];
    } else {
        userContent = userPrompt;
    }
    const tokens = maxTokensOverride || (hasMembership ? 16384 : 8192);
    const model = modelOverride || 'grok-4-1-fast-non-reasoning';
    console.log(`[callGrok] model=${model}, max_tokens=${tokens}`);
    const completion = await grok.chat.completions.create({
        model,
        max_tokens: tokens,
        response_format: { type: 'json_object' },
        messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userContent }
        ]
    });
    const parsed = JSON.parse(completion.choices[0].message.content.trim());
    const title = parsed.title || '';
    // Resolve all media sections (images, videos, interactives) in parallel
    const resolvePromises = [];
    if (parsed.sections) {
        resolvePromises.push(
            resolveAllSections(parsed.sections, title).then(s => { parsed.sections = s; })
        );
    }
    if (parsed.parts) {
        for (const key of Object.keys(parsed.parts)) {
            if (parsed.parts[key]?.sections) {
                resolvePromises.push(
                    resolveAllSections(parsed.parts[key].sections, title).then(s => { parsed.parts[key].sections = s; })
                );
            }
        }
    }
    await Promise.all(resolvePromises);
    return { parsed, completion };
};

/** Find the index of the matching closing bracket/brace starting from `start`. Returns -1 if not yet closed. */
const findMatchingClose = (text, start) => {
    const open = text[start];
    const close = open === '{' ? '}' : open === '[' ? ']' : null;
    if (!close) return -1;
    let depth = 0, inStr = false, esc = false;
    for (let i = start; i < text.length; i++) {
        const c = text[i];
        if (esc) { esc = false; continue; }
        if (c === '\\' && inStr) { esc = true; continue; }
        if (c === '"') { inStr = !inStr; continue; }
        if (inStr) continue;
        if (c === open) depth++;
        if (c === close) { depth--; if (depth === 0) return i; }
    }
    return -1;
};

/** Try to extract a specific part number from partial streaming JSON text. */
const tryExtractPart = (text, partNumber) => {
    const partsKeyIdx = text.indexOf('"parts"');
    if (partsKeyIdx === -1) return null;
    const partsObjStart = text.indexOf('{', partsKeyIdx + 7);
    if (partsObjStart === -1) return null;
    const key = `"${partNumber}"`;
    const keyIdx = text.indexOf(key, partsObjStart);
    if (keyIdx === -1) return null;
    const colonIdx = text.indexOf(':', keyIdx + key.length);
    if (colonIdx === -1) return null;
    let braceStart = -1;
    for (let i = colonIdx + 1; i < text.length; i++) {
        const c = text[i];
        if (c === '{') { braceStart = i; break; }
        if (c !== ' ' && c !== '\n' && c !== '\r' && c !== '\t') return null;
    }
    if (braceStart === -1) return null;
    const braceEnd = findMatchingClose(text, braceStart);
    if (braceEnd === -1) return null;
    try { return JSON.parse(text.substring(braceStart, braceEnd + 1)); }
    catch { return null; }
};

/** Extract title and outline from partial streaming JSON (available before parts). */
const tryExtractMeta = (text) => {
    const partsIdx = text.indexOf('"parts"');
    if (partsIdx === -1) return null;
    let title = '';
    const titleMatch = text.substring(0, partsIdx).match(/"title"\s*:\s*"((?:[^"\\]|\\.)*)"/);
    if (titleMatch) try { title = JSON.parse('"' + titleMatch[1] + '"'); } catch { title = titleMatch[1]; }
    let outline = null;
    const outlineIdx = text.indexOf('"outline"');
    if (outlineIdx !== -1 && outlineIdx < partsIdx) {
        const arrStart = text.indexOf('[', outlineIdx);
        if (arrStart !== -1) {
            const arrEnd = findMatchingClose(text, arrStart);
            if (arrEnd !== -1) try { outline = JSON.parse(text.substring(arrStart, arrEnd + 1)); } catch {}
        }
    }
    return { title, outline };
};

/** Streaming Grok call for courses.
 *  Returns { firstPartPromise, completePromise, getText(), isDone() }.
 *  firstPartPromise resolves when part 1 is detected.
 *  getText()/isDone() let the caller poll for subsequent parts during streaming. */
const callGrokStreaming = async (systemPrompt, userPrompt, hasMembership, imageAttachment, maxTokensOverride, modelOverride) => {
    let userContent;
    if (imageAttachment?.base64 && imageAttachment?.mime) {
        userContent = [
            { type: 'image_url', image_url: { url: `data:${imageAttachment.mime};base64,${imageAttachment.base64}` } },
            { type: 'text', text: userPrompt }
        ];
    } else {
        userContent = userPrompt;
    }
    const tokens = maxTokensOverride || (hasMembership ? 16384 : 8192);
    const model = modelOverride || 'grok-4-1-fast-non-reasoning';
    console.log(`[callGrokStreaming] model=${model}, max_tokens=${tokens}`);

    let stream;
    try {
        stream = await grok.chat.completions.create({
            model, max_tokens: tokens,
            response_format: { type: 'json_object' },
            messages: [{ role: 'system', content: systemPrompt }, { role: 'user', content: userContent }],
            stream: true,
            stream_options: { include_usage: true }
        });
    } catch {
        stream = await grok.chat.completions.create({
            model, max_tokens: tokens,
            response_format: { type: 'json_object' },
            messages: [{ role: 'system', content: systemPrompt }, { role: 'user', content: userContent }],
            stream: true
        });
    }

    let fullText = '';
    let streamDone = false;
    let resolveFirstPart;
    let firstPartResolved = false;
    const firstPartPromise = new Promise(resolve => { resolveFirstPart = resolve; });
    let usage = null;

    const completePromise = (async () => {
        for await (const chunk of stream) {
            const delta = chunk.choices?.[0]?.delta?.content;
            if (delta) fullText += delta;
            if (chunk.usage) usage = chunk.usage;
            if (!firstPartResolved) {
                const meta = tryExtractMeta(fullText);
                if (meta) {
                    const part1 = tryExtractPart(fullText, 1);
                    if (part1) {
                        firstPartResolved = true;
                        resolveFirstPart({ type: 'partial', data: { ...meta, part1 } });
                    }
                }
            }
        }
        streamDone = true;
        const parsed = JSON.parse(fullText.trim());
        if (!firstPartResolved) {
            resolveFirstPart({ type: 'complete', data: { parsed, usage } });
        }
        return { parsed, usage };
    })();

    return {
        firstPartPromise,
        completePromise,
        getText: () => fullText,
        isDone: () => streamDone
    };
};

// ============================================================
// Routes
// ============================================================

router.post('/generate_lesson', authenticateCheck, fileUpload.single('attachment'), standardLimiter, async (req, res) => {
    try {
        const startTime = Date.now();
        const log = (step) => console.log(`[generate_lesson] ${step} — ${Date.now() - startTime}ms`);

        // Handle both JSON and multipart form data (booleans come as strings via FormData)
        const raw = req.body;
        const isCourseRequest = !!raw.courseLength;
        const timeoutMs = isCourseRequest ? 300000 : 120000;
        var timeout = setTimeout(() => {
            if (!res.headersSent) {
                res.status(408).json({ success: false, error: 'Request timeout' });
            }
        }, timeoutMs);
        const prompt = raw.prompt;
        const difficulty = raw.difficulty || 'Intermediate';
        const lessonLength = raw.lessonLength || 'Medium';
        const sectionLength = raw.sectionLength || 'Medium';
        const courseLength = raw.courseLength;
        const feed_id = raw.feed_id;
        const channel_id = raw.channel_id;
        const includeQuiz = raw.includeQuiz === false || raw.includeQuiz === 'false' ? false : true;
        const includeWritten = raw.includeWritten === false || raw.includeWritten === 'false' ? false : true;
        const includeImages = raw.includeImages === false || raw.includeImages === 'false' ? false : true;
        const includeCharts = raw.includeCharts === false || raw.includeCharts === 'false' ? false : true;
        const includeVideo = raw.includeVideo === false || raw.includeVideo === 'false' ? false : true;
        const includeInteractive = raw.includeInteractive === false || raw.includeInteractive === 'false' ? false : true;

        // Extract content from attached file (PDF or image)
        let attachmentContext = '';
        let attachmentType = '';
        let attachmentBase64 = '';
        let attachmentMime = '';
        if (req.file) {
            const mime = req.file.mimetype || '';
            if (mime === 'application/pdf') {
                try {
                    const pdf = new PDFParse({ data: req.file.buffer });
                    await pdf.load();
                    const result = await pdf.getText();
                    attachmentContext = (result?.text || '').slice(0, 30000);
                    attachmentType = 'pdf';
                    log(`PDF parsed: ${attachmentContext.length} chars from "${req.file.originalname}"`);
                } catch (pdfErr) {
                    log(`PDF parse failed: ${pdfErr.message}`);
                }
            } else if (mime.startsWith('image/')) {
                attachmentBase64 = req.file.buffer.toString('base64');
                attachmentMime = mime === 'image/jpg' ? 'image/jpeg' : mime;
                attachmentType = 'image';
                log(`Image attached: ${req.file.originalname} (${(req.file.buffer.length / 1024).toFixed(0)}KB)`);
            }
        }

        log(`START prompt="${prompt?.slice(0, 50)}" feed=${feed_id} channel=${channel_id}${attachmentType ? ` +${attachmentType}` : ''}`);

        if (!prompt || !prompt.trim()) {
            clearTimeout(timeout);
            return res.status(400).json({ success: false, error: 'Prompt is required' });
        }
        if (!feed_id || !channel_id) {
            clearTimeout(timeout);
            return res.status(400).json({ success: false, error: 'Feed and channel are required' });
        }
        const viewerId = req.session.viewer_id;
        if (!viewerId) {
            clearTimeout(timeout);
            return res.status(401).json({ success: false, error: 'Not authenticated' });
        }
        const hasMembership = req.session.has_membership || false;
        const paragraphLength = SECTION_LENGTH_MAP[sectionLength] || '2-3 paragraphs';

        const isCourse = !!courseLength;
        const partCount = isCourse ? (COURSE_LENGTH_MAP[courseLength] || 5) : 0;
        const sectionCount = isCourse ? (LESSON_LENGTH_MAP[lessonLength] || 5) : (LESSON_LENGTH_MAP[lessonLength] || 5);

        // Build visual parts string based on enabled section types
        const visualParts = [];
        if (includeImages) visualParts.push('at least 1-2 images');
        if (includeVideo) visualParts.push('at least one video');
        if (includeCharts) {
            visualParts.push('charts where data is relevant');
            visualParts.push('optionally a diagram');
        }
        if (includeInteractive) visualParts.push('optionally an interactive');
        const visualPart = visualParts.join(', ');

        let quizWrittenRule = '';
        if (includeQuiz && includeWritten) {
            quizWrittenRule = `- Include a mix of quizzes, written questions, ${visualPart}`;
        } else if (includeQuiz) {
            quizWrittenRule = `- Include quiz questions but do NOT include written response questions. Also include ${visualPart}`;
        } else if (includeWritten) {
            quizWrittenRule = `- Include written response questions but do NOT include multiple choice quizzes. Also include ${visualPart}`;
        } else {
            quizWrittenRule = `- Do NOT include any quiz or written response questions. Focus on content sections with ${visualPart}`;
        }
        if (!includeImages) quizWrittenRule += '\n- Do NOT include any image sections';
        if (!includeCharts) quizWrittenRule += '\n- Do NOT include any chart or diagram sections';
        if (!includeVideo) quizWrittenRule += '\n- Do NOT include any video sections';
        if (!includeInteractive) quizWrittenRule += '\n- Do NOT include any interactive sections';

        // Build filtered section types and visual mix docs
        let sectionTypesDoc = SECTION_TYPES_DOC;
        let visualMixDoc = VISUAL_MIX_DOC;
        if (!includeImages) {
            sectionTypesDoc = sectionTypesDoc.replace(/^- image:.*$/m, '');
            visualMixDoc = visualMixDoc.replace(/include at least 1 image and 1 video/g, 'include at least 1 video');
            visualMixDoc = visualMixDoc.replace(/include at least 1 image[^.]*\./g, '');
        }
        if (!includeCharts) {
            sectionTypesDoc = sectionTypesDoc.replace(/^- chart:.*$/m, '');
            sectionTypesDoc = sectionTypesDoc.replace(/^- diagram:.*$/m, '');
            visualMixDoc = visualMixDoc.replace(/Add charts when data exists\. /g, '');
            visualMixDoc = visualMixDoc.replace(/Use diagrams for processes\. /g, '');
        }
        if (!includeVideo) {
            sectionTypesDoc = sectionTypesDoc.replace(/^- video:.*$/m, '');
            visualMixDoc = visualMixDoc.replace(/include at least 1 image and 1 video/g, 'include at least 1 image');
            visualMixDoc = visualMixDoc.replace(/and 1 video /g, '');
        }
        if (!includeInteractive) {
            sectionTypesDoc = sectionTypesDoc.replace(/^- interactive:.*$/m, '');
            visualMixDoc = visualMixDoc.replace(/Use interactive only for technical hands-on concepts \(max 1\)\. /g, '');
        }
        sectionTypesDoc = sectionTypesDoc.replace(/\n{2,}/g, '\n').trim();
        visualMixDoc = visualMixDoc.replace(/\s{2,}/g, ' ').trim();

        // For PDFs: inject extracted text into system prompt
        // For images: send directly to Grok via vision API (no text injection needed, but add instruction)
        const imagePayload = attachmentType === 'image' ? { base64: attachmentBase64, mime: attachmentMime } : null;
        let attachmentInstruction = '';
        if (attachmentType === 'pdf' && attachmentContext) {
            attachmentInstruction = `\n\nCRITICAL — ATTACHED REFERENCE MATERIAL:\nThe user has provided a document as reference material. You MUST use this material as the PRIMARY source for the lesson content. Extract key concepts, facts, data, and structure from it. The lesson should directly teach the material contained in this attachment — do not ignore it or generate generic content.\n\n---BEGIN ATTACHED MATERIAL---\n${attachmentContext}\n---END ATTACHED MATERIAL---`;
        } else if (attachmentType === 'image') {
            attachmentInstruction = `\n\nCRITICAL — ATTACHED IMAGE:\nThe user has attached an image as reference material. You MUST carefully analyze the image and use its content (text, diagrams, data, visuals) as the PRIMARY source for the lesson. The lesson should directly teach the material shown in the image — do not ignore it or generate generic content.`;
        }

        // Pre-compute disabled types set (needed for both streaming and non-streaming paths)
        const disabledTypes = new Set();
        if (!includeImages) disabledTypes.add('image');
        if (!includeCharts) { disabledTypes.add('chart'); disabledTypes.add('diagram'); }
        if (!includeVideo) disabledTypes.add('video');
        if (!includeInteractive) disabledTypes.add('interactive');
        const filterSections = (sections) => sections ? sections.filter(s => !disabledTypes.has(s.type)) : sections;

        let lesson;
        let completion;

        if (isCourse) {
            log(`Course mode (streaming): ${partCount} parts, ${sectionCount} sections/part, detail: ${paragraphLength}`);

            const systemPrompt = `Generate educational JSON courses. ${difficulty} difficulty. Body: ${paragraphLength}, plain text, no markdown. ${quizWrittenRule}
Use LaTeX for ALL mathematical notation, symbols, variables, and equations — never write them as plain text. Use $...$ for inline math (e.g. $R_{\\star}$, $v_{\\max}$, $E = mc^2$) and $$...$$ for standalone equations.
${STRUCTURE_RULES}
${visualMixDoc}
${sectionTypesDoc}
You MUST follow the exact structure in the user message — do not add or remove parts.${attachmentInstruction}`;

            // Build explicit part keys so the model knows exactly how many to generate
            const partKeys = Array.from({ length: partCount }, (_, i) => `"${i + 1}":{"title":"...","sections":[<${sectionCount} sections>]}`).join(',');
            const outlineKeys = Array.from({ length: partCount }, (_, i) => `{"part_number":${i + 1},"title":"..."}`).join(',');
            const userPrompt = `Course: "${prompt}"
{"title":"...","outline":[${outlineKeys}],"parts":{${partKeys}},"final_test":{"title":"Final Test","sections":[<${partCount + 2} quiz/written questions>]}}`;

            const courseTokenBudget = estimateTokenBudget(sectionCount, sectionLength, partCount);
            const courseModel = 'grok-4-1-fast-non-reasoning';
            log(`Calling Grok API streaming (course — ${partCount} parts, budget: ${courseTokenBudget} tokens)...`);

            const streamRef = await callGrokStreaming(systemPrompt, userPrompt, hasMembership, imagePayload, courseTokenBudget, courseModel);
            const firstResult = await streamRef.firstPartPromise;

            if (firstResult.type === 'partial') {
                // ── Early response: return part 1 immediately ──
                const { title, outline, part1 } = firstResult.data;
                log(`First part extracted early: "${title}"`);

                // Resolve media for part 1 only
                part1.sections = await resolveAllSections(part1.sections, title);
                if (disabledTypes.size > 0) part1.sections = filterSections(part1.sections);

                const partialLesson = {
                    title,
                    is_course: true,
                    part_count: partCount,
                    outline: outline || [],
                    parts: { "1": part1 },
                    final_test: null,
                    _streaming: true,
                    difficulty,
                    section_length: paragraphLength,
                    includeQuiz, includeWritten, includeImages, includeCharts, includeVideo, includeInteractive
                };

                clearTimeout(timeout);

                // Build HTML from part 1
                const htmlParts = [`<h1>${title || 'Course'}</h1>`];
                for (const section of (part1.sections || [])) {
                    if (section.type === 'content') {
                        htmlParts.push(`<h2>${section.title}</h2>`);
                        for (const p of section.body.split('\n\n')) htmlParts.push(`<p>${p}</p>`);
                    } else if (section.type === 'image' && section.url) {
                        htmlParts.push(`<img src="${section.url}" alt="${section.alt || section.title || ''}" style="max-width:100%;height:auto;" />`);
                    } else if (section.type === 'chart' || section.type === 'diagram' || section.type === 'video' || section.type === 'interactive') {
                        htmlParts.push(`<p><strong>[${section.type}: ${section.title || 'Untitled'}]</strong></p>`);
                    }
                }
                const finalHtml = htmlParts.join('\n');

                const htmlFileName = GenerateFileName({ originalname: 'post.html' }, 'post');
                let contentUrl;
                const [, textBody] = await Promise.all([
                    (async () => {
                        if (process.env.NODE_ENV === 'production') {
                            const s3Key = `posts/${htmlFileName}`;
                            await UploadToS3(s3Key, Buffer.from(finalHtml), 'text/html');
                            contentUrl = `https://${process.env.CLOUDFRONT_DOMAIN}/${s3Key}`;
                        } else {
                            const localPath = path.join(postsDir, htmlFileName);
                            fs.writeFileSync(localPath, finalHtml);
                            contentUrl = `/media/posts/${htmlFileName}`;
                        }
                    })(),
                    contentAnalyser.extractTextBody(finalHtml)
                ]);

                const postId = v4();
                const [,, feedRecord, channelRecord] = await Promise.all([
                    Posts.create({
                        post_id: postId,
                        feed_id,
                        channel_id,
                        poster_id: viewerId,
                        title: title || 'Untitled Course',
                        content: contentUrl,
                        text_body: textBody,
                        is_lesson: true,
                        is_private: true,
                        lesson_content: partialLesson,
                        rank_hotness: 0.1,
                        boost_amount: 1.0
                    }),
                    Promise.all([
                        Feeds.increment('post_count', { by: 1, where: { feed_id } }),
                        FeedChannels.increment('post_count', { by: 1, where: { channel_id } }),
                        viewerId !== feed_id ? Feeds.increment('post_count', { by: 1, where: { feed_id: viewerId } }) : null
                    ]),
                    Feeds.findByPk(feed_id, { attributes: ['feed_name'] }),
                    FeedChannels.findByPk(channel_id, { attributes: ['channel_name'] })
                ]);

                log(`EARLY RESPONSE — part 1 sent, total ${Date.now() - startTime}ms`);
                res.status(201).json({
                    success: true,
                    post_id: postId,
                    feed_name: feedRecord?.feed_name,
                    channel_name: channelRecord?.channel_name
                });

                // ── Background: poll stream for each new part, resolve media, save to DB incrementally ──
                const sessionData = { has_membership: req.session.has_membership, user_id: req.session.user_id };
                (async () => {
                    try {
                        let lastProcessed = 1; // part 1 already sent

                        // Poll the streaming text for parts 2, 3, ... as they're generated
                        while (!streamRef.isDone() || tryExtractPart(streamRef.getText(), lastProcessed + 1)) {
                            const nextPart = tryExtractPart(streamRef.getText(), lastProcessed + 1);
                            if (nextPart) {
                                lastProcessed++;
                                log(`[bg] Part ${lastProcessed} detected in stream`);
                                nextPart.sections = await resolveAllSections(nextPart.sections, title);
                                if (disabledTypes.size > 0) nextPart.sections = filterSections(nextPart.sections);

                                // Read current content, merge new part, write back with new reference
                                // (Sequelize won't detect in-place JSONB mutations — must use class-level update with fresh object)
                                const cur = await Posts.findByPk(postId, { attributes: ['lesson_content'] });
                                const updated = { ...cur.lesson_content, parts: { ...cur.lesson_content.parts, [String(lastProcessed)]: nextPart } };
                                await Posts.update({ lesson_content: updated }, { where: { post_id: postId } });
                                log(`[bg] Part ${lastProcessed} saved to DB`);
                            } else {
                                await new Promise(r => setTimeout(r, 500));
                            }
                        }

                        // Stream complete — handle final_test + any missed parts
                        const { parsed: fullParsed, usage } = await streamRef.completePromise;
                        log(`[bg] Stream fully complete, finalizing...`);

                        const cur = await Posts.findByPk(postId, { attributes: ['lesson_content'] });
                        const content = { ...cur.lesson_content, parts: { ...cur.lesson_content.parts } };

                        // Fill in any parts not yet processed (safety net)
                        for (const key of Object.keys(fullParsed.parts || {}).sort((a, b) => Number(a) - Number(b))) {
                            if (content.parts[key]) continue; // already saved
                            fullParsed.parts[key].sections = await resolveAllSections(fullParsed.parts[key].sections, title);
                            if (disabledTypes.size > 0) fullParsed.parts[key].sections = filterSections(fullParsed.parts[key].sections);
                            content.parts[key] = fullParsed.parts[key];
                        }

                        // Resolve final_test media
                        if (fullParsed.final_test?.sections) {
                            fullParsed.final_test.sections = await resolveAllSections(fullParsed.final_test.sections, title);
                            if (disabledTypes.size > 0) fullParsed.final_test.sections = filterSections(fullParsed.final_test.sections);
                        }
                        content.final_test = fullParsed.final_test || null;
                        content.outline = fullParsed.outline || content.outline;
                        delete content._streaming;

                        await Posts.update({ lesson_content: content }, { where: { post_id: postId } });
                        log(`[bg] Course fully saved — ${Date.now() - startTime}ms total`);

                        if (usage) {
                            await trackUsage({ usage: { prompt_tokens: usage.prompt_tokens, completion_tokens: usage.completion_tokens } }, sessionData);
                        }
                    } catch (err) {
                        console.error('[generate_lesson:bg] Error:', err);
                        try {
                            const cur = await Posts.findByPk(postId, { attributes: ['lesson_content'] });
                            if (cur?.lesson_content?._streaming) {
                                const content = { ...cur.lesson_content };
                                delete content._streaming;
                                content._error = 'Failed to complete course generation';
                                await Posts.update({ lesson_content: content }, { where: { post_id: postId } });
                            }
                        } catch {}
                    }
                })();

                return; // Early return — response already sent
            }

            // Fallback: stream finished before first part extracted — use full response
            log('Stream completed without early extraction, using full response');
            lesson = firstResult.data.parsed;
            completion = { usage: { prompt_tokens: firstResult.data.usage?.prompt_tokens || 0, completion_tokens: firstResult.data.usage?.completion_tokens || 0 } };
            // Resolve all media sections (stream gave us raw JSON without resolution)
            const title = lesson.title || '';
            const resolvePromises = [];
            if (lesson.sections) {
                resolvePromises.push(resolveAllSections(lesson.sections, title).then(s => { lesson.sections = s; }));
            }
            if (lesson.parts) {
                for (const key of Object.keys(lesson.parts)) {
                    if (lesson.parts[key]?.sections) {
                        resolvePromises.push(resolveAllSections(lesson.parts[key].sections, title).then(s => { lesson.parts[key].sections = s; }));
                    }
                }
            }
            if (lesson.final_test?.sections) {
                resolvePromises.push(resolveAllSections(lesson.final_test.sections, title).then(s => { lesson.final_test.sections = s; }));
            }
            await Promise.all(resolvePromises);
            lesson.is_course = true;
            lesson.part_count = partCount;
            lesson.difficulty = difficulty;
            lesson.section_length = paragraphLength;
            lesson.includeQuiz = includeQuiz;
            lesson.includeWritten = includeWritten;
            lesson.includeImages = includeImages;
            lesson.includeCharts = includeCharts;
            lesson.includeVideo = includeVideo;
            lesson.includeInteractive = includeInteractive;
            if (!lesson.final_test) lesson.final_test = null;
            const generatedPartKeys = Object.keys(lesson.parts || {});
            log(`Parsed course: "${lesson.title}", ${lesson.outline?.length} parts outlined, ${generatedPartKeys.length} parts generated, final_test: ${!!lesson.final_test}`);
        } else {
            const lessonModel = 'grok-4-1-fast-non-reasoning';
            log(`Using model: ${lessonModel}, sections: ${sectionCount}, detail: ${paragraphLength}`);

            const systemPrompt = `Generate educational JSON lessons. ${difficulty} difficulty. Body: ${paragraphLength}, plain text, no markdown. ${quizWrittenRule}
Use LaTeX for ALL mathematical notation, symbols, variables, and equations — never write them as plain text. Use $...$ for inline math (e.g. $R_{\\star}$, $v_{\\max}$, $E = mc^2$) and $$...$$ for standalone equations.
${STRUCTURE_RULES}
${visualMixDoc}
${sectionTypesDoc}${attachmentInstruction}`;

            const userPrompt = `"${prompt}"
{"title":"...","sections":[<${sectionCount} sections>]}`;

            const lessonTokenBudget = estimateTokenBudget(sectionCount, sectionLength, 0);
            log(`Calling Grok API (budget: ${lessonTokenBudget} tokens, model: ${lessonModel})...`);
            ({ parsed: lesson, completion } = await callGrok(systemPrompt, userPrompt, hasMembership, imagePayload, lessonTokenBudget, lessonModel));
            log(`Grok API complete — input: ${completion.usage?.prompt_tokens}, output: ${completion.usage?.completion_tokens}`);
            log(`Parsed lesson: "${lesson.title}", ${lesson.sections?.length} sections`);
        }

        clearTimeout(timeout);

        // Hard filter: remove any disabled section types that Grok may have generated anyway
        if (disabledTypes.size > 0) {
            if (lesson.sections) lesson.sections = filterSections(lesson.sections);
            if (lesson.parts) {
                for (const key of Object.keys(lesson.parts)) {
                    if (lesson.parts[key]?.sections) lesson.parts[key].sections = filterSections(lesson.parts[key].sections);
                }
            }
            log(`Filtered disabled types: ${[...disabledTypes].join(', ')}`);
        }

        // Build an HTML summary from lesson content (part 1 for courses, all sections for lessons)
        const sectionsForHtml = isCourse ? (lesson.parts?.["1"]?.sections || []) : (lesson.sections || []);
        const htmlParts = [`<h1>${lesson.title || (isCourse ? 'Course' : 'Lesson')}</h1>`];
        for (const section of sectionsForHtml) {
            if (section.type === 'content') {
                htmlParts.push(`<h2>${section.title}</h2>`);
                const paragraphs = section.body.split('\n\n');
                for (const p of paragraphs) {
                    htmlParts.push(`<p>${p}</p>`);
                }
            } else if (section.type === 'chart') {
                htmlParts.push(`<p><strong>[Chart: ${section.title || 'Untitled'}]</strong></p>`);
            } else if (section.type === 'image') {
                if (section.url) {
                    htmlParts.push(`<img src="${section.url}" alt="${section.alt || section.title || ''}" style="max-width:100%;height:auto;" />`);
                } else {
                    htmlParts.push(`<p><strong>[Image: ${section.title || 'Untitled'}]</strong></p>`);
                }
            } else if (section.type === 'video') {
                htmlParts.push(`<p><strong>[Video: ${section.title || 'Untitled'}]</strong></p>`);
            } else if (section.type === 'diagram') {
                htmlParts.push(`<p><strong>[Diagram: ${section.title || 'Untitled'}]</strong></p>`);
            } else if (section.type === 'interactive') {
                htmlParts.push(`<p><strong>[Interactive: ${section.title || 'Untitled'}]</strong></p>`);
            }
        }
        const finalHtml = htmlParts.join('\n');

        // Store HTML file + extract text in parallel
        const htmlFileName = GenerateFileName({ originalname: 'post.html' }, 'post');
        let contentUrl;
        const [, textBody] = await Promise.all([
            (async () => {
                if (process.env.NODE_ENV === 'production') {
                    const s3Key = `posts/${htmlFileName}`;
                    await UploadToS3(s3Key, Buffer.from(finalHtml), 'text/html');
                    contentUrl = `https://${process.env.CLOUDFRONT_DOMAIN}/${s3Key}`;
                } else {
                    const localPath = path.join(postsDir, htmlFileName);
                    fs.writeFileSync(localPath, finalHtml);
                    contentUrl = `/media/posts/${htmlFileName}`;
                }
            })(),
            contentAnalyser.extractTextBody(finalHtml)
        ]);
        log('HTML stored + text extracted');

        // Create post + fetch feed/channel names in parallel
        const postId = v4();
        const [,, feedRecord, channelRecord] = await Promise.all([
            Posts.create({
                post_id: postId,
                feed_id,
                channel_id,
                poster_id: viewerId,
                title: lesson.title || (isCourse ? 'Untitled Course' : 'Untitled Lesson'),
                content: contentUrl,
                text_body: textBody,
                is_lesson: true,
                is_private: true,
                lesson_content: lesson,
                rank_hotness: 0.1,
                boost_amount: 1.0
            }),
            Promise.all([
                Feeds.increment('post_count', { by: 1, where: { feed_id } }),
                FeedChannels.increment('post_count', { by: 1, where: { channel_id } }),
                viewerId !== feed_id ? Feeds.increment('post_count', { by: 1, where: { feed_id: viewerId } }) : null,
                trackUsage(completion, req.session)
            ]),
            Feeds.findByPk(feed_id, { attributes: ['feed_name'] }),
            FeedChannels.findByPk(channel_id, { attributes: ['channel_name'] })
        ]);
        log('Post created + counts incremented');

        log(`DONE — total ${Date.now() - startTime}ms`);
        res.status(201).json({
            success: true,
            post_id: postId,
            feed_name: feedRecord?.feed_name,
            channel_name: channelRecord?.channel_name
        });
    } catch (error) {
        clearTimeout(timeout);
        console.error(new Date().toISOString(), '/generate_lesson error:', error);
        if (!res.headersSent) {
            res.status(500).json({ success: false, error: error.message });
        }
    }
});

router.get('/lesson_content/:postId', authenticateCheck, async (req, res) => {
    try {
        const post = await Posts.findByPk(req.params.postId, { attributes: ['lesson_content'] });
        if (!post) return res.status(404).json({ success: false, error: 'Post not found' });
        res.json({ success: true, lesson_content: post.lesson_content });
    } catch (err) {
        console.error('/lesson_content error:', err);
        res.status(500).json({ success: false, error: err.message });
    }
});

router.get('/course_progress/:postId', authenticateCheck, async (req, res) => {
    try {
        const { postId } = req.params;
        const userId = req.session.user_id;
        console.log(`[course_progress GET] postId=${postId} userId=${userId}`);
        if (!userId) return res.status(401).json({ success: false, error: 'Not authenticated' });

        let progress = await CourseProgress.findOne({ where: { post_id: postId, user_id: userId } });
        console.log(`[course_progress GET] found existing progress:`, progress ? `current_part=${progress.current_part} completed_parts=${JSON.stringify(progress.completed_parts)}` : 'null (creating new)');

        if (!progress) {
            progress = await CourseProgress.create({
                progress_id: v4(),
                post_id: postId,
                user_id: userId,
                current_part: 1,
                completed_parts: [],
                part_scores: {},
                final_test_score: null,
                is_completed: false
            });
            console.log(`[course_progress GET] created new progress row, progress_id=${progress.progress_id}`);
        }

        res.json({ success: true, progress });
    } catch (error) {
        console.error(new Date().toISOString(), '/course_progress error:', error);
        res.status(500).json({ success: false, error: error.message });
    }
});

router.post('/update_course_progress', authenticateCheck, async (req, res) => {
    try {
        const { postId, currentPart, completedPart, partScore } = req.body;
        const userId = req.session.user_id;
        console.log(`[update_course_progress] postId=${postId} userId=${userId} currentPart=${currentPart} completedPart=${completedPart} partScore=${JSON.stringify(partScore)}`);
        if (!userId) return res.status(401).json({ success: false, error: 'Not authenticated' });

        let progress = await CourseProgress.findOne({ where: { post_id: postId, user_id: userId } });
        if (!progress) {
            console.log(`[update_course_progress] ERROR: no progress row found`);
            return res.status(404).json({ success: false, error: 'Progress not found' });
        }
        console.log(`[update_course_progress] before update: current_part=${progress.current_part} completed_parts=${JSON.stringify(progress.completed_parts)}`);

        const updates = {};
        if (currentPart !== undefined) updates.current_part = currentPart;

        if (completedPart !== undefined) {
            const completedParts = Array.isArray(progress.completed_parts) ? [...progress.completed_parts] : [];
            if (!completedParts.includes(completedPart)) {
                completedParts.push(completedPart);
            }
            updates.completed_parts = completedParts;
        }

        if (partScore !== undefined && completedPart !== undefined) {
            const partScores = typeof progress.part_scores === 'object' && progress.part_scores !== null ? { ...progress.part_scores } : {};
            partScores[String(completedPart)] = partScore;
            updates.part_scores = partScores;
        }

        console.log(`[update_course_progress] applying updates:`, JSON.stringify(updates));
        await progress.update(updates);

        // Verify it was saved
        await progress.reload();
        console.log(`[update_course_progress] after save: current_part=${progress.current_part} completed_parts=${JSON.stringify(progress.completed_parts)}`);

        res.json({ success: true, progress });
    } catch (error) {
        console.error(new Date().toISOString(), '/update_course_progress error:', error);
        res.status(500).json({ success: false, error: error.message });
    }
});


router.post('/submit_final_test', authenticateCheck, async (req, res) => {
    try {
        const { postId, score, total } = req.body;
        const userId = req.session.user_id;
        if (!userId) return res.status(401).json({ success: false, error: 'Not authenticated' });

        let progress = await CourseProgress.findOne({ where: { post_id: postId, user_id: userId } });
        if (!progress) {
            return res.status(404).json({ success: false, error: 'Progress not found' });
        }

        await progress.update({
            final_test_score: { score, total },
            is_completed: true
        });

        res.json({ success: true, progress });
    } catch (error) {
        console.error(new Date().toISOString(), '/submit_final_test error:', error);
        res.status(500).json({ success: false, error: error.message });
    }
});

router.post('/assess_answer', authenticateCheck, higherLimiter, async (req, res) => {
    try {
        const { question, expectedAnswer, userAnswer, lessonTitle } = req.body;
        if (!question || !userAnswer?.trim()) {
            return res.status(400).json({ success: false, error: 'Question and answer are required' });
        }

        const completion = await grok.chat.completions.create({
            model: 'grok-4-1-fast-non-reasoning',
            max_tokens: 512,
            response_format: { type: 'json_object' },
            messages: [
                {
                    role: 'system',
                    content: `You are assessing a student's written answer to a lesson question. Be encouraging but honest. A short answer of 1-3 sentences is perfectly acceptable — judge on correctness and understanding, not length. If the key concepts are covered, give a high score even if the answer is brief. Respond with JSON: { "score": <1-10>, "feedback": "<2-3 sentences of constructive feedback>" }`
                },
                {
                    role: 'user',
                    content: `Lesson: "${lessonTitle || 'Unknown'}"\nQuestion: "${question}"\nExpected answer should cover: "${expectedAnswer || 'N/A'}"\n\nStudent's answer: "${userAnswer}"`
                }
            ]
        });

        const reply = completion.choices[0].message.content.trim();
        let assessment;
        try {
            assessment = JSON.parse(reply);
        } catch {
            return res.status(500).json({ success: false, error: 'Failed to parse assessment' });
        }

        await trackUsage(completion, req.session);

        res.json({ success: true, assessment });
    } catch (error) {
        console.error(new Date().toISOString(), '/assess_answer error:', error);
        res.status(500).json({ success: false, error: error.message });
    }
});

router.post('/publish_lesson', authenticateCheck, async (req, res) => {
    try {
        const { post_id } = req.body;
        if (!post_id) return res.status(400).json({ success: false, error: 'post_id is required' });
        const viewerId = req.session.viewer_id;
        if (!viewerId) return res.status(401).json({ success: false, error: 'Not authenticated' });
        const post = await Posts.findByPk(post_id);
        if (!post) return res.status(404).json({ success: false, error: 'Post not found' });
        if (post.poster_id !== viewerId) return res.status(403).json({ success: false, error: 'Not authorized' });
        await post.update({ is_private: !post.is_private });
        res.json({ success: true, is_private: post.is_private });
    } catch (error) {
        console.error(new Date().toISOString(), '/publish_lesson error:', error);
        res.status(500).json({ success: false, error: error.message });
    }
});

export { SECTION_TYPES_DOC, VISUAL_MIX_DOC, STRUCTURE_RULES, sectionSchemaExamples, callGrok, resolveAllSections };
export default router;
