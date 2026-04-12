#!/usr/bin/env node

/**
 * Populate flashcards and quiz question banks for lesson posts that are missing them.
 *
 * Usage:
 *   node scripts/populateLessonExtras.js [options]
 *
 * Options:
 *   --dry-run          Show what would be processed without making any changes
 *   --limit <n>        Limit number of posts to process
 *   --feed-id <id>     Only process lessons in a specific subject/feed
 */

import dotenv from 'dotenv';
import sequelize from '../databaseSetup.js';
import { Posts, WidgetBank } from '../models/relationships.js';
import { generateLessonExtras } from '../functions/lessons/audioFlashcards.js';
import { Op } from 'sequelize';

dotenv.config();

const args = process.argv.slice(2);
const dryRun = args.includes('--dry-run');
const limitIdx = args.indexOf('--limit');
const limit = limitIdx !== -1 ? parseInt(args[limitIdx + 1]) : null;
const feedIdIdx = args.indexOf('--feed-id');
const feedId = feedIdIdx !== -1 ? args[feedIdIdx + 1] : null;

const hasQuizSections = (lessonContent) => {
    if (!lessonContent) return false;
    if (lessonContent.parts) {
        return Object.values(lessonContent.parts).some(p =>
            Array.isArray(p?.sections) && p.sections.some(s => s.type === 'quiz')
        );
    }
    return Array.isArray(lessonContent.sections) && lessonContent.sections.some(s => s.type === 'quiz');
};

async function main() {
    try {
        console.log('\nLesson Extras Population\n');
        if (dryRun) console.log('[DRY RUN MODE]\n');

        await sequelize.authenticate();
        console.log('✓ Database connected');

        // Fetch all lesson posts
        const where = { is_lesson: true, ...(feedId ? { feed_id: feedId } : {}) };
        const posts = await Posts.findAll({
            where,
            attributes: ['post_id', 'title', 'feed_id', 'channel_id', 'lesson_content'],
            raw: true
        });
        console.log(`✓ Found ${posts.length} lesson post(s)`);

        // Fetch post IDs that already have quiz bank entries
        const quizBankRows = await WidgetBank.findAll({
            where: {
                widget_type: 'standalone_quiz',
                source_post_id: { [Op.in]: posts.map(p => p.post_id) }
            },
            attributes: ['source_post_id'],
            group: ['source_post_id'],
            raw: true
        });
        const postsWithQuizBank = new Set(quizBankRows.map(r => r.source_post_id));

        // Filter to posts missing flashcards or quiz bank
        let toProcess = posts.filter(post => {
            const lc = post.lesson_content;
            const missingFlashcards = !Array.isArray(lc?.flashcards) || lc.flashcards.length === 0;
            const missingQuizBank = hasQuizSections(lc) && !postsWithQuizBank.has(post.post_id);
            return missingFlashcards || missingQuizBank;
        });

        if (limit) toProcess = toProcess.slice(0, limit);

        if (toProcess.length === 0) {
            console.log('\n✓ All lessons already have flashcards and quiz banks\n');
            process.exit(0);
        }

        console.log(`✓ ${toProcess.length} post(s) need processing`);

        if (dryRun) {
            console.log('\nWould process:');
            for (const post of toProcess) {
                const lc = post.lesson_content;
                const missingFlashcards = !Array.isArray(lc?.flashcards) || lc.flashcards.length === 0;
                const missingQuizBank = hasQuizSections(lc) && !postsWithQuizBank.has(post.post_id);
                const missing = [missingFlashcards && 'flashcards', missingQuizBank && 'quiz bank'].filter(Boolean).join(', ');
                console.log(`  [${post.post_id}] "${post.title}" — missing: ${missing}`);
            }
            console.log(`\nTo execute: node scripts/populateLessonExtras.js\n`);
            process.exit(0);
        }

        let processed = 0;
        let failed = 0;

        for (let i = 0; i < toProcess.length; i++) {
            const post = toProcess[i];
            process.stdout.write(`  [${i + 1}/${toProcess.length}] "${post.title}"... `);
            try {
                await generateLessonExtras(
                    post.post_id,
                    post.lesson_content,
                    post.title || '',
                    post.feed_id,
                    post.channel_id
                );
                console.log('✓');
                processed++;
            } catch (err) {
                console.log(`✗ ${err.message}`);
                failed++;
            }
        }

        console.log(`\n${'='.repeat(50)}`);
        console.log(`Processed: ${processed}`);
        if (failed > 0) console.log(`Failed:    ${failed}`);
        console.log(`${'='.repeat(50)}\n`);

        process.exit(failed > 0 ? 1 : 0);
    } catch (error) {
        console.error('\n✗ Fatal error:', error.message);
        process.exit(1);
    } finally {
        await sequelize.close();
    }
}

main();
