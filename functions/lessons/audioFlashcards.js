import fs from 'fs';
import OpenAI from 'openai';
import { Op } from 'sequelize';
import path from 'path';
import { fileURLToPath } from 'url';
import { Posts, WidgetBank } from '../../models/relationships.js';
import { UTILITY_MODEL } from './api.js';
import { UploadToS3 } from '../media_handling/s3Handling.js';
import { safeJsonRepair } from './lessonUtils.js';
import { v4 } from 'uuid';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const grok = new OpenAI({
    apiKey: process.env.XAI_API_KEY,
    baseURL: 'https://api.x.ai/v1'
});
const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });

// ============================================================
// Cost logging helpers
// ============================================================

const COST_PER_1K = {
    'grok-4-1-fast-non-reasoning': { input: 0.0002, output: 0.0005 },
    'grok-4-1-fast-reasoning': { input: 0.0002, output: 0.0005 },
    'tts-1': { perChar: 0.000015 },
};

const logLLMCost = (label, model, usage) => {
	const ticks = usage?.cost_in_usd_ticks || 0;
	const totalCost = ticks / 10000000000;
	const cachedTokens = usage?.prompt_tokens_details?.cached_tokens || 0;
	const inputTokens = (usage?.prompt_tokens || 0) - cachedTokens;
	const outputTokens = usage?.completion_tokens || 0;
	console.log(
		`[COST] ${label} | model=${model}` +
		` | input_tokens=${inputTokens}` +
		` | cached_tokens=${cachedTokens}` +
		` | output_tokens=${outputTokens}` +
		` | total_tokens=${usage?.total_tokens || 0}` +
		` | raw_ticks=${ticks}` +
		` | exact_cost=$${totalCost.toFixed(6)}`
	);
	return {
		input: inputTokens,
		cached: cachedTokens,
		output: outputTokens,
		total: usage?.total_tokens || 0,
		cost: totalCost
	};
};

const logTTSCost = (label, charCount) => {
    const pricing = COST_PER_1K['tts-1'];
    if (!pricing || !charCount) {
        console.log(`[COST] ${label} | model=tts-1 | usage unavailable`);
        return;
    }
    const totalCost = charCount * pricing.perChar;
    console.log(
        `[COST] ${label} | model=tts-1 | characters=${charCount} | cost_per_char=$${pricing.perChar} | total_cost=$${totalCost.toFixed(6)}`
    );
};

// ============================================================
// Text extraction helpers
// ============================================================

/** Extract plain text from sections array (content + takeaway sections only). */
const addSectionsText = (sections, lines) => {
    if (!Array.isArray(sections)) return;
    for (const s of sections) {
        if (s.type === 'content') {
            if (s.title) lines.push(s.title + '.');
            if (s.body) lines.push(s.body);
        } else if (s.type === 'takeaways' && Array.isArray(s.items)) {
            lines.push('Key takeaways: ' + s.items.join('. '));
        }
    }
};

/** Extract plain text from a single part object. */
const extractPartText = (part) => {
    const lines = [];
    if (part?.title) lines.push(part.title + '.');
    addSectionsText(part?.sections, lines);
    return lines.join('\n\n').slice(0, 8000) || '';
};

/** Extract plain text from full lesson content (all parts or flat sections). */
const extractLessonText = (lessonContent) => {
    const lines = [];
    if (lessonContent?.sections) {
        addSectionsText(lessonContent.sections, lines);
    } else if (lessonContent?.parts) {
        for (const key of Object.keys(lessonContent.parts).sort()) {
            const part = lessonContent.parts[key];
            if (part?.title) lines.push(`Part ${key}: ${part.title}.`);
            addSectionsText(part?.sections, lines);
        }
    }
    return lines.join('\n\n').slice(0, 8000);
};

// ============================================================
// Audio generation
// ============================================================

