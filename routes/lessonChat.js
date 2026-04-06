import Anthropic from '@anthropic-ai/sdk/index.mjs';
import authenticateCheck from '../functions/checks/authenticateCheck.js';
import { standardLimiter } from '../functions/checks/limiters.js';
import { Concepts, FeedChannels, Feeds, FeedWidgets, LearningInsights, LessonConversations, UserConceptMastery, Users, UserSubjectXP, WidgetBank, WidgetResults, XPEvents } from '../models/relationships.js';
import fs from 'fs';
import multer from 'multer';
import OpenAI from 'openai';
import { Op } from 'sequelize';
import path from 'path';
import { Router } from 'express';
import { UploadToS3 } from '../functions/media_handling/s3Handling.js';
import { fileURLToPath } from 'url';
import { v4 } from 'uuid';
import dotenv from 'dotenv';

dotenv.config();
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const router = Router();
const claude = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
const grok = new OpenAI({ apiKey: process.env.XAI_API_KEY, baseURL: 'https://api.x.ai/v1' });
const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
const chatUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024 } });
const widgetAudioDir = path.join(__dirname, '..', 'media', 'widget_audio');
if (!fs.existsSync(widgetAudioDir)) fs.mkdirSync(widgetAudioDir, { recursive: true });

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

// ============================================================
// POST /widget/translate — Translate a widget message to English and deduct 1 XP
// ============================================================
router.post('/widget/translate', authenticateCheck, async (req, res) => {
    try {
        const userId = req.session.user_id;
        if (!userId) return res.status(401).json({ success: false, error: 'Not authenticated' });
        const { text, widgetId } = req.body;
        if (!text || !widgetId) return res.status(400).json({ success: false, error: 'text and widgetId required' });
        const response = await claude.messages.create({
            model: 'claude-haiku-4-5-20251001',
            max_tokens: 200,
            system: 'Translate the following text to English. Return only the translation, nothing else.',
            messages: [{ role: 'user', content: text }]
        });
        const translation = response.content[0]?.text?.trim() || '';
        // Deduct 1 XP
        const updated = await Users.findOne({ where: { user_id: userId }, attributes: ['total_xp', 'level'], raw: true });
        const newTotal = Math.max(0, (updated?.total_xp || 0) - 1);
        const newLevel = Math.max(1, Math.floor(Math.sqrt(newTotal / 25)) + 1);
        await Users.update({ total_xp: newTotal, level: newLevel }, { where: { user_id: userId } });
        await XPEvents.create({ xp_id: v4(), user_id: userId, feed_id: null, post_id: null, source: 'translation_penalty', xp_earned: -1 });
        res.json({ success: true, translation });
    } catch (error) {
        console.error('/widget/translate error:', error);
        res.status(500).json({ success: false, error: 'Translation failed' });
    }
});

// POST /widget/chat/start — Generate the opening message in the target language
// ============================================================
router.post('/widget/chat/start', authenticateCheck, async (req, res) => {
    try {
        const userId = req.session.user_id;
        if (!userId) return res.status(401).json({ success: false, error: 'Not authenticated' });
        const { widgetId } = req.body;
        if (!widgetId) return res.status(400).json({ success: false, error: 'widgetId required' });
        const widget = await FeedWidgets.findOne({ where: { widget_id: widgetId, user_id: userId } });
        if (!widget) return res.status(404).json({ success: false, error: 'Widget not found' });
        const data = widget.widget_data;
        // If a saved conversation already exists, return its first message
        if (data.messages?.length) {
            return res.json({ success: true, starter: data.messages[0].content });
        }
        // Check bank for pre-generated starter
        const bankItem = widget.content_id ? await WidgetBank.findByPk(widget.content_id) : null;
        const bankData = bankItem?.widget_data || {};
        if (bankData.messages?.length) {
            const starter = bankData.messages[0].content;
            await widget.update({ widget_data: { ...data, messages: [{ role: 'assistant', content: starter, audio_url: bankData.messages[0].audio_url || undefined }] } });
            return res.json({ success: true, starter });
        }
        // Determine target language from the subject feed
        const feed = widget.feed_id ? await Feeds.findByPk(widget.feed_id, { attributes: ['feed_name'] }) : null;
        const language = feed?.feed_name || null;
        let starterContent = data.starter_message;
        if (language) {
            try {
                const response = await claude.messages.create({
                    model: 'claude-haiku-4-5-20251001',
                    max_tokens: 120,
                    system: `You are playing a role in a language practice scenario. Generate a short, natural opening line in ${language} only — no English, no emojis. 1-2 sentences maximum.\n\nRole: ${data.system_prompt}\nScenario: ${data.scenario}${data.lesson_background ? '\nContext: ' + data.lesson_background : ''}`,
                    messages: [{ role: 'user', content: 'Begin.' }]
                });
                starterContent = response.content[0]?.text?.trim() || data.starter_message;
            } catch (err) {
                console.error('/widget/chat/start generation error:', err.message);
            }
        }
        const starterMsg = { role: 'assistant', content: starterContent };
        // Save to bank so future users skip generation
        if (bankItem) {
            await bankItem.update({ widget_data: { ...bankData, messages: [starterMsg] } });
        }
        // Save to user widget
        await widget.update({ widget_data: { ...data, messages: [starterMsg] } });
        res.json({ success: true, starter: starterContent });
    } catch (error) {
        console.error('/widget/chat/start error:', error);
        res.status(500).json({ success: false, error: 'Failed to start widget' });
    }
});

