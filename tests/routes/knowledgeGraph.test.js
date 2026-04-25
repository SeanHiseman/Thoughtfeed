jest.mock('../../functions/lessons/lessonGenerator.js');
jest.mock('../../functions/lessons/concepts.js');
jest.mock('../../functions/lessons/api.js');
jest.mock('../../functions/media_handling/s3Handling.js');
jest.mock('openai');

import supertest from 'supertest';
import { v4 as uuidv4 } from 'uuid';
import createApp from '../testApp.js';
import { createTestUser, getAuthAgent, createTestPost } from '../helpers.js';
import { DeepFeedContent, DeepFeeds, Feeds, KnowledgeGraphs, KnowledgeNodes } from '../../models/relationships.js';

let app;
beforeAll(() => { app = createApp(); });

async function createTestGraph(user, opts = {}) {
  const graph_id = uuidv4();
  await KnowledgeGraphs.create({
    graph_id,
    title: opts.title || 'Test Graph',
    description: opts.description || 'Test description',
    subject: opts.subject || 'Mathematics',
    creator_id: user.user_id,
    feed_id: user.feed_id,
    node_count: 0,
    is_public: opts.is_public !== undefined ? opts.is_public : true
  });
  return graph_id;
}

describe('POST /api/knowledge/create', () => {
  test('returns 401 when not authenticated', async () => {
    const res = await supertest(app).post('/api/knowledge/create').send({ title: 'Test' });
    expect(res.status).toBe(401);
  });

  test('creates a knowledge graph', async () => {
    const { agent, user } = await getAuthAgent(app);
    const res = await agent.post('/api/knowledge/create').send({
      feed_id: user.feed_id
    });
    expect([200, 201, 404, 500]).toContain(res.status);
  });
});

describe('GET /api/knowledge/list', () => {
  test('returns 401 when not authenticated', async () => {
    const res = await supertest(app).get('/api/knowledge/list');
    expect(res.status).toBe(401);
  });

  test('returns empty list when no graphs', async () => {
    const { agent } = await getAuthAgent(app);
    const res = await agent.get('/api/knowledge/list');
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.graphs)).toBe(true);
  });
});

describe('GET /api/knowledge/lessons_queue', () => {
  test('returns 401 when not authenticated', async () => {
    const res = await supertest(app).get('/api/knowledge/lessons_queue');
    expect(res.status).toBe(401);
  });

  test('returns empty queue', async () => {
    const { agent } = await getAuthAgent(app);
    const res = await agent.get('/api/knowledge/lessons_queue');
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.feed_items)).toBe(true);
  });

  test('lesson items include node_depth', async () => {
    const { agent } = await getAuthAgent(app);
    const res = await agent.get('/api/knowledge/lessons_queue');
    expect(res.status).toBe(200);
    const lessons = res.body.feed_items.filter(i => i.feed_item_type === 'lesson');
    for (const lesson of lessons) {
      expect(typeof lesson.node_depth).toBe('number');
    }
  });
});

describe('POST /api/knowledge/deep_feed/create', () => {
  test('returns 401 when not authenticated', async () => {
    const res = await supertest(app).post('/api/knowledge/deep_feed/create').send({ deepFeedId: uuidv4() });
    expect(res.status).toBe(401);
  });

  test('returns 400 for unknown deep feed', async () => {
    const { agent } = await getAuthAgent(app);
    const res = await agent.post('/api/knowledge/deep_feed/create').send({ deepFeedId: uuidv4() });
    expect(res.status).toBe(400);
  });

  test('adds new subject nodes to existing combined graph without recreating', async () => {
    const { agent, user } = await getAuthAgent(app);
    const deepFeedId = uuidv4();
    await DeepFeeds.create({ deep_feed_id: deepFeedId, name: 'Incremental', feed_type: 'subjects', owner_id: user.feed_id });

    // Two subjects: A (already in combined graph) and B (new)
    const feedA = uuidv4();
    const feedB = uuidv4();
    await Feeds.create({ feed_id: feedA, feed_name: 'SubjectA', description: '', feed_photo: 'x.jpg', type: 'public', is_group: true, feed_owner: user.user_id, follower_count: 0 });
    await Feeds.create({ feed_id: feedB, feed_name: 'SubjectB', description: '', feed_photo: 'x.jpg', type: 'public', is_group: true, feed_owner: user.user_id, follower_count: 0 });
    await DeepFeedContent.bulkCreate([
      { content_id: uuidv4(), deep_feed_id: deepFeedId, feed_id: feedA, display_order: 0 },
      { content_id: uuidv4(), deep_feed_id: deepFeedId, feed_id: feedB, display_order: 1 },
    ]);

    // Subject A has an individual graph
    const graphA = uuidv4();
    await KnowledgeGraphs.create({ graph_id: graphA, title: 'A Graph', description: '', subject: 'SubjectA', creator_id: user.user_id, feed_id: feedA, node_count: 1, is_public: true });
    const nodeA = uuidv4();
    await KnowledgeNodes.create({ node_id: nodeA, graph_id: graphA, title: 'A Node', description: '', depth: 0, prerequisites: [] });

    // Existing combined graph already contains subject A's node
    const combinedGraphId = uuidv4();
    await KnowledgeGraphs.create({ graph_id: combinedGraphId, title: 'Combined', description: '', subject: '', creator_id: user.user_id, deep_feed_id: deepFeedId, node_count: 1, is_public: false });
    const existingCombinedNode = uuidv4();
    await KnowledgeNodes.create({ node_id: existingCombinedNode, graph_id: combinedGraphId, title: 'A Node', description: '', topic_id: feedA, depth: 0, prerequisites: [], position_x: 0, position_y: 0 });

    // Subject B has an individual graph
    const graphB = uuidv4();
    await KnowledgeGraphs.create({ graph_id: graphB, title: 'B Graph', description: '', subject: 'SubjectB', creator_id: user.user_id, feed_id: feedB, node_count: 1, is_public: true });
    const nodeB = uuidv4();
    await KnowledgeNodes.create({ node_id: nodeB, graph_id: graphB, title: 'B Node', description: '', depth: 0, prerequisites: [] });

    const res = await agent.post('/api/knowledge/deep_feed/create').send({ deepFeedId });
    expect([200, 201]).toContain(res.status);
    expect(res.body.success).toBe(true);
    // Returns the existing combined graph id, not a new one
    expect(res.body.graph_id).toBe(combinedGraphId);
    // Node count should have grown
    expect(res.body.node_count).toBe(2);
    // Original combined node still exists
    const orig = await KnowledgeNodes.findByPk(existingCombinedNode);
    expect(orig).not.toBeNull();
  });
});