/** Generate narration script + TTS for a single chunk of text. Returns { audioUrl, script }. */
const generateAudioChunk = async (postId, suffix, text, title) => {
    const narrationCompletion = await grok.chat.completions.create({
        model: 'grok-4-1-fast-non-reasoning',
        max_tokens: 2048,
        messages: [
            { role: 'system', content: 'Convert this lesson content into a spoken audio overview. Be direct and informative — begin immediately with the subject matter. No introductions, greetings, sign-offs, or filler phrases. No "welcome", "today we explore", "ladies and gentlemen", or any conversational opener. Write as if narrating a documentary: precise, substantive, and authoritative. Remove all formatting. Keep it to 300-500 words. Separate ideas with paragraph breaks (double newline). Plain text only — no headings, no bullets, no markdown, no word count.' },
            { role: 'user', content: `"${title}"\n\n${text}` }
        ]
    });
    logLLMCost(`generateAudioChunk narration ${postId}${suffix}`, 'grok-4-1-fast-non-reasoning', narrationCompletion.usage);
    const script = narrationCompletion.choices[0].message.content.trim();
    //console.log(`[generateLessonAudio] Narration script (${script.length} chars) for ${postId}${suffix}`);
    const ttsInput = script.slice(0, 4000);
    const ttsResponse = await openai.audio.speech.create({
        model: 'tts-1',
        voice: 'nova',
        input: ttsInput
    });
    const ttsCharacters = Array.from(ttsInput).length;
    logTTSCost(`generateAudioChunk TTS ${postId}${suffix}`, ttsCharacters);
    const audioBuffer = Buffer.from(await ttsResponse.arrayBuffer());
    let audioUrl;
    const audioFileName = `audio_${postId}${suffix}.mp3`;
    if (process.env.NODE_ENV === 'production') {
        const s3Key = `audio/${audioFileName}`;
        await UploadToS3(s3Key, audioBuffer, 'audio/mpeg');
        audioUrl = `https://${process.env.CLOUDFRONT_DOMAIN}/${s3Key}`;
    } else {
        const audioDir = path.join(__dirname, '..', '..', 'media', 'audio');
        if (!fs.existsSync(audioDir)) fs.mkdirSync(audioDir, { recursive: true });
        fs.writeFileSync(path.join(audioDir, audioFileName), audioBuffer);
        audioUrl = `/media/audio/${audioFileName}`;
    }
    return { audioUrl, script };
};

/** Generate TTS audio overviews — per-part for courses, single for flat lessons. */
const generateLessonAudio = async (postId, lessonContent, title) => {
    try {
        const isCourse = !!lessonContent?.parts;
        if (isCourse) {
            const partKeys = Object.keys(lessonContent.parts).sort();
            for (const key of partKeys) {
                const part = lessonContent.parts[key];
                if (!part?.sections) continue;
                const text = extractPartText(part);
                if (!text) { console.log(`[generateLessonAudio] No text for ${postId} part ${key}`); continue; }
                const partTitle = part.title ? `${title} — Part ${key}: ${part.title}` : `${title} — Part ${key}`;
                const { audioUrl, script } = await generateAudioChunk(postId, `_p${key}`, text, partTitle);
                // Re-fetch and update just this part's audio
                const latest = await Posts.findByPk(postId, { attributes: ['lesson_content'] });
                if (latest) {
                    const lc = { ...latest.lesson_content };
                    lc.parts = { ...lc.parts };
                    lc.parts[key] = { ...lc.parts[key], audio_url: audioUrl, audio_transcript: script };
                    await Posts.update({ lesson_content: lc }, { where: { post_id: postId } });
                }
                //console.log(`[generateLessonAudio] Audio saved for ${postId} part ${key}: ${audioUrl}`);
            }
        } else {
            // Flat lesson — single audio
            const rawText = extractLessonText(lessonContent);
            if (!rawText) { console.log(`[generateLessonAudio] No text for ${postId}`); return; }
            const { audioUrl, script } = await generateAudioChunk(postId, '', rawText, title);
            const latest = await Posts.findByPk(postId, { attributes: ['lesson_content'] });
            if (latest) {
                await Posts.update(
                    { lesson_content: { ...latest.lesson_content, audio_url: audioUrl, audio_transcript: script } },
                    { where: { post_id: postId } }
                );
            }
            //console.log(`[generateLessonAudio] Audio saved for ${postId}: ${audioUrl}`);
        }
    } catch (err) {
        console.error(`[generateLessonAudio] Failed for ${postId}:`, err.message);
    }
};

// ============================================================
// Flashcard generation
// ============================================================