// POST /widget/chat — Streamed AI conversation for widget practice (SSE)
// ============================================================
router.post('/widget/chat', authenticateCheck, standardLimiter, chatUpload.single('image'), async (req, res) => {
    try {
        const userId = req.session.user_id;
        if (!userId) return res.status(401).json({ success: false, error: 'Not authenticated' });
        if (!req.session.has_membership) return res.status(403).json({ success: false, error: 'Membership required' });
        const { history, message, subjectName, widgetId } = req.body;
        if (!message) return res.status(400).json({ success: false, error: 'Message required' });
        if (!widgetId) return res.status(400).json({ success: false, error: 'widgetId required' });
        const widget = await FeedWidgets.findOne({ where: { widget_id: widgetId, user_id: userId } });
        if (!widget) return res.status(404).json({ success: false, error: 'Widget not found' });
        const templateData = widget.widget_data;
        const parsedHistory = typeof history === 'string' ? JSON.parse(history) : (history || []);
        // Build system prompt from template
        const languageContext = subjectName ? `IMPORTANT: You MUST speak ONLY in ${subjectName}. Never use English. Every single message you send must be entirely in ${subjectName}. If the student writes in English, respond in ${subjectName} and briefly encourage them to try in ${subjectName}.` : '';
        const backgroundContext = templateData.lesson_background ? `Lesson context: ${templateData.lesson_background}` : '';
        const systemPrompt = `${languageContext ? languageContext + '\n\n' : ''}${templateData.system_prompt}\n\nScenario: ${templateData.scenario}${backgroundContext ? '\n\n' + backgroundContext : ''}\n\nAfter ${templateData.min_turns || 4} exchanges, you may naturally wrap up the conversation. Keep responses to 1-3 sentences. Never use emojis.`;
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
            max_tokens: 1024,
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
        // Save conversation to widget_data.messages
        const updatedHistory = [
            ...parsedHistory,
            { role: 'user', content: message },
            { role: 'assistant', content: fullResponse }
        ];
        const turnCount = updatedHistory.filter(m => m.role === 'user').length;
        await widget.update({
            widget_data: { ...templateData, messages: updatedHistory, turn_count: turnCount }
        });
        // Track usage
        await Users.increment('usage_count', {
            by: 50,
            where: { user_id: userId }
        });
        res.write(`data: ${JSON.stringify({ done: true, turnCount })}\n\n`);
        res.end();
    } catch (error) {
        console.error('/widget/chat error:', error);
        if (!res.headersSent) {
            res.status(500).json({ success: false, error: 'Chat failed' });
        } else {
            res.write(`data: ${JSON.stringify({ error: 'Stream failed' })}\n\n`);
            res.end();
        }
    }
});

