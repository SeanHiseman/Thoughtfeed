import authenticateCheck from '../functions/checks/authenticateCheck.js';
import { getSiteRole, isSiteMod } from '../functions/checks/permissionCheck.js';
import { ContentAnalyser } from '../functions/contentAnalyser.js';
import dotenv from 'dotenv';
import { fileURLToPath } from 'url';
import fs from 'fs';
import { GenerateFileName } from '../functions/media_handling/generateFileName.js';
import { Concepts, Feeds, FeedChannels, Followers, KnowledgeGraphs, KnowledgeNodes, LessonConcepts, LessonConversations, LessonScores, LessonSections, Posts, UserConceptMastery, UserLessonHistory, UserNodeProgress } from '../models/relationships.js';
import multer from 'multer';
import path from 'path';
import { extractPdfContent } from '../functions/lessons/pdfExtractor.js';
import { Op } from 'sequelize';
import OpenAI from 'openai';
import { Router } from 'express';
import { standardLimiter, higherLimiter } from '../functions/checks/limiters.js';
import { UploadToS3 } from '../functions/media_handling/s3Handling.js';
import { v4 } from 'uuid';
import { generateLessonAudio, generateLessonExtras, generateLessonFlashcards } from '../functions/lessons/audioFlashcards.js';
import { fetchOpenverseImage, resolveAllSections, resolveSourcesBackground } from '../functions/lessons/mediaFetchers.js';
import { CONCEPTS_RULE, estimateTokenBudget, LATEX_RULE, LESSON_LENGTH_MAP, NO_EMOJI_RULE, SECTION_LENGTH_MAP, SECTION_TYPES_DOC, STRUCTURE_RULES, WIKIPEDIA_LINKS_RULE, WRITING_STYLE_DOC } from '../functions/lessons/lessonPrompts.js';
import { awardXP, convXP } from '../functions/lessons/xp.js';
import { extractAndStoreConceptsBackground, updateConceptMastery, calcEffectiveMastery } from '../functions/lessons/concepts.js';
import { resolveTopicForLesson, linkLessonToGraphNode } from '../functions/lessons/topicResolution.js';
import { callGrok, callGrokStreaming, logTokenCost, trackUsage } from '../functions/lessons/api.js';
import { fixTakeawaysOrder } from '../functions/lessons/formatting.js';
import { getGenerateGraphLessons, getGenerateLessonWidgetBank } from '../functions/lessons/lazyImports.js';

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

// Award XP for a single question answer or widget completion
router.post('/award_question_xp', authenticateCheck, async (req, res) => {
    try {
        const { correct, postId, source = 'quiz_question', turns, score } = req.body;
        const xpEarned = source === 'conversation' ? convXP(turns, score) : (correct ? 5 : 1);
        await awardXP(req.session.user_id, xpEarned, postId || null, source);
        res.json({ success: true, xpEarned });
    } catch (error) {
        console.error(new Date().toISOString(), '/award_question_xp error:', error);
        res.status(500).json({ success: false });
    }
});

// In-memory lock: prevents a user from triggering concurrent /generate_lesson calls
const _generatingUsers = new Set();

