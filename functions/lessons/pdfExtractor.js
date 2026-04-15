import { createRequire } from 'module';
import { logTokenCost } from './api.js';

const require = createRequire(import.meta.url);

const MAX_VISION_PAGES = 10;
const RENDER_SCALE = 1.5; // higher = more detail, larger images, more tokens

/**
 * Extract content from a PDF buffer using both text extraction (pdf-parse)
 * and vision-based extraction (Grok, rendered pages via pdfjs-dist + canvas).
 *
 * Returns { content, visionUsage, pageCount } where:
 *   content      — combined text + vision extraction, ready to inject into system prompt
 *   visionUsage  — Grok usage object from the vision call (null if vision failed)
 *   pageCount    — total pages in the PDF
 */
export const extractPdfContent = async (buffer, grokClient, log = () => {}) => {
    let textContent = '';
    let pageCount = 0;

    // Step 1: Fast text extraction — good for text-heavy PDFs, free fallback for vision failures
    try {
        const { PDFParse } = require('pdf-parse');
        const pdf = new PDFParse({ data: buffer });
        await pdf.load();
        const result = await pdf.getText();
        textContent = (result?.text || '').replace(/\s+/g, ' ').trim().slice(0, 20000);
    } catch (err) {
        log(`PDF text extraction failed: ${err.message}`);
    }

    // Step 2: Vision extraction — captures diagrams, equations, layout, images
    let visionContent = '';
    let visionUsage = null;
    try {
        const { createCanvas } = require('canvas');
        const pdfjsLib = require('pdfjs-dist/legacy/build/pdf.js');
        // Disable worker — not available in Node without extra setup
        pdfjsLib.GlobalWorkerOptions.workerSrc = null;

        const pdfDoc = await pdfjsLib.getDocument({
            data: new Uint8Array(buffer),
            useWorkerFetch: false,
            isEvalSupported: false,
            useSystemFonts: true
        }).promise;
        pageCount = pdfDoc.numPages;
        const pagesToRender = Math.min(pageCount, MAX_VISION_PAGES);
        log(`PDF: ${pageCount} pages, rendering ${pagesToRender} for vision`);

        const imageContents = [];
        for (let i = 1; i <= pagesToRender; i++) {
            const page = await pdfDoc.getPage(i);
            const viewport = page.getViewport({ scale: RENDER_SCALE });
            const canvas = createCanvas(viewport.width, viewport.height);
            const ctx = canvas.getContext('2d');
            await page.render({ canvasContext: ctx, viewport }).promise;
            const b64 = canvas.toBuffer('image/jpeg', { quality: 80 }).toString('base64');
            imageContents.push({ type: 'image_url', image_url: { url: `data:image/jpeg;base64,${b64}` } });
        }
        imageContents.push({
            type: 'text',
            text: `These are ${pagesToRender} pages from a PDF document. Extract all content comprehensively: text, equations/formulas, descriptions of diagrams and figures, table data, bullet points, headings, and any other meaningful information. Preserve structure and be thorough.`
        });

        const completion = await grokClient.chat.completions.create({
            model: 'grok-4-1-fast-non-reasoning',
            max_tokens: 4096,
            messages: [
                { role: 'system', content: 'You are a document content extractor. Extract all meaningful content from PDF pages comprehensively and accurately.' },
                { role: 'user', content: imageContents }
            ]
        });
        visionContent = completion.choices[0]?.message?.content || '';
        visionUsage = completion.usage;
        logTokenCost(`PDF vision extraction (${pagesToRender}pp)`, visionUsage);
        log(`PDF vision done: ${visionContent.length} chars`);
    } catch (err) {
        log(`PDF vision extraction failed: ${err.message}`);
        // Falls back to text-only content
    }

    // Merge: prefer vision output as primary (it includes text too), use text-only as supplement
    const parts = [];
    if (visionContent) parts.push(visionContent);
    if (textContent && !visionContent) parts.push(textContent); // only if vision failed
    const content = parts.join('\n\n').slice(0, 40000);

    return { content, visionUsage, pageCount };
};
