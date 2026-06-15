import { Users } from '../../models/relationships.js';
import { safeJsonRepair } from './lessonUtils.js';
import dotenv from 'dotenv';

dotenv.config();

// Reasoning model for lesson body generation (quality); fast non-reasoning model for
// cheap utility tasks (answer assessment, concept extraction, flashcards, quiz-bank).
const GENERATION_MODEL = 'grok-4-1-fast-reasoning';
const UTILITY_MODEL = 'grok-4-1-fast-non-reasoning';

/**
 * Log token counts and USD cost for a Grok call.
 * Returns { input, output, total, cost } for accumulation.
 */
const logTokenCost = (label, usage) => {
    if (!usage) return { input: 0, output: 0, total: 0, cost: 0 };
    const input = usage.prompt_tokens || 0;
    const output = usage.completion_tokens || 0;
    const total = usage.total_tokens || (input + output);
    const rawTicks = usage.cost_in_usd_ticks || 0;
    const cost = rawTicks / 10000000000;
    console.log(`[cost] ${label}: in=${input} out=${output} total=${total} | raw_ticks=${rawTicks} — $${cost.toFixed(5)}`);
    return { input, output, total, cost };
};

const trackUsage = async (completion, session) => {
    const usage = completion.usage;
    if (!usage) return;
    const inputTokens = usage.prompt_tokens || 0;
    const outputTokens = usage.completion_tokens || 0;
    const totalTokens = usage.total_tokens || (inputTokens + outputTokens);
    const rawTicks = usage.cost_in_usd_ticks || 0;
    const costUsd = rawTicks / 10000000000;
    // Increment usage count / analytics
    await Users.increment('usage_count', {
        by: totalTokens,
        where: { user_id: session.user_id }
    });
    console.log(`[usage] user=${session.user_id} tokens=${totalTokens} | raw_ticks=${rawTicks} ($${costUsd.toFixed(5)})`);
};

/**
 * Extract the title value from a partial JSON buffer.
 * Returns null if not yet present.
 */
const extractStreamTitle = (buffer) => {
    const match = buffer.match(/"title"\s*:\s*"((?:[^"\\]|\\.)*)"/);
    if (!match) return null;
    try { return JSON.parse(`"${match[1]}"`); } catch { return match[1]; }
};

/**
 * Scan the buffer for completed section objects inside the "sections" array.
 * Also detects the currently-generating (incomplete) section so callers can
 * show a loading placeholder while it streams in.
 * Returns { completed, newCount, partial: {type, title} | null }.
 */
const extractCompletedSections = (buffer, lastCount) => {
    // Use regex to tolerate whitespace in "sections" : [ vs "sections":[
    const markerMatch = buffer.match(/"sections"\s*:\s*\[/);
    if (!markerMatch) return { completed: [], newCount: lastCount, partial: null };
    let depth = 0, inString = false, escaped = false, sectionStart = -1, sectionIndex = 0;
    const completed = [];
    for (let i = markerMatch.index + markerMatch[0].length; i < buffer.length; i++) {
        const ch = buffer[i];
        if (escaped) { escaped = false; continue; }
        if (ch === '\\' && inString) { escaped = true; continue; }
        if (ch === '"') { inString = !inString; continue; }
        if (inString) continue;
        if (ch === '{') {
            if (depth === 0) sectionStart = i;
            depth++;
        } else if (ch === '}') {
            depth--;
            if (depth === 0 && sectionStart !== -1) {
                sectionIndex++;
                if (sectionIndex > lastCount) {
                    try { completed.push(JSON.parse(buffer.slice(sectionStart, i + 1))); } catch {}
                }
                sectionStart = -1;
            }
        } else if (ch === ']' && depth === 0) {
            break;
        }
    }
    // Detect currently-generating (incomplete) section for loading placeholder
    let partial = null;
    if (sectionStart !== -1 && sectionIndex >= lastCount) {
        const partialText = buffer.slice(sectionStart);
        const typeMatch = partialText.match(/"type"\s*:\s*"([^"]+)"/);
        const titleMatch = partialText.match(/"title"\s*:\s*"((?:[^"\\]|\\.)*)"/);
        if (typeMatch) {
            partial = { type: typeMatch[1], title: titleMatch ? titleMatch[1] : '' };
        }
    }
    return { completed, newCount: lastCount + completed.length, partial };
};