/** Generate flashcards for a lesson and store in lesson_content. */
const generateLessonFlashcards = async (postId, lessonContent, title) => {
    try {
        const rawText = extractLessonText(lessonContent);
        if (!rawText) { console.log(`[generateLessonFlashcards] No text for ${postId}`); return; }
        const completion = await grok.chat.completions.create({
            model: UTILITY_MODEL,
            max_tokens: 2048,
            response_format: { type: 'json_object' },
            messages: [
                {
                    role: 'system',
                    content: 'Generate 8-15 flashcards from the lesson. Each flashcard: "term" (concise concept or question), "definition" (clear answer, 1-3 sentences). JSON: {"flashcards":[{"term":"...","definition":"..."}]}'
                },
                { role: 'user', content: `Lesson: "${title}"\n\n${rawText}` }
            ]
        });
        logLLMCost(`generateLessonFlashcards ${postId}`, UTILITY_MODEL, completion.usage);
        const parsed = JSON.parse(safeJsonRepair(completion.choices[0].message.content.trim(), 'flashcards'));
        const flashcards = parsed.flashcards || [];
        if (!flashcards.length) { console.log(`[generateLessonFlashcards] No flashcards returned for ${postId}`); return; }
        const latest = await Posts.findByPk(postId, { attributes: ['lesson_content'] });
        if (latest) {
            await Posts.update(
                { lesson_content: { ...latest.lesson_content, flashcards } },
                { where: { post_id: postId } }
            );
        }
        //console.log(`[generateLessonFlashcards] ${flashcards.length} flashcards saved for ${postId}`);
    } catch (err) {
        console.error(`[generateLessonFlashcards] Failed for ${postId}:`, err.message);
    }
};

// ============================================================
// Quiz bank creation
// ============================================================

// Lazy import to avoid loading lessonChat at startup
let _validateQuizBankEntries;
const getValidateQuizBankEntries = async () => {
    if (!_validateQuizBankEntries) {
        const mod = await import('../../routes/lessonChat.js');
        _validateQuizBankEntries = mod.validateQuizBankEntries;
    }
    return _validateQuizBankEntries;
};

/** Extract quiz sections from lesson and create widget_bank entries. */
const createQuizBankEntries = async (postId, lessonContent, feedId, channelId) => {
    const allSections = [];
    if (lessonContent.parts) {
        for (const part of Object.values(lessonContent.parts)) {
            if (Array.isArray(part?.sections)) allSections.push(...part.sections);
        }
    } else if (Array.isArray(lessonContent.sections)) {
        allSections.push(...lessonContent.sections);
    }
    const quizBankEntries = [];
    for (let si = 0; si < allSections.length; si++) {
        const s = allSections[si];
        if (s.type !== 'quiz' || !Array.isArray(s.question_bank)) continue;
        const prevSection = si > 0 ? allSections[si - 1] : null;
        const sourceContent = prevSection?.body
            ? String(prevSection.body).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 600)
            : null;
        for (const q of s.question_bank) {
            if (!q.question) continue;
            const isInput = q.format === 'input';
            if (isInput) {
                if (!Array.isArray(q.accepted_answers) || !q.accepted_answers.length) continue;
            } else if (!Array.isArray(q.options) || q.correct === undefined) {
                continue;
            }
            quizBankEntries.push({
                bank_id: v4(),
                channel_id: channelId,
                feed_id: feedId,
                source_post_id: postId,
                widget_data: {
                    concepts: q.concepts || [],
                    explanation: q.explanation || '',
                    question: q.question,
                    source_content: sourceContent,
                    source_lesson_title: lessonContent.title || '',
                    ...(isInput
                        ? { format: 'input', accepted_answers: q.accepted_answers }
                        : { correct: q.correct, options: q.options }),
                },
                widget_type: 'standalone_quiz',
            });
        }
    }
    if (quizBankEntries.length > 0) {
        await WidgetBank.bulkCreate(quizBankEntries, { ignoreDuplicates: true });
        getValidateQuizBankEntries()
            .then(fn => fn(quizBankEntries.map(b => b.bank_id)))
            .catch(() => {});
    }
};

// ============================================================
// Combined extras generation (flashcards + quiz bank)
// ============================================================

/** Generate flashcards and quiz bank entries for a lesson in one consolidated call. */
const generateLessonExtras = async (postId, lessonContent, title, feedId, channelId) => {
    try {
        await Promise.all([
            generateLessonFlashcards(postId, lessonContent, title),
            createQuizBankEntries(postId, lessonContent, feedId, channelId),
        ]);
    } catch (err) {
        console.error(`[generateLessonExtras] Failed for ${postId}:`, err.message);
    }
};

export {
    addSectionsText,
    extractLessonText,
    extractPartText,
    generateAudioChunk,
    generateLessonAudio,
    generateLessonExtras,
    generateLessonFlashcards,
};