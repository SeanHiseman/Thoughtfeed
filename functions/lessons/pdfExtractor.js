import Anthropic from '@anthropic-ai/sdk';
import { createRequire } from 'module';
import dotenv from 'dotenv';
dotenv.config();

const require = createRequire(import.meta.url);
const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
const HAIKU = 'claude-haiku-4-5-20251001';

const EXTRACT_PROMPT = 'Extract all content from this document comprehensively: text, headings, data, tables, descriptions of diagrams and figures, labels, captions, and any other meaningful information. Preserve the structure and be thorough.';

const callWithRetry = async (fn, retries = 3) => {
    for (let i = 0; i < retries; i++) {
        try {
            return await fn();
        } catch (err) {
            const isOverloaded = err.status === 529 || err.message?.includes('overloaded');
            if (isOverloaded && i < retries - 1) {
                const delay = (i + 1) * 3000;
                console.log(`[haiku] Overloaded, retrying in ${delay / 1000}s…`);
                await new Promise(r => setTimeout(r, delay));
            } else {
                throw err;
            }
        }
    }
};

const logCost = (label, usage) => {
    if (!usage) return;
    const inTok = usage.input_tokens || 0;
    const outTok = usage.output_tokens || 0;
    const usd = (inTok * 0.0000008) + (outTok * 0.000004);
    console.log(`[cost] ${label}: in=${inTok} out=${outTok} — $${usd.toFixed(5)}`);
};

/**
 * Quick text-only extraction from a PDF buffer using pdf-parse.
 * Free, instant. Used for subject naming, topic generation, and graph creation.
 * Returns a plain string.
 */
export const extractPdfText = (buffer, log = () => {}) => {
    try {
        const { PDFParse } = require('pdf-parse');
        const pdf = new PDFParse({
            data: new Uint8Array(buffer),
            disableFontFace: true,
            useWorkerFetch: false,
            isEvalSupported: false,
        });
        return pdf.getText().then(result => {
            const text = (result?.text || '').replace(/\s+/g, ' ').trim().slice(0, 20000);
            log(`PDF text extracted: ${text.length} chars`);
            return text;
        }).catch(err => {
            log(`PDF text extraction failed: ${err.message}`);
            return '';
        });
    } catch (err) {
        log(`PDF text extraction failed: ${err.message}`);
        return Promise.resolve('');
    }
};

/**
 * Full extraction from a PDF buffer using Claude Haiku's native PDF support.
 * Reads text, images, diagrams, tables. Used for lesson generation.
 * Returns { content, visionUsage, pageCount }.
 */
export const extractPdfContent = async (buffer, _grokClient, log = () => {}) => {
    try {
        const b64 = Buffer.from(buffer).toString('base64');
        const response = await callWithRetry(() => anthropic.messages.create({
            model: HAIKU,
            max_tokens: 4096,
            messages: [{
                role: 'user',
                content: [
                    { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: b64 } },
                    { type: 'text', text: EXTRACT_PROMPT }
                ]
            }]
        }));
        const content = response.content[0]?.text || '';
        logCost('PDF extraction (Haiku)', response.usage);
        log(`PDF extracted: ${content.length} chars`);
        log(`PDF extraction preview: ${content.slice(0, 400).replace(/\n/g, ' ')}…`);
        return { content: content.slice(0, 40000), visionUsage: null, pageCount: 0 };
    } catch (err) {
        log(`PDF extraction failed: ${err.message}`);
        return { content: '', visionUsage: null, pageCount: 0 };
    }
};

/**
 * Full extraction from an image buffer using Claude Haiku's vision.
 * Returns { content }.
 */
export const extractImageContent = async (buffer, mime, _grokClient, log = () => {}) => {
    try {
        const b64 = Buffer.from(buffer).toString('base64');
        const normalizedMime = mime === 'image/jpg' ? 'image/jpeg' : mime;
        const response = await callWithRetry(() => anthropic.messages.create({
            model: HAIKU,
            max_tokens: 2048,
            messages: [{
                role: 'user',
                content: [
                    { type: 'image', source: { type: 'base64', media_type: normalizedMime, data: b64 } },
                    { type: 'text', text: EXTRACT_PROMPT }
                ]
            }]
        }));
        const content = response.content[0]?.text || '';
        logCost('image extraction (Haiku)', response.usage);
        log(`Image extracted: ${content.length} chars`);
        log(`Image extraction preview: ${content.slice(0, 400).replace(/\n/g, ' ')}…`);
        return { content: content.slice(0, 40000) };
    } catch (err) {
        log(`Image extraction failed: ${err.message}`);
        return { content: '' };
    }
};
