import { safeJsonRepair } from '../functions/lessons/lessonUtils.js';
import { Op } from 'sequelize';
import authenticateCheck from '../functions/checks/authenticateCheck.js';
import { getSiteRole, isSiteMod } from '../functions/checks/permissionCheck.js';
import { ContentAnalyser } from '../functions/contentAnalyser.js';
import dotenv from 'dotenv';
import { fileURLToPath } from 'url';
import fs from 'fs';
import { GenerateFileName } from '../functions/media_handling/generateFileName.js';
import { Concepts, CourseProgress, Feeds, FeedChannels, Followers, KnowledgeGraphs, KnowledgeNodes, LessonConcepts, LessonConversations, LessonScores, LessonSections, Posts, UserConceptMastery, UserLessonHistory, UserNodeProgress, UserSubjectXP, Users, XPEvents } from '../models/relationships.js';
import sequelize from '../databaseSetup.js';

// Lazy import to avoid circular dependency with knowledgeGraph.js
let _createGraphForFeed;
const getCreateGraphForFeed = async () => {
    if (!_createGraphForFeed) {
        const mod = await import('./knowledgeGraph.js');
        _createGraphForFeed = mod.createGraphForFeed;
    }
    return _createGraphForFeed;
};

// Lazy import of lessonChat helpers
let _generateLessonWidgetBank;
const getGenerateLessonWidgetBank = async () => {
    if (!_generateLessonWidgetBank) {
        const mod = await import('./lessonChat.js');
        _generateLessonWidgetBank = mod.generateLessonWidgetBank;
    }
    return _generateLessonWidgetBank;
};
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
import { addSectionsText, extractLessonText, extractPartText, generateLessonAudio, generateLessonFlashcards } from '../functions/lessons/audioFlashcards.js';
import { /* generateDiagramSectionsBackground, generateInteractiveSectionsBackground */ } from '../functions/lessons/diagramGeneration.js';
import { fetchOpenverseImage, resolveAllSections, resolveSourcesBackground, titleRelevance, WIKI_HEADERS } from '../functions/lessons/mediaFetchers.js';
import { CONCEPTS_RULE, COURSE_LENGTH_MAP, estimateTokenBudget, LATEX_RULE, LESSON_LENGTH_MAP, NO_EMOJI_RULE, SECTION_LENGTH_MAP, SECTION_TYPES_DOC, sectionSchemaExamples, SOURCES_RULE, STRUCTURE_RULES, TOKENS_PER_SECTION, VISUAL_MIX_DOC, WIKIPEDIA_LINKS_RULE, WRITING_STYLE_DOC } from '../functions/lessons/lessonPrompts.js';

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
const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });

// ============================================================
// XP helpers

// level = floor(sqrt(total_xp / 25)) + 1
// Level 1: 0xp, Level 2: 25xp, Level 3: 100xp, Level 5: 400xp, Level 10: 2025xp
const calcLevel = (totalXp) => Math.floor(Math.sqrt((totalXp || 0) / 25)) + 1;

const awardXP = async (userId, xpAmount, postId, source) => {
    try {
        const post = postId ? await Posts.findOne({ where: { post_id: postId }, attributes: ['feed_id'] }) : null;
        const feedId = post?.feed_id || null;
        await XPEvents.create({ xp_id: v4(), user_id: userId, feed_id: feedId, post_id: postId || null, source, xp_earned: xpAmount });
        const user = await Users.findOne({ where: { user_id: userId }, attributes: ['total_xp'] });
        const newTotal = (user?.total_xp || 0) + xpAmount;
        await Users.update({ total_xp: newTotal, level: calcLevel(newTotal) }, { where: { user_id: userId } });
        if (feedId) {
            const existing = await UserSubjectXP.findOne({ where: { user_id: userId, feed_id: feedId } });
            if (existing) {
                await existing.update({ xp: existing.xp + xpAmount, updated_at: new Date() });
            } else {
                await UserSubjectXP.create({ id: v4(), user_id: userId, feed_id: feedId, xp: xpAmount });
            }
        }
        return newTotal;
    } catch (err) {
        console.error('[awardXP] failed:', err.message);
    }
};

const convXP = (turns, score = 1.0) => {
    const t = parseInt(turns) || 0;
    const base = t >= 8 ? 15 : t >= 6 ? 12 : t >= 4 ? 8 : 5;
    return Math.max(1, Math.round(base * Math.min(1.0, Math.max(0.0, parseFloat(score) || 0.5))));
};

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

// ============================================================
// Concept mastery helpers
// ============================================================

const conceptSlug = (name) => name.toLowerCase().trim().replace(/\s+/g, ' ');

/** Search Wikipedia for a relevant subject photo, download it, crop to square, and save.
 *  Returns the stored path/URL or null. */
const feedImagesDir = path.join(__dirname, '..', 'media', 'feed_images');
const fetchSubjectPhoto = async (query, context = '') => {
    try {
        // Use context (e.g. lesson prompt) to disambiguate the search
        const searchQuery = context ? `${query} ${context}`.slice(0, 100) : query;
        const contextWords = (context || query).toLowerCase().split(/\s+/).filter(w => w.length > 2);
        // 1. Search Wikipedia for articles matching the subject
        const searchParams = new URLSearchParams({
            action: 'query', list: 'search', srsearch: searchQuery, srlimit: '5',
            format: 'json', origin: '*'
        });
        const searchResp = await fetch(`https://en.wikipedia.org/w/api.php?${searchParams}`, { headers: WIKI_HEADERS });
        if (!searchResp.ok) { console.log(`[subject-photo] Wikipedia search failed: ${searchResp.status}`); return null; }
        const articles = (await searchResp.json())?.query?.search || [];
        if (!articles.length) { console.log(`[subject-photo] No Wikipedia articles for "${searchQuery}"`); return null; }
        // 2. Score articles by relevance — check both title and snippet against context
        const scored = articles.map(a => {
            const text = `${a.title} ${(a.snippet || '').replace(/<[^>]*>/g, '')}`.toLowerCase();
            const matches = contextWords.filter(w => text.includes(w)).length;
            return { article: a, score: contextWords.length ? matches / contextWords.length : 0 };
        }).sort((a, b) => b.score - a.score);
        const candidates = scored.filter(s => s.score > 0).map(s => s.article);
        if (!candidates.length) candidates.push(articles[0]);
        console.log(`[subject-photo] Candidates: ${candidates.map(a => a.title).join(', ')}`);
        // 3. Get lead images — try each candidate individually until one has a thumbnail
        let imageUrl = null;
        for (const candidate of candidates.slice(0, 3)) {
            const imgParams = new URLSearchParams({
                action: 'query', titles: candidate.title,
                prop: 'pageimages', pithumbsize: '400', piprop: 'thumbnail|name',
                format: 'json', origin: '*'
            });
            const imgResp = await fetch(`https://en.wikipedia.org/w/api.php?${imgParams}`, { headers: WIKI_HEADERS });
            if (!imgResp.ok) continue;
            const pages = Object.values((await imgResp.json())?.query?.pages || {}).filter(p => p.thumbnail?.source);
            if (pages.length) {
                imageUrl = pages[0].thumbnail.source;
                console.log(`[subject-photo] Found image from "${candidate.title}"`);
                break;
            }
        }
        // 4. Fallback: Openverse/Wikimedia with relevance filtering
        if (!imageUrl) {
            console.log(`[subject-photo] No Wikipedia thumbnails, trying Openverse`);
            const queryWords = query.toLowerCase().split(/\s+/).filter(w => w.length > 3);
            const ovParams = new URLSearchParams({ q: query, page_size: '10', source: 'wikimedia' });
            const ovResp = await fetch(`https://api.openverse.org/v1/images/?${ovParams}`, { headers: { 'Accept': 'application/json' } });
            if (ovResp.ok) {
                const results = (await ovResp.json())?.results || [];
                const scored = results
                    .filter(r => r.url && !/\.svg/i.test(r.url) && r.filetype !== 'svg')
                    .map(r => ({ r, score: titleRelevance(r.title, queryWords) }))
                    .filter(x => x.score >= 0.5)
                    .sort((a, b) => b.score - a.score);
                if (scored.length) {
                    imageUrl = scored[0].r.url;
                    console.log(`[subject-photo] Openverse match: "${scored[0].r.title}" (score: ${scored[0].score})`);
                }
            }
        }
        if (!imageUrl) { console.log(`[subject-photo] No image found for "${query}"`); return null; }
        // 5. Download the image
        const dlResp = await fetch(imageUrl);
        if (!dlResp.ok) { console.log(`[subject-photo] Download failed: ${dlResp.status} for ${imageUrl}`); return null; }
        const rawBuffer = Buffer.from(await dlResp.arrayBuffer());
        const contentType = dlResp.headers.get('content-type') || 'image/jpeg';
        if (contentType.includes('svg') || rawBuffer.slice(0, 200).toString().trimStart().startsWith('<svg')) {
            console.log(`[subject-photo] Skipping SVG image for "${query}"`);
            return null;
        }
        const ext = contentType.includes('png') ? '.png' : contentType.includes('webp') ? '.webp' : '.jpg';
        const fileName = `feed-image-${v4()}${ext}`;
        // 6. Save to S3 or local
        if (process.env.NODE_ENV === 'production') {
            const s3Key = `feed-images/${fileName}`;
            await UploadToS3(s3Key, rawBuffer, contentType);
            return `https://${process.env.CLOUDFRONT_DOMAIN}/${s3Key}`;
        } else {
            if (!fs.existsSync(feedImagesDir)) fs.mkdirSync(feedImagesDir, { recursive: true });
            const filePath = path.join(feedImagesDir, fileName);
            fs.writeFileSync(filePath, rawBuffer);
            console.log(`[subject-photo] Saved ${rawBuffer.length} bytes to ${filePath}`);
            return `/media/feed_images/${fileName}`;
        }
    } catch (err) {
        console.error(`[subject-photo] Error for "${query}":`, err.message);
        return null;
    }
};

// ============================================================
// Topic resolution — find or create the right subject/topic for a lesson
// ============================================================

/**
 * Resolve where a lesson prompt belongs in the subject/topic hierarchy.
 * Returns { feed_id, channel_id, feed_name, channel_name, node_id, is_subject, created }.
 * If an existing lesson already covers the prompt, returns { existing_post_id } instead.
 */
