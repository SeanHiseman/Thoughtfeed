import authenticateCheck from '../functions/checks/authenticateCheck.js';
import Anthropic from '@anthropic-ai/sdk/index.mjs';
import dotenv from 'dotenv';
import OpenAI from "openai";
import { Router } from 'express';
import { v4 } from 'uuid';
import { Prompts, Users } from '../models/relationships.js';

dotenv.config();
const openai = new OpenAI();
const router = Router();
const anthropic = new Anthropic({
    apiKey: process.env.ANTHROPIC_API_KEY
});

router.post('/generate_content', authenticateCheck, async (req, res) => {
    const timeout = setTimeout(() => {
        if (!res.headersSent) {
            res.status(408).json({ success: false, error: 'Request timeout' });
        }
    }, 120000); //2 minute timeout
    try {
        const { currentCode, request, senderId } = req.body;
        console.log('Received request:', { currentCode, request, senderId });
        const hasMembership = req.session.has_membership || false;
        const model = hasMembership ? 'claude-sonnet-4-5-20250929' : 'claude-3-5-haiku-20241022';
        const inputMultiplier = hasMembership ? 3.0 : 0.25;
        const outputMultiplier = hasMembership ? 15.0 : 1.25;
        const assistantInstructions = 
            `Generate or improve HTML code based on the following context:
            Request: ${request},
            Current Code: ${currentCode},
            IMPORTANT: Return ONLY the raw HTML/Javascript code without any explanations, comments, introductory text, or markdown formatting.
            Do not include \`\`\`html, \`\`\`.

            DEFAULT STYLES:
            Min-height 100vh, no body padding, main width 100% with no border, minimal padding and margins, no colour gradients, white text. Modern, sleek styling. 
            IGNORE THESE STYLES IF REQUEST SPECIFIES OTHERWISE.

            Ensure all interactions work on mobile and desktop.
            If the request cannot be fulfilled with code, return nothing`;
        const completion = await anthropic.messages.create({
            model: model,
            max_tokens: hasMembership ? 16384 : 8192,
            messages: [
                {
                    role: 'user',
                    content: assistantInstructions
                }
            ],
        });
        clearTimeout(timeout);
        let aiReply = completion.content[0].text.trim();
        console.log('AI Reply before processing length:', aiReply.length);
        const doctypeIndex = aiReply.indexOf('<!DOCTYPE html>');
        if (doctypeIndex !== -1) {
            aiReply = aiReply.substring(doctypeIndex);
        }
        aiReply = aiReply.replace(/^```[a-zA-Z]*\s*|```$/g, '').trim();
        const inputTokens = completion.usage?.input_tokens || 0;
        const outputTokens = completion.usage?.output_tokens || 0;
        const totalTokens = (inputTokens * inputMultiplier) + (outputTokens * outputMultiplier);
        await Users.increment('usage_count', { 
            by: totalTokens, 
            where: { user_id: senderId } 
        });
        await Prompts.create({
            prompt_id: v4(),
            prompt_content: request,
            response_content: aiReply
        });
        res.status(201).json({ success: true, generatedContent: aiReply});
    } catch (error) {
        clearTimeout(timeout);
        console.error(new Date().toISOString(), '/generate_content error:', error);
        if (!res.headersSent) {
            res.status(500).json({ success: false, error: error.message });
        }
    }
});

export default router;