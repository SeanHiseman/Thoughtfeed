import { v4 } from 'uuid';
import { Op } from 'sequelize';
import sequelize from '../../databaseSetup.js';
import { Feeds, FeedChannels, Followers, KnowledgeGraphs, KnowledgeNodes, Posts } from '../../models/relationships.js';
import { conceptSlug } from './concepts.js';
import { fetchSubjectPhoto } from './images.js';
import { callGrok, logTokenCost } from './api.js';
import { getCreateGraphForFeed, getGenerateGraphLessons } from './lazyImports.js';

/**
 * Resolve where a lesson prompt belongs in the subject/topic hierarchy.
 * Returns { feed_id, channel_id, feed_name, channel_name, node_id, is_subject, created }.
 * If an existing lesson already covers the prompt, returns { existing_post_id } instead.
 */
const resolveTopicForLesson = async (prompt, userId, viewerId, grok, hasMembership, hasAttachment = false, isPrivateSubject = false, attachmentHint = null, imageAttachment = null) => {
    const _resolveStart = Date.now();
    const log = (step) => console.log(`[resolve] ${step} — ${Date.now() - _resolveStart}ms`);
    const promptLower = prompt.toLowerCase().trim();
    let _classifyUsage = null;
    let _totalCostTicks = 0;
    log(`START prompt="${prompt.slice(0, 60)}"`);
    // 1. Get all public subjects + any private ones the user follows
    const followedRows = await Followers.findAll({
        where: { follower_id: viewerId },
        attributes: ['feed_id'],
        raw: true
    });
    log(`Followers.findAll done (${followedRows.length} rows)`);
    const followedFeedIds = new Set(followedRows.map(r => r.feed_id));
    const subjects = await Feeds.findAll({
        where: {
            is_group: true,
            ...(isPrivateSubject
                ? { feed_owner: userId, type: 'private' }
                : {
                    [Op.or]: [
                        { type: 'public' },
                        ...(followedFeedIds.size ? [{ feed_id: { [Op.in]: [...followedFeedIds] } }] : [])
                    ]
                })
        },
        attributes: ['feed_id', 'feed_name', 'description', 'type'],
        raw: true
    });
    log(`Feeds.findAll done (${subjects.length} subjects)`);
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
    log(`FeedChannels.findAll done (${allTopics.length} topics)`);
    // Broad search for existing lessons in the Posts table (skip when materials are attached)
    if (!hasAttachment) {
        log(`findExistingLessonBroad...`);
        const existing = await findExistingLessonBroad(prompt);
        if (existing) {
            const feedId = existing.feed_id;
            const feed = await Feeds.findByPk(feedId, { attributes: ['type', 'is_group'] });
            if (feed?.type === 'private' && !followedFeedIds.has(feedId)) {
                //log(`Existing lesson found in private feed but user is not following — skipping`);
            } else {
                if (!followedFeedIds.has(feedId) && feed?.is_group) {
                    await Followers.findOrCreate({
                        where: { follower_id: viewerId, feed_id: feedId },
                        defaults: { follow_id: v4(), follower_id: viewerId, feed_id: feedId }
                    });
                    await Feeds.increment('follower_count', { by: 1, where: { feed_id: feedId } });
                    followedFeedIds.add(feedId);
                    //log(`Auto-followed subject ${feedId} and returning existing lesson`);
                } else {
                    //log(`RESULT: existing lesson ${existing.post_id} ("${existing.title}") found via broad search`);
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
        //log(`Auto-followed subject ${feedId}`);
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
    if (bestMatch) log(`String topic match: "${bestMatch.channel_name}" (score=${bestScore.toFixed(2)})`);
    else log(`No string topic match`);
    // 4. If no fast match, try matching against subject names
    // ALL meaningful subject words must appear in the prompt
    if (!bestMatch) {
        for (const subject of subjects) {
            const subjectContentWords = meaningfulWords(subject.feed_name);
            if (subjectContentWords.length === 0) continue;
            const overlap = subjectContentWords.filter(w => promptContentWords.includes(w));
            if (overlap.length === subjectContentWords.length) {
                bestMatch = { feed_id: subject.feed_id, feed_name: subject.feed_name, needsTopicResolution: true };
                //log(`Subject name match: "${subject.feed_name}" (${overlap.join(', ')} matched)`);
                break;
            }
        }
    }
    // 5. If still no match, use AI to classify — but only into genuinely matching subjects
    if (!bestMatch && subjects.length > 0) {
        log(`No string match — calling AI classifier`);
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
                    { role: 'user', content: `Prompt: "${prompt}"${attachmentHint ? `\n\nAttachment content:\n${attachmentHint}` : ''}\n\nExisting subjects and topics:\n${subjectList}` }
                ]
            });
            const classified = JSON.parse(classifyCompletion.choices[0].message.content.trim());
            _totalCostTicks += classifyCompletion.usage?.cost_in_usd_ticks || 0;
            logTokenCost('topic classifier', classifyCompletion.usage);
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
    //if (!bestMatch) log('No match found in existing subjects/topics');
    // 6. If matched a topic, check for existing lesson (duplicate detection)
    if (bestMatch?.channel_id) {
        const subject = subjects.find(s => s.feed_id === bestMatch.feed_id);
        // Private feed check — user must already be following
        if (subject?.type === 'private' && !followedFeedIds.has(bestMatch.feed_id)) {
            //log(`Matched topic in private feed "${subject.feed_name}" but user is not following — skipping`);
            bestMatch = null;
        } else {
            const existing = await findExistingLesson(prompt, bestMatch.channel_id);
            if (existing) {
                await ensureFollowing(bestMatch.feed_id);
                //log(`RESULT: existing lesson ${existing.post_id} in topic "${bestMatch.channel_name}"`);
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
                        //log(`RESULT: existing node lesson ${match.post_id} ("${match.title}")`);
                        return { existing_post_id: match.post_id, feed_id: bestMatch.feed_id, channel_id: bestMatch.channel_id };
                    }
                    node_id = match.node_id;
                    //log(`Matched graph node "${match.title}" (no lesson yet)`);
                }
            }
            await ensureFollowing(bestMatch.feed_id);
            //log(`RESULT: generate in topic "${bestMatch.channel_name}" (subject="${subject?.feed_name}")${node_id ? ` node=${node_id}` : ''}`);
            return {
                feed_id: bestMatch.feed_id, channel_id: bestMatch.channel_id,
                feed_name: subject?.feed_name, channel_name: bestMatch.channel_name,
                node_id, graph_id: graph?.graph_id || null, is_subject: true, _classifyUsage, _totalCostTicks
            };
        }
    }
    // 7. If matched a subject but needs a new topic
    if (bestMatch?.needsTopicResolution) {
        // Private feed check — user must already be following
        const matchedSubjectForTopic = subjects.find(s => s.feed_id === bestMatch.feed_id);
        if (matchedSubjectForTopic?.type === 'private' && !followedFeedIds.has(bestMatch.feed_id)) {
            //log(`Matched subject "${bestMatch.feed_name}" is private and user is not following — creating new subject instead`);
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
                    const { parsed, completion } = await callGrok({
                        client: grok,
                        systemPrompt: `You are an expert curriculum designer. An existing knowledge graph for "${bestMatch.feed_name}" has these nodes: ${existingNodesSummary}.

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
                        userPrompt: `Add nodes for topic "${topicName}" to the ${bestMatch.feed_name} knowledge graph`,
                        maxTokensOverride: 4096
                    });
                    _totalCostTicks += completion.usage?.cost_in_usd_ticks || 0;
                    logTokenCost('graph expansion', completion.usage);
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
                        // Generate lessons for the new nodes in background
                        const generateGraphLessons = await getGenerateGraphLessons();
                        generateGraphLessons(existingGraph.graph_id, bestMatch.feed_id, grok, []);
                    }
                } else {
                    // No graph yet — create one for the whole subject, then generate all lessons
                    const allTopics = await FeedChannels.findAll({
                        where: { feed_id: bestMatch.feed_id, channel_name: { [Op.ne]: 'Main' } },
                        attributes: ['channel_id', 'channel_name'],
                        order: [['display_order', 'ASC']]
                    });
                    const createGraph = await getCreateGraphForFeed();
                    const graphResult = await createGraph(bestMatch.feed_id, bestMatch.feed_name, allTopics, grok, hasMembership);
                    const generateGraphLessons = await getGenerateGraphLessons();
                    generateGraphLessons(graphResult.graph_id, bestMatch.feed_id, grok, []);
                }
            } catch (err) {
                console.error(`[resolve] Graph expansion failed for "${topicName}":`, err.message);
            }
        })();
        await ensureFollowing(bestMatch.feed_id);
        //log(`RESULT: created topic "${topicName}" in subject "${bestMatch.feed_name}"`);
        return {
            feed_id: bestMatch.feed_id, channel_id: newChannel.channel_id,
            feed_name: bestMatch.feed_name, channel_name: topicName,
            is_subject: true, created: 'topic', _classifyUsage, _totalCostTicks
        };
    }
    // 8. No match at all — create a new subject with a full set of topics
    try {
        //log('Creating new subject via AI classification');
        // Build user message — include attachment content so the subject name reflects the material
        let classifyUserContent;
        if (imageAttachment?.base64 && imageAttachment?.mime) {
            classifyUserContent = [
                { type: 'image_url', image_url: { url: `data:${imageAttachment.mime};base64,${imageAttachment.base64}` } },
                { type: 'text', text: `The user wants a lesson about: "${prompt}". Based on the attached image, determine the academic subject and topics.` }
            ];
        } else if (attachmentHint) {
            classifyUserContent = `The user wants a lesson about: "${prompt}".\n\nDocument content:\n${attachmentHint}`;
        } else {
            classifyUserContent = `"${prompt}"`;
        }
        const classifyCompletion = await grok.chat.completions.create({
            model: 'grok-4-1-fast-non-reasoning',
            max_tokens: 512,
            response_format: { type: 'json_object' },
            messages: [
                { role: 'system', content: `Given a lesson prompt (and optionally an attached document or image), determine the subject name and topics.

Subject name rules:
- MUST be 60 characters or fewer (hard limit — truncate if needed)
- When a document is attached: name the subject after the specific document described — NOT the broad academic field."
- Without attachment: use a concise, descriptive name for the specific topic

Topics rules:
- When a document is attached: generate only 3-5 topics that reflect sections or themes actually present in the document — do not invent topics outside its scope
- Without attachment: generate a full progression of topics for the subject (up to 8)
- Topic names MUST be 1-3 words, max 28 characters

Return JSON: {"subject":"specific name max 60 chars","topics":["Topic 1","Topic 2",...],"promptTopic":"the topic from the list that best fits the prompt"}` },
                { role: 'user', content: classifyUserContent }
            ]
        });
        const classified = JSON.parse(classifyCompletion.choices[0].message.content.trim());
        _totalCostTicks += classifyCompletion.usage?.cost_in_usd_ticks || 0;
        logTokenCost('subject classifier', classifyCompletion.usage);
        let feedName = (classified.subject || prompt).slice(0, 60);
        // Ensure no name collision with existing subjects (private URLs are name-based)
        const nameConflict = await Feeds.findOne({ where: { feed_name: feedName, is_group: true }, attributes: ['feed_id'] });
        if (nameConflict) {
            // Prefer meaningful words from attachment content; fall back to prompt words; last resort 'My Notes'
            let disambig = '';
            const disambigSource = attachmentHint || prompt;
            const cleanWords = disambigSource.replace(/[^a-zA-Z0-9 ]/g, ' ').trim().split(/\s+/)
                .filter(w => w.length >= 4 && !STOP_WORDS.has(w.toLowerCase()) && !feedName.toLowerCase().includes(w.toLowerCase()));
            disambig = cleanWords.slice(0, 3).join(' ');
            feedName = `${feedName} (${disambig || 'My Notes'})`.slice(0, 60);
        }
        const topicNames = Array.isArray(classified.topics) ? classified.topics.slice(0, 8) : [];
        const promptTopic = (classified.promptTopic || topicNames[0] || prompt).slice(0, 25);
        // Ensure the prompt's topic is in the list
        if (!topicNames.some(t => t.toLowerCase() === promptTopic.toLowerCase())) {
            topicNames.push(promptTopic);
        }
        const newFeedId = v4();
        await Feeds.create({
            feed_id: newFeedId, feed_name: feedName, follower_count: 1,
            type: isPrivateSubject ? 'private' : 'public', is_group: true, feed_owner: userId
        });
        // Classify category in background — must be one of the valid widget category keys
        (async () => {
            try {
                const { parsed } = await callGrok({
                    client: grok,
                    systemPrompt: 'Given a subject name, choose the single best matching category from this exact list: arts, business, geography, health, humanities, language, law, social_sciences, stem, technology. Return JSON: {"category": "chosen_value"}.',
                    userPrompt: `"${feedName}"`,
                    imageAttachment: null,
                    maxTokensOverride: 64
                });
                const VALID = new Set(['arts', 'business', 'geography', 'health', 'humanities', 'language', 'law', 'social_sciences', 'stem', 'technology']);
                const cat = String(parsed?.category || '').toLowerCase().trim();
                if (VALID.has(cat)) {
                    await Feeds.update({ category: cat }, { where: { feed_id: newFeedId } });
                }
            } catch {}
        })();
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
        // Background: create knowledge graph + fetch photo — don't block the lesson response
        const _bgFeedId = newFeedId;
        const _bgFeedName = feedName;
        const _bgTopicChannels = [...topicChannels];
        const _bgAttachmentHint = attachmentHint || null;
        ;(async () => {
            try {
                const createGraph = await getCreateGraphForFeed();
                const graphResult = await createGraph(_bgFeedId, _bgFeedName, _bgTopicChannels, grok, hasMembership, _bgAttachmentHint);
                const generateGraphLessons = await getGenerateGraphLessons();
                generateGraphLessons(graphResult.graph_id, _bgFeedId, grok, [], _bgAttachmentHint || '');
            } catch (err) {
                console.error(`[resolve] Graph generation failed for "${_bgFeedName}":`, err.message);
            }
            if (!isPrivateSubject) {
                try {
                    const feedPhoto = await fetchSubjectPhoto(_bgFeedName, prompt);
                    if (feedPhoto) await Feeds.update({ feed_photo: feedPhoto }, { where: { feed_id: _bgFeedId } });
                } catch (err) {
                    console.error(`[resolve] Photo fetch failed for "${_bgFeedName}":`, err.message);
                }
            }
        })();
        //log(`RESULT: created subject "${feedName}" with ${topicChannels.length} topics, lesson in "${promptChannel?.channel_name}"`);
        return {
            feed_id: newFeedId, channel_id: promptChannel?.channel_id,
            feed_name: feedName, channel_name: promptChannel?.channel_name,
            feed_photo: null, node_id: null, graph_id: null,
            is_subject: true, created: 'subject', _classifyUsage, _totalCostTicks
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
            //console.log(`[broad-search] No FULLTEXT matches for "${prompt.slice(0, 40)}"`);
            return null;
        }
        //console.log(`[broad-search] ${matches.length} candidates: ${matches.map(m => `"${m.title}"`).join(', ')}`);
        const promptSlug = conceptSlug(prompt);
        for (const m of matches) {
            const titleSlug = conceptSlug(m.title || '');
            // Prompt must contain the full title slug (not the reverse — prevents "japanese" matching "japanese emperors")
            if (promptSlug.includes(titleSlug)) {
                console.log(`[broad-search] Match: "${m.title}" (${m.post_id})`);
                return m;
            }
            const pWords = promptSlug.split(' ').filter(w => w.length > 2);
            const tWords = titleSlug.split(' ').filter(w => w.length > 2);
            const overlap = pWords.filter(w => tWords.includes(w)).length;
            // Require high overlap in both directions so a short prompt can't match a longer, more specific title
            if (pWords.length > 0 && tWords.length > 0 && overlap / pWords.length >= 0.7 && overlap / tWords.length >= 0.7) {
                console.log(`[broad-search] Match (${Math.round(overlap / pWords.length * 100)}% overlap): "${m.title}" (${m.post_id})`);
                return m;
            }
        }
        //console.log(`[broad-search] No title similarity match`);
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
        //console.log(`[duplicate] ${matches.length} candidates: ${matches.map(m => `"${m.title}"`).join(', ')}`);
        const promptSlug = conceptSlug(prompt);
        for (const m of matches) {
            const titleSlug = conceptSlug(m.title || '');
            if (promptSlug.includes(titleSlug)) {
                //console.log(`[duplicate] Match: "${m.title}" (${m.post_id})`);
                return m;
            }
            const pWords = promptSlug.split(' ').filter(w => w.length > 2);
            const tWords = titleSlug.split(' ').filter(w => w.length > 2);
            const overlap = pWords.filter(w => tWords.includes(w)).length;
            if (pWords.length > 0 && tWords.length > 0 && overlap / pWords.length >= 0.7 && overlap / tWords.length >= 0.7) {
                //console.log(`[duplicate] Match (${Math.round(overlap / pWords.length * 100)}% overlap): "${m.title}" (${m.post_id})`);
                return m;
            }
        }
        //console.log(`[duplicate] No title similarity match — will generate new`);
        return null;
    } catch (err) {
        console.error('[duplicate] Error:', err.message);
        return null;
    }
};

/**
 * Link a newly generated lesson post to a knowledge graph node.
 * If matchedNodeId is provided, links directly. Otherwise finds or creates a node.
 * Retries if the graph is still being created (race condition for new subjects).
 */
const linkLessonToGraphNode = async (postId, channelId, grok, matchedNodeId, lessonTitle, _retryCount = 0) => {
    try {
        let _totalCostTicks = 0;
        if (matchedNodeId) {
            await KnowledgeNodes.update({ post_id: postId, is_generating: false }, { where: { node_id: matchedNodeId, post_id: null } });
            //console.log(`[graph-link] Linked post ${postId} to pre-matched node ${matchedNodeId}`);
            return;
        }
        const channel = await FeedChannels.findByPk(channelId, { attributes: ['feed_id'] });
        if (!channel) { console.log(`[graph-link] Channel ${channelId} not found — skipping`); return; }
        let graph = await KnowledgeGraphs.findOne({ where: { feed_id: channel.feed_id }, attributes: ['graph_id'] });
        if (!graph) {
            // Graph may still be generating (new subject race condition) — retry up to 6 times
            if (_retryCount < 6) {
                setTimeout(() => linkLessonToGraphNode(postId, channelId, grok, matchedNodeId, lessonTitle, _retryCount + 1), 10000);
                return;
            }
            // Still no graph after retries — create one now
            console.log(`[graph-link] No graph for feed ${channel.feed_id} after retries — creating`);
            try {
                const allTopics = await FeedChannels.findAll({
                    where: { feed_id: channel.feed_id, channel_name: { [Op.ne]: 'Main' } },
                    attributes: ['channel_id', 'channel_name'],
                    order: [['display_order', 'ASC']]
                });
                const feed = await Feeds.findByPk(channel.feed_id, { attributes: ['feed_name'] });
                const createGraph = await getCreateGraphForFeed();
                const result = await createGraph(channel.feed_id, feed?.feed_name || '', allTopics, grok, false);
                graph = { graph_id: result.graph_id };
            } catch (err) {
                console.error(`[graph-link] Graph creation fallback failed:`, err.message);
                return;
            }
        }
        const nodes = await KnowledgeNodes.findAll({ where: { graph_id: graph.graph_id }, attributes: ['node_id', 'title', 'post_id', 'depth', 'topic_id'], raw: true });
        const titleSlug = conceptSlug(lessonTitle);
        const match = nodes.find(n => {
            const nSlug = conceptSlug(n.title);
            return !n.post_id && (nSlug.includes(titleSlug) || titleSlug.includes(nSlug));
        });
        if (match) {
            await KnowledgeNodes.update({ post_id: postId }, { where: { node_id: match.node_id } });
            //console.log(`[graph-link] Linked post ${postId} to existing node "${match.title}"`);
        } else {
            // Use AI to determine where the new lesson fits in the existing graph
            try {
                const nodeList = nodes.map(n => `${n.node_id}: "${n.title}" (depth ${n.depth || 0})`).join('\n');
                const { parsed, completion } = await callGrok({
                    client: grok,
                    systemPrompt: `You are an expert curriculum designer. A new lesson has been created that doesn't match any existing node in a knowledge graph. Determine where it fits.

Existing nodes:
${nodeList}

Return JSON: {"description":"1-2 sentence description of the new node","prerequisites":["node_id_1"],"depth":N}
- prerequisites: array of node_ids from the existing graph that should be learned before this topic (can be empty for foundational topics)
- depth: the appropriate depth level (0 = foundational, higher = more advanced). Must be at least max(prerequisite depths) + 1 if prerequisites exist`,
                    userPrompt: `New lesson title: "${lessonTitle}"`,
                    maxTokensOverride: 256
                });
                _totalCostTicks += completion.usage?.cost_in_usd_ticks || 0;
                logTokenCost('graph node placement', completion.usage);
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
                //console.log(`[graph-link] AI-placed new node "${lessonTitle.slice(0, 50)}" at depth ${depth} with ${prereqs.length} prerequisites`);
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

export { resolveTopicForLesson, findExistingLessonBroad, findExistingLesson, linkLessonToGraphNode };
