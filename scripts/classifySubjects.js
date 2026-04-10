/**
 * Classify subjects by category using Grok.
 *
 * Flags:
 *   --all              Reclassify all subjects, not just unclassified ones
 *   --after=YYYY-MM-DD Only include subjects created on or after this date
 *
 * Examples:
 *   node scripts/classifySubjects.js
 *   node scripts/classifySubjects.js --after=2025-01-01
 *   node scripts/classifySubjects.js --all --after=2025-06-01
 */
import { Feeds } from '../models/relationships.js';
import OpenAI from 'openai';
import { Op } from 'sequelize';
import dotenv from 'dotenv';
dotenv.config();

const grok = new OpenAI({ apiKey: process.env.XAI_API_KEY, baseURL: 'https://api.x.ai/v1' });

const VALID_CATEGORIES = [
    'arts', 'business', 'geography', 'health', 'humanities',
    'language', 'law', 'social_sciences', 'stem', 'technology'
];

const CATEGORY_DEFINITIONS = `
arts           — subjects about visual art, music, film, photography, design, painting, sculpture, theatre, dance, creative writing, architecture, or fashion
business       — subjects about business studies, economics, finance, marketing, management, accounting, entrepreneurship, investment, or commerce
geography      — subjects about physical or human geography, geopolitics, cartography, urban planning, sustainability, meteorology, or environmental science
health         — subjects about medicine, anatomy, physiology, nutrition, nursing, pharmacology, fitness, mental health, psychiatry, or clinical practice
humanities     — subjects about history, literature, philosophy, cultural studies, religion, theology, ethics, archaeology, art history, media studies, or journalism
language       — subjects focused on learning or studying a specific language (e.g. French, Spanish, Mandarin), or linguistics, grammar, vocabulary, translation
law            — subjects about law, legislation, criminal justice, constitutional studies, governance, criminology, jurisprudence, or compliance
social_sciences — subjects about sociology, psychology, anthropology, political science, urban studies, demography, social work, or international relations
stem           — subjects about mathematics, physics, chemistry, biology, engineering, robotics, astronomy, genetics, neuroscience, biochemistry, or statistics
technology     — subjects about programming, software development, web development, cybersecurity, networking, databases, machine learning, AI, cloud computing, or data science
`.trim();

const BATCH_SIZE = 50;

const classifyBatch = async (subjects) => {
    const list = subjects.map((s, i) => `${i + 1}. ${s.feed_name}`).join('\n');
    const completion = await grok.chat.completions.create({
        model: 'grok-4.1-non-reasoning',
        max_tokens: 4096,
        response_format: { type: 'json_object' },
        messages: [
            {
                role: 'system',
                content: `You are classifying academic subject names into categories. Each category is defined below:\n\n${CATEGORY_DEFINITIONS}\n\nFor each numbered subject name provided, assign exactly one category from the list above. Use your best judgement — every subject must receive a category.\n\nReturn JSON: {"classifications":[{"index":1,"category":"stem"},...]}`
            },
            { role: 'user', content: list }
        ]
    });
    const parsed = JSON.parse(completion.choices[0].message.content.trim());
    return parsed.classifications || [];
};

const run = async () => {
    const reclassifyAll = process.argv.includes('--all');
    const afterArg = process.argv.find(a => a.startsWith('--after='));
    const afterDate = afterArg ? new Date(afterArg.split('=')[1]) : null;
    if (afterDate && isNaN(afterDate.getTime())) {
        console.error('Invalid --after date. Use format: --after=YYYY-MM-DD');
        process.exit(1);
    }

    const where = {
        is_group: true,
        ...(reclassifyAll ? {} : { category: null }),
        ...(afterDate ? { created_at: { [Op.gte]: afterDate } } : {})
    };

    const subjects = await Feeds.findAll({ where, attributes: ['feed_id', 'feed_name', 'category', 'created_at'], raw: true });
    const flags = [reclassifyAll ? 'all' : 'unclassified only', afterDate ? `after ${afterArg.split('=')[1]}` : null].filter(Boolean).join(', ');
    console.log(`Found ${subjects.length} subjects to classify (${flags})`);
    if (!subjects.length) { process.exit(0); }

    let total = 0;
    let failed = 0;
    for (let i = 0; i < subjects.length; i += BATCH_SIZE) {
        const batch = subjects.slice(i, i + BATCH_SIZE);
        const batchNum = Math.floor(i / BATCH_SIZE) + 1;
        const totalBatches = Math.ceil(subjects.length / BATCH_SIZE);
        console.log(`\nBatch ${batchNum}/${totalBatches} (${batch.length} subjects)...`);
        try {
            const classifications = await classifyBatch(batch);
            for (const c of classifications) {
                const subject = batch[c.index - 1];
                if (!subject) { console.warn(`  [warn] index ${c.index} out of range`); failed++; continue; }
                if (!VALID_CATEGORIES.includes(c.category)) { console.warn(`  [warn] invalid category "${c.category}" for "${subject.feed_name}"`); failed++; continue; }
                await Feeds.update({ category: c.category }, { where: { feed_id: subject.feed_id } });
                const prev = subject.category ? ` (was: ${subject.category})` : '';
                console.log(`  ${subject.feed_name} → ${c.category}${prev}`);
                total++;
            }
        } catch (err) {
            console.error(`  [error] batch ${batchNum} failed:`, err.message);
            failed += batch.length;
        }
    }
    console.log(`\nDone. Classified: ${total}, Failed: ${failed}`);
    process.exit(0);
};

run().catch(err => { console.error(err); process.exit(1); });
