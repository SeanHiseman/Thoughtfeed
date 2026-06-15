import { v4 } from 'uuid';
import { Op } from 'sequelize';
import { Concepts, LessonConcepts, LessonSections, FeedChannels, KnowledgeGraphs, KnowledgeNodes, UserConceptMastery } from '../../models/relationships.js';
import { logTokenCost, UTILITY_MODEL } from './api.js';

const conceptSlug = (name) => name.toLowerCase().trim().replace(/\s+/g, ' ');

/** Extract concepts from lesson content via a quick AI call when Grok didn't include them. */
const extractConceptsFallback = async (lessonContent, grok) => {
    try {
        const title = lessonContent.title || '';
        const sectionTitles = (lessonContent.sections || [])
            .filter(s => s.type === 'content')
            .map(s => s.title)
            .join(', ');
        const completion = await grok.chat.completions.create({
            model: UTILITY_MODEL,
            max_tokens: 256,
            response_format: { type: 'json_object' },
            messages: [
                { role: 'system', content: 'Extract 3-8 specific concepts taught in this lesson. Return JSON: {"concepts":["concept 1","concept 2",...]}. Each concept must be a precise phrase (e.g. "quadratic formula derivation"), not a broad category.' },
                { role: 'user', content: `Lesson: "${title}". Sections: ${sectionTitles}` }
            ]
        });
        logTokenCost('concept extraction fallback', completion.usage);
        const parsed = JSON.parse(completion.choices[0].message.content.trim());
        return Array.isArray(parsed.concepts) ? parsed.concepts : [];
    } catch (err) {
        console.error(`[concepts] Fallback extraction failed:`, err.message);
        return [];
    }
};