// ============================================================
// POST /widget/chat/complete — Finish a conversation widget and grade it
// ============================================================
router.post('/widget/chat/complete', authenticateCheck, async (req, res) => {
    try {
        const userId = req.session.user_id;
        if (!userId) return res.status(401).json({ success: false, error: 'Not authenticated' });
        const { widgetId } = req.body;
        if (!widgetId) return res.status(400).json({ success: false, error: 'widgetId required' });
        const widget = await FeedWidgets.findOne({ where: { widget_id: widgetId, user_id: userId } });
        if (!widget) return res.status(404).json({ success: false, error: 'Widget not found' });
        const data = widget.widget_data;
        const messages = data.messages || [];
        const turnCount = messages.filter(m => m.role === 'user').length;
        if (turnCount < (data.min_turns || 2)) {
            return res.status(400).json({ success: false, error: 'Not enough conversation turns' });
        }
        // Use Claude to grade the conversation
        const rubric = data.grading_rubric || {};
        const rubricText = Object.entries(rubric).map(([k, v]) => `- ${k}: ${v}`).join('\n');
        const gradingPrompt = `You are a language teacher grading a student's conversation practice. The student was practicing: "${data.scenario}"

Grading rubric:
${rubricText}

Grade the student's performance on a scale of 0.0 to 1.0 for each rubric category, and give an overall score. Also write 1-2 sentences of feedback.

Respond in JSON: { "scores": { "category": score }, "overall": score, "feedback": "text" }`;

        const convoText = messages.map(m => `${m.role}: ${m.content}`).join('\n');
        const gradeResponse = await claude.messages.create({
            model: 'claude-sonnet-4-6',
            max_tokens: 500,
            system: gradingPrompt,
            messages: [{ role: 'user', content: convoText.slice(0, 4000) }]
        });
        let grading = { overall: 0.5, scores: {}, feedback: 'Conversation completed.' };
        try {
            const raw = gradeResponse.content[0]?.text || '';
            const jsonMatch = raw.match(/\{[\s\S]*\}/);
            if (jsonMatch) grading = JSON.parse(jsonMatch[0]);
        } catch {}
        const score = Math.min(1, Math.max(0, grading.overall || 0.5));
        // Mastered if score is good, otherwise reset to pending for review
        await widget.update({
            status: score >= 0.7 ? 'mastered' : 'pending',
            score,
            completed_at: new Date(),
            widget_data: { ...data, grading, messages }
        });
        // Record result
        await WidgetResults.create({
            result_id: v4(),
            widget_id: widgetId,
            user_id: userId,
            concept_id: widget.concept_id,
            score,
            details: { grading, turn_count: turnCount }
        });
        // Update concept mastery
        if (widget.concept_id) {
            const existing = await UserConceptMastery.findOne({
                where: { user_id: userId, concept_id: widget.concept_id },
                raw: false
            });
            if (existing) {
                const newMastery = (existing.mastery * 0.3) + (score * 0.7);
                await existing.update({
                    mastery: Math.min(1, Math.max(0, newMastery)),
                    attempts: existing.attempts + 1,
                    last_tested_at: new Date()
                });
            } else {
                await UserConceptMastery.create({
                    mastery_id: v4(),
                    user_id: userId,
                    concept_id: widget.concept_id,
                    mastery: score,
                    attempts: 1,
                    last_tested_at: new Date()
                });
            }
        }
        // Also update mastery for target concepts from template
        const targetConcepts = data.target_concepts || [];
        if (targetConcepts.length) {
            const slugs = targetConcepts.map(c => c.toLowerCase().trim().replace(/\s+/g, ' '));
            const conceptRows = await Concepts.findAll({
                where: { slug: { [Op.in]: slugs } },
                attributes: ['concept_id', 'slug'],
                raw: true
            });
            for (const c of conceptRows) {
                const existing = await UserConceptMastery.findOne({
                    where: { user_id: userId, concept_id: c.concept_id },
                    raw: false
                });
                if (existing) {
                    const newMastery = (existing.mastery * 0.3) + (score * 0.7);
                    await existing.update({
                        mastery: Math.min(1, Math.max(0, newMastery)),
                        attempts: existing.attempts + 1,
                        last_tested_at: new Date()
                    });
                } else {
                    await UserConceptMastery.create({
                        mastery_id: v4(),
                        user_id: userId,
                        concept_id: c.concept_id,
                        mastery: score,
                        attempts: 1,
                        last_tested_at: new Date()
                    });
                }
            }
        }
        res.json({ success: true, score, grading });
    } catch (error) {
        console.error('/widget/chat/complete error:', error);
        res.status(500).json({ success: false, error: 'Failed to complete widget' });
    }
});

// ============================================================
// POST /widget/generate_problem — Generate a STEM problem from a template
// ============================================================
router.post('/widget/generate_problem', authenticateCheck, async (req, res) => {
    try {
        const userId = req.session.user_id;
        if (!userId) return res.status(401).json({ success: false, error: 'Not authenticated' });

        const { widgetId } = req.body;
        if (!widgetId) return res.status(400).json({ success: false, error: 'widgetId required' });

        const widget = await FeedWidgets.findOne({ where: { widget_id: widgetId, user_id: userId } });
        if (!widget) return res.status(404).json({ success: false, error: 'Widget not found' });

        const data = widget.widget_data;
        // If problem is already generated, return it
        if (data.problem) return res.json({ success: true, problem: data });

        // Check bank for pre-generated problem
        const bankItem = widget.content_id ? await WidgetBank.findByPk(widget.content_id) : null;
        const bankData = bankItem?.widget_data || {};
        if (bankData.problem && Array.isArray(bankData.steps)) {
            const updatedData = { ...data, ...bankData };
            await widget.update({ widget_data: updatedData });
            return res.json({ success: true, problem: updatedData });
        }

        // Generate a problem using the template's system prompt
        const subjectName = req.body.subjectName || '';
        const topicName = req.body.topicName || '';
        const prompt = `Subject: ${subjectName}\nTopic: ${topicName}\n\nCreate a problem appropriate for a student learning this subject and topic.`;

        const response = await claude.messages.create({
            model: 'claude-sonnet-4-6',
            max_tokens: 1500,
            system: data.system_prompt,
            messages: [{ role: 'user', content: prompt }]
        });

        let generated = {};
        try {
            const raw = response.content[0]?.text || '';
            const jsonMatch = raw.match(/\{[\s\S]*\}/);
            if (jsonMatch) generated = JSON.parse(jsonMatch[0]);
        } catch {}

        if (!generated.problem || !Array.isArray(generated.steps)) {
            return res.status(500).json({ success: false, error: 'Failed to generate problem' });
        }

        // Save to bank so future users skip generation
        if (bankItem) await bankItem.update({ widget_data: { ...bankData, ...generated } });

        // Save generated problem to widget_data
        const updatedData = { ...data, ...generated };
        await widget.update({ widget_data: updatedData });

        // Track usage
        await Users.increment('usage_count', { by: 50, where: { user_id: userId } });

        res.json({ success: true, problem: updatedData });
    } catch (error) {
        console.error('/widget/generate_problem error:', error);
        res.status(500).json({ success: false, error: 'Failed to generate problem' });
    }
});

