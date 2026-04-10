import { Users } from '../../models/relationships.js';
import { safeJsonRepair } from './lessonUtils.js';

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

/** Call Grok and parse JSON response. */
const callGrok = async (grok, systemPrompt, userPrompt, imageAttachment, maxTokensOverride) => {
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
    const model = 'grok-4-1-fast-non-reasoning';
    //console.log(`[grok] ${model} (${tokens} tokens)`);
    const completion = await grok.chat.completions.create({
        model,
        max_tokens: tokens,
        response_format: { type: 'json_object' },
        messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userContent }
        ]
    });
    const parsed = JSON.parse(safeJsonRepair(completion.choices[0].message.content.trim(), 'lesson'));
    return { parsed, completion };
};

/** Call Grok with batch processing. Processes multiple requests in parallel. */
const callGrokBatch = async (grok, requests) => {
    const results = await Promise.allSettled(
        requests.map(req => callGrok(grok, req.systemPrompt, req.userPrompt, req.imageAttachment, req.maxTokensOverride))
    );
    return results;
};

export { logTokenCost, trackUsage, callGrok, callGrokBatch };
