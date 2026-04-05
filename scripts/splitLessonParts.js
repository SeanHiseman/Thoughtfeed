/**
 * Migrate multi-part lessons to individual flat lesson posts.
 *
 * For each course post (lesson_content.is_course === true):
 *   - Update original post to flat Part 1 content
 *   - Create new posts for Parts 2-N
 *   - If the original has a KnowledgeNode: create chained nodes + UserNodeProgress
 *   - Delete CourseProgress records for migrated posts
 *
 * Run: node scripts/splitLessonParts.js
 */
import { CourseProgress, Posts, KnowledgeNodes, UserNodeProgress } from '../models/relationships.js';
import { Op } from 'sequelize';
import dotenv from 'dotenv';
import { v4 } from 'uuid';
dotenv.config();

const run = async () => {
    const coursePosts = await Posts.findAll({
        where: { is_lesson: true, lesson_content: { [Op.ne]: null } },
        raw: false
    });

    const multiPartPosts = coursePosts.filter(p => p.lesson_content?.is_course === true && p.lesson_content?.parts);
    console.log(`Found ${multiPartPosts.length} multi-part lesson posts to migrate.`);

    let migrated = 0;
    let skipped = 0;

    for (const post of multiPartPosts) {
        const lc = post.lesson_content;
        const partCount = lc.part_count || Object.keys(lc.parts).length;
        const parts = lc.parts;

        const part1 = parts['1'];
        if (!part1) {
            console.log(`  [skip] No Part 1 data for post ${post.post_id} — skipping.`);
            skipped++;
            continue;
        }

        console.log(`\nMigrating: "${post.title}" (${partCount} parts, post_id=${post.post_id})`);

        // Update original post to flat Part 1 content
        const flatPart1 = {
            title: part1.title || lc.title || post.title,
            sections: part1.sections || [],
            audio_url: part1.audio_url || null,
            audio_transcript: part1.audio_transcript || null,
            flashcards: lc.flashcards || null,
            sources: part1.sources || lc.sources || null,
            further_learning: lc.further_learning || null,
        };
        await post.update({ lesson_content: flatPart1, title: flatPart1.title });
        console.log(`  Part 1: updated original post ${post.post_id}`);

        // Check for an existing KnowledgeNode (optional — not all lessons have one)
        const originalNode = await KnowledgeNodes.findOne({ where: { post_id: post.post_id } });

        let existingProgress = [];
        let userIds = [];
        let completedUserIds = new Set();
        let prevNodeId = originalNode?.node_id || null;

        if (originalNode) {
            existingProgress = await UserNodeProgress.findAll({
                where: { graph_id: originalNode.graph_id },
                raw: true
            });
            userIds = [...new Set(existingProgress.map(p => p.user_id))];
            completedUserIds = new Set(
                existingProgress
                    .filter(p => p.node_id === originalNode.node_id && p.status === 'completed')
                    .map(p => p.user_id)
            );
        }

        // Create new posts (and nodes if original had one) for parts 2-N
        for (let i = 2; i <= partCount; i++) {
            const partData = parts[String(i)];
            if (!partData) {
                console.log(`  [warn] Part ${i} data missing, stopping chain here.`);
                break;
            }

            const flatPart = {
                title: partData.title || `${lc.title} — Part ${i}`,
                sections: partData.sections || [],
                audio_url: partData.audio_url || null,
                audio_transcript: partData.audio_transcript || null,
                sources: partData.sources || lc.sources || null,
            };

            const newPostId = v4();
            await Posts.create({
                post_id: newPostId,
                feed_id: post.feed_id,
                channel_id: post.channel_id,
                poster_id: post.poster_id,
                title: flatPart.title,
                content: post.content,
                text_body: post.text_body || '',
                is_lesson: true,
                lesson_content: flatPart,
                created_at: post.created_at,
            });

            if (originalNode && prevNodeId) {
                const newNodeId = v4();
                await KnowledgeNodes.create({
                    node_id: newNodeId,
                    graph_id: originalNode.graph_id,
                    title: flatPart.title,
                    description: originalNode.description,
                    topic_id: originalNode.topic_id,
                    post_id: newPostId,
                    depth: (originalNode.depth || 0) + (i - 1),
                    prerequisites: [prevNodeId],
                    is_generating: false,
                });

                const progressBulk = [];
                for (const userId of userIds) {
                    const prevCompleted = i === 2
                        ? completedUserIds.has(userId)
                        : false;
                    progressBulk.push({
                        progress_id: v4(),
                        user_id: userId,
                        node_id: newNodeId,
                        graph_id: originalNode.graph_id,
                        status: prevCompleted ? 'available' : 'locked',
                    });
                }
                if (progressBulk.length) {
                    await UserNodeProgress.bulkCreate(progressBulk, { ignoreDuplicates: true });
                }

                console.log(`  Part ${i}: new post ${newPostId}, node ${newNodeId}`);
                prevNodeId = newNodeId;
            } else {
                console.log(`  Part ${i}: new post ${newPostId} (no graph node)`);
            }
        }

        await CourseProgress.destroy({ where: { post_id: post.post_id } });
        migrated++;
    }

    console.log(`\nDone. Migrated: ${migrated}, Skipped: ${skipped}`);
    process.exit(0);
};

run().catch(err => {
    console.error('Migration failed:', err);
    process.exit(1);
});