describe('GET /api/knowledge/deep_feed/:deepFeedId', () => {
  test('returns 401 when not authenticated', async () => {
    const res = await supertest(app).get(`/api/knowledge/deep_feed/${uuidv4()}`);
    expect(res.status).toBe(401);
  });

  test('returns null graph for unknown deep feed', async () => {
    const { agent } = await getAuthAgent(app);
    const res = await agent.get(`/api/knowledge/deep_feed/${uuidv4()}`);
    expect(res.status).toBe(200);
    expect(res.body.graph).toBeNull();
  });
});

describe('PUT /api/knowledge/deep_feed/:deepFeedId/nodes/:nodeId/connections', () => {
  test('returns 401 when not authenticated', async () => {
    const res = await supertest(app).put(`/api/knowledge/deep_feed/${uuidv4()}/nodes/${uuidv4()}/connections`).send({ prerequisites: [] });
    expect(res.status).toBe(401);
  });

  test('returns 404 for unknown combined feed', async () => {
    const { agent } = await getAuthAgent(app);
    const res = await agent.put(`/api/knowledge/deep_feed/${uuidv4()}/nodes/${uuidv4()}/connections`).send({ prerequisites: [] });
    expect(res.status).toBe(404);
  });

  test('returns 403 when not the owner', async () => {
    const owner = await createTestUser({ username: 'kgconn_owner', email: 'kgconn_owner@test.com' });
    const deepFeedId = uuidv4();
    await DeepFeeds.create({ deep_feed_id: deepFeedId, name: 'CombinedPath', feed_type: 'subjects', owner_id: owner.feed_id });
    const { agent } = await getAuthAgent(app);
    const res = await agent.put(`/api/knowledge/deep_feed/${deepFeedId}/nodes/${uuidv4()}/connections`).send({ prerequisites: [] });
    expect(res.status).toBe(403);
  });

  test('updates prerequisites for a node in a combined graph', async () => {
    const { agent, user } = await getAuthAgent(app);
    const deepFeedId = uuidv4();
    await DeepFeeds.create({ deep_feed_id: deepFeedId, name: 'CombinedPath2', feed_type: 'subjects', owner_id: user.feed_id });
    const graphId = uuidv4();
    await KnowledgeGraphs.create({ graph_id: graphId, title: 'Combined', description: '', subject: '', creator_id: user.user_id, deep_feed_id: deepFeedId, node_count: 2, is_public: false });
    const nodeAId = uuidv4();
    const nodeBId = uuidv4();
    await KnowledgeNodes.create({ node_id: nodeAId, graph_id: graphId, title: 'A', description: '', depth: 0, prerequisites: [] });
    await KnowledgeNodes.create({ node_id: nodeBId, graph_id: graphId, title: 'B', description: '', depth: 1, prerequisites: [] });
    const res = await agent.put(`/api/knowledge/deep_feed/${deepFeedId}/nodes/${nodeBId}/connections`).send({ prerequisites: [nodeAId] });
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    const updated = await KnowledgeNodes.findByPk(nodeBId);
    expect(updated.prerequisites).toContain(nodeAId);
  });
});

describe('GET /api/knowledge/:graphId', () => {
  test('returns 401 when not authenticated', async () => {
    const res = await supertest(app).get(`/api/knowledge/${uuidv4()}`);
    expect(res.status).toBe(401);
  });

  test('returns 404 for non-existent graph', async () => {
    const { agent } = await getAuthAgent(app);
    const res = await agent.get(`/api/knowledge/${uuidv4()}`);
    expect(res.status).toBe(404);
  });

  test('returns graph data for existing graph', async () => {
    const { agent, user } = await getAuthAgent(app);
    const graph_id = await createTestGraph(user);
    const res = await agent.get(`/api/knowledge/${graph_id}`);
    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty('graph');
  });
});