// ============================================================
// POST /widget/generate_discussion — Generate a humanities discussion prompt
// ============================================================
router.post('/widget/generate_discussion', authenticateCheck, async (req, res) => {
    try {
        const userId = req.session.user_id;
        if (!userId) return res.status(401).json({ success: false, error: 'Not authenticated' });

        const { widgetId } = req.body;
        if (!widgetId) return res.status(400).json({ success: false, error: 'widgetId required' });

        const widget = await FeedWidgets.findOne({ where: { widget_id: widgetId, user_id: userId } });
        if (!widget) return res.status(404).json({ success: false, error: 'Widget not found' });

        const data = widget.widget_data;
        // If prompt is already generated, return it
        if (data.passage) return res.json({ success: true, discussion: data });

        // Check bank for pre-generated discussion
        const bankItem = widget.content_id ? await WidgetBank.findByPk(widget.content_id) : null;
        const bankData = bankItem?.widget_data || {};
        if (bankData.passage && bankData.question) {
            const updatedData = { ...data, ...bankData };
            await widget.update({ widget_data: updatedData });
            return res.json({ success: true, discussion: updatedData });
        }

        const subjectName = req.body.subjectName || '';
        const topicName = req.body.topicName || '';
        const prompt = `Subject: ${subjectName}\nTopic: ${topicName}\n\nCreate a discussion exercise appropriate for a student learning this subject and topic.`;

        const response = await claude.messages.create({
            model: 'claude-sonnet-4-6',
            max_tokens: 1000,
            system: data.system_prompt,
            messages: [{ role: 'user', content: prompt }]
        });

        let generated = {};
        try {
            const raw = response.content[0]?.text || '';
            const jsonMatch = raw.match(/\{[\s\S]*\}/);
            if (jsonMatch) generated = JSON.parse(jsonMatch[0]);
        } catch {}

        if (!generated.passage || !generated.question) {
            return res.status(500).json({ success: false, error: 'Failed to generate discussion' });
        }

        // Save to bank so future users skip generation
        if (bankItem) await bankItem.update({ widget_data: { ...bankData, ...generated } });

        const updatedData = { ...data, ...generated };
        await widget.update({ widget_data: updatedData });

        await Users.increment('usage_count', { by: 50, where: { user_id: userId } });

        res.json({ success: true, discussion: updatedData });
    } catch (error) {
        console.error('/widget/generate_discussion error:', error);
        res.status(500).json({ success: false, error: 'Failed to generate discussion' });
    }
});

// ============================================================
// POST /widget/grade_response — AI-grade a free-text widget response
// ============================================================
router.post('/widget/grade_response', authenticateCheck, async (req, res) => {
    try {
        const userId = req.session.user_id;
        if (!userId) return res.status(401).json({ success: false, error: 'Not authenticated' });
        if (!req.session.has_membership) return res.status(403).json({ success: false, error: 'Membership required' });

        const { answers, response: studentResponse, widgetId } = req.body;
        if (!widgetId) return res.status(400).json({ success: false, error: 'widgetId required' });

        const widget = await FeedWidgets.findOne({ where: { widget_id: widgetId, user_id: userId } });
        if (!widget) return res.status(404).json({ success: false, error: 'Widget not found' });

        const data = widget.widget_data;
        let gradingResult = { overall: 0.5, feedback: 'Grading complete.' };

        if (widget.widget_type === 'problem_solving' && Array.isArray(answers)) {
            // Grade step-by-step problem
            const stepsContext = data.steps.map((s, i) =>
                `Step ${i + 1}: ${s.instruction}\nExpected: ${s.expected}\nStudent answer: ${answers[i] || '(no answer)'}`
            ).join('\n\n');

            const gradeRes = await claude.messages.create({
                model: 'claude-sonnet-4-6',
                max_tokens: 800,
                system: data.grading_prompt,
                messages: [{ role: 'user', content: stepsContext }]
            });

            try {
                const raw = gradeRes.content[0]?.text || '';
                const jsonMatch = raw.match(/\{[\s\S]*\}/);
                if (jsonMatch) gradingResult = JSON.parse(jsonMatch[0]);
            } catch {}

        } else if (widget.widget_type === 'discussion_prompt' && studentResponse) {
            // Grade discussion response
            const context = `Passage: ${data.passage}\nQuestion: ${data.question}\n\nStudent response:\n${studentResponse}`;

            const gradeRes = await claude.messages.create({
                model: 'claude-sonnet-4-6',
                max_tokens: 800,
                system: data.grading_prompt,
                messages: [{ role: 'user', content: context }]
            });

            try {
                const raw = gradeRes.content[0]?.text || '';
                const jsonMatch = raw.match(/\{[\s\S]*\}/);
                if (jsonMatch) gradingResult = JSON.parse(jsonMatch[0]);
            } catch {}
        } else {
            return res.status(400).json({ success: false, error: 'Invalid submission' });
        }

        const score = Math.min(1, Math.max(0, gradingResult.overall || 0.5));

        // Mastered if score is good, otherwise reset to pending for review
        await widget.update({
            status: score >= 0.7 ? 'mastered' : 'pending',
            score,
            completed_at: new Date(),
            widget_data: { ...data, grading: gradingResult, student_answers: answers || null, student_response: studentResponse || null }
        });

        // Record result
        await WidgetResults.create({
            result_id: v4(),
            widget_id: widgetId,
            user_id: userId,
            concept_id: widget.concept_id,
            score,
            details: gradingResult
        });

        // Update concept mastery
        if (widget.concept_id) {
            const existing = await UserConceptMastery.findOne({
                where: { user_id: userId, concept_id: widget.concept_id },
                raw: false
            });
            if (existing) {
                const newMastery = (existing.mastery * 0.3) + (score * 0.7);
                await existing.update({
                    mastery: Math.min(1, Math.max(0, newMastery)),
                    attempts: existing.attempts + 1,
                    last_tested_at: new Date()
                });
            } else {
                await UserConceptMastery.create({
                    mastery_id: v4(),
                    user_id: userId,
                    concept_id: widget.concept_id,
                    mastery: score,
                    attempts: 1,
                    last_tested_at: new Date()
                });
            }
        }

        // Update mastery for target concepts
        const targetConcepts = data.target_concepts || [];
        if (targetConcepts.length) {
            const slugs = targetConcepts.map(c => c.toLowerCase().trim().replace(/\s+/g, ' '));
            const conceptRows = await Concepts.findAll({
                where: { slug: { [Op.in]: slugs } },
                attributes: ['concept_id', 'slug'],
                raw: true
            });
            for (const c of conceptRows) {
                const existing = await UserConceptMastery.findOne({
                    where: { user_id: userId, concept_id: c.concept_id },
                    raw: false
                });
                if (existing) {
                    const newMastery = (existing.mastery * 0.3) + (score * 0.7);
                    await existing.update({
                        mastery: Math.min(1, Math.max(0, newMastery)),
                        attempts: existing.attempts + 1,
                        last_tested_at: new Date()
                    });
                } else {
                    await UserConceptMastery.create({
                        mastery_id: v4(),
                        user_id: userId,
                        concept_id: c.concept_id,
                        mastery: score,
                        attempts: 1,
                        last_tested_at: new Date()
                    });
                }
            }
        }

        await Users.increment('usage_count', { by: 50, where: { user_id: userId } });

        res.json({ success: true, score, grading: gradingResult });
    } catch (error) {
        console.error('/widget/grade_response error:', error);
        res.status(500).json({ success: false, error: 'Failed to grade response' });
    }
});