router.post('/generate_lesson', authenticateCheck, fileUpload.single('attachment'), standardLimiter, async (req, res) => {
    let graphNodeId = null;
    let timeout;
    try {
        const startTime = Date.now();
        const log = (step) => console.log(`[generate_lesson] ${step} — ${Date.now() - startTime}ms`);
        const userId = req.session.user_id;
        const raw = req.body;
        const regenPostId = raw.postId || null;
        // === Regeneration path ===
        if (regenPostId) {
            const siteRole = await getSiteRole(userId);
            if (!isSiteMod(siteRole)) return res.status(403).json({ success: false, error: 'Not authorized' });
            const post = await Posts.findByPk(regenPostId);
            if (!post || !post.is_lesson) return res.status(404).json({ success: false, error: 'Lesson not found' });
            const title = post.title || '';
            const feedId = post.feed_id;
            const channelId = post.channel_id;
            const sessionData = { has_membership: req.session.has_membership, user_id: req.session.user_id };
            await Promise.all([
                LessonConcepts.destroy({ where: { post_id: regenPostId } }),
                LessonConversations.destroy({ where: { post_id: regenPostId } }),
                LessonScores.destroy({ where: { post_id: regenPostId } }),
                LessonSections.destroy({ where: { post_id: regenPostId } }),
            ]);
            await Posts.update({ lesson_content: { _streaming: true, title } }, { where: { post_id: regenPostId } });
            res.json({ success: true });
            (async () => {
                try {
                    const sectionCount = LESSON_LENGTH_MAP['Medium'];
                    const paragraphLength = SECTION_LENGTH_MAP['Medium'];
                    const systemPrompt = `Generate educational JSON lessons. The JSON response MUST include a top-level "concepts" array — this is mandatory, not optional. Advanced difficulty. Body: ${paragraphLength}, plain text, no markdown except Wikipedia links.
${CONCEPTS_RULE}
Stay strictly within the practical domain of the topic — teach only what is directly relevant and useful to the learner for that subject.
${LATEX_RULE}
${WIKIPEDIA_LINKS_RULE}
${NO_EMOJI_RULE}
${WRITING_STYLE_DOC['Formal']}
${STRUCTURE_RULES}
${SECTION_TYPES_DOC}
For video search_query fields: use 2-4 specific words that uniquely identify the subject. Include disambiguating context.
further_learning: include 3-5 topics the learner could explore next to deepen or broaden their understanding. Each needs a short title and a 1-2 sentence description.`;
                    //const userPrompt = `"${title}"
                    //{"title":"...","sections":[<${sectionCount} sections: mix of content, video where appropriate, quiz — LAST section MUST be takeaways>],"sources":[],"further_learning":[{"title":"...","description":"..."}],"concepts":["specific concept 1","specific concept 2","..."]}`;
                    const userPrompt = `"${prompt}"
                        {"title":"...","sections":[<${sectionCount} sections: mix of content, video where appropriate, quiz — LAST section MUST be takeaways>],//"sources":[],"further_learning":[{"title":"...","description":"..."}],"concepts":["specific concept 1","specific concept 2","..."]}`;
                    const tokenBudget = estimateTokenBudget(sectionCount, 'Long');
                    //log(`Regenerating "${title}" (${tokenBudget} tokens)`);
                    const { parsed: lesson, completion } = await callGrok({
                        client: grok,
                        systemPrompt,
                        userPrompt,
                        imageAttachment: null,
                        maxTokensOverride: tokenBudget
                    });
                    if (lesson.sections) lesson.sections = fixTakeawaysOrder(await resolveAllSections(lesson.sections, lesson.title || title));
                    await Posts.update({ title: lesson.title || title, lesson_content: lesson }, { where: { post_id: regenPostId } });
                    await trackUsage(completion, sessionData).catch(() => {});
                    const [feedRecord, channelRecord] = await Promise.all([
                        Feeds.findByPk(feedId, { attributes: ['feed_name', 'feed_photo', 'category'] }),
                        FeedChannels.findByPk(channelId, { attributes: ['channel_name'] }),
                    ]);
                    //resolveSourcesBackground(regenPostId, lesson.title || title, false);
                    extractAndStoreConceptsBackground(regenPostId, lesson, channelId, grok);
                    generateLessonExtras(regenPostId, lesson, lesson.title || title, feedId, channelId).catch(() => {});
                    getGenerateLessonWidgetBank().then(fn => fn(
                        regenPostId, lesson, feedId, channelId,
                        feedRecord?.feed_name || '', channelRecord?.channel_name || '',
                        feedRecord?.category || null
                    )).catch(() => {});
                    //log(`Regeneration DONE`);
                } catch (err) {
                    console.error(`[regenerate:${regenPostId}] error:`, err);
                    await Posts.update({ lesson_content: { _error: 'Regeneration failed', title } }, { where: { post_id: regenPostId } }).catch(() => {});
                }
            })();
            return;
        }
        // === New lesson path ===
        let _routeClassifyUsage = null;
        if (_generatingUsers.has(userId)) {
            return res.status(429).json({ success: false, error: 'A lesson is already being created. Please wait.' });
        }
        _generatingUsers.add(userId);
        const releaseLock = () => _generatingUsers.delete(userId);
        res.on('finish', releaseLock);
        res.on('close', releaseLock);
        timeout = setTimeout(() => {
            if (!res.headersSent) res.status(408).json({ success: false, error: 'Request timeout' });
        }, 300000);
        const prompt = raw.prompt;
        const isPrivateSubject = raw.is_private_subject === true || raw.is_private_subject === 'true'; //Create lesson in public or private feed
        const feed_id = raw.feed_id;
        const channel_id = raw.channel_id;
        graphNodeId = raw.graphNodeId || null;
        const graphId = raw.graphId || null;
        const hasMembership = req.session.has_membership || false;
        // Extract content from attached file (PDF or image)
        let attachmentContext = '';
        let attachmentType = '';
        let attachmentBase64 = '';
        let attachmentMime = '';
        let _pdfVisionUsage = null;
        if (req.file) {
            const mime = req.file.mimetype || '';
            if (mime === 'application/pdf') {
                const { content, visionUsage, pageCount } = await extractPdfContent(req.file.buffer, grok, log);
                attachmentContext = content;
                attachmentType = 'pdf';
                _pdfVisionUsage = visionUsage;
                log(`PDF extracted: ${attachmentContext.length} chars, ${pageCount} pages, vision=${!!visionUsage} — "${req.file.originalname}"`);
            } else if (mime.startsWith('image/')) {
                attachmentBase64 = req.file.buffer.toString('base64');
                attachmentMime = mime === 'image/jpg' ? 'image/jpeg' : mime;
                attachmentType = 'image';
                log(`Image attached: ${req.file.originalname} (${(req.file.buffer.length / 1024).toFixed(0)}KB)`);
            }
        }
        log(`START "${prompt?.slice(0, 60)}"${attachmentType ? ` +${attachmentType}` : ''} — body keys: ${Object.keys(raw).join(', ')}`);
        if (!prompt || !prompt.trim()) {
            clearTimeout(timeout);
            return res.status(400).json({ success: false, error: 'Prompt is required' });
        }
        const viewerId = req.session.viewer_id;
        if (!viewerId) {
            clearTimeout(timeout);
            return res.status(401).json({ success: false, error: 'Not authenticated' });
        }
        // If coming from a knowledge graph node, resolve directly from the node
        let effectiveFeedId, effectiveChannelId, matchedNodeId, isSubject, resolvedGraphId = null;
        let isPrivateLesson = false;
        let _graphNodePrereqs = [];
        let _graphNodeSubsequents = [];
        let _graphNodePrereqConcepts = [];
        if (graphNodeId && graphId) {
            log(`Graph node path: node=${graphNodeId}`);
            const [node, allGraphNodes] = await Promise.all([
                KnowledgeNodes.findOne({ where: { node_id: graphNodeId, graph_id: graphId } }),
                KnowledgeNodes.findAll({ where: { graph_id: graphId }, attributes: ['node_id', 'title', 'prerequisites'], raw: true })
            ]);
            log(`KnowledgeNodes.findOne done`);
            if (!node) { clearTimeout(timeout); return res.status(404).json({ success: false, error: 'Node not found' }); }
            if (node.post_id) { clearTimeout(timeout); return res.json({ success: true, post_id: node.post_id, existing: true }); }
            if (node.is_generating) { clearTimeout(timeout); return res.status(409).json({ success: false, error: 'Lesson is currently being created' }); }
            const nodeById = {};
            for (const n of allGraphNodes) nodeById[n.node_id] = n;
            const prereqIds = node.prerequisites || [];
            _graphNodePrereqs = prereqIds.map(id => nodeById[id]?.title).filter(Boolean);
            _graphNodeSubsequents = allGraphNodes
                .filter(n => Array.isArray(n.prerequisites) && n.prerequisites.includes(graphNodeId))
                .map(n => n.title);
            // Look up pre-generated concepts for prerequisite nodes
            if (prereqIds.length) {
                const prereqConceptRows = await Concepts.findAll({
                    where: { node_id: { [Op.in]: prereqIds } },
                    attributes: ['name'],
                    raw: true
                });
                _graphNodePrereqConcepts = [...new Set(prereqConceptRows.map(r => r.name))];
            }
            await KnowledgeNodes.update({ is_generating: true }, { where: { node_id: graphNodeId } });
            log(`KnowledgeNodes.update(is_generating) done`);
            const graph = await KnowledgeGraphs.findByPk(graphId);
            log(`KnowledgeGraphs.findByPk done`);
            effectiveFeedId = graph.feed_id;
            effectiveChannelId = node.topic_id;
            matchedNodeId = graphNodeId;
            isSubject = true;
            log(`Graph node resolved: feed=${effectiveFeedId} channel=${effectiveChannelId} node=${matchedNodeId}`);
        } else if (feed_id && channel_id) {
            // Direct path: caller explicitly provides feed/channel (subject managers creating lessons)
            log(`Direct path entered — feed_id=${feed_id} channel_id=${channel_id}`);
            const targetFeed = await Feeds.findByPk(feed_id, { attributes: ['feed_id', 'feed_owner', 'is_group'] });
            if (!targetFeed || !targetFeed.is_group) {
                log(`Invalid subject — feed_id=${feed_id} targetFeed=${JSON.stringify(targetFeed)}`);
                clearTimeout(timeout);
                return res.status(400).json({ success: false, error: 'Invalid subject' });
            }
            const siteRole = await getSiteRole(userId);
            if (userId !== targetFeed.feed_owner && !isSiteMod(siteRole)) {
                clearTimeout(timeout);
                return res.status(403).json({ success: false, error: 'Not authorized to create lessons in this subject' });
            }
            effectiveFeedId = feed_id;
            effectiveChannelId = channel_id;
            isSubject = true;
            log(`Direct path: feed=${effectiveFeedId} channel=${effectiveChannelId}`);
        } else {
            log(`Calling resolveTopicForLesson...`);
            // Resolve the right subject/topic for this lesson
            const attachmentHint = attachmentType === 'pdf' ? attachmentContext.slice(0, 1500) : null;
            const imageAttachmentForResolve = attachmentType === 'image' ? { base64: attachmentBase64, mime: attachmentMime } : null;
            const resolved = await resolveTopicForLesson(prompt, userId, viewerId, grok, hasMembership, !!req.file, isPrivateSubject, attachmentHint, imageAttachmentForResolve);
            if (resolved?._totalCostTicks) {
                _routeClassifyUsage = { cost_in_usd_ticks: resolved._totalCostTicks };
            }
            log(`Topic resolved: feed=${resolved?.feed_id} channel=${resolved?.channel_id}${resolved?.created ? ` (new ${resolved.created})` : ''}${resolved?.existing_post_id ? ` EXISTING` : ''}`);
            if (resolved?.existing_post_id) {
                clearTimeout(timeout);
                //log(`EXISTING LESSON — redirecting to ${resolved.existing_post_id}`);
                const [feedRec, chanRec, postRec] = await Promise.all([
                    Feeds.findByPk(resolved.feed_id, { attributes: ['feed_name', 'feed_photo', 'is_group'] }),
                    FeedChannels.findByPk(resolved.channel_id, { attributes: ['channel_name'] }),
                    Posts.findByPk(resolved.existing_post_id, { attributes: ['title', 'poster_id'] })
                ]);
                return res.json({
                    success: true, post_id: resolved.existing_post_id,
                    feed_id: resolved.feed_id, feed_name: feedRec?.feed_name,
                    feed_photo: feedRec?.feed_photo || null,
                    channel_id: resolved.channel_id,
                    channel_name: chanRec?.channel_name,
                    is_subject: feedRec?.is_group || false,
                    title: postRec?.title || '',
                    poster_id: postRec?.poster_id || null,
                    existing: true
                });
            }
            effectiveFeedId = resolved?.feed_id;
            effectiveChannelId = resolved?.channel_id;
            matchedNodeId = resolved?.node_id || null;
            isSubject = resolved?.is_subject || false;
            resolvedGraphId = resolved?.graph_id || null;
            log(`Target: feed=${effectiveFeedId} channel=${effectiveChannelId}${resolved?.created ? ` (new ${resolved.created})` : ''}${matchedNodeId ? ` node=${matchedNodeId}` : ''}`);
        }
        if (!effectiveFeedId || !effectiveChannelId) {
            clearTimeout(timeout);
            if (graphNodeId) await KnowledgeNodes.update({ is_generating: false }, { where: { node_id: graphNodeId } });
            return res.status(400).json({ success: false, error: 'Could not determine where to place this lesson' });
        }
        // For auto-resolved graph node matches, fetch graph context (not yet populated by graphNodeId path)
        if (!graphNodeId && matchedNodeId && resolvedGraphId) {
            const allGraphNodes = await KnowledgeNodes.findAll({
                where: { graph_id: resolvedGraphId },
                attributes: ['node_id', 'title', 'prerequisites'],
                raw: true
            });
            const nodeById = {};
            for (const n of allGraphNodes) nodeById[n.node_id] = n;
            const matchedNode = nodeById[matchedNodeId];
            if (matchedNode) {
                const prereqIds = matchedNode.prerequisites || [];
                _graphNodePrereqs = prereqIds.map(id => nodeById[id]?.title).filter(Boolean);
                _graphNodeSubsequents = allGraphNodes
                    .filter(n => Array.isArray(n.prerequisites) && n.prerequisites.includes(matchedNodeId))
                    .map(n => n.title);
                if (prereqIds.length) {
                    const prereqConceptRows = await Concepts.findAll({
                        where: { node_id: { [Op.in]: prereqIds } },
                        attributes: ['name'],
                        raw: true
                    });
                    _graphNodePrereqConcepts = [...new Set(prereqConceptRows.map(r => r.name))];
                }
            }
        }
        // Build prompts (can be done before responding)
        const sectionCount = LESSON_LENGTH_MAP['Medium'];
        const paragraphLength = SECTION_LENGTH_MAP['Medium'];
        const imagePayload = attachmentType === 'image' ? { base64: attachmentBase64, mime: attachmentMime } : null;
        let attachmentInstruction = '';
        if (attachmentType === 'pdf' && attachmentContext) {
            attachmentInstruction = `\n\nCRITICAL — ATTACHED REFERENCE MATERIAL:\nThe user has provided a document as reference material. You MUST use this material as the PRIMARY source for the lesson content. Extract key concepts, facts, data, and structure from it. The lesson should directly teach the material contained in this attachment — do not ignore it or generate generic content.\n\n---BEGIN ATTACHED MATERIAL---\n${attachmentContext}\n---END ATTACHED MATERIAL---`;
        } else if (attachmentType === 'image') {
            attachmentInstruction = `\n\nCRITICAL — ATTACHED IMAGE:\nThe user has attached an image as reference material. You MUST carefully analyze the image and use its content (text, diagrams, data, visuals) as the PRIMARY source for the lesson. The lesson should directly teach the material shown in the image — do not ignore it or generate generic content.`;
        }
        const systemPrompt = `Generate educational JSON lessons. The JSON response MUST include a top-level "concepts" array — this is mandatory, not optional. Advanced difficulty. Body: ${paragraphLength}, plain text, no markdown except Wikipedia links.
${CONCEPTS_RULE}
Stay strictly within the practical domain of the topic — teach only what is directly relevant and useful to the learner for that subject. Do not introduce technical depth (physics, engineering, theory) unless the topic explicitly requires it. Match the content to the real-world context of the subject.
${LATEX_RULE}
${WIKIPEDIA_LINKS_RULE}
${NO_EMOJI_RULE}
${WRITING_STYLE_DOC['Formal']}
${STRUCTURE_RULES}
${SECTION_TYPES_DOC}
For video search_query fields: use 2-4 specific words that uniquely identify the subject. Include disambiguating context (e.g. "minesweeper video game" not just "minesweeper"). Avoid generic descriptive phrases.
further_learning: include 3-5 topics the learner could explore next to deepen or broaden their understanding. Each needs a short title and a 1-2 sentence description of what it covers and why it follows naturally from this lesson.
SECTION ORDER: Generate all "content" type sections first, then quiz/written/video sections, then 2 takeaways last.${attachmentInstruction}`;
        const tokenBudget = estimateTokenBudget(sectionCount, 'Medium');
        // === Create placeholder post and respond immediately ===
        const postId = v4();
        const initialTitle = prompt?.slice(0, 120) || 'Loading...';
        const sessionSnapshot = { user_id: req.session.user_id, has_membership: req.session.has_membership };
        const [feedRecord, channelRecord] = await Promise.all([
            Feeds.findByPk(effectiveFeedId, { attributes: ['feed_name', 'feed_photo', 'is_group', 'category'] }),
            FeedChannels.findByPk(effectiveChannelId, { attributes: ['channel_name'] })
        ]);
        // Inject subject/topic context so the lesson is grounded in the right domain
        const _subjectName = feedRecord?.feed_name || '';
        const _topicName = channelRecord?.channel_name && channelRecord.channel_name !== 'Main' ? channelRecord.channel_name : '';
        const _contextParts = [_subjectName, _topicName].filter(Boolean);
        const _contextNote = _contextParts.length ? ` (subject: ${_contextParts.join(', topic: ')})` : '';
        const _prereqNote = (_graphNodePrereqs.length || _graphNodePrereqConcepts.length)
            ? `\nPrior lessons the learner has already completed (build on these, do not re-teach from scratch): ${_graphNodePrereqs.join(', ')}.${_graphNodePrereqConcepts.length ? `\nConcepts the learner already understands: ${_graphNodePrereqConcepts.join(', ')}.` : ''}`
            : '';
        const _subsequentNote = _graphNodeSubsequents.length
            ? `\nUpcoming lessons that follow this one (set up for these but do not cover them): ${_graphNodeSubsequents.join(', ')}.`
            : '';
        const userPromptWithContext = `"${prompt}"${_contextNote}${_prereqNote}${_subsequentNote}
            {"title":"...","sections":[<${sectionCount} sections: mix of content, video where appropriate, quiz — LAST section MUST be takeaways>],//"sources":[],"further_learning":[{"title":"...","description":"..."}],"concepts":["specific concept 1","specific concept 2","..."]}`;
        log(`Feed/channel fetched, creating placeholder post`);
        await Promise.all([
            Posts.create({
                post_id: postId,
                feed_id: effectiveFeedId,
                channel_id: effectiveChannelId,
                poster_id: null,
                title: initialTitle,
                content: '',
                text_body: '',
                is_lesson: true,
                is_private: isPrivateSubject,
                lesson_content: { _streaming: true, title: initialTitle },
                rank_hotness: 0.1,
                boost_amount: 1.0
            }),
            Feeds.increment('post_count', { by: 1, where: { feed_id: effectiveFeedId } }),
            FeedChannels.increment('post_count', { by: 1, where: { channel_id: effectiveChannelId } }),
            !isPrivateSubject && viewerId !== effectiveFeedId ? Feeds.increment('post_count', { by: 1, where: { feed_id: viewerId } }) : null,
        ]);
        if (graphNodeId) {
            await KnowledgeNodes.update({ post_id: postId, is_generating: true }, { where: { node_id: graphNodeId } });
            await UserNodeProgress.upsert({ progress_id: v4(), user_id: userId, node_id: graphNodeId, graph_id: graphId, status: 'in_progress' });
        }
        clearTimeout(timeout);
        log(`Placeholder created (${postId}), responding to frontend`);
        res.status(201).json({
            success: true,
            post_id: postId,
            feed_id: effectiveFeedId,
            feed_name: feedRecord?.feed_name,
            feed_photo: feedRecord?.feed_photo || null,
            channel_id: effectiveChannelId,
            channel_name: channelRecord?.channel_name,
            is_subject: feedRecord?.is_group || false,
            is_private: isPrivateSubject,
            title: initialTitle,
            poster_id: null
        });
        // === Background: generate lesson with Grok streaming, then update post ===
        (async () => {
            try {
                // === Stream lesson — content sections appear first, then loading placeholders for the rest ===
                let streamingTitle = initialTitle;
                const streamingSections = [];
                const streamingUpdate = () => Posts.update(
                    { title: streamingTitle, lesson_content: { _streaming: true, title: streamingTitle, sections: [...streamingSections] } },
                    { where: { post_id: postId } }
                ).catch(() => {});
                log(`[bg ${postId}] Streaming (${tokenBudget} tokens)`);
                const { parsed: lesson, completion } = await callGrokStreaming({
                    client: grok,
                    systemPrompt,
                    userPrompt: userPromptWithContext,
                    imageAttachment: imagePayload,
                    maxTokensOverride: tokenBudget,
                    onTitle: (title) => {
                        streamingTitle = title;
                        streamingUpdate();
                    },
                    onSection: (section) => {
                        // Replace loading placeholder for this type if present
                        const loadingIdx = streamingSections.findIndex(s => s._loading && s.type === section.type);
                        if (loadingIdx >= 0) streamingSections.splice(loadingIdx, 1);
                        streamingSections.push(section);
                        streamingUpdate();
                    },
                    onPartialSection: (partial) => {
                        // Only add loading placeholder for non-content types not already present
                        if (partial.type === 'content') return;
                        if (streamingSections.some(s => s._loading && s.type === partial.type)) return;
                        streamingSections.push({ type: partial.type, title: partial.title, _loading: true });
                        streamingUpdate();
                    }
                });
                const attachmentLabel = attachmentType ? ` +${attachmentType}` : '';
                log(`[bg ${postId}] Streaming done: "${lesson.title}" (${lesson.sections?.length} sections, in=${completion.usage?.prompt_tokens} out=${completion.usage?.completion_tokens}${attachmentLabel})`);
                const lessonCost = logTokenCost(`lesson generation${attachmentLabel}`, completion.usage);
                const lessonRawTicks = completion.usage?.cost_in_usd_ticks || 0;
                if (lesson.sections) lesson.sections = fixTakeawaysOrder(await resolveAllSections(lesson.sections, lesson.title || ''));
                // Build HTML summary
                const htmlParts = [`<h1>${lesson.title || 'Lesson'}</h1>`];
                for (const section of (lesson.sections || [])) {
                    if (section.type === 'content') {
                        htmlParts.push(`<h2>${section.title}</h2>`);
                        for (const p of section.body.split('\n\n')) htmlParts.push(`<p>${p}</p>`);
                    } else if (section.type === 'video') {
                        htmlParts.push(`<p><strong>[Video: ${section.title || 'Untitled'}]</strong></p>`);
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
                await Promise.all([
                    Posts.update(
                        { title: lesson.title || initialTitle, content: contentUrl, text_body: textBody, lesson_content: lesson },
                        { where: { post_id: postId } }
                    ),
                    trackUsage(completion, sessionSnapshot).catch(() => {})
                ]);
                const resolveRawTicks = _routeClassifyUsage?.cost_in_usd_ticks || 0;
                const pdfVisionRawTicks = _pdfVisionUsage?.cost_in_usd_ticks || 0;
                const totalRawTicks = lessonRawTicks + resolveRawTicks + pdfVisionRawTicks;
                const totalCost = totalRawTicks / 10000000000;
                const costBreakdown = [
                    `lesson=${lessonRawTicks}`,
                    resolveRawTicks ? `resolve=${resolveRawTicks}` : null,
                    pdfVisionRawTicks ? `pdf_vision=${pdfVisionRawTicks}` : null,
                ].filter(Boolean).join(' + ');
                log(`[bg ${postId}] lesson saved${attachmentLabel} — TOTAL: ${costBreakdown} = ${totalRawTicks} raw_ticks — $${totalCost.toFixed(5)}`);
                if (graphNodeId) {
                    await KnowledgeNodes.update({ is_generating: false }, { where: { node_id: graphNodeId } });
                }
                generateLessonExtras(postId, lesson, lesson.title || '', effectiveFeedId, effectiveChannelId).catch(() => {});
                //resolveSourcesBackground(postId, lesson.title || '', false);
                extractAndStoreConceptsBackground(postId, lesson, effectiveChannelId, grok);
                linkLessonToGraphNode(postId, effectiveChannelId, grok, matchedNodeId, lesson.title || '');
                getGenerateLessonWidgetBank().then(fn => fn(
                    postId, lesson, effectiveFeedId, effectiveChannelId,
                    feedRecord?.feed_name || '', channelRecord?.channel_name || '',
                    feedRecord?.category || null
                )).catch(() => {});
                if (graphNodeId && graphId) {
                    getGenerateGraphLessons().then(fn => fn(graphId, effectiveFeedId, grok, [graphNodeId], attachmentContext || '')).catch(() => {});
                } else if (resolvedGraphId) {
                    getGenerateGraphLessons().then(fn => fn(resolvedGraphId, effectiveFeedId, grok, matchedNodeId ? [matchedNodeId] : [], attachmentContext || '')).catch(() => {});
                }
            } catch (err) {
                console.error(`[bg ${postId}] generation failed:`, err.message);
                await Posts.update(
                    { lesson_content: { _error: 'Lesson creation failed. Please try again.', title: initialTitle } },
                    { where: { post_id: postId } }
                ).catch(() => {});
                if (graphNodeId) await KnowledgeNodes.update({ is_generating: false }, { where: { node_id: graphNodeId } }).catch(() => {});
            }
        })();
    } catch (error) {
        clearTimeout(timeout);
        if (graphNodeId) await KnowledgeNodes.update({ is_generating: false }, { where: { node_id: graphNodeId } }).catch(() => {});
        console.error(new Date().toISOString(), '/generate_lesson error:', error);
        if (!res.headersSent) res.status(500).json({ success: false, error: error.message });
    }
});

router.get('/lesson_content/:postId', authenticateCheck, async (req, res) => {
    try {
        const post = await Posts.findByPk(req.params.postId, { attributes: ['lesson_content', 'feed_id'] });
        if (!post) return res.status(404).json({ success: false, error: 'Post not found' });
        // Private feed check — user must be following
        const feed = await Feeds.findByPk(post.feed_id, { attributes: ['type'] });
        if (feed?.type === 'private') {
            const viewerId = req.session.viewer_id;
            const isFollowing = viewerId ? await Followers.findOne({
                where: { follower_id: viewerId, feed_id: post.feed_id },
                attributes: ['follow_id']
            }) : null;
            if (!isFollowing) {
                return res.status(403).json({ success: false, error: 'You must follow this feed to view its lessons' });
            }
        }
        res.json({ success: true, lesson_content: post.lesson_content });
    } catch (err) {
        console.error('/lesson_content error:', err);
        res.status(500).json({ success: false, error: err.message });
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
        const userId = req.session.user_id;
        const xpEarned = Math.max(1, Math.min(10, Math.round(assessment.score || 1)));
        if (userId) awardXP(userId, xpEarned, req.body.postId || null, 'written_answer').catch(() => {});
        res.json({ success: true, assessment, xpEarned });
    } catch (error) {
        console.error(new Date().toISOString(), '/assess_answer error:', error);
        res.status(500).json({ success: false, error: error.message });
    }
});

// ============================================================
// Lesson score submission (flat lessons) + mastery update
// ============================================================

router.post('/submit_lesson_score', authenticateCheck, async (req, res) => {
    try {
        const { postId, score, total, questionResults } = req.body;
        const userId = req.session.user_id;
        if (!userId) return res.status(401).json({ success: false, error: 'Not authenticated' });
        if (!postId || score === undefined || !total) {
            return res.status(400).json({ success: false, error: 'postId, score, and total are required' });
        }
        // Upsert lesson score
        const existing = await LessonScores.findOne({ where: { post_id: postId, user_id: userId } });
        if (existing) {
            await existing.update({ score, total, completed_at: new Date() });
        } else {
            await LessonScores.create({
                score_id: v4(),
                post_id: postId,
                user_id: userId,
                score,
                total,
                completed_at: new Date()
            });
        }
        // Update concept mastery in background (non-blocking)
        updateConceptMastery(userId, postId, score, total, questionResults).catch(err =>
            console.error(`[submit_lesson_score] mastery update failed:`, err.message)
        );
        // Complete knowledge graph node(s) and unlock dependents
        // Find all nodes with this post_id — covers both individual subject graphs and combined deep feed graphs
        const linkedNodes = await KnowledgeNodes.findAll({ where: { post_id: postId } });
        for (const linkedNode of linkedNodes) {
            await UserNodeProgress.update(
                { status: 'completed', completed_at: new Date(), score: score || null },
                { where: { user_id: userId, node_id: linkedNode.node_id } }
            );
            const allNodes = await KnowledgeNodes.findAll({ where: { graph_id: linkedNode.graph_id } });
            const allProgress = await UserNodeProgress.findAll({ where: { user_id: userId, graph_id: linkedNode.graph_id } });
            const progressByNode = {};
            for (const p of allProgress) progressByNode[p.node_id] = p.status;
            // Mark this node as completed in the progress map before checking dependents
            progressByNode[linkedNode.node_id] = 'completed';
            const nodesByIdLocal = {};
            for (const n of allNodes) nodesByIdLocal[n.node_id] = n;
            for (const dep of allNodes) {
                if (!Array.isArray(dep.prerequisites) || !dep.prerequisites.includes(linkedNode.node_id)) continue;
                // A prerequisite is satisfied if it's completed, OR it has no post (can never be completed via lesson)
                const allPrereqsMet = dep.prerequisites.every(pid => {
                    if (progressByNode[pid] === 'completed') return true;
                    const prereqNode = nodesByIdLocal[pid];
                    return !prereqNode?.post_id;
                });
                if (allPrereqsMet) {
                    await UserNodeProgress.update({ status: 'available' }, { where: { user_id: userId, node_id: dep.node_id, status: 'locked' } });
                }
            }
        }
        // Record completion in lesson history (one record per post)
        const primaryNode = linkedNodes[0];
        await UserLessonHistory.create({
            history_id: v4(),
            user_id: userId,
            post_id: postId,
            node_id: primaryNode?.node_id || null,
            graph_id: primaryNode?.graph_id || null,
            action: 'completed'
        });
        res.json({ success: true });
    } catch (error) {
        console.error(new Date().toISOString(), '/submit_lesson_score error:', error);
        res.status(500).json({ success: false, error: error.message });
    }
});

// ============================================================
// Concept mastery endpoint (for frontend caching)
// ============================================================

router.get('/my_concept_mastery', authenticateCheck, async (req, res) => {
    try {
        const userId = req.session.user_id;
        if (!userId) return res.status(401).json({ success: false, error: 'Not authenticated' });
        const rows = await UserConceptMastery.findAll({
            where: { user_id: userId },
            include: [{ model: Concepts, as: 'concept', attributes: ['name', 'slug', 'channel_id'] }],
            raw: false
        });
        const mastery = rows.map(r => ({
            concept_id: r.concept_id,
            name: r.concept?.name || '',
            slug: r.concept?.slug || '',
            channel_id: r.concept?.channel_id || null,
            mastery: r.mastery,
            effective_mastery: calcEffectiveMastery(r.mastery, r.last_tested_at),
            attempts: r.attempts,
            last_tested_at: r.last_tested_at
        }));
        res.json({ success: true, mastery });
    } catch (error) {
        console.error(new Date().toISOString(), '/my_concept_mastery error:', error);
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
        if (post.poster_id !== viewerId && post.feed_id !== viewerId) return res.status(403).json({ success: false, error: 'Not authorized' });
        await post.update({ is_private: !post.is_private });
        res.json({ success: true, is_private: post.is_private });
    } catch (error) {
        console.error(new Date().toISOString(), '/publish_lesson error:', error);
        res.status(500).json({ success: false, error: error.message });
    }
});

router.put('/update_lesson_content', authenticateCheck, async (req, res) => {
    try {
        const { post_id, lesson_content } = req.body;
        if (!post_id || !lesson_content) return res.status(400).json({ success: false, error: 'post_id and lesson_content are required' });
        const userId = req.session.user_id;
        if (!userId) return res.status(401).json({ success: false, error: 'Not authenticated' });
        const siteRole = await getSiteRole(userId);
        if (!isSiteMod(siteRole)) return res.status(403).json({ success: false, error: 'Not authorized' });
        const post = await Posts.findByPk(post_id);
        if (!post || !post.is_lesson) return res.status(404).json({ success: false, error: 'Lesson not found' });
        await post.update({ lesson_content });
        res.json({ success: true });
    } catch (error) {
        console.error(new Date().toISOString(), '/update_lesson_content error:', error);
        res.status(500).json({ success: false, error: error.message });
    }
});

router.post('/lesson_audio/:postId', authenticateCheck, standardLimiter, async (req, res) => {
    try {
        const { postId } = req.params;
        const viewerId = req.session.viewer_id;
        if (!viewerId) return res.status(401).json({ success: false, error: 'Not authenticated' });
        if (!req.session.has_membership) return res.status(403).json({ success: false, error: 'Membership required' });
        const post = await Posts.findByPk(postId, { attributes: ['post_id', 'lesson_content', 'title'] });
        if (!post) return res.status(404).json({ success: false, error: 'Post not found' });
        const lc = post.lesson_content;
        const isCourse = !!lc?.parts;
        // Check if audio already exists
        if (!isCourse && lc?.audio_url) return res.json({ success: true, audio_url: lc.audio_url });
        if (isCourse) {
            const allPartsHaveAudio = Object.values(lc.parts).every(p => p?.audio_url);
            if (allPartsHaveAudio) return res.json({ success: true, parts_audio: true });
        }
        // Mark as auto-generated so frontend knows to poll, then trigger in background
        const updatedLc = { ...lc, audio_auto_generated: true };
        await Posts.update({ lesson_content: updatedLc }, { where: { post_id: postId } });
        generateLessonAudio(postId, updatedLc, post.title || '').catch(err =>
            console.error(`[lesson_audio] Manual retry failed for ${postId}:`, err.message)
        );
        res.json({ success: true, generating: true });
    } catch (error) {
        console.error('/lesson_audio error:', error);
        res.status(500).json({ success: false, error: error.message });
    }
});

router.post('/lesson_flashcards/:postId', authenticateCheck, standardLimiter, async (req, res) => {
    try {
        const { postId } = req.params;
        if (!req.session.viewer_id) return res.status(401).json({ success: false, error: 'Not authenticated' });
        if (!req.session.has_membership) return res.status(403).json({ success: false, error: 'Membership required' });
        const post = await Posts.findByPk(postId, { attributes: ['post_id', 'lesson_content', 'title'] });
        if (!post) return res.status(404).json({ success: false, error: 'Post not found' });
        const lc = post.lesson_content;
        if (lc?.flashcards?.length) return res.json({ success: true, flashcards: lc.flashcards });
        generateLessonFlashcards(postId, lc, post.title || '').catch(err =>
            console.error(`[lesson_flashcards] Retry failed for ${postId}:`, err.message)
        );
        res.json({ success: true, generating: true });
    } catch (error) {
        console.error('/lesson_flashcards error:', error);
        res.status(500).json({ success: false, error: error.message });
    }
});

export { SECTION_TYPES_DOC, STRUCTURE_RULES, CONCEPTS_RULE, callGrok, logTokenCost, fetchOpenverseImage, resolveAllSections, extractAndStoreConceptsBackground, generateLessonAudio, generateLessonFlashcards };
export default router;