const resolveTopicForLesson = async (prompt, userId, viewerId, hasMembership, hasAttachment = false) => {
    const log = (step) => console.log(`[resolve] ${step}`);
    const promptLower = prompt.toLowerCase().trim();
    log(`START prompt="${prompt.slice(0, 60)}"`);
    // 1. Get all public subjects + any private ones the user follows
    const followedRows = await Followers.findAll({
        where: { follower_id: viewerId },
        attributes: ['feed_id'],
        raw: true
    });
    const followedFeedIds = new Set(followedRows.map(r => r.feed_id));
    const subjects = await Feeds.findAll({
        where: {
            is_group: true,
            [Op.or]: [
                { type: 'public' },
                ...(followedFeedIds.size ? [{ feed_id: { [Op.in]: [...followedFeedIds] } }] : [])
            ]
        },
        attributes: ['feed_id', 'feed_name', 'description', 'type'],
        raw: true
    });
    // 2. For each subject, get its topics
    const subjectFeedIds = subjects.map(s => s.feed_id);
    let allTopics = [];
    if (subjectFeedIds.length) {
        allTopics = await FeedChannels.findAll({
            where: { feed_id: { [Op.in]: subjectFeedIds }, channel_name: { [Op.ne]: 'Main' } },
            attributes: ['channel_id', 'channel_name', 'feed_id'],
            raw: true
        });
    }
    log(`Found ${subjects.length} subjects, ${allTopics.length} topics (${followedFeedIds.size} followed)`);
    // Broad search for existing lessons in the Posts table (skip when materials are attached)
    if (!hasAttachment) {
        const existing = await findExistingLessonBroad(prompt);
        if (existing) {
            const feedId = existing.feed_id;
            const feed = await Feeds.findByPk(feedId, { attributes: ['type', 'is_group'] });
            if (feed?.type === 'private' && !followedFeedIds.has(feedId)) {
                log(`Existing lesson found in private feed but user is not following — skipping`);
            } else {
                if (!followedFeedIds.has(feedId) && feed?.is_group) {
                    await Followers.findOrCreate({
                        where: { follower_id: viewerId, feed_id: feedId },
                        defaults: { follow_id: v4(), follower_id: viewerId, feed_id: feedId }
                    });
                    await Feeds.increment('follower_count', { by: 1, where: { feed_id: feedId } });
                    followedFeedIds.add(feedId);
                    log(`Auto-followed subject ${feedId} and returning existing lesson`);
                } else {
                    log(`RESULT: existing lesson ${existing.post_id} ("${existing.title}") found via broad search`);
                }
                return { existing_post_id: existing.post_id, feed_id: feedId, channel_id: existing.channel_id };
            }
        }
    }
    // Helper: auto-follow a subject if not already following (skip private feeds)
    const ensureFollowing = async (feedId) => {
        if (followedFeedIds.has(feedId)) return true;
        const targetFeed = subjects.find(s => s.feed_id === feedId);
        if (targetFeed?.type === 'private') {
            log(`Cannot auto-follow private subject ${feedId}`);
            return false;
        }
        await Followers.findOrCreate({
            where: { follower_id: viewerId, feed_id: feedId },
            defaults: { follow_id: v4(), follower_id: viewerId, feed_id: feedId }
        });
        await Feeds.increment('follower_count', { by: 1, where: { feed_id: feedId } });
        followedFeedIds.add(feedId);
        log(`Auto-followed subject ${feedId}`);
        return true;
    };
    // Helper: split into meaningful words (>= 3 chars, exclude common stop words)
    const STOP_WORDS = new Set(['the', 'and', 'for', 'are', 'but', 'not', 'you', 'all', 'can', 'her', 'was', 'one', 'our', 'out', 'how', 'its', 'about', 'into', 'from', 'with', 'this', 'that', 'have', 'been', 'they', 'their', 'what', 'when', 'will', 'each', 'make', 'like', 'long', 'look', 'many', 'some', 'than', 'them', 'then', 'over', 'such', 'take', 'only', 'come', 'could', 'after', 'other', 'which', 'these', 'most', 'also', 'made', 'just', 'more', 'very', 'much', 'different', 'types', 'type', 'kind', 'kinds', 'various', 'learn', 'learning', 'about', 'introduction', 'intro', 'basics', 'basic', 'guide', 'overview']);
    const meaningfulWords = (text) => text.toLowerCase().split(/\s+/).filter(w => w.length >= 3 && !STOP_WORDS.has(w));
    // 3. Try to match prompt against existing topics (strict string match)
    // Only match when ALL meaningful words in the topic appear in the prompt
    let bestMatch = null;
    let bestScore = 0;
    const promptContentWords = meaningfulWords(promptLower);
    for (const topic of allTopics) {
        const topicLower = topic.channel_name.toLowerCase();
        const topicContentWords = meaningfulWords(topicLower);
        if (topicContentWords.length === 0) continue;
        let score = 0;
        // Full phrase containment — topic name is entirely within the prompt or vice versa
        if (topicContentWords.length >= 2 && (promptLower.includes(topicLower) || topicLower.includes(promptLower))) {
            score = topicLower.length / Math.max(promptLower.length, topicLower.length);
        } else if (promptContentWords.length > 0) {
            // Strict word overlap — ALL topic words must appear in the prompt
            const overlap = topicContentWords.filter(w => promptContentWords.includes(w));
            if (overlap.length === topicContentWords.length) {
                score = overlap.length / promptContentWords.length;
            }
        }
        if (score > bestScore && score > 0.3) {
            bestScore = score;
            bestMatch = topic;
        }
    }
    if (bestMatch) log(`Topic match: "${bestMatch.channel_name}" (score=${bestScore.toFixed(2)})`);
    // 4. If no fast match, try matching against subject names
    // ALL meaningful subject words must appear in the prompt
    if (!bestMatch) {
        for (const subject of subjects) {
            const subjectContentWords = meaningfulWords(subject.feed_name);
            if (subjectContentWords.length === 0) continue;
            const overlap = subjectContentWords.filter(w => promptContentWords.includes(w));
            if (overlap.length === subjectContentWords.length) {
                bestMatch = { feed_id: subject.feed_id, feed_name: subject.feed_name, needsTopicResolution: true };
                log(`Subject name match: "${subject.feed_name}" (${overlap.join(', ')} matched)`);
                break;
            }
        }
    }
    // 5. If still no match, use AI to classify — but only into genuinely matching subjects
    if (!bestMatch && subjects.length > 0) {
        log('No string match — calling AI classifier');
        try {
            const subjectList = subjects.map(s => {
                const topics = allTopics.filter(t => t.feed_id === s.feed_id).map(t => t.channel_name);
                return `${s.feed_name}: [${topics.join(', ')}]`;
            }).join('\n');
            const classifyCompletion = await grok.chat.completions.create({
                model: 'grok-4-1-fast-non-reasoning',
                max_tokens: 128,
                response_format: { type: 'json_object' },
                messages: [
                    { role: 'system', content: `You are classifying a lesson prompt into an existing subject/topic.
CRITICAL RULES:
- Return "new" for BOTH subject and topic unless the prompt CLEARLY and UNAMBIGUOUSLY belongs to an existing subject.
- A shared word alone does NOT mean the prompt belongs there. The core domain must match, not just an adjective or modifier.
- When in doubt, return "new". It is much better to create a new subject than to misfile a lesson.
- Topic names MUST be short and concise (1-3 words, max 25 characters).
Return JSON: {"subject":"exact subject name or new","topic":"exact topic name or new"}` },
                    { role: 'user', content: `Prompt: "${prompt}"\n\nExisting subjects and topics:\n${subjectList}` }
                ]
            });
            const classified = JSON.parse(classifyCompletion.choices[0].message.content.trim());
            log(`AI classified: subject="${classified.subject}", topic="${classified.topic}"`);
            if (classified.subject && classified.subject !== 'new') {
                const matchedSubject = subjects.find(s => s.feed_name.toLowerCase() === classified.subject.toLowerCase());
                if (matchedSubject) {
                    if (classified.topic && classified.topic !== 'new') {
                        const matchedTopic = allTopics.find(t => t.feed_id === matchedSubject.feed_id && t.channel_name.toLowerCase() === classified.topic.toLowerCase());
                        if (matchedTopic) {
                            bestMatch = matchedTopic;
                        } else {
                            bestMatch = { feed_id: matchedSubject.feed_id, feed_name: matchedSubject.feed_name, needsTopicResolution: true, suggestedTopic: classified.topic };
                        }
                    } else {
                        bestMatch = { feed_id: matchedSubject.feed_id, feed_name: matchedSubject.feed_name, needsTopicResolution: true, suggestedTopic: classified.topic };
                    }
                }
            }
        } catch (err) {
            console.error('[resolve] AI classify failed:', err.message);
        }
    }
    if (!bestMatch) log('No match found in existing subjects/topics');
    // 6. If matched a topic, check for existing lesson (duplicate detection)
    if (bestMatch?.channel_id) {
        const subject = subjects.find(s => s.feed_id === bestMatch.feed_id);
        // Private feed check — user must already be following
        if (subject?.type === 'private' && !followedFeedIds.has(bestMatch.feed_id)) {
            log(`Matched topic in private feed "${subject.feed_name}" but user is not following — skipping`);
            bestMatch = null;
        } else {
            const existing = await findExistingLesson(prompt, bestMatch.channel_id);
            if (existing) {
                await ensureFollowing(bestMatch.feed_id);
                log(`RESULT: existing lesson ${existing.post_id} in topic "${bestMatch.channel_name}"`);
                return { existing_post_id: existing.post_id, feed_id: bestMatch.feed_id, channel_id: bestMatch.channel_id };
            }
            // Check for matching graph node
            const graph = await KnowledgeGraphs.findOne({ where: { feed_id: bestMatch.feed_id }, attributes: ['graph_id'] });
            let node_id = null;
            if (graph) {
                const nodes = await KnowledgeNodes.findAll({ where: { graph_id: graph.graph_id, topic_id: bestMatch.channel_id }, attributes: ['node_id', 'title', 'post_id'], raw: true });
                const match = nodes.find(n => {
                    const nSlug = conceptSlug(n.title);
                    return nSlug.includes(promptLower) || promptLower.includes(nSlug);
                });
                if (match) {
                    if (match.post_id) {
                        await ensureFollowing(bestMatch.feed_id);
                        log(`RESULT: existing node lesson ${match.post_id} ("${match.title}")`);
                        return { existing_post_id: match.post_id, feed_id: bestMatch.feed_id, channel_id: bestMatch.channel_id };
                    }
                    node_id = match.node_id;
                    log(`Matched graph node "${match.title}" (no lesson yet)`);
                }
            }
            await ensureFollowing(bestMatch.feed_id);
            log(`RESULT: generate in topic "${bestMatch.channel_name}" (subject="${subject?.feed_name}")${node_id ? ` node=${node_id}` : ''}`);
            return {
                feed_id: bestMatch.feed_id, channel_id: bestMatch.channel_id,
                feed_name: subject?.feed_name, channel_name: bestMatch.channel_name,
                node_id, is_subject: true
            };
        }
    }
    // 7. If matched a subject but needs a new topic
    if (bestMatch?.needsTopicResolution) {
        // Private feed check — user must already be following
        const matchedSubjectForTopic = subjects.find(s => s.feed_id === bestMatch.feed_id);
        if (matchedSubjectForTopic?.type === 'private' && !followedFeedIds.has(bestMatch.feed_id)) {
            log(`Matched subject "${bestMatch.feed_name}" is private and user is not following — creating new subject instead`);
            bestMatch = null;
        }
    }
    if (bestMatch?.needsTopicResolution) {
        const topicName = (bestMatch.suggestedTopic && bestMatch.suggestedTopic !== 'new')
            ? bestMatch.suggestedTopic.slice(0, 25)
            : prompt.slice(0, 25);
        const maxOrder = await FeedChannels.max('display_order', { where: { feed_id: bestMatch.feed_id } }) || 0;
        const newChannel = await FeedChannels.create({
            channel_id: v4(), channel_name: topicName, feed_id: bestMatch.feed_id,
            is_posts: true, is_chat: true, display_order: maxOrder + 1
        });
        // Expand existing subject graph with nodes for the new topic in background
        (async () => {
            try {
                const existingGraph = await KnowledgeGraphs.findOne({ where: { feed_id: bestMatch.feed_id } });
                if (existingGraph) {
                    const existingNodes = await KnowledgeNodes.findAll({ where: { graph_id: existingGraph.graph_id }, raw: true });
                    const existingNodesSummary = existingNodes.map(n => `${n.title} (depth ${n.depth})`).join(', ');
                    const { parsed } = await callGrok(
                        `You are an expert curriculum designer. An existing knowledge graph for "${bestMatch.feed_name}" has these nodes: ${existingNodesSummary}.

A new topic "${topicName}" has been added. Generate 3-6 new nodes for this topic that fit into the existing graph.

Return JSON:
{
  "nodes": [
    { "id": "new_1", "title": "Node Name", "description": "Brief description", "prerequisites": [], "depth": 0 }
  ]
}

Rules:
- Prerequisites can reference existing node IDs (node_id values) from the graph, or other new node IDs
- Set depth based on the longest path from a root node
- Cross-topic prerequisites are encouraged
- Make nodes complementary to existing ones, not duplicative`,
                        `Add nodes for topic "${topicName}" to the ${bestMatch.feed_name} knowledge graph`,
                        hasMembership, null, 4096
                    );
                    if (parsed.nodes?.length) {
                        const idMap = {};
                        for (const n of parsed.nodes) idMap[n.id] = v4();
                        const depthGroups = {};
                        for (const n of parsed.nodes) {
                            const d = n.depth || 0;
                            if (!depthGroups[d]) depthGroups[d] = [];
                            depthGroups[d].push(n);
                        }
                        const newRecords = parsed.nodes.map(n => {
                            const d = n.depth || 0;
                            const group = depthGroups[d];
                            const idx = group.indexOf(n);
                            const total = group.length;
                            return {
                                node_id: idMap[n.id],
                                graph_id: existingGraph.graph_id,
                                title: (n.title || 'Untitled').slice(0, 200),
                                description: (n.description || '').slice(0, 1000),
                                topic_id: newChannel.channel_id,
                                position_x: (idx - (total - 1) / 2) * 250,
                                position_y: d * 150,
                                depth: d,
                                prerequisites: (n.prerequisites || []).map(pid => idMap[pid] || pid).filter(Boolean),
                                is_generating: false
                            };
                        });
                        await KnowledgeNodes.bulkCreate(newRecords);
                        await KnowledgeGraphs.increment('node_count', { by: newRecords.length, where: { graph_id: existingGraph.graph_id } });
                    }
                } else {
                    // No graph yet — create one for the whole subject
                    const allTopics = await FeedChannels.findAll({
                        where: { feed_id: bestMatch.feed_id, channel_name: { [Op.ne]: 'Main' } },
                        attributes: ['channel_id', 'channel_name'],
                        order: [['display_order', 'ASC']]
                    });
                    const createGraph = await getCreateGraphForFeed();
                    await createGraph(bestMatch.feed_id, bestMatch.feed_name, allTopics, hasMembership);
                }
            } catch (err) {
                console.error(`[resolve] Graph expansion failed for "${topicName}":`, err.message);
            }
        })();
        await ensureFollowing(bestMatch.feed_id);
        log(`RESULT: created topic "${topicName}" in subject "${bestMatch.feed_name}"`);
        return {
            feed_id: bestMatch.feed_id, channel_id: newChannel.channel_id,
            feed_name: bestMatch.feed_name, channel_name: topicName,
            is_subject: true, created: 'topic'
        };
    }
    // 8. No match at all — create a new subject with a full set of topics
    try {
        log('Creating new subject via AI classification');
        const classifyCompletion = await grok.chat.completions.create({
            model: 'grok-4-1-fast-non-reasoning',
            max_tokens: 512,
            response_format: { type: 'json_object' },
            messages: [
                { role: 'system', content: 'Given a lesson prompt, determine the academic subject and generate a full list of core topics for that subject ordered by learning progression. Also identify which topic the prompt belongs to. Topic names MUST be short and concise (1-3 words, max 25 characters). Return JSON: {"subject":"broad subject name","topics":["Topic 1","Topic 2",...],"promptTopic":"the specific topic from the list that best fits the prompt"}' },
                { role: 'user', content: `"${prompt}"` }
            ]
        });
        const classified = JSON.parse(classifyCompletion.choices[0].message.content.trim());
        const feedName = (classified.subject || prompt).slice(0, 30);
        const topicNames = Array.isArray(classified.topics) ? classified.topics.slice(0, 8) : [];
        const promptTopic = (classified.promptTopic || topicNames[0] || prompt).slice(0, 25);
        // Ensure the prompt's topic is in the list
        if (!topicNames.some(t => t.toLowerCase() === promptTopic.toLowerCase())) {
            topicNames.push(promptTopic);
        }
        const newFeedId = v4();
        await Feeds.create({
            feed_id: newFeedId, feed_name: feedName, follower_count: 1,
            type: 'public', is_group: true, feed_owner: userId
        });
        await FeedChannels.create({
            channel_id: v4(), channel_name: 'Main', feed_id: newFeedId,
            is_posts: true, is_chat: true
        });
        // Create all topic channels
        let promptChannel = null;
        const topicChannels = [];
        let displayOrder = 1;
        for (const name of topicNames) {
            const trimmed = String(name).trim().slice(0, 25);
            if (!trimmed) continue;
            const ch = await FeedChannels.create({
                channel_id: v4(), channel_name: trimmed, feed_id: newFeedId,
                is_posts: true, is_chat: true, display_order: displayOrder++
            });
            topicChannels.push(ch);
            if (trimmed.toLowerCase() === promptTopic.toLowerCase()) {
                promptChannel = ch;
            }
        }
        // Fall back to first channel if prompt topic wasn't matched
        if (!promptChannel && topicChannels.length) {
            promptChannel = topicChannels[0];
        }
        await Followers.create({
            follow_id: v4(), follower_id: viewerId, feed_id: newFeedId,
        });
        // Generate subject-level knowledge graph synchronously so the lesson can link to it
        const createGraph = await getCreateGraphForFeed();
        let promptGraphResult = null;
        try {
            promptGraphResult = await createGraph(newFeedId, feedName, topicChannels, hasMembership);
            log(`Subject graph ready for "${feedName}" (${promptGraphResult?.node_count} nodes)`);
        } catch (err) {
            console.error(`[resolve] Graph generation failed for "${feedName}":`, err.message);
        }
        // Find a subject photo in background
        let feedPhoto = null;
        try {
            feedPhoto = await fetchSubjectPhoto(feedName, prompt);
            if (feedPhoto) {
                await Feeds.update({ feed_photo: feedPhoto }, { where: { feed_id: newFeedId } });
                log(`Set photo for "${feedName}"`);
            } else {
                log(`No photo found for "${feedName}"`);
            }
        } catch (err) {
            console.error(`[resolve] Photo fetch failed for "${feedName}":`, err.message);
        }
        // Find the best-matching node in the subject graph for the lesson (prefer prompt topic's nodes)
        let matchedNodeId = null;
        if (promptGraphResult?.graph_id) {
            try {
                const nodes = await KnowledgeNodes.findAll({
                    where: { graph_id: promptGraphResult.graph_id, topic_id: promptChannel?.channel_id },
                    attributes: ['node_id', 'title', 'post_id'], raw: true
                });
                const pSlug = conceptSlug(prompt);
                const match = nodes.find(n => {
                    if (n.post_id) return false;
                    const nSlug = conceptSlug(n.title);
                    return nSlug.includes(pSlug) || pSlug.includes(nSlug);
                });
                if (match) {
                    matchedNodeId = match.node_id;
                    log(`Matched prompt to graph node "${match.title}"`);
                } else {
                    // Try word overlap
                    const pWords = pSlug.split(' ').filter(w => w.length > 2);
                    for (const n of nodes) {
                        if (n.post_id) continue;
                        const nWords = conceptSlug(n.title).split(' ').filter(w => w.length > 2);
                        const overlap = pWords.filter(w => nWords.includes(w)).length;
                        if (pWords.length > 0 && overlap / pWords.length >= 0.5) {
                            matchedNodeId = n.node_id;
                            log(`Matched prompt to graph node "${n.title}" (${Math.round(overlap / pWords.length * 100)}% overlap)`);
                            break;
                        }
                    }
                }
            } catch (err) {
                console.error(`[resolve] Node matching failed:`, err.message);
            }
        }
        log(`RESULT: created subject "${feedName}" with ${topicChannels.length} topics, lesson in "${promptChannel?.channel_name}"`);
        return {
            feed_id: newFeedId, channel_id: promptChannel?.channel_id,
            feed_name: feedName, channel_name: promptChannel?.channel_name,
            feed_photo: feedPhoto, node_id: matchedNodeId, is_subject: true, created: 'subject'
        };
    } catch (err) {
        console.error('[resolve] Failed to create new subject:', err.message);
        return null;
    }
};