// ============================================================
// POST /widget/bank/validate — Verify and correct quiz answer indices in the bank
// Called after new quiz bank entries are created (e.g. from a new lesson)
// ============================================================
router.post('/widget/bank/validate', authenticateCheck, async (req, res) => {
    try {
        const userId = req.session.user_id;
        if (!userId) return res.status(401).json({ success: false, error: 'Not authenticated' });
        const { bankIds } = req.body;
        if (!Array.isArray(bankIds) || !bankIds.length) return res.json({ success: true, fixed: 0 });
        const items = await WidgetBank.findAll({ where: { bank_id: { [Op.in]: bankIds }, widget_type: 'standalone_quiz' } });
        let fixed = 0;
        for (const item of items) {
            const d = item.widget_data;
            if (!d?.question || !Array.isArray(d.options) || d.correct === undefined) continue;
            try {
                const verifyRes = await claude.messages.create({
                    model: 'claude-haiku-4-5-20251001',
                    max_tokens: 10,
                    system: 'Given a question and multiple choice options (0-indexed), return ONLY the integer index of the factually correct answer. No explanation.',
                    messages: [{ role: 'user', content: `Question: ${d.question}\nOptions:\n${d.options.map((o, i) => `${i}. ${o}`).join('\n')}` }]
                });
                const raw = verifyRes.content[0]?.text?.trim() || '';
                const parsed = parseInt(raw.match(/\d+/)?.[0]);
                if (!isNaN(parsed) && parsed >= 0 && parsed < d.options.length && parsed !== d.correct) {
                    await item.update({ widget_data: { ...d, correct: parsed } });
                    fixed++;
                }
            } catch {}
        }
        res.json({ success: true, fixed });
    } catch (error) {
        console.error('/widget/bank/validate error:', error);
        res.status(500).json({ success: false, error: 'Validation failed' });
    }
});