/** Extract concepts from lesson JSON and persist to DB. Also stores content sections for fast retrieval. Runs in background after response. */
const extractAndStoreConceptsBackground = (postId, lessonContent, channelId, grok) => {
    (async () => {
        try {
            let concepts = lessonContent.concepts;
            if (!Array.isArray(concepts) || !concepts.length) {
                //console.log(`[concepts] No concepts in JSON for ${postId}, using fallback`);
                concepts = await extractConceptsFallback(lessonContent, grok);
                if (!concepts.length) {
                    //console.log(`[concepts] Fallback returned nothing for ${postId}`);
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
            //console.log(`[concepts] ${concepts.length} stored for ${postId}: ${concepts.slice(0, 4).join(', ')}${concepts.length > 4 ? '...' : ''}`);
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
                    //if (linked) console.log(`[concepts] Linked ${linked}/${Object.keys(conceptIdMap).length} to graph nodes for ${postId}`);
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
            //if (stored) console.log(`[sections] ${stored} sections indexed for ${postId}`);
        } catch (err) {
            console.error(`[concepts] Error storing concepts for post ${postId}:`, err.message);
        }
    })();
};

/**
 * Update concept mastery using per-question concept results.
 * @param {string} userId
 * @param {string} postId
 * @param {number} score - overall score (used as fallback)
 * @param {number} total - overall total (used as fallback)
 * @param {Array} questionResults - optional [{concepts: ["name"], correct: bool}, ...]
 */
/** Apply one concept's raw mastery to its UserConceptMastery row (EMA + SM-2 schedule). Returns the write promise. */
const applyConceptMastery = (existing, conceptId, userId, rawMastery, now) => {
    if (existing) {
        const newMastery = (existing.mastery * 0.3) + (rawMastery * 0.7);
        const { interval, nextReviewAt } = nextReviewSchedule(existing.review_interval_days, rawMastery, now);
        return existing.update({
            mastery: Math.min(1, Math.max(0, newMastery)),
            attempts: existing.attempts + 1,
            last_tested_at: now,
            review_interval_days: interval,
            next_review_at: nextReviewAt
        });
    }
    const { interval, nextReviewAt } = nextReviewSchedule(1, rawMastery, now);
    return UserConceptMastery.create({
        mastery_id: v4(),
        user_id: userId,
        concept_id: conceptId,
        mastery: rawMastery,
        attempts: 1,
        last_tested_at: now,
        review_interval_days: interval,
        next_review_at: nextReviewAt
    });
};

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
            const conceptIds = [...new Set(Object.keys(conceptScores).map(s => slugToId[s]).filter(Boolean))];
            if (!conceptIds.length) return;
            const existingRows = await UserConceptMastery.findAll({ where: { user_id: userId, concept_id: { [Op.in]: conceptIds } } });
            const existingByConcept = {};
            for (const r of existingRows) existingByConcept[r.concept_id] = r;
            const ops = [];
            for (const [slug, scores] of Object.entries(conceptScores)) {
                const conceptId = slugToId[slug];
                if (!conceptId) continue;
                ops.push(applyConceptMastery(existingByConcept[conceptId], conceptId, userId, scores.correct / scores.total, now));
            }
            await Promise.all(ops);
            console.log(`[mastery] Updated ${ops.length} concepts for user ${userId}`);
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
        const conceptIds = lessonConcepts.map(c => c.concept_id);
        const existingRows = await UserConceptMastery.findAll({ where: { user_id: userId, concept_id: { [Op.in]: conceptIds } } });
        const existingByConcept = {};
        for (const r of existingRows) existingByConcept[r.concept_id] = r;
        await Promise.all(conceptIds.map(cid => applyConceptMastery(existingByConcept[cid], cid, userId, rawMastery, now)));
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

const REVIEW_PASS_THRESHOLD = 0.6;
const REVIEW_MAX_INTERVAL_DAYS = 90;

/**
 * SM-2-lite spaced-repetition schedule: the review interval grows each time a concept
 * is answered well and resets to 1 day when it is missed. Stronger performance lengthens
 * the interval more. Returns the next interval (days) and the next due date.
 */
const nextReviewSchedule = (prevIntervalDays, rawMastery, now = new Date()) => {
    let interval;
    if (rawMastery < REVIEW_PASS_THRESHOLD) {
        interval = 1;
    } else {
        const base = prevIntervalDays >= 1 ? prevIntervalDays : 1;
        interval = Math.min(REVIEW_MAX_INTERVAL_DAYS, base * (1.3 + rawMastery));
    }
    const nextReviewAt = new Date(now.getTime() + interval * 24 * 60 * 60 * 1000);
    return { interval, nextReviewAt };
};

/**
 * Pre-generate and store concepts for all nodes in a graph before lesson generation.
 * One batch AI call covers all nodes; returns { nodeId: ["concept", ...] }.
 */
const generateAndStoreNodeConcepts = async (graphId, allNodes, subjectName, topicNameMap = {}, grokClient, callGrokFn) => {
    if (!allNodes.length) return {};
    try {
        const nodeList = allNodes.map(n => ({
            id: n.node_id,
            title: n.title,
            description: n.description || '',
            topic: n.topic_id ? (topicNameMap[n.topic_id] || '') : ''
        }));
        const { parsed } = await callGrokFn({
            client: grokClient,
            systemPrompt: `You are a curriculum expert. For each knowledge graph node, list 3-6 specific concepts it teaches. Concepts must be precise learning outcomes (e.g. "counting to twenty in French", "present perfect formation"), not broad topics or the node title itself. Return JSON: {"node_concepts": {"<node_id>": ["concept 1", "concept 2", ...], ...}}`,
            userPrompt: `Subject: ${subjectName}\nNodes:\n${JSON.stringify(nodeList)}`,
            imageAttachment: null,
            maxTokensOverride: 2048
        });
        const nodeConceptsMap = parsed?.node_concepts || {};
        for (const [nodeId, concepts] of Object.entries(nodeConceptsMap)) {
            if (!Array.isArray(concepts)) continue;
            const node = allNodes.find(n => n.node_id === nodeId);
            if (!node) continue;
            const channelId = node.topic_id || null;
            for (const name of concepts) {
                if (!name || typeof name !== 'string') continue;
                const slug = conceptSlug(name);
                const [concept, created] = await Concepts.findOrCreate({
                    where: { slug, channel_id: channelId },
                    defaults: { concept_id: v4(), name: name.trim(), slug, channel_id: channelId, node_id: nodeId }
                });
                if (!created && !concept.node_id) {
                    await concept.update({ node_id: nodeId });
                }
            }
        }
        return nodeConceptsMap;
    } catch (err) {
        console.error(`[concepts] generateAndStoreNodeConcepts failed for graph ${graphId}:`, err.message);
        return {};
    }
};

export { conceptSlug, extractConceptsFallback, extractAndStoreConceptsBackground, generateAndStoreNodeConcepts, updateConceptMastery, calcEffectiveMastery, nextReviewSchedule };
