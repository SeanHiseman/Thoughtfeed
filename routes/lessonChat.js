import Anthropic from '@anthropic-ai/sdk/index.mjs';
import authenticateCheck from '../functions/checks/authenticateCheck.js';
import { standardLimiter } from '../functions/checks/limiters.js';
import { LearningInsights, LessonConversations, Users } from '../models/relationships.js';
import multer from 'multer';
import OpenAI from 'openai';
import { Router } from 'express';
import { v4 } from 'uuid';
import dotenv from 'dotenv';

dotenv.config();
const router = Router();
const claude = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
const grok = new OpenAI({ apiKey: process.env.XAI_API_KEY, baseURL: 'https://api.x.ai/v1' });
const chatUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024 } });

const TUTOR_SYSTEM = `You are a personal tutor helping a student understand a lesson. Your role:
- Answer questions directly and clearly. Don't withhold answers or deflect with questions.
- After answering, you may ask a brief follow-up to check understanding, but this is optional.
- When the student is confused, break the concept into smaller, clearer explanations.
- Be encouraging but honest when they make mistakes.
- Keep responses concise (2-4 sentences typically). Get to the point.
- If the student uploads an image of their work, analyze it carefully and explain where their reasoning went right or wrong.
- Reference the specific lesson content when relevant.
- When a diagram would genuinely help explain a concept, generate one as a self-contained SVG inside a \`\`\`svg code fence. Use viewBox="0 0 700 420" width="100%" and dark styling (background #0f1117, text #e0e0e0, accent colors). Make diagrams rich and detailed — include all relevant nodes, relationships, and labels. Only include a diagram when it meaningfully adds to the explanation.`;

// ============================================================
// POST /lesson_chat — Streamed AI response (SSE)
// ============================================================
router.post('/lesson_chat', authenticateCheck, standardLimiter, chatUpload.single('image'), async (req, res) => {
    try {
        const userId = req.session.user_id;
        if (!userId) return res.status(401).json({ success: false, error: 'Not authenticated' });
        if (!req.session.has_membership) return res.status(403).json({ success: false, error: 'Membership required' });

        const { message, history, lessonTitle, sectionContent, sectionTitle, postId, channelId } = req.body;
        if (!message) return res.status(400).json({ success: false, error: 'Message required' });

        const parsedHistory = typeof history === 'string' ? JSON.parse(history) : (history || []);

        let contextBlock = '';
        if (lessonTitle) contextBlock += `Lesson: ${lessonTitle}\n`;
        if (sectionTitle) contextBlock += `Current section: ${sectionTitle}\n`;
        if (sectionContent) contextBlock += `Section content:\n${sectionContent.slice(0, 2000)}\n`;

        const systemPrompt = TUTOR_SYSTEM + (contextBlock ? `\n\n--- LESSON CONTEXT ---\n${contextBlock}` : '');

        const claudeMessages = [];
        for (const msg of parsedHistory.slice(-10)) {
            claudeMessages.push({ role: msg.role, content: msg.content });
        }

        let userContent;
        if (req.file) {
            const base64 = req.file.buffer.toString('base64');
            const mime = req.file.mimetype;
            userContent = [
                { type: 'image', source: { type: 'base64', media_type: mime, data: base64 } },
                { type: 'text', text: message }
            ];
        } else {
            userContent = message;
        }
        claudeMessages.push({ role: 'user', content: userContent });

        // SSE streaming
        res.writeHead(200, {
            'Content-Type': 'text/event-stream',
            'Cache-Control': 'no-cache',
            'Connection': 'keep-alive'
        });

        const stream = claude.messages.stream({
            model: 'claude-sonnet-4-6',
            max_tokens: 4096,
            system: systemPrompt,
            messages: claudeMessages
        });

        let fullResponse = '';
        for await (const chunk of stream) {
            if (chunk.type === 'content_block_delta' && chunk.delta?.type === 'text_delta') {
                const delta = chunk.delta.text;
                fullResponse += delta;
                res.write(`data: ${JSON.stringify({ text: delta })}\n\n`);
            }
        }

        // Save full conversation to lesson_conversations
        const updatedHistory = [
            ...parsedHistory,
            { role: 'user', content: message },
            { role: 'assistant', content: fullResponse }
        ];

        if (postId) {
            const [conv, created] = await LessonConversations.findOrCreate({
                where: { user_id: userId, post_id: postId },
                defaults: {
                    conversation_id: v4(),
                    user_id: userId,
                    post_id: postId,
                    channel_id: channelId || null,
                    messages: JSON.stringify(updatedHistory)
                }
            });
            if (!created) {
                await conv.update({
                    messages: JSON.stringify(updatedHistory),
                    updated_at: new Date()
                });
            }
        }

        // Track usage
        await Users.increment('usage_count', {
            by: 50,
            where: { user_id: userId }
        });

        res.write(`data: ${JSON.stringify({ done: true })}\n\n`);
        res.end();
    } catch (error) {
        console.error('/lesson_chat error:', error);
        if (!res.headersSent) {
            res.status(500).json({ success: false, error: 'Chat failed' });
        } else {
            res.write(`data: ${JSON.stringify({ error: 'Stream failed' })}\n\n`);
            res.end();
        }
    }
});

// ============================================================
// POST /lesson_chat/save_insight — AI-summarised learning insight
// ============================================================
router.post('/lesson_chat/save_insight', authenticateCheck, async (req, res) => {
    try {
        const userId = req.session.user_id;
        if (!userId) return res.status(401).json({ success: false, error: 'Not authenticated' });

        const { post_id, feed_id, channel_id, conversation, section_title } = req.body;
        if (!conversation || !conversation.length) return res.status(400).json({ success: false, error: 'Conversation required' });

        // Use AI to summarise what the student struggled with
        const summaryRes = await grok.chat.completions.create({
            model: 'grok-3-mini-fast',
            max_tokens: 300,
            messages: [
                { role: 'system', content: 'Summarise what the student struggled with or misunderstood in this tutoring conversation. Write 1-3 concise bullet points that a future lesson generator should consider. Focus only on knowledge gaps and misconceptions. If the student had no issues, respond with "No issues identified."' },
                { role: 'user', content: conversation.map(m => `${m.role}: ${m.content}`).join('\n').slice(0, 3000) }
            ]
        });

        const summary = summaryRes.choices[0]?.message?.content?.trim();
        if (!summary || summary === 'No issues identified.') {
            return res.json({ success: true, skipped: true });
        }

        await LearningInsights.create({
            insight_id: v4(),
            user_id: userId,
            post_id: post_id || null,
            feed_id: feed_id || null,
            channel_id: channel_id || null,
            summary: summary.slice(0, 5000),
            section_title: section_title?.slice(0, 200) || null
        });

        res.json({ success: true });
    } catch (error) {
        console.error('/lesson_chat/save_insight error:', error);
        res.status(500).json({ success: false, error: 'Failed to save insight' });
    }
});

// ============================================================
// GET /lesson_chat/insights/:channelId — Get insights for a topic
// ============================================================
router.get('/lesson_chat/insights/:channelId', authenticateCheck, async (req, res) => {
    try {
        const userId = req.session.user_id;
        const { channelId } = req.params;
        const insights = await LearningInsights.findAll({
            where: { user_id: userId, channel_id: channelId },
            order: [['created_at', 'DESC']],
            limit: 20,
            attributes: ['summary', 'section_title', 'created_at']
        });
        res.json({ success: true, insights });
    } catch (error) {
        console.error('/lesson_chat/insights error:', error);
        res.status(500).json({ success: false, error: 'Failed to fetch insights' });
    }
});

export default router;