// ============================================================
// POST /widget/tts — Generate TTS audio for a widget message
// ============================================================
router.post('/widget/tts', authenticateCheck, async (req, res) => {
    try {
        const userId = req.session.user_id;
        if (!userId) return res.status(401).json({ success: false, error: 'Not authenticated' });
        const { messageIndex, widgetId } = req.body;
        if (!widgetId || messageIndex === undefined) return res.status(400).json({ success: false, error: 'widgetId and messageIndex required' });
        const widget = await FeedWidgets.findOne({ where: { widget_id: widgetId, user_id: userId } });
        if (!widget) return res.status(404).json({ success: false, error: 'Widget not found' });
        const data = widget.widget_data;
        const messages = data.messages || [];
        const idx = parseInt(messageIndex);
        if (idx < 0 || idx >= messages.length) return res.status(400).json({ success: false, error: 'Invalid message index' });
        const msg = messages[idx];
        if (msg.role !== 'assistant') return res.status(400).json({ success: false, error: 'Can only generate audio for assistant messages' });
        // Return cached URL if available
        if (msg.audio_url) return res.json({ success: true, audio_url: msg.audio_url });
        // Generate TTS via OpenAI
        const ttsResponse = await openai.audio.speech.create({
            model: 'tts-1',
            voice: 'nova',
            input: msg.content.slice(0, 4096)
        });
        const audioBuffer = Buffer.from(await ttsResponse.arrayBuffer());
        let audioUrl;
        if (process.env.AWS_BUCKET_NAME) {
            const key = `widget_audio/${widgetId}_${idx}.mp3`;
            audioUrl = await UploadToS3(key, audioBuffer, 'audio/mpeg');
        } else {
            const filename = `widget_audio_${widgetId}_${idx}.mp3`;
            const filePath = path.join(widgetAudioDir, filename);
            fs.writeFileSync(filePath, audioBuffer);
            audioUrl = `/media/widget_audio/${filename}`;
        }
        // Cache in widget_data
        const updatedMessages = [...messages];
        updatedMessages[idx] = { ...msg, audio_url: audioUrl };
        await widget.update({ widget_data: { ...data, messages: updatedMessages } });
        // If this is the starter message (idx 0), also cache in bank
        if (idx === 0 && widget.content_id) {
            const bankItem = await WidgetBank.findByPk(widget.content_id);
            if (bankItem) {
                const bd = bankItem.widget_data || {};
                const bankMsgs = Array.isArray(bd.messages) ? [...bd.messages] : [{ role: 'assistant', content: msg.content }];
                bankMsgs[0] = { ...bankMsgs[0], audio_url: audioUrl };
                await bankItem.update({ widget_data: { ...bd, messages: bankMsgs } });
            }
        }
        res.json({ success: true, audio_url: audioUrl });
    } catch (error) {
        console.error('/widget/tts error:', error);
        res.status(500).json({ success: false, error: 'TTS failed' });
    }
});