/**
 * Search for an existing lesson across all posts.
 * Uses MySQL FULLTEXT search on title/text_body directly in the Posts table.
 */
const findExistingLessonBroad = async (prompt) => {
    try {
        const escaped = prompt.replace(/['"]/g, '');
        if (!escaped.trim()) return null;
        const matches = await Posts.findAll({
            where: {
                is_lesson: true,
                [Op.and]: [sequelize.literal(`MATCH(title, text_body) AGAINST(${sequelize.escape(escaped)} IN NATURAL LANGUAGE MODE)`)]
            },
            attributes: ['post_id', 'title', 'feed_id', 'channel_id'],
            limit: 5,
            order: sequelize.literal(`MATCH(title, text_body) AGAINST(${sequelize.escape(escaped)} IN NATURAL LANGUAGE MODE) DESC`)
        });
        if (!matches.length) {
            console.log(`[broad-search] No FULLTEXT matches for "${prompt.slice(0, 40)}"`);
            return null;
        }
        console.log(`[broad-search] ${matches.length} candidates: ${matches.map(m => `"${m.title}"`).join(', ')}`);
        const promptSlug = conceptSlug(prompt);
        for (const m of matches) {
            const titleSlug = conceptSlug(m.title || '');
            if (titleSlug.includes(promptSlug) || promptSlug.includes(titleSlug)) {
                console.log(`[broad-search] Match: "${m.title}" (${m.post_id})`);
                return m;
            }
            const pWords = promptSlug.split(' ').filter(w => w.length > 2);
            const tWords = titleSlug.split(' ').filter(w => w.length > 2);
            const overlap = pWords.filter(w => tWords.includes(w)).length;
            if (pWords.length > 0 && overlap / pWords.length >= 0.7) {
                console.log(`[broad-search] Match (${Math.round(overlap / pWords.length * 100)}% overlap): "${m.title}" (${m.post_id})`);
                return m;
            }
        }
        console.log(`[broad-search] No title similarity match`);
        return null;
    } catch (err) {
        console.error('[broad-search] Error:', err.message);
        return null;
    }
};

/**
 * Check if an existing lesson already covers this prompt in the given channel.
 * Uses MySQL FULLTEXT search on title/text_body.
 */
const findExistingLesson = async (prompt, channelId) => {
    try {
        const escaped = prompt.replace(/['"]/g, '');
        if (!escaped.trim()) return null;
        const matches = await Posts.findAll({
            where: {
                is_lesson: true,
                channel_id: channelId,
                [Op.and]: [sequelize.literal(`MATCH(title, text_body) AGAINST(${sequelize.escape(escaped)} IN NATURAL LANGUAGE MODE)`)]
            },
            attributes: ['post_id', 'title', 'feed_id', 'channel_id'],
            limit: 3,
            order: sequelize.literal(`MATCH(title, text_body) AGAINST(${sequelize.escape(escaped)} IN NATURAL LANGUAGE MODE) DESC`)
        });
        if (!matches.length) {
            console.log(`[duplicate] No FULLTEXT matches for "${prompt.slice(0, 40)}" in channel ${channelId}`);
            return null;
        }
        console.log(`[duplicate] ${matches.length} candidates: ${matches.map(m => `"${m.title}"`).join(', ')}`);
        const promptSlug = conceptSlug(prompt);
        for (const m of matches) {
            const titleSlug = conceptSlug(m.title || '');
            if (titleSlug.includes(promptSlug) || promptSlug.includes(titleSlug)) {
                console.log(`[duplicate] Match: "${m.title}" (${m.post_id})`);
                return m;
            }
            const pWords = promptSlug.split(' ').filter(w => w.length > 2);
            const tWords = titleSlug.split(' ').filter(w => w.length > 2);
            const overlap = pWords.filter(w => tWords.includes(w)).length;
            if (pWords.length > 0 && overlap / pWords.length >= 0.7) {
                console.log(`[duplicate] Match (${Math.round(overlap / pWords.length * 100)}% overlap): "${m.title}" (${m.post_id})`);
                return m;
            }
        }
        console.log(`[duplicate] No title similarity match — will generate new`);
        return null;
    } catch (err) {
        console.error('[duplicate] Error:', err.message);
        return null;
    }
};

/**
 * Link a newly generated lesson post to a knowledge graph node.
 * If matchedNodeId is provided, links directly. Otherwise finds or creates a node.
 */
const linkLessonToGraphNode = async (postId, channelId, matchedNodeId, lessonTitle) => {
    try {
        if (matchedNodeId) {
            await KnowledgeNodes.update({ post_id: postId, is_generating: false }, { where: { node_id: matchedNodeId, post_id: null } });
            console.log(`[graph-link] Linked post ${postId} to pre-matched node ${matchedNodeId}`);
            return;
        }
        const channel = await FeedChannels.findByPk(channelId, { attributes: ['feed_id'] });
        if (!channel) { console.log(`[graph-link] Channel ${channelId} not found — skipping`); return; }
        const graph = await KnowledgeGraphs.findOne({ where: { feed_id: channel.feed_id }, attributes: ['graph_id'] });
        if (!graph) { console.log(`[graph-link] No graph for feed ${channel.feed_id} — skipping`); return; }
        const nodes = await KnowledgeNodes.findAll({ where: { graph_id: graph.graph_id }, attributes: ['node_id', 'title', 'post_id', 'depth', 'topic_id'], raw: true });
        const titleSlug = conceptSlug(lessonTitle);
        const match = nodes.find(n => {
            const nSlug = conceptSlug(n.title);
            return !n.post_id && (nSlug.includes(titleSlug) || titleSlug.includes(nSlug));
        });
        if (match) {
            await KnowledgeNodes.update({ post_id: postId }, { where: { node_id: match.node_id } });
            console.log(`[graph-link] Linked post ${postId} to existing node "${match.title}"`);
        } else {
            // Use AI to determine where the new lesson fits in the existing graph
            try {
                const nodeList = nodes.map(n => `${n.node_id}: "${n.title}" (depth ${n.depth || 0})`).join('\n');
                const { parsed } = await callGrok(
                    `You are an expert curriculum designer. A new lesson has been created that doesn't match any existing node in a knowledge graph. Determine where it fits.

Existing nodes:
${nodeList}

Return JSON: {"description":"1-2 sentence description of the new node","prerequisites":["node_id_1"],"depth":N}
- prerequisites: array of node_ids from the existing graph that should be learned before this topic (can be empty for foundational topics)
- depth: the appropriate depth level (0 = foundational, higher = more advanced). Must be at least max(prerequisite depths) + 1 if prerequisites exist`,
                    `New lesson title: "${lessonTitle}"`,
                    false, null, 256
                );
                const prereqs = Array.isArray(parsed.prerequisites)
                    ? parsed.prerequisites.filter(id => nodes.some(n => n.node_id === id))
                    : [];
                const depth = typeof parsed.depth === 'number' ? parsed.depth : (nodes.length ? Math.max(...nodes.map(n => n.depth || 0)) + 1 : 0);
                const nodesAtDepth = nodes.filter(n => (n.depth || 0) === depth).length;
                await KnowledgeNodes.create({
                    node_id: v4(), graph_id: graph.graph_id,
                    title: lessonTitle.slice(0, 200),
                    description: (parsed.description || '').slice(0, 1000),
                    post_id: postId, position_x: (nodesAtDepth - (nodesAtDepth - 1) / 2) * 250,
                    position_y: depth * 150, depth,
                    prerequisites: prereqs, is_generating: false
                });
                await KnowledgeGraphs.increment('node_count', { where: { graph_id: graph.graph_id } });
                console.log(`[graph-link] AI-placed new node "${lessonTitle.slice(0, 50)}" at depth ${depth} with ${prereqs.length} prerequisites`);
            } catch (aiErr) {
                // Fallback: append at max depth + 1
                console.error(`[graph-link] AI placement failed, falling back:`, aiErr.message);
                const maxDepth = nodes.length ? Math.max(...nodes.map(n => n.depth || 0)) : 0;
                const nodesAtNewDepth = nodes.filter(n => (n.depth || 0) === maxDepth + 1).length;
                await KnowledgeNodes.create({
                    node_id: v4(), graph_id: graph.graph_id,
                    title: lessonTitle.slice(0, 200), description: '',
                    post_id: postId, position_x: nodesAtNewDepth * 250,
                    position_y: (maxDepth + 1) * 150, depth: maxDepth + 1,
                    prerequisites: [], is_generating: false
                });
                await KnowledgeGraphs.increment('node_count', { where: { graph_id: graph.graph_id } });
            }
        }
    } catch (err) {
        console.error(`[graph-link] Error for post ${postId}:`, err.message);
    }
};

/** Extract concepts from lesson content via a quick AI call when Grok didn't include them. */
const extractConceptsFallback = async (lessonContent) => {
    try {
        const title = lessonContent.title || '';
        const sectionTitles = (lessonContent.sections || [])
            .filter(s => s.type === 'content')
            .map(s => s.title)
            .join(', ');
        const completion = await grok.chat.completions.create({
            model: 'grok-4-1-fast-non-reasoning',
            max_tokens: 256,
            response_format: { type: 'json_object' },
            messages: [
                { role: 'system', content: 'Extract 3-8 specific concepts taught in this lesson. Return JSON: {"concepts":["concept 1","concept 2",...]}. Each concept must be a precise phrase (e.g. "quadratic formula derivation"), not a broad category.' },
                { role: 'user', content: `Lesson: "${title}". Sections: ${sectionTitles}` }
            ]
        });
        const parsed = JSON.parse(completion.choices[0].message.content.trim());
        return Array.isArray(parsed.concepts) ? parsed.concepts : [];
    } catch (err) {
        console.error(`[concepts] Fallback extraction failed:`, err.message);
        return [];
    }
};

/** Extract concepts from lesson JSON and persist to DB. Also stores content sections for fast retrieval. Runs in background after response. */
const extractAndStoreConceptsBackground = (postId, lessonContent, channelId) => {
    (async () => {
        try {
            let concepts = lessonContent.concepts;
            if (!Array.isArray(concepts) || !concepts.length) {
                console.log(`[concepts] No concepts in JSON for ${postId}, using fallback`);
                concepts = await extractConceptsFallback(lessonContent);
                if (!concepts.length) {
                    console.log(`[concepts] Fallback returned nothing for ${postId}`);
                    return;
                }
            }
            // Store concepts and lesson_concepts
            const conceptIdMap = {};
            for (const name of concepts) {
                if (!name || typeof name !== 'string') continue;
                const slug = conceptSlug(name);
                const [concept] = await Concepts.findOrCreate({
                    where: { slug, channel_id: channelId || null },
                    defaults: { concept_id: v4(), name: name.trim(), slug, channel_id: channelId || null }
                });
                conceptIdMap[slug] = concept.concept_id;
                await LessonConcepts.findOrCreate({
                    where: { post_id: postId, concept_id: concept.concept_id },
                    defaults: { id: v4(), post_id: postId, concept_id: concept.concept_id }
                });
            }
            console.log(`[concepts] ${concepts.length} stored for ${postId}: ${concepts.slice(0, 4).join(', ')}${concepts.length > 4 ? '...' : ''}`);
            // Match concepts to knowledge graph nodes in the subject
            if (channelId) {
                const ch = await FeedChannels.findByPk(channelId, { attributes: ['feed_id'] });
                const graph = ch ? await KnowledgeGraphs.findOne({ where: { feed_id: ch.feed_id }, attributes: ['graph_id'] }) : null;
                if (graph) {
                    const nodes = await KnowledgeNodes.findAll({
                        where: { graph_id: graph.graph_id },
                        attributes: ['node_id', 'title'], raw: true
                    });
                    let linked = 0;
                    for (const [slug, cId] of Object.entries(conceptIdMap)) {
                        const matchingNode = nodes.find(n => {
                            const nSlug = conceptSlug(n.title);
                            return nSlug === slug || nSlug.includes(slug) || slug.includes(nSlug);
                        });
                        if (matchingNode) {
                            await Concepts.update({ node_id: matchingNode.node_id }, { where: { concept_id: cId, node_id: null } });
                            linked++;
                        }
                    }
                    if (linked) console.log(`[concepts] Linked ${linked}/${Object.keys(conceptIdMap).length} to graph nodes for ${postId}`);
                }
            }
            // Store content sections in lesson_sections for fast retrieval
            const allSections = [];
            if (lessonContent.sections) {
                lessonContent.sections.forEach((s, i) => allSections.push({ section: s, index: i, partKey: null }));
            } else if (lessonContent.parts) {
                for (const [key, part] of Object.entries(lessonContent.parts)) {
                    (part.sections || []).forEach((s, i) => allSections.push({ section: s, index: i, partKey: key }));
                }
            }
            let stored = 0;
            for (const { section, index, partKey } of allSections) {
                if (section.type !== 'content' || !section.body) continue;
                // Link to concept — prefer explicit concepts array on section, fall back to title matching
                let linkedConceptId = null;
                if (Array.isArray(section.concepts) && section.concepts.length > 0) {
                    const sectionConceptSlug = conceptSlug(section.concepts[0]);
                    for (const [slug, cId] of Object.entries(conceptIdMap)) {
                        if (slug === sectionConceptSlug || slug.includes(sectionConceptSlug) || sectionConceptSlug.includes(slug)) {
                            linkedConceptId = cId;
                            break;
                        }
                    }
                }
                if (!linkedConceptId && section.title) {
                    const titleLower = section.title.toLowerCase();
                    for (const [slug, cId] of Object.entries(conceptIdMap)) {
                        if (titleLower.includes(slug) || slug.includes(titleLower.replace(/\s+/g, ' ').trim())) {
                            linkedConceptId = cId;
                            break;
                        }
                    }
                }
                await LessonSections.findOrCreate({
                    where: { post_id: postId, section_index: index, part_key: partKey || null },
                    defaults: {
                        section_id: v4(),
                        post_id: postId,
                        section_index: index,
                        part_key: partKey || null,
                        type: 'content',
                        title: section.title || null,
                        body: section.body,
                        concept_id: linkedConceptId,
                        channel_id: channelId || null
                    }
                });
                stored++;
            }
            if (stored) console.log(`[sections] ${stored} sections indexed for ${postId}`);
        } catch (err) {
            console.error(`[concepts] Error storing concepts for post ${postId}:`, err.message);
        }
    })();
};

/** Update user_concept_mastery for all concepts linked to a lesson post.
 *  Uses exponential moving average: new = old*0.3 + current*0.7 */
/**
 * Update concept mastery using per-question concept results.
 * @param {string} userId
 * @param {string} postId
 * @param {number} score - overall score (used as fallback)
 * @param {number} total - overall total (used as fallback)
 * @param {Array} questionResults - optional [{concepts: ["name"], correct: bool}, ...]
 */
const updateConceptMastery = async (userId, postId, score, total, questionResults) => {
    try {
        if (!total || total <= 0) return;
        const now = new Date();
        // If we have per-question concept results, use them for targeted updates
        if (Array.isArray(questionResults) && questionResults.length > 0) {
            // Build per-concept score: { conceptSlug: { correct: N, total: N } }
            const conceptScores = {};
            for (const qr of questionResults) {
                if (!Array.isArray(qr.concepts)) continue;
                for (const name of qr.concepts) {
                    const slug = name.toLowerCase().trim().replace(/\s+/g, ' ');
                    if (!conceptScores[slug]) conceptScores[slug] = { correct: 0, total: 0 };
                    conceptScores[slug].total += 1;
                    if (qr.correct) conceptScores[slug].correct += 1;
                }
            }
            // Look up concept_id by slug
            const slugs = Object.keys(conceptScores);
            if (!slugs.length) return;
            const conceptRows = await Concepts.findAll({
                where: { slug: { [Op.in]: slugs } },
                attributes: ['concept_id', 'slug'],
                raw: true
            });
            const slugToId = {};
            for (const c of conceptRows) slugToId[c.slug] = c.concept_id;
            let updated = 0;
            for (const [slug, scores] of Object.entries(conceptScores)) {
                const conceptId = slugToId[slug];
                if (!conceptId) continue;
                const rawMastery = scores.correct / scores.total;
                const existing = await UserConceptMastery.findOne({
                    where: { user_id: userId, concept_id: conceptId },
                    raw: false
                });
                if (existing) {
                    const newMastery = (existing.mastery * 0.3) + (rawMastery * 0.7);
                    await existing.update({
                        mastery: Math.min(1, Math.max(0, newMastery)),
                        attempts: existing.attempts + 1,
                        last_tested_at: now
                    });
                } else {
                    await UserConceptMastery.create({
                        mastery_id: v4(),
                        user_id: userId,
                        concept_id: conceptId,
                        mastery: rawMastery,
                        attempts: 1,
                        last_tested_at: now
                    });
                }
                updated++;
            }
            console.log(`[mastery] Updated ${updated} concepts for user ${userId}`);
            return;
        }
        // Fallback: flat score applied to all lesson concepts
        const rawMastery = score / total;
        const lessonConcepts = await LessonConcepts.findAll({
            where: { post_id: postId },
            attributes: ['concept_id'],
            raw: true
        });
        if (!lessonConcepts.length) return;
        for (const { concept_id } of lessonConcepts) {
            const existing = await UserConceptMastery.findOne({
                where: { user_id: userId, concept_id },
                raw: false
            });
            if (existing) {
                const newMastery = (existing.mastery * 0.3) + (rawMastery * 0.7);
                await existing.update({
                    mastery: Math.min(1, Math.max(0, newMastery)),
                    attempts: existing.attempts + 1,
                    last_tested_at: now
                });
            } else {
                await UserConceptMastery.create({
                    mastery_id: v4(),
                    user_id: userId,
                    concept_id,
                    mastery: rawMastery,
                    attempts: 1,
                    last_tested_at: now
                });
            }
        }
        console.log(`[mastery] Flat ${score}/${total} → ${lessonConcepts.length} concepts for user ${userId}`);
    } catch (err) {
        console.error(`[mastery] Error updating mastery for user=${userId}, post=${postId}:`, err.message);
    }
};

/** Calculate effective mastery with exponential decay. Half-life ~23 days (lambda=0.03). */
const calcEffectiveMastery = (mastery, lastTestedAt) => {
    if (!lastTestedAt) return 0;
    const daysSince = (Date.now() - new Date(lastTestedAt).getTime()) / (1000 * 60 * 60 * 24);
    return mastery * Math.exp(-0.03 * daysSince);
};


/** Generate the final test for a course as a separate API call and save it to the post. */
const generateFinalTestBackground = (postId, courseTitle, partCount, includeQuiz, includeWritten, difficulty, paragraphLength, tone, hasMembership) => {
    (async () => {
        try {
            const questionCount = partCount + 2;
            const finalTestType = includeQuiz && includeWritten ? 'quiz and written' : includeQuiz ? 'quiz' : 'written';
            let rule = '';
            if (includeQuiz && includeWritten) rule = 'Include both quiz and written response questions';
            else if (includeQuiz) rule = 'Only quiz (multiple choice) questions — no written response';
            else if (includeWritten) rule = 'Only written response questions — no multiple choice';
            const systemPrompt = `Generate a JSON final test for an educational course. ${difficulty} difficulty. ${rule}. Return ONLY this JSON: {"title":"Final Test","sections":[...]}.
Sections must use EXACTLY these schemas:
- quiz: {"type":"quiz","question_bank":[{"question":"...","options":["option text 1","option text 2","option text 3","option text 4"],"correct":0,"explanation":"...","concepts":["concept name"]},{"question":"...","options":["...","...","...","..."],"correct":0,"explanation":"...","concepts":["concept name"]},{"question":"...","options":["...","...","...","..."],"correct":0,"explanation":"...","concepts":["concept name"]}]} — question_bank MUST contain exactly 3 different questions testing the same concept from different angles. Options must be 4 plain strings without letter prefixes (no "A.", "B." etc.), correct is 0-based index. "concepts" must list 1-2 specific concepts this question tests
- written: {"type":"written","question":"...","expected_answer":"...","concepts":["concept name"]} — expected_answer is 1-3 sentences. "concepts" must list 1-2 specific concepts this question tests
No other section types allowed. No content sections. All questions must ONLY reference material covered in the course.
${NO_EMOJI_RULE}`;
            const userPrompt = `Final test for the course "${courseTitle}". ${questionCount} questions covering all parts of the course.
{"title":"Final Test","sections":[<${questionCount} ${finalTestType} questions>]}`;
            const tokenBudget = questionCount * 450 + 300; // 3 questions per bank × ~150 tokens each
            const completion = await grok.chat.completions.create({
                model: 'grok-4-1-fast-non-reasoning',
                max_tokens: tokenBudget,
                response_format: { type: 'json_object' },
                messages: [{ role: 'system', content: systemPrompt }, { role: 'user', content: userPrompt }]
            });
            const parsed = JSON.parse(safeJsonRepair(completion.choices[0].message.content.trim(), 'final_test'));
            if (!parsed?.sections?.length) throw new Error('Empty final test returned');
            const cur = await Posts.findByPk(postId, { attributes: ['lesson_content'] });
            if (!cur) return;
            const content = { ...cur.lesson_content, final_test: parsed };
            delete content._final_test_pending;
            await Posts.update({ lesson_content: content }, { where: { post_id: postId } });
            console.log(`[final_test] Saved final test for post ${postId} (${parsed.sections.length} questions)`);
        } catch (err) {
            console.error(`[final_test] Failed for post ${postId}:`, err.message);
            try {
                const cur = await Posts.findByPk(postId, { attributes: ['lesson_content'] });
                if (cur?.lesson_content) {
                    const content = { ...cur.lesson_content };
                    delete content._final_test_pending;
                    await Posts.update({ lesson_content: content }, { where: { post_id: postId } });
                }
            } catch {}
        }
    })();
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
    console.log(`[grok] ${model} (${tokens} tokens)`);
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
    console.log(`[grok] ${model} streaming (${tokens} tokens)`);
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
        const parsed = JSON.parse(safeJsonRepair(fullText.trim(), 'course_stream'));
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

// In-memory lock: prevents a user from triggering concurrent /generate_lesson calls
const _generatingUsers = new Set();

router.post('/generate_lesson', authenticateCheck, fileUpload.single('attachment'), standardLimiter, async (req, res) => {
    let graphNodeId = null;
    try {
        const startTime = Date.now();
        const log = (step) => console.log(`[generate_lesson] ${step} — ${Date.now() - startTime}ms`);
        const userId = req.session.user_id;
        if (_generatingUsers.has(userId)) {
            return res.status(429).json({ success: false, error: 'A lesson is already being created. Please wait.' });
        }
        _generatingUsers.add(userId);
        // Ensure lock is always released, even on early returns
        const releaseLock = () => _generatingUsers.delete(userId);
        res.on('finish', releaseLock);
        res.on('close', releaseLock);
        // Handle both JSON and multipart form data (booleans come as strings via FormData)
        const raw = req.body;
        const timeoutMs = 300000;
        var timeout = setTimeout(() => {
            if (!res.headersSent) {
                res.status(408).json({ success: false, error: 'Request timeout' });
            }
        }, timeoutMs);
        const prompt = raw.prompt;
        const difficulty = 'Advanced';
        const tone = 'Formal';
        const lessonLength = 'Long';
        const sectionLength = 'Long';
        const courseLength = null;
        const addToSubject = raw.addToSubject === 'false' || raw.addToSubject === false ? false : true;
        const feed_id = raw.feed_id;
        const channel_id = raw.channel_id;
        graphNodeId = raw.graphNodeId || null;
        const graphId = raw.graphId || null;
        const hasMembership = req.session.has_membership || false;
        // Always generate all content types — user settings are applied as frontend filters
        const includeQuiz = true;
        const includeWritten = true;
        const includeImages = true;
        // const includeCharts = false; // charts/diagrams disabled
        const includeVideo = true;
        const includeInteractive = false; // interactives disabled
        // const includeInteractive = true;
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
        log(`START "${prompt?.slice(0, 60)}"${attachmentType ? ` +${attachmentType}` : ''}`);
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
        let effectiveFeedId, effectiveChannelId, matchedNodeId, isSubject;
        let isPrivateLesson = false;
        if (graphNodeId && graphId) {
            const node = await KnowledgeNodes.findOne({ where: { node_id: graphNodeId, graph_id: graphId } });
            if (!node) { clearTimeout(timeout); return res.status(404).json({ success: false, error: 'Node not found' }); }
            if (node.post_id) { clearTimeout(timeout); return res.json({ success: true, post_id: node.post_id, existing: true }); }
            if (node.is_generating) { clearTimeout(timeout); return res.status(409).json({ success: false, error: 'Lesson is currently being created' }); }
            await KnowledgeNodes.update({ is_generating: true }, { where: { node_id: graphNodeId } });
            const graph = await KnowledgeGraphs.findByPk(graphId);
            effectiveFeedId = graph.feed_id;
            effectiveChannelId = node.topic_id;
            matchedNodeId = graphNodeId;
            isSubject = true;
            log(`Graph node: feed=${effectiveFeedId} channel=${effectiveChannelId} node=${matchedNodeId}`);
        } else if (!addToSubject) {
            // Post privately to user's own feed
            effectiveFeedId = feed_id || viewerId;
            effectiveChannelId = channel_id;
            if (!effectiveChannelId) {
                const mainChannel = await FeedChannels.findOne({ where: { feed_id: effectiveFeedId, channel_name: 'Main' }, attributes: ['channel_id'] });
                effectiveChannelId = mainChannel?.channel_id || null;
            }
            matchedNodeId = null;
            isSubject = false;
            isPrivateLesson = true;
            log(`Private lesson: feed=${effectiveFeedId} channel=${effectiveChannelId}`);
        } else {
            // Resolve the right subject/topic for this lesson
            const resolved = await resolveTopicForLesson(prompt, userId, viewerId, hasMembership, !!req.file);
            log(`Topic resolved`);
            if (resolved?.existing_post_id) {
                clearTimeout(timeout);
                log(`EXISTING LESSON — redirecting to ${resolved.existing_post_id}`);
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
            effectiveFeedId = resolved?.feed_id || feed_id;
            effectiveChannelId = resolved?.channel_id || channel_id;
            matchedNodeId = resolved?.node_id || null;
            isSubject = resolved?.is_subject || false;
            log(`Target: feed=${effectiveFeedId} channel=${effectiveChannelId}${resolved?.created ? ` (new ${resolved.created})` : ''}${matchedNodeId ? ` node=${matchedNodeId}` : ''}`);
        }
        if (!effectiveFeedId || !effectiveChannelId) {
            clearTimeout(timeout);
            if (graphNodeId) await KnowledgeNodes.update({ is_generating: false }, { where: { node_id: graphNodeId } });
            return res.status(400).json({ success: false, error: 'Could not determine where to place this lesson' });
        }
        const paragraphLength = SECTION_LENGTH_MAP[sectionLength] || '2-3 paragraphs';
        const isCourse = !!courseLength;
        const partCount = isCourse ? (COURSE_LENGTH_MAP[courseLength] || 5) : 0;
        const sectionCount = isCourse ? (LESSON_LENGTH_MAP[lessonLength] || 5) : (LESSON_LENGTH_MAP[lessonLength] || 5);
        let quizWrittenRule = '';
        if (includeQuiz && includeWritten) {
            quizWrittenRule = `- Every content section MUST be followed by at least one quiz or written question — no content section should appear without a question after it. Mix quizzes and written questions throughout`;
        } else if (includeQuiz) {
            quizWrittenRule = `- Every content section MUST be followed by at least one quiz question — no content section should appear without a quiz after it. Do NOT include written response questions`;
        } else if (includeWritten) {
            quizWrittenRule = `- Every content section MUST be followed by at least one written response question — no content section should appear without a question after it. Do NOT include multiple choice quizzes`;
        } else {
            quizWrittenRule = `- Do NOT include any quiz or written response questions`;
        }
        if (includeQuiz || includeWritten) quizWrittenRule += '\n- Quiz and written questions must ONLY test knowledge explicitly taught in sections that appear BEFORE the question — never reference concepts from later sections or content not yet covered';
        if (includeQuiz) quizWrittenRule += '\n- Each quiz section must contain a question_bank of exactly 3 different questions testing the same concept from different angles. All 3 questions must ONLY use information from preceding content sections. Each question must have exactly one correct answer and three plausible distractors that reflect realistic misunderstandings. Questions should test deeper understanding — apply concepts to new scenarios, ask "why" or "what would happen if", require combining ideas, or test common misconceptions';
        if (!includeImages) quizWrittenRule += '\n- Do NOT include any image sections';
        quizWrittenRule += '\n- Do NOT include any chart or diagram sections'; // charts/diagrams disabled
        // if (!includeCharts) quizWrittenRule += '\n- Do NOT include any chart or diagram sections';
        if (!includeVideo) quizWrittenRule += '\n- Do NOT include any video sections';
        quizWrittenRule += '\n- Do NOT include any interactive sections'; // interactives disabled
        // if (!includeInteractive) quizWrittenRule += '\n- Do NOT include any interactive sections';
        // Build filtered section types and visual mix docs
        let sectionTypesDoc = SECTION_TYPES_DOC;
        let visualMixDoc = VISUAL_MIX_DOC;
        if (!includeImages) {
            sectionTypesDoc = sectionTypesDoc.replace(/^- image:.*$/m, '');
            visualMixDoc = visualMixDoc.replace(/include at least 1 image/g, '');
        }
        // charts/diagrams disabled — strip from docs unconditionally
        sectionTypesDoc = sectionTypesDoc.replace(/^- chart:.*$/m, '').replace(/^- diagram:.*$/m, '');
        // if (!includeCharts) {
        //     sectionTypesDoc = sectionTypesDoc.replace(/^- chart:.*$/m, '');
        //     sectionTypesDoc = sectionTypesDoc.replace(/^- diagram:.*$/m, '');
        //     visualMixDoc = visualMixDoc.replace(/Add charts when data exists\. /g, '');
        //     visualMixDoc = visualMixDoc.replace(/Use diagrams for processes\. /g, '');
        // }
        if (!includeVideo) {
            sectionTypesDoc = sectionTypesDoc.replace(/^- video:.*$/m, '');
            visualMixDoc = visualMixDoc.replace(/include at least 1 image and 1 video/g, 'include at least 1 image');
            visualMixDoc = visualMixDoc.replace(/and 1 video /g, '');
        }
        // interactives disabled — strip from docs unconditionally
        sectionTypesDoc = sectionTypesDoc.replace(/^- interactive:.*$/m, '');
        visualMixDoc = visualMixDoc.replace(/Use interactive only for technical hands-on concepts \(max 1\)\. /g, '');
        // if (!includeInteractive) {
        //     sectionTypesDoc = sectionTypesDoc.replace(/^- interactive:.*$/m, '');
        //     visualMixDoc = visualMixDoc.replace(/Use interactive only for technical hands-on concepts \(max 1\)\. /g, '');
        // }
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
        disabledTypes.add('chart'); disabledTypes.add('diagram'); // charts/diagrams disabled
        // if (!includeCharts) { disabledTypes.add('chart'); disabledTypes.add('diagram'); }
        if (!includeVideo) disabledTypes.add('video');
        disabledTypes.add('interactive'); // interactives disabled
        // if (!includeInteractive) disabledTypes.add('interactive');
        const filterSections = (sections) => sections ? sections.filter(s => !disabledTypes.has(s.type)) : sections;
        // Enforce max 1 of a given type across the whole lesson/course
        const capSectionType = (lessonObj, type) => {
            let found = false;
            const cap = (sections) => {
                if (!sections) return sections;
                return sections.map(s => {
                    if (s.type !== type) return s;
                    if (!found) { found = true; return s; }
                    return null;
                }).filter(Boolean);
            };
            if (lessonObj.sections) lessonObj.sections = cap(lessonObj.sections);
            if (lessonObj.parts) {
                for (const key of Object.keys(lessonObj.parts)) {
                    if (lessonObj.parts[key]?.sections) lessonObj.parts[key].sections = cap(lessonObj.parts[key].sections);
                }
            }
            return lessonObj;
        };
        // const capInteractiveSections = (lessonObj) => capSectionType(lessonObj, 'interactive'); // interactives disabled
        // const capDiagramSections = (lessonObj) => capSectionType(lessonObj, 'diagram'); // charts/diagrams disabled
        // Move any interactive out of first position by swapping with the next non-interactive section
        const fixFirstSection = (lessonObj) => {
            const fix = (sections) => {
                if (!Array.isArray(sections) || sections.length < 2) return sections;
                if (sections[0].type !== 'interactive') return sections;
                const swapIdx = sections.findIndex((s, i) => i > 0 && s.type !== 'interactive' && s.type !== 'takeaways');
                if (swapIdx === -1) return sections;
                const result = [...sections];
                [result[0], result[swapIdx]] = [result[swapIdx], result[0]];
                return result;
            };
            if (lessonObj.sections) lessonObj.sections = fix(lessonObj.sections);
            if (lessonObj.parts) {
                for (const key of Object.keys(lessonObj.parts)) {
                    if (lessonObj.parts[key]?.sections) lessonObj.parts[key].sections = fix(lessonObj.parts[key].sections);
                }
            }
            return lessonObj;
        };
        // Ensure takeaways is always the last section in every section array
        const fixTakeawaysOrder = (lessonObj) => {
            const fix = (sections) => {
                if (!Array.isArray(sections)) return sections;
                const takeaways = sections.filter(s => s.type === 'takeaways');
                const rest = sections.filter(s => s.type !== 'takeaways');
                return takeaways.length ? [...rest, ...takeaways] : rest;
            };
            if (lessonObj.sections) lessonObj.sections = fix(lessonObj.sections);
            if (lessonObj.parts) {
                for (const key of Object.keys(lessonObj.parts)) {
                    if (lessonObj.parts[key]?.sections) lessonObj.parts[key].sections = fix(lessonObj.parts[key].sections);
                }
            }
            return lessonObj;
        };
        let lesson;
        let completion;
        if (isCourse) {
            log(`Course: ${partCount} parts, ${sectionCount} sections/part`);

            const systemPrompt = `Generate educational JSON courses. The JSON response MUST include a top-level "concepts" array — this is mandatory, not optional. ${difficulty} difficulty. Body: ${paragraphLength}, plain text, no markdown except Wikipedia links. ${quizWrittenRule}
${CONCEPTS_RULE}
Stay strictly within the practical domain of the topic — teach only what is directly relevant and useful to the learner for that subject. Do not introduce technical depth (physics, engineering, theory) unless the topic explicitly requires it. Match the content to the real-world context of the subject.
${LATEX_RULE}
${WIKIPEDIA_LINKS_RULE}
${NO_EMOJI_RULE}
${WRITING_STYLE_DOC[tone] || WRITING_STYLE_DOC.Casual}
${STRUCTURE_RULES}
${visualMixDoc}
${sectionTypesDoc}
${SOURCES_RULE}
For image and video search_query fields: use 2-4 specific words that uniquely identify the subject. Include disambiguating context (e.g. "minesweeper video game" not just "minesweeper"). Avoid generic descriptive phrases.
// Part 1 must NOT contain any diagram sections — diagrams may only appear in parts 2 onwards. (charts/diagrams disabled)
You MUST follow the exact structure in the user message — do not add or remove parts.${attachmentInstruction}`;

            // Build explicit part keys so the model knows exactly how many to generate
            const partKeys = Array.from({ length: partCount }, (_, i) => `"${i + 1}":{"title":"...","sections":[<${sectionCount} sections: mix of content, visual (image/video where appropriate), quiz — LAST section MUST be takeaways>],"sources":[]}`).join(',');
            const outlineKeys = Array.from({ length: partCount }, (_, i) => `{"part_number":${i + 1},"title":"..."}`).join(',');
            const userPrompt = `Course: "${prompt}"
{"title":"...","outline":[${outlineKeys}],"parts":{${partKeys}},"concepts":["specific concept 1","specific concept 2","..."]}`;
            const courseTokenBudget = estimateTokenBudget(sectionCount, sectionLength, partCount);
            const courseModel = 'grok-4-1-fast-non-reasoning';
            log(`Calling Grok (streaming, ${courseTokenBudget} tokens)`);
            const streamRef = await callGrokStreaming(systemPrompt, userPrompt, hasMembership, imagePayload, courseTokenBudget, courseModel);
            const firstResult = await streamRef.firstPartPromise;
            if (firstResult.type === 'partial') {
                // ── Early response: return part 1 immediately ──
                const { title, outline, part1 } = firstResult.data;
                log(`Part 1 ready: "${title}"`);
                // Resolve media for part 1 only
                part1.sections = await resolveAllSections(part1.sections, title);
                if (disabledTypes.size > 0) part1.sections = filterSections(part1.sections);
                fixFirstSection({ parts: { "1": part1 } });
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
                    includeQuiz, includeWritten, includeImages, /* includeCharts, */ includeVideo, /* includeInteractive, */
                    ...(hasMembership ? { audio_auto_generated: true } : {})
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
                    } else if (/* section.type === 'chart' || section.type === 'diagram' || section.type === 'interactive' || */ section.type === 'video') {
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
                        feed_id: effectiveFeedId,
                        channel_id: effectiveChannelId,
                        poster_id: null,
                        title: title || 'Untitled Course',
                        content: contentUrl,
                        text_body: textBody,
                        is_lesson: true,
                        is_private: isPrivateLesson,
                        lesson_content: partialLesson,
                        rank_hotness: 0.1,
                        boost_amount: 1.0
                    }),
                    Promise.all([
                        Feeds.increment('post_count', { by: 1, where: { feed_id: effectiveFeedId } }),
                        FeedChannels.increment('post_count', { by: 1, where: { channel_id: effectiveChannelId } }),
                        viewerId !== effectiveFeedId ? Feeds.increment('post_count', { by: 1, where: { feed_id: viewerId } }) : null
                    ]),
                    Feeds.findByPk(effectiveFeedId, { attributes: ['feed_name', 'feed_photo', 'is_group'] }),
                    FeedChannels.findByPk(effectiveChannelId, { attributes: ['channel_name'] })
                ]);
                log(`Response sent (part 1)`);
                res.status(201).json({
                    success: true,
                    post_id: postId,
                    title: title || 'Untitled Lesson',
                    feed_id: effectiveFeedId,
                    feed_name: feedRecord?.feed_name,
                    feed_photo: feedRecord?.feed_photo || null,
                    channel_id: effectiveChannelId,
                    channel_name: channelRecord?.channel_name,
                    is_subject: feedRecord?.is_group || false,
                    is_private: isPrivateLesson
                });
                // Update graph node progress if from knowledge graph
                if (graphNodeId) {
                    await KnowledgeNodes.update({ post_id: postId, is_generating: false }, { where: { node_id: graphNodeId } });
                    await UserNodeProgress.upsert({ progress_id: v4(), user_id: userId, node_id: graphNodeId, graph_id: graphId, status: 'in_progress' });
                }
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
                                fixFirstSection({ parts: { [String(lastProcessed)]: nextPart } });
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
                            fixFirstSection({ parts: { [key]: fullParsed.parts[key] } });
                            content.parts[key] = fullParsed.parts[key];
                        }
                        content.outline = fullParsed.outline || content.outline;
                        delete content._streaming;
                        content._final_test_pending = true;
                        // capInteractiveSections(content); // interactives disabled
                        // capDiagramSections(content); // charts/diagrams disabled
                        fixFirstSection(content);
                        fixTakeawaysOrder(content);
                        // const courseHasInteractive = Object.values(content.parts || {}).some(p =>
                        //     (p?.sections || []).some(s => s.type === 'interactive')
                        // );
                        // if (courseHasInteractive) content._interactive_pending = true;
                        // const courseHasDiagram = Object.values(content.parts || {}).some(p =>
                        //     (p?.sections || []).some(s => s.type === 'diagram' && !s.html && !s.url)
                        // );
                        // if (courseHasDiagram) content._diagram_pending = true;
                        await Posts.update({ lesson_content: content }, { where: { post_id: postId } });
                        log(`[bg] Course complete`);
                        // if (courseHasInteractive) {
                        //     generateInteractiveSectionsBackground(postId, content.title || '');
                        // }
                        // if (courseHasDiagram) {
                        //     generateDiagramSectionsBackground(postId, content.title || '');
                        // }
                        generateFinalTestBackground(postId, title, partCount, includeQuiz, includeWritten, difficulty, paragraphLength, tone, sessionData.has_membership);
                        if (usage) {
                            await trackUsage({ usage: { prompt_tokens: usage.prompt_tokens, completion_tokens: usage.completion_tokens } }, sessionData);
                        }
                        if (sessionData.has_membership) {
                            generateLessonAudio(postId, content, content.title || '').catch(err =>
                                console.error(`[lesson_audio_bg] Course audio failed for ${postId}:`, err.message)
                            );
                        }
                        if (sessionData.has_membership) {
                            generateLessonFlashcards(postId, content, content.title || '').catch(err =>
                                console.error(`[lesson_flashcards_bg] Course flashcards failed for ${postId}:`, err.message)
                            );
                        }
                        resolveSourcesBackground(postId, title, true);
                        extractAndStoreConceptsBackground(postId, content, effectiveChannelId);
                        linkLessonToGraphNode(postId, effectiveChannelId, matchedNodeId, title);
                        // Populate widget bank for this lesson in the background
                        getGenerateLessonWidgetBank().then(fn => fn(
                            postId, content, effectiveFeedId, effectiveChannelId,
                            feedRecord?.feed_name || '', channelRecord?.channel_name || '',
                            feedRecord?.category || null
                        )).catch(err => console.error('[widget_bank_bg] course:', err.message));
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
            log('Full response (no early extraction)');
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
            // lesson.includeCharts = includeCharts;
            lesson.includeVideo = includeVideo;
            // lesson.includeInteractive = includeInteractive;
            if (!lesson.final_test) lesson.final_test = null;
            const generatedPartKeys = Object.keys(lesson.parts || {});
            log(`Parsed: "${lesson.title}" (${generatedPartKeys.length} parts)`);
        } else {
            const lessonModel = 'grok-4-1-fast-non-reasoning';
            log(`Flat lesson: ${sectionCount} sections`);
            const systemPrompt = `Generate educational JSON lessons. The JSON response MUST include a top-level "concepts" array — this is mandatory, not optional. ${difficulty} difficulty. Body: ${paragraphLength}, plain text, no markdown except Wikipedia links. ${quizWrittenRule}
${CONCEPTS_RULE}
Stay strictly within the practical domain of the topic — teach only what is directly relevant and useful to the learner for that subject. Do not introduce technical depth (physics, engineering, theory) unless the topic explicitly requires it. Match the content to the real-world context of the subject.
${LATEX_RULE}
${WIKIPEDIA_LINKS_RULE}
${NO_EMOJI_RULE}
${WRITING_STYLE_DOC[tone] || WRITING_STYLE_DOC.Casual}
${STRUCTURE_RULES}
${visualMixDoc}
${sectionTypesDoc}
${SOURCES_RULE}
For image and video search_query fields: use 2-4 specific words that uniquely identify the subject. Include disambiguating context (e.g. "minesweeper video game" not just "minesweeper"). Avoid generic descriptive phrases.
further_learning: include 3-5 topics the learner could explore next to deepen or broaden their understanding. Each needs a short title and a 1-2 sentence description of what it covers and why it follows naturally from this lesson.${attachmentInstruction}`;

            const userPrompt = `"${prompt}"
{"title":"...","sections":[<${sectionCount} sections: mix of content, visual (image/video where appropriate), quiz — LAST section MUST be takeaways>],"sources":[],"further_learning":[{"title":"...","description":"..."}],"concepts":["specific concept 1","specific concept 2","..."]}`;

            const lessonTokenBudget = estimateTokenBudget(sectionCount, sectionLength, 0);
            log(`Calling Grok (${lessonTokenBudget} tokens)`);
            ({ parsed: lesson, completion } = await callGrok(systemPrompt, userPrompt, hasMembership, imagePayload, lessonTokenBudget, lessonModel));
            log(`Parsed: "${lesson.title}" (${lesson.sections?.length} sections, ${lesson.concepts?.length || 0} concepts)`);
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
        }
        // capInteractiveSections(lesson); // interactives disabled
        // capDiagramSections(lesson); // charts/diagrams disabled
        fixFirstSection(lesson);
        fixTakeawaysOrder(lesson);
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
            // } else if (section.type === 'chart') {
            //     htmlParts.push(`<p><strong>[Chart: ${section.title || 'Untitled'}]</strong></p>`);
            } else if (section.type === 'image') {
                if (section.url) {
                    htmlParts.push(`<img src="${section.url}" alt="${section.alt || section.title || ''}" style="max-width:100%;height:auto;" />`);
                } else {
                    htmlParts.push(`<p><strong>[Image: ${section.title || 'Untitled'}]</strong></p>`);
                }
            } else if (section.type === 'video') {
                htmlParts.push(`<p><strong>[Video: ${section.title || 'Untitled'}]</strong></p>`);
            // } else if (section.type === 'diagram') {
            //     htmlParts.push(`<p><strong>[Diagram: ${section.title || 'Untitled'}]</strong></p>`);
            // } else if (section.type === 'interactive') {
            //     htmlParts.push(`<p><strong>[Interactive: ${section.title || 'Untitled'}]</strong></p>`);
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
        // Create post + fetch feed/channel names in parallel
        if (hasMembership) lesson.audio_auto_generated = true;
        // const hasInteractive = (lesson.sections || []).some(s => s.type === 'interactive');
        // if (hasInteractive) lesson._interactive_pending = true;
        // const hasDiagram = (lesson.sections || []).some(s => s.type === 'diagram' && !s.html && !s.url);
        // if (hasDiagram) lesson._diagram_pending = true;
        const postId = v4();
        const [,, feedRecord, channelRecord] = await Promise.all([
            Posts.create({
                post_id: postId,
                feed_id: effectiveFeedId,
                channel_id: effectiveChannelId,
                poster_id: null,
                title: lesson.title || (isCourse ? 'Untitled Course' : 'Untitled Lesson'),
                content: contentUrl,
                text_body: textBody,
                is_lesson: true,
                is_private: isPrivateLesson,
                lesson_content: lesson,
                rank_hotness: 0.1,
                boost_amount: 1.0
            }),
            Promise.all([
                Feeds.increment('post_count', { by: 1, where: { feed_id: effectiveFeedId } }),
                FeedChannels.increment('post_count', { by: 1, where: { channel_id: effectiveChannelId } }),
                !isPrivateLesson && viewerId !== effectiveFeedId ? Feeds.increment('post_count', { by: 1, where: { feed_id: viewerId } }) : null,
                trackUsage(completion, req.session)
            ]),
            Feeds.findByPk(effectiveFeedId, { attributes: ['feed_name', 'feed_photo', 'is_group'] }),
            FeedChannels.findByPk(effectiveChannelId, { attributes: ['channel_name'] })
        ]);
        log(`DONE`);
        res.status(201).json({
            success: true,
            post_id: postId,
            feed_id: effectiveFeedId,
            feed_name: feedRecord?.feed_name,
            feed_photo: feedRecord?.feed_photo || null,
            channel_id: effectiveChannelId,
            channel_name: channelRecord?.channel_name,
            is_subject: feedRecord?.is_group || false,
            is_private: isPrivateLesson,
            title: lesson.title || (isCourse ? 'Untitled Course' : 'Untitled Lesson'),
            poster_id: null
        });
        // Update graph node progress if from knowledge graph
        if (graphNodeId) {
            await KnowledgeNodes.update({ post_id: postId, is_generating: false }, { where: { node_id: graphNodeId } });
            await UserNodeProgress.upsert({ progress_id: v4(), user_id: userId, node_id: graphNodeId, graph_id: graphId, status: 'in_progress' });
        }
        // if (hasInteractive) {
        //     generateInteractiveSectionsBackground(postId, lesson.title || '');
        // }
        // if (hasDiagram) {
        //     generateDiagramSectionsBackground(postId, lesson.title || '');
        // }
        if (hasMembership) {
            generateLessonAudio(postId, lesson, lesson.title || '').catch(err =>
                console.error(`[lesson_audio_bg] Flat lesson audio failed for ${postId}:`, err.message)
            );
        }
        if (hasMembership) {
            generateLessonFlashcards(postId, lesson, lesson.title || '').catch(err =>
                console.error(`[lesson_flashcards_bg] Flat lesson flashcards failed for ${postId}:`, err.message)
            );
        }
        resolveSourcesBackground(postId, lesson.title || '', false);
        extractAndStoreConceptsBackground(postId, lesson, effectiveChannelId);
        linkLessonToGraphNode(postId, effectiveChannelId, matchedNodeId, lesson.title || '');
        // Populate widget bank for this lesson in the background
        getGenerateLessonWidgetBank().then(fn => fn(
            postId, lesson, effectiveFeedId, effectiveChannelId,
            feedRecord?.feed_name || '', channelRecord?.channel_name || '',
            feedRecord?.category || null
        )).catch(err => console.error('[widget_bank_bg] flat lesson:', err.message));
    } catch (error) {
        clearTimeout(timeout);
        // Clear generating lock on graph node if applicable
        if (graphNodeId) {
            await KnowledgeNodes.update({ is_generating: false }, { where: { node_id: graphNodeId } }).catch(() => {});
        }
        console.error(new Date().toISOString(), '/generate_lesson error:', error);
        if (!res.headersSent) {
            res.status(500).json({ success: false, error: error.message });
        }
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
        // Complete knowledge graph node and unlock dependents
        const linkedNode = await KnowledgeNodes.findOne({ where: { post_id: postId } });
        if (linkedNode) {
            await UserNodeProgress.update(
                { status: 'completed', completed_at: new Date(), score: score || null },
                { where: { user_id: userId, node_id: linkedNode.node_id } }
            );
            const allNodes = await KnowledgeNodes.findAll({ where: { graph_id: linkedNode.graph_id } });
            const allProgress = await UserNodeProgress.findAll({ where: { user_id: userId, graph_id: linkedNode.graph_id } });
            const progressByNode = {};
            for (const p of allProgress) progressByNode[p.node_id] = p.status;
            for (const dep of allNodes) {
                if (!Array.isArray(dep.prerequisites) || !dep.prerequisites.includes(linkedNode.node_id)) continue;
                const allPrereqsMet = dep.prerequisites.every(pid => progressByNode[pid] === 'completed');
                if (allPrereqsMet) {
                    await UserNodeProgress.update({ status: 'available' }, { where: { user_id: userId, node_id: dep.node_id, status: 'locked' } });
                }
            }
        }
        // Record completion in lesson history
        await UserLessonHistory.create({
            history_id: v4(),
            user_id: userId,
            post_id: postId,
            node_id: linkedNode?.node_id || null,
            graph_id: linkedNode?.graph_id || null,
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

router.post('/regenerate_lesson/:postId', authenticateCheck, standardLimiter, async (req, res) => {
    try {
        const { postId } = req.params;
        const userId = req.session.user_id;
        if (!userId) return res.status(401).json({ success: false, error: 'Not authenticated' });
        const siteRole = await getSiteRole(userId);
        if (!isSiteMod(siteRole)) return res.status(403).json({ success: false, error: 'Not authorized' });

        const post = await Posts.findByPk(postId);
        if (!post || !post.is_lesson) return res.status(404).json({ success: false, error: 'Lesson not found' });

        const lc = post.lesson_content || {};
        const title = post.title || '';
        const feedId = post.feed_id;
        const channelId = post.channel_id;
        const hasMembership = req.session.has_membership || false;

        // Extract stored settings with sensible defaults
        const difficulty = lc.difficulty || 'Beginner';
        const sectionLength = Object.keys(SECTION_LENGTH_MAP).find(k => SECTION_LENGTH_MAP[k] === lc.section_length) || 'Medium';
        const paragraphLength = SECTION_LENGTH_MAP[sectionLength];
        const isCourse = lc.is_course === true;
        const partCount = isCourse ? (lc.part_count || 3) : 0;
        const sectionCount = LESSON_LENGTH_MAP['Medium'];
        const includeQuiz = lc.includeQuiz !== false;
        const includeWritten = lc.includeWritten !== false;
        const includeImages = lc.includeImages !== false;
        const includeVideo = lc.includeVideo !== false;

        // Clear all associated lesson data
        await Promise.all([
            CourseProgress.destroy({ where: { post_id: postId } }),
            LessonConcepts.destroy({ where: { post_id: postId } }),
            LessonConversations.destroy({ where: { post_id: postId } }),
            LessonScores.destroy({ where: { post_id: postId } }),
            LessonSections.destroy({ where: { post_id: postId } }),
        ]);

        // Reset lesson_content to streaming state so the frontend shows a spinner
        await Posts.update({ lesson_content: { _streaming: true, title } }, { where: { post_id: postId } });

        // Respond immediately — generation continues in background
        res.json({ success: true });

        (async () => {
            const log = (...args) => console.log(`[regenerate_lesson:${postId}]`, ...args);
            try {
                // Build prompt rules (same logic as /generate_lesson)
                let quizWrittenRule = '';
                if (includeQuiz && includeWritten) {
                    quizWrittenRule = `- Every content section MUST be followed by at least one quiz or written question — no content section should appear without a question after it. Mix quizzes and written questions throughout`;
                } else if (includeQuiz) {
                    quizWrittenRule = `- Every content section MUST be followed by at least one quiz question — no content section should appear without a quiz after it. Do NOT include written response questions`;
                } else if (includeWritten) {
                    quizWrittenRule = `- Every content section MUST be followed by at least one written response question — no content section should appear without a question after it. Do NOT include multiple choice quizzes`;
                } else {
                    quizWrittenRule = `- Do NOT include any quiz or written response questions`;
                }
                if (includeQuiz || includeWritten) quizWrittenRule += '\n- Quiz and written questions must ONLY test knowledge explicitly taught in sections that appear BEFORE the question';
                if (includeQuiz) quizWrittenRule += '\n- Each quiz section must contain a question_bank of exactly 3 different questions testing the same concept from different angles';
                if (!includeImages) quizWrittenRule += '\n- Do NOT include any image sections';
                quizWrittenRule += '\n- Do NOT include any chart or diagram sections';
                quizWrittenRule += '\n- Do NOT include any interactive sections';
                if (!includeVideo) quizWrittenRule += '\n- Do NOT include any video sections';

                let sectionTypesDoc = SECTION_TYPES_DOC;
                let visualMixDoc = VISUAL_MIX_DOC;
                if (!includeImages) sectionTypesDoc = sectionTypesDoc.replace(/^- image:.*$/m, '');
                sectionTypesDoc = sectionTypesDoc.replace(/^- chart:.*$/m, '').replace(/^- diagram:.*$/m, '').replace(/^- interactive:.*$/m, '');
                if (!includeVideo) sectionTypesDoc = sectionTypesDoc.replace(/^- video:.*$/m, '');
                sectionTypesDoc = sectionTypesDoc.replace(/\n{2,}/g, '\n').trim();
                visualMixDoc = visualMixDoc.replace(/\s{2,}/g, ' ').trim();

                const disabledTypes = new Set(['chart', 'diagram', 'interactive']);
                if (!includeImages) disabledTypes.add('image');
                if (!includeVideo) disabledTypes.add('video');
                const filterSections = (sections) => sections ? sections.filter(s => !disabledTypes.has(s.type)) : sections;
                const fixTakeawaysOrder = (lessonObj) => {
                    const fix = (sections) => {
                        if (!Array.isArray(sections)) return sections;
                        const takeaways = sections.filter(s => s.type === 'takeaways');
                        const rest = sections.filter(s => s.type !== 'takeaways');
                        return takeaways.length ? [...rest, ...takeaways] : rest;
                    };
                    if (lessonObj.sections) lessonObj.sections = fix(lessonObj.sections);
                    if (lessonObj.parts) {
                        for (const key of Object.keys(lessonObj.parts)) {
                            if (lessonObj.parts[key]?.sections) lessonObj.parts[key].sections = fix(lessonObj.parts[key].sections);
                        }
                    }
                    return lessonObj;
                };

                const tone = 'Casual';
                const baseSystemPrompt = `${difficulty} difficulty. Body: ${paragraphLength}, plain text, no markdown except Wikipedia links. ${quizWrittenRule}
${CONCEPTS_RULE}
Stay strictly within the practical domain of the topic.
${LATEX_RULE}
${WIKIPEDIA_LINKS_RULE}
${NO_EMOJI_RULE}
${WRITING_STYLE_DOC[tone]}
${STRUCTURE_RULES}
${visualMixDoc}
${sectionTypesDoc}
${SOURCES_RULE}
For image and video search_query fields: use 2-4 specific words that uniquely identify the subject.`;

                let lesson;
                let completion;
                const lessonModel = 'grok-4-1-fast-non-reasoning';

                if (isCourse) {
                    log(`Course: ${partCount} parts, ${sectionCount} sections/part`);
                    const systemPrompt = `Generate educational JSON courses. The JSON response MUST include a top-level "concepts" array — this is mandatory, not optional. ${baseSystemPrompt}
You MUST follow the exact structure in the user message — do not add or remove parts.`;
                    const partKeys = Array.from({ length: partCount }, (_, i) => `"${i + 1}":{"title":"...","sections":[<${sectionCount} sections: mix of content, visual (image/video where appropriate), quiz — LAST section MUST be takeaways>],"sources":[]}`).join(',');
                    const outlineKeys = Array.from({ length: partCount }, (_, i) => `{"part_number":${i + 1},"title":"..."}`).join(',');
                    const userPrompt = `Course: "${title}"
{"title":"...","outline":[${outlineKeys}],"parts":{${partKeys}},"concepts":["specific concept 1","specific concept 2","..."]}`;
                    const courseTokenBudget = estimateTokenBudget(sectionCount, sectionLength, partCount);
                    log(`Calling Grok course (${courseTokenBudget} tokens)`);
                    ({ parsed: lesson, completion } = await callGrok(systemPrompt, userPrompt, hasMembership, null, courseTokenBudget, lessonModel));
                    // Resolve all parts
                    const resolvePromises = [];
                    if (lesson.parts) {
                        for (const key of Object.keys(lesson.parts)) {
                            if (lesson.parts[key]?.sections) {
                                resolvePromises.push(resolveAllSections(lesson.parts[key].sections, title).then(s => {
                                    lesson.parts[key].sections = filterSections(s);
                                }));
                            }
                        }
                    }
                    await Promise.all(resolvePromises);
                    lesson.is_course = true;
                    lesson.part_count = partCount;
                    lesson.difficulty = difficulty;
                    lesson.section_length = paragraphLength;
                    lesson.includeQuiz = includeQuiz;
                    lesson.includeWritten = includeWritten;
                    lesson.includeImages = includeImages;
                    lesson.includeVideo = includeVideo;
                    lesson._final_test_pending = true;
                    fixTakeawaysOrder(lesson);
                } else {
                    log(`Flat lesson: ${sectionCount} sections`);
                    const systemPrompt = `Generate educational JSON lessons. The JSON response MUST include a top-level "concepts" array — this is mandatory, not optional. ${baseSystemPrompt}
further_learning: include 3-5 topics the learner could explore next to deepen or broaden their understanding. Each needs a short title and a 1-2 sentence description.`;
                    const userPrompt = `"${title}"
{"title":"...","sections":[<${sectionCount} sections: mix of content, visual (image/video where appropriate), quiz — LAST section MUST be takeaways>],"sources":[],"further_learning":[{"title":"...","description":"..."}],"concepts":["specific concept 1","specific concept 2","..."]}`;
                    const lessonTokenBudget = estimateTokenBudget(sectionCount, sectionLength, 0);
                    log(`Calling Grok flat (${lessonTokenBudget} tokens)`);
                    ({ parsed: lesson, completion } = await callGrok(systemPrompt, userPrompt, hasMembership, null, lessonTokenBudget, lessonModel));
                    if (lesson.sections) lesson.sections = filterSections(await resolveAllSections(lesson.sections, title));
                    lesson.difficulty = difficulty;
                    lesson.section_length = paragraphLength;
                    lesson.includeQuiz = includeQuiz;
                    lesson.includeWritten = includeWritten;
                    lesson.includeImages = includeImages;
                    lesson.includeVideo = includeVideo;
                    if (hasMembership) lesson.audio_auto_generated = true;
                    fixTakeawaysOrder(lesson);
                }

                log(`Parsed: "${lesson.title}"`);
                await Posts.update(
                    { title: lesson.title || title, lesson_content: lesson },
                    { where: { post_id: postId } }
                );

                if (completion) await trackUsage(completion, req.session).catch(() => {});

                const [feedRecord, channelRecord] = await Promise.all([
                    Feeds.findByPk(feedId, { attributes: ['feed_name', 'feed_photo', 'category'] }),
                    FeedChannels.findByPk(channelId, { attributes: ['channel_name'] }),
                ]);
                resolveSourcesBackground(postId, lesson.title || title, isCourse);
                extractAndStoreConceptsBackground(postId, lesson, channelId);
                if (hasMembership) {
                    generateLessonAudio(postId, lesson, lesson.title || title).catch(err =>
                        console.error(`[regenerate_lesson] audio failed for ${postId}:`, err.message)
                    );
                    generateLessonFlashcards(postId, lesson, lesson.title || title).catch(err =>
                        console.error(`[regenerate_lesson] flashcards failed for ${postId}:`, err.message)
                    );
                }
                getGenerateLessonWidgetBank().then(fn => fn(
                    postId, lesson, feedId, channelId,
                    feedRecord?.feed_name || '', channelRecord?.channel_name || '',
                    feedRecord?.category || null
                )).catch(err => console.error('[regenerate_lesson] widget_bank:', err.message));
                if (isCourse) generateFinalTestBackground(postId, title, partCount, includeQuiz, includeWritten, difficulty, paragraphLength, tone, hasMembership);
                log(`DONE`);
            } catch (err) {
                console.error(`[regenerate_lesson:${postId}] error:`, err);
                await Posts.update(
                    { lesson_content: { _error: 'Regeneration failed', title } },
                    { where: { post_id: postId } }
                ).catch(() => {});
            }
        })();
    } catch (error) {
        console.error('/regenerate_lesson error:', error);
        if (!res.headersSent) res.status(500).json({ success: false, error: error.message });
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

export { SECTION_TYPES_DOC, VISUAL_MIX_DOC, STRUCTURE_RULES, CONCEPTS_RULE, sectionSchemaExamples, callGrok, fetchOpenverseImage, resolveAllSections, extractAndStoreConceptsBackground, generateLessonAudio, generateLessonFlashcards /*, generateInteractiveSectionsBackground, generateDiagramSectionsBackground */ };
export default router;