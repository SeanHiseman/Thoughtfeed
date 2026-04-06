import Anthropic from '@anthropic-ai/sdk/index.mjs';
import authenticateCheck from '../functions/checks/authenticateCheck.js';
import { standardLimiter } from '../functions/checks/limiters.js';
import { Concepts, FeedChannels, Feeds, FeedWidgets, LearningInsights, LessonConversations, UserConceptMastery, Users, UserSubjectXP, WidgetResults, XPEvents } from '../models/relationships.js';
import multer from 'multer';
import OpenAI from 'openai';
import { Op } from 'sequelize';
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
        // Determine target language from the subject feed
        const feed = widget.feed_id ? await Feeds.findByPk(widget.feed_id, { attributes: ['feed_name'] }) : null;
        const language = feed?.feed_name || null;
        let starterContent = data.starter_message;
        if (language) {
            try {
                const response = await claude.messages.create({
                    model: 'claude-haiku-4-5-20251001',
                    max_tokens: 120,
                    system: `You are playing a role in a language practice scenario. Generate a short, natural opening line in ${language} only — no English, no emojis. 1-2 sentences maximum.\n\nRole: ${data.system_prompt}\nScenario: ${data.scenario}`,
                    messages: [{ role: 'user', content: 'Begin.' }]
                });
                starterContent = response.content[0]?.text?.trim() || data.starter_message;
            } catch (err) {
                console.error('/widget/chat/start generation error:', err.message);
            }
        }
        // Save as first message so future loads skip this step
        await widget.update({ widget_data: { ...data, messages: [{ role: 'assistant', content: starterContent }] } });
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
        const systemPrompt = `${languageContext ? languageContext + '\n\n' : ''}${templateData.system_prompt}\n\nScenario: ${templateData.scenario}\n\nAfter ${templateData.min_turns || 4} exchanges, you may naturally wrap up the conversation. Keep responses to 1-3 sentences. Never use emojis.`;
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
        // Update widget as completed
        await widget.update({
            status: 'completed',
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

        // Update widget as completed
        await widget.update({
            status: 'completed',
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

export default router;