// ============================================================
// Exported helper — generate the full widget bank for a newly created lesson.
// Called in the background after lesson creation (both flat and course paths).
// Populates widget_bank with:
//   • standalone_quiz entries for every question in every quiz section
//   • one category-specific widget (conversation/discussion/problem/etc.) drawn from lesson content
// ============================================================
export async function generateLessonWidgetBank(postId, lessonContent, feedId, channelId, feedName, channelName, feedCategory) {
    try {
        // --- 1. Collect all sections (flat or course) ---
        const allSections = [];
        if (lessonContent.parts) {
            for (const part of Object.values(lessonContent.parts)) {
                if (Array.isArray(part?.sections)) allSections.push(...part.sections);
            }
        } else if (Array.isArray(lessonContent.sections)) {
            allSections.push(...lessonContent.sections);
        }

        // --- 2. Build quiz bank entries ---
        const quizBankEntries = [];
        for (let si = 0; si < allSections.length; si++) {
            const s = allSections[si];
            if (s.type !== 'quiz' || !Array.isArray(s.question_bank)) continue;
            const prevSection = si > 0 ? allSections[si - 1] : null;
            const sourceContent = prevSection?.body
                ? String(prevSection.body).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 600)
                : null;
            for (const q of s.question_bank) {
                if (!q.question || !Array.isArray(q.options) || q.correct === undefined) continue;
                quizBankEntries.push({
                    bank_id: v4(),
                    source_post_id: postId,
                    feed_id: feedId,
                    channel_id: channelId,
                    widget_type: 'standalone_quiz',
                    widget_data: {
                        question: q.question,
                        options: q.options,
                        correct: q.correct,
                        explanation: q.explanation || '',
                        concepts: q.concepts || [],
                        source_lesson_title: lessonContent.title || '',
                        source_content: sourceContent
                    }
                });
            }
        }
        if (quizBankEntries.length > 0) {
            await WidgetBank.bulkCreate(quizBankEntries, { ignoreDuplicates: true });
            // Validate answer correctness in background
            validateQuizBankEntries(quizBankEntries.map(b => b.bank_id)).catch(() => {});
        }

        // --- 3. Generate category-specific widget from lesson content ---
        if (!feedCategory) return;
        const CATEGORY_WIDGET_TYPE = {
            arts:            'arts_critique',
            business:        'business_case',
            geography:       'geo_analysis',
            health:          'health_practice',
            humanities:      'discussion_prompt',
            language:        'conversation_practice',
            law:             'law_analysis',
            social_sciences: 'social_analysis',
            stem:            'problem_solving',
            technology:      'tech_problem',
        };
        const widgetType = CATEGORY_WIDGET_TYPE[feedCategory];
        if (!widgetType) return;

        // Build a compact lesson summary from content sections (max ~800 chars)
        const lessonText = allSections
            .filter(s => s.type === 'content' && s.body)
            .map(s => String(s.body).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim())
            .join(' ')
            .slice(0, 800);
        const lessonTitle = lessonContent.title || '';
        const concepts = (lessonContent.concepts || []).slice(0, 5).join(', ');

        const CATEGORY_PROMPTS = {
            conversation_practice: `You are creating a language conversation practice scenario based on a lesson.
Lesson: "${lessonTitle}" (Subject: ${feedName || ''}, Topic: ${channelName || ''})
Concepts taught: ${concepts}
Lesson content: ${lessonText}

Generate JSON for a conversation widget. The student will practise ${feedName || 'the language'} in a realistic scenario related to this lesson's vocabulary and concepts.
{
  "scenario": "1-2 sentence description of the roleplay situation tied to the lesson content",
  "system_prompt": "You are [role]. Description of character and context (2-3 sentences).",
  "min_turns": 4,
  "max_turns": 10,
  "grading_rubric": {
    "vocabulary": "Uses vocabulary and phrases from the lesson",
    "grammar": "Correct grammatical structures",
    "naturalness": "Natural, appropriate conversation"
  },
  "target_concepts": [list of 2-4 concepts from the lesson],
  "lesson_background": "1-2 sentence summary of what the lesson taught, for context"
}
Return only valid JSON.`,

            health_practice: `You are creating a clinical practice scenario based on a medical/health lesson.
Lesson: "${lessonTitle}" (Topic: ${channelName || ''})
Concepts: ${concepts}
Content: ${lessonText}

Generate JSON for a clinical conversation widget:
{
  "scenario": "1-2 sentence clinical situation the student must navigate",
  "system_prompt": "You are a patient/colleague. Describe your role and presenting situation.",
  "min_turns": 4,
  "max_turns": 10,
  "grading_rubric": {
    "clinical_accuracy": "Correct application of clinical knowledge from the lesson",
    "communication": "Clear, professional communication",
    "safety": "Patient safety considerations"
  },
  "target_concepts": [list of concepts],
  "lesson_background": "Brief summary of what the lesson taught"
}
Return only valid JSON.`,

            discussion_prompt: `You are creating a discussion exercise based on a humanities lesson.
Lesson: "${lessonTitle}" (Subject: ${feedName || ''}, Topic: ${channelName || ''})
Concepts: ${concepts}
Content: ${lessonText}

Generate JSON for a discussion widget. The passage must be directly drawn from or closely related to the lesson content.
{
  "passage": "3-5 sentence passage about the lesson topic, suitable for analysis",
  "question": "An analytical question requiring the student to reason about the passage using lesson concepts",
  "grading_prompt": "Grade this response on: relevance to the passage, use of lesson concepts, clarity of argument, evidence cited. Return JSON: {overall: 0-1, scores: {relevance, analysis, clarity}, feedback: string}",
  "min_words": 50,
  "max_words": 300,
  "target_concepts": [list of concepts],
  "lesson_background": "Brief summary of what the lesson taught"
}
Return only valid JSON.`,

            arts_critique: `You are creating an arts critique exercise based on a lesson.
Lesson: "${lessonTitle}" (Topic: ${channelName || ''})
Concepts: ${concepts}
Content: ${lessonText}

Generate JSON for an arts critique discussion widget:
{
  "passage": "3-5 sentence description of an artwork, movement, or artistic concept from the lesson",
  "question": "A critique question requiring analysis using concepts from the lesson",
  "grading_prompt": "Grade on: art historical knowledge, use of correct terminology, quality of analysis. Return JSON: {overall: 0-1, scores: {knowledge, terminology, analysis}, feedback: string}",
  "min_words": 50,
  "max_words": 300,
  "target_concepts": [list of concepts],
  "lesson_background": "Brief summary of what the lesson taught"
}
Return only valid JSON.`,

            geo_analysis: `You are creating a geography analysis exercise based on a lesson.
Lesson: "${lessonTitle}" (Topic: ${channelName || ''})
Concepts: ${concepts}
Content: ${lessonText}

Generate JSON for a geography discussion widget:
{
  "passage": "3-5 sentence description of a geographic situation, region, or phenomenon from the lesson",
  "question": "An analytical question about geographic factors, patterns, or relationships from the lesson",
  "grading_prompt": "Grade on: geographic knowledge, spatial reasoning, use of lesson concepts. Return JSON: {overall: 0-1, scores: {knowledge, reasoning, application}, feedback: string}",
  "min_words": 50,
  "max_words": 300,
  "target_concepts": [list of concepts],
  "lesson_background": "Brief summary of what the lesson taught"
}
Return only valid JSON.`,

            law_analysis: `You are creating a legal analysis exercise based on a lesson.
Lesson: "${lessonTitle}" (Topic: ${channelName || ''})
Concepts: ${concepts}
Content: ${lessonText}

Generate JSON for a law discussion widget:
{
  "passage": "3-5 sentence legal scenario or case description applying concepts from the lesson",
  "question": "A legal analysis question requiring application of lesson principles",
  "grading_prompt": "Grade on: correct legal reasoning, application of lesson doctrine, clarity. Return JSON: {overall: 0-1, scores: {legal_reasoning, application, clarity}, feedback: string}",
  "min_words": 50,
  "max_words": 300,
  "target_concepts": [list of concepts],
  "lesson_background": "Brief summary of what the lesson taught"
}
Return only valid JSON.`,

            social_analysis: `You are creating a social sciences analysis exercise based on a lesson.
Lesson: "${lessonTitle}" (Topic: ${channelName || ''})
Concepts: ${concepts}
Content: ${lessonText}

Generate JSON for a social analysis discussion widget:
{
  "passage": "3-5 sentence description of a social phenomenon, study, or situation from the lesson",
  "question": "An analytical question requiring application of lesson theories or frameworks",
  "grading_prompt": "Grade on: use of social science concepts, quality of analysis, evidence. Return JSON: {overall: 0-1, scores: {conceptual, analytical, evidence}, feedback: string}",
  "min_words": 50,
  "max_words": 300,
  "target_concepts": [list of concepts],
  "lesson_background": "Brief summary of what the lesson taught"
}
Return only valid JSON.`,

            problem_solving: `You are creating a STEM problem-solving exercise based on a lesson.
Lesson: "${lessonTitle}" (Topic: ${channelName || ''})
Concepts: ${concepts}
Content: ${lessonText}

Generate JSON for a step-by-step problem widget:
{
  "problem": "A concrete problem directly testing concepts from the lesson",
  "steps": [
    {"instruction": "Step 1 instruction", "expected": "Expected answer or approach"},
    {"instruction": "Step 2 instruction", "expected": "Expected answer"},
    {"instruction": "Step 3 instruction", "expected": "Final answer with units/format"}
  ],
  "grading_prompt": "Grade each step: award full credit for correct method even if arithmetic differs. Return JSON: {overall: 0-1, scores: {step1, step2, step3}, feedback: string}",
  "target_concepts": [list of concepts],
  "lesson_background": "Brief summary of what the lesson taught"
}
Return only valid JSON. Include 2-4 steps.`,

            business_case: `You are creating a business case exercise based on a lesson.
Lesson: "${lessonTitle}" (Topic: ${channelName || ''})
Concepts: ${concepts}
Content: ${lessonText}

Generate JSON for a business case discussion widget:
{
  "passage": "3-5 sentence business scenario or case directly applying lesson concepts",
  "question": "A business analysis question requiring application of lesson frameworks",
  "grading_prompt": "Grade on: application of business concepts, quality of recommendation, use of lesson frameworks. Return JSON: {overall: 0-1, scores: {analysis, application, recommendation}, feedback: string}",
  "min_words": 50,
  "max_words": 300,
  "target_concepts": [list of concepts],
  "lesson_background": "Brief summary of what the lesson taught"
}
Return only valid JSON.`,

            tech_problem: `You are creating a technology problem exercise based on a lesson.
Lesson: "${lessonTitle}" (Topic: ${channelName || ''})
Concepts: ${concepts}
Content: ${lessonText}

Generate JSON for a technology problem-solving widget:
{
  "problem": "A concrete technology problem applying concepts from the lesson",
  "steps": [
    {"instruction": "Step 1", "expected": "Expected approach/answer"},
    {"instruction": "Step 2", "expected": "Expected answer"},
    {"instruction": "Step 3", "expected": "Final solution"}
  ],
  "grading_prompt": "Grade each step on correct technical reasoning. Return JSON: {overall: 0-1, scores: {step1, step2, step3}, feedback: string}",
  "target_concepts": [list of concepts],
  "lesson_background": "Brief summary of what the lesson taught"
}
Return only valid JSON. Include 2-4 steps.`,
        };

        const prompt = CATEGORY_PROMPTS[widgetType];
        if (!prompt) return;

        const response = await claude.messages.create({
            model: 'claude-haiku-4-5-20251001',
            max_tokens: 800,
            messages: [{ role: 'user', content: prompt }]
        });
        const raw = response.content[0]?.text || '';
        const jsonMatch = raw.match(/\{[\s\S]*\}/);
        if (!jsonMatch) return;
        let generated;
        try { generated = JSON.parse(jsonMatch[0]); } catch { return; }

        await WidgetBank.create({
            bank_id: v4(),
            source_post_id: postId,
            feed_id: feedId,
            channel_id: channelId,
            widget_type: widgetType,
            widget_data: { ...generated, source_lesson_title: lessonTitle }
        });
    } catch (err) {
        console.error(`[generateLessonWidgetBank] postId=${postId}:`, err.message);
    }
}

