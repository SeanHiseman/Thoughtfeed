import { v4 as uuidv4 } from 'uuid';
import { createTestUser, createTestPost } from '../helpers.js';
import { Feeds, FeedChannels, KnowledgeGraphs, KnowledgeNodes } from '../../models/relationships.js';
import { getNextLessons, getPrevLessons } from '../../functions/lessons/nodeHelpers.js';

async function createSubjectFeed(user) {
    const feed_id = uuidv4();
    await Feeds.create({
        feed_id,
        feed_name: `subject_${feed_id.substring(0, 8)}`,
        description: '',
        feed_photo: 'default.jpg',
        type: 'public',
        is_group: true,
        feed_owner: user.user_id,
        follower_count: 0,
        follow_requests: 0,
        connections: 0,
        connect_requests: 0,
        post_count: 0
    });
    const channel_id = uuidv4();
    await FeedChannels.create({ channel_id, channel_name: 'Main', feed_id, is_chat: false, is_posts: true, display_order: 0, post_count: 0 });
    return { feed_id, channel_id };
}

describe('getPrevLessons', () => {
    test('returns empty array for post with no graph node', async () => {
        const user = await createTestUser();
        const post_id = await createTestPost(user, { is_lesson: true });
        const result = await getPrevLessons(post_id);
        expect(result).toEqual([]);
    });

    test('returns empty array for node with no prerequisites', async () => {
        const user = await createTestUser();
        const { feed_id } = await createSubjectFeed(user);
        const post_id = await createTestPost(user, { is_lesson: true });
        const graph_id = uuidv4();
        await KnowledgeGraphs.create({ graph_id, title: 'G', description: null, subject: 'Test', creator_id: user.user_id, feed_id, node_count: 1, is_public: true });
        await KnowledgeNodes.create({ node_id: uuidv4(), graph_id, title: 'Node', post_id, depth: 0, prerequisites: [] });
        const result = await getPrevLessons(post_id);
        expect(result).toEqual([]);
    });

    test('returns predecessor nodes as prev_lessons', async () => {
        const user = await createTestUser();
        const { feed_id, channel_id } = await createSubjectFeed(user);
        const graph_id = uuidv4();
        await KnowledgeGraphs.create({ graph_id, title: 'G', description: null, subject: 'Test', creator_id: user.user_id, feed_id, node_count: 2, is_public: true });
        const post_a = await createTestPost(user, { is_lesson: true });
        const post_b = await createTestPost(user, { is_lesson: true });
        const node_a_id = uuidv4();
        const node_b_id = uuidv4();
        await KnowledgeNodes.create({ node_id: node_a_id, graph_id, title: 'Node A', post_id: post_a, depth: 0, prerequisites: [], topic_id: channel_id });
        await KnowledgeNodes.create({ node_id: node_b_id, graph_id, title: 'Node B', post_id: post_b, depth: 1, prerequisites: [node_a_id], topic_id: channel_id });
        const result = await getPrevLessons(post_b);
        expect(result).toHaveLength(1);
        expect(result[0].node_id).toBe(node_a_id);
        expect(result[0].post_id).toBe(post_a);
        expect(result[0].graph_id).toBe(graph_id);
    });
});

describe('getNextLessons', () => {
    test('returns empty array for post with no graph node', async () => {
        const user = await createTestUser();
        const post_id = await createTestPost(user, { is_lesson: true });
        const result = await getNextLessons(post_id);
        expect(result).toEqual([]);
    });

    test('returns successor nodes as next_lessons', async () => {
        const user = await createTestUser();
        const { feed_id, channel_id } = await createSubjectFeed(user);
        const graph_id = uuidv4();
        await KnowledgeGraphs.create({ graph_id, title: 'G', description: null, subject: 'Test', creator_id: user.user_id, feed_id, node_count: 2, is_public: true });
        const post_a = await createTestPost(user, { is_lesson: true });
        const post_b = await createTestPost(user, { is_lesson: true });
        const node_a_id = uuidv4();
        const node_b_id = uuidv4();
        await KnowledgeNodes.create({ node_id: node_a_id, graph_id, title: 'Node A', post_id: post_a, depth: 0, prerequisites: [], topic_id: channel_id });
        await KnowledgeNodes.create({ node_id: node_b_id, graph_id, title: 'Node B', post_id: post_b, depth: 1, prerequisites: [node_a_id], topic_id: channel_id });
        const result = await getNextLessons(post_a);
        expect(result).toHaveLength(1);
        expect(result[0].node_id).toBe(node_b_id);
        expect(result[0].post_id).toBe(post_b);
        expect(result[0].graph_id).toBe(graph_id);
    });
});