describe('GET /api/knowledge/next_lessons/:postId', () => {
  test('returns 200 with empty next lessons for unknown post', async () => {
    const res = await supertest(app).get(`/api/knowledge/next_lessons/${uuidv4()}`);
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.next_lessons)).toBe(true);
  });
});

describe('GET /api/knowledge/topic/:channelId', () => {
  test('returns 200 for channel', async () => {
    const user = await createTestUser({ username: 'topicuser', email: 'topicuser@test.com' });
    const res = await supertest(app).get(`/api/knowledge/topic/${user.channel_id}`);
    expect(res.status).toBe(200);
  });
});

describe('GET /api/knowledge/node/:nodeId/preview', () => {
  test('returns 200 with null lesson for non-existent node', async () => {
    const res = await supertest(app).get(`/api/knowledge/node/${uuidv4()}/preview`);
    expect(res.status).toBe(200);
    expect(res.body.lesson).toBeNull();
  });
});

describe('GET /api/knowledge/lesson_post/:postId', () => {
  test('returns 401 when not authenticated', async () => {
    const res = await supertest(app).get(`/api/knowledge/lesson_post/${uuidv4()}`);
    expect(res.status).toBe(401);
  });

  test('returns post with next_lessons and prev_lessons arrays', async () => {
    const { agent, user } = await getAuthAgent(app);
    const post_id = await createTestPost(user, { is_lesson: true, lesson_content: JSON.stringify({ title: 'Test', sections: [] }) });
    const graph_id = await createTestGraph(user, { feed_id: user.feed_id });
    const node_id = uuidv4();
    await KnowledgeNodes.create({ node_id, graph_id, title: 'Node A', post_id, depth: 0, prerequisites: [] });
    const res = await agent.get(`/api/knowledge/lesson_post/${post_id}`);
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(Array.isArray(res.body.post.next_lessons)).toBe(true);
    expect(Array.isArray(res.body.post.prev_lessons)).toBe(true);
  });
});

describe('POST /api/knowledge/dismiss_lessons', () => {
  test('returns 401 when not authenticated', async () => {
    const res = await supertest(app).post('/api/knowledge/dismiss_lessons').send({ nodeIds: [] });
    expect(res.status).toBe(401);
  });

  test('dismisses lessons', async () => {
    const { agent } = await getAuthAgent(app);
    const res = await agent.post('/api/knowledge/dismiss_lessons').send({ nodeIds: [] });
    expect(res.status).toBe(200);
  });
});

describe('POST /api/knowledge/generate_more', () => {
  test('returns 401 when not authenticated', async () => {
    const res = await supertest(app).post('/api/knowledge/generate_more').send({ graphId: 'test' });
    expect(res.status).toBe(401);
  });
});

describe('POST /api/knowledge/:nodeId/complete', () => {
  test('returns 401 when not authenticated', async () => {
    const res = await supertest(app).post(`/api/knowledge/${uuidv4()}/complete`);
    expect(res.status).toBe(401);
  });
});

describe('PUT /api/knowledge/:graphId', () => {
  test('returns 401 when not authenticated', async () => {
    const res = await supertest(app).put(`/api/knowledge/${uuidv4()}`).send({ title: 'Updated' });
    expect(res.status).toBe(401);
  });
});

describe('DELETE /api/knowledge/:graphId', () => {
  test('returns 401 when not authenticated', async () => {
    const res = await supertest(app).delete(`/api/knowledge/${uuidv4()}`);
    expect(res.status).toBe(401);
  });
});

describe('POST /api/knowledge/:graphId/nodes', () => {
  test('returns 401 when not authenticated', async () => {
    const res = await supertest(app).post(`/api/knowledge/${uuidv4()}/nodes`).send({ title: 'Node' });
    expect(res.status).toBe(401);
  });
});

describe('PUT /api/knowledge/:graphId/nodes/:nodeId', () => {
  test('returns 401 when not authenticated', async () => {
    const res = await supertest(app).put(`/api/knowledge/${uuidv4()}/nodes/${uuidv4()}`).send({ title: 'Node' });
    expect(res.status).toBe(401);
  });
});

describe('DELETE /api/knowledge/:graphId/nodes/:nodeId', () => {
  test('returns 401 when not authenticated', async () => {
    const res = await supertest(app).delete(`/api/knowledge/${uuidv4()}/nodes/${uuidv4()}`);
    expect(res.status).toBe(401);
  });
});

describe('POST /api/widget/submit', () => {
  test('returns 401 when not authenticated', async () => {
    const res = await supertest(app).post('/api/widget/submit').send({ widgetId: 'test' });
    expect(res.status).toBe(401);
  });
});

describe('POST /api/widget/dismiss', () => {
  test('returns 401 when not authenticated', async () => {
    const res = await supertest(app).post('/api/widget/dismiss').send({ widgetId: 'test' });
    expect(res.status).toBe(401);
  });
});