/**
 * Stream a Grok call. Fires onTitle(title), onSection(section), and
 * onPartialSection({ type, title }) callbacks as they arrive.
 * Returns { parsed, completion } when complete.
 */
const callGrokStreaming = async ({ client, systemPrompt, userPrompt, imageAttachment = null, maxTokensOverride = 16384, onTitle, onSection, onPartialSection }) => {
    let userContent;
    if (imageAttachment?.base64 && imageAttachment?.mime) {
        userContent = [
            { type: 'image_url', image_url: { url: `data:${imageAttachment.mime};base64,${imageAttachment.base64}` } },
            { type: 'text', text: userPrompt }
        ];
    } else {
        userContent = userPrompt;
    }
    const tokens = maxTokensOverride || 16384;
    const model = GENERATION_MODEL;
    const stream = await client.chat.completions.create({
        model,
        max_tokens: tokens,
        stream: true,
        stream_options: { include_usage: true },
        messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userContent }
        ]
    });
    let buffer = '';
    let titleEmitted = false;
    let lastSectionCount = 0;
    let lastPartialKey = null;
    let usage = null;
    let finishReason = null;
    for await (const chunk of stream) {
        buffer += chunk.choices[0]?.delta?.content || '';
        if (chunk.choices[0]?.finish_reason) finishReason = chunk.choices[0].finish_reason;
        if (chunk.usage) usage = chunk.usage;
        if (!titleEmitted) {
            const title = extractStreamTitle(buffer);
            if (title) {
                titleEmitted = true;
                if (onTitle) onTitle(title);
            }
        }
        const { completed, newCount, partial } = extractCompletedSections(buffer, lastSectionCount);
        if (completed.length > 0) {
            lastSectionCount = newCount;
            lastPartialKey = null;
            if (onSection) completed.forEach(s => onSection(s));
        }
        if (partial) {
            const key = `${partial.type}:${partial.title}`;
            if (key !== lastPartialKey) {
                lastPartialKey = key;
                if (onPartialSection) onPartialSection(partial);
            }
        }
    }
    if (finishReason === 'length') console.warn(`[grok] ${model} streaming response truncated (max_tokens=${tokens}) — lesson may be missing sections`);
    const parsed = JSON.parse(safeJsonRepair(buffer.trim(), 'lesson'));
    return { parsed, completion: { usage } };
};

/** Call Grok and parse JSON response. */
const callGrok = async ({ client, systemPrompt, userPrompt, imageAttachment = null, maxTokensOverride = 16384 }) => {
    let userContent;
    if (imageAttachment?.base64 && imageAttachment?.mime) {
        userContent = [
            { type: 'image_url', image_url: { url: `data:${imageAttachment.mime};base64,${imageAttachment.base64}` } },
            { type: 'text', text: userPrompt }
        ];
    } else {
        userContent = userPrompt;
    }
    const tokens = maxTokensOverride || 16384;
    const model = GENERATION_MODEL;
    const completion = await client.chat.completions.create({
        model,
        max_tokens: tokens,
        response_format: { type: 'json_object' },
        messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userContent }
        ]
    });
    if (completion.choices[0]?.finish_reason === 'length') console.warn(`[grok] ${model} response truncated (max_tokens=${tokens}) — lesson may be missing sections`);
    const parsed = JSON.parse(safeJsonRepair(completion.choices[0].message.content.trim(), 'lesson'));
    return { parsed, completion };
};

export { callGrok, callGrokStreaming, GENERATION_MODEL, UTILITY_MODEL, logTokenCost, trackUsage };