// Exported helper — validate and correct quiz answer indices for freshly created bank entries
export async function validateQuizBankEntries(bankIds) {
    if (!bankIds?.length) return;
    try {
        const items = await WidgetBank.findAll({ where: { bank_id: { [Op.in]: bankIds }, widget_type: 'standalone_quiz' } });
        for (const item of items) {
            const d = item.widget_data;
            if (!d?.question || !Array.isArray(d.options) || d.correct === undefined) continue;
            try {
                const verifyRes = await claude.messages.create({
                    model: 'claude-haiku-4-5-20251001',
                    max_tokens: 10,
                    system: 'Given a question and multiple choice options (0-indexed), return ONLY the integer index of the factually correct answer. No explanation.',
                    messages: [{ role: 'user', content: `Question: ${d.question}\nOptions:\n${d.options.map((o, i) => `${i}. ${o}`).join('\n')}` }]
                });
                const raw = verifyRes.content[0]?.text?.trim() || '';
                const parsed = parseInt(raw.match(/\d+/)?.[0]);
                if (!isNaN(parsed) && parsed >= 0 && parsed < d.options.length && parsed !== d.correct) {
                    await item.update({ widget_data: { ...d, correct: parsed } });
                }
            } catch {}
        }
    } catch (err) {
        console.error('validateQuizBankEntries error:', err.message);
    }
}

export default router;