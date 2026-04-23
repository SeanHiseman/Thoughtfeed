jest.mock('../../functions/media_handling/s3Handling.js');
jest.mock('../../functions/media_handling/deleteMedia.js');
jest.mock('../../functions/media_handling/updateMediaFiles.js');
jest.mock('../../functions/media_handling/imageUpload.js');
jest.mock('../../functions/contentAnalyser.js');
jest.mock('../../functions/postRanking.js');
jest.mock('../../custom_algorithms/applyAlgorithm.js');

import supertest from 'supertest';
import { v4 as uuidv4 } from 'uuid';
import createApp from '../testApp.js';
import { createTestUser, getAuthAgent, createTestPost } from '../helpers.js';
import { Posts, PostDrafts, PostVotes } from '../../models/relationships.js';
import { ApplyAlgorithm } from '../../custom_algorithms/applyAlgorithm.js';

let app;
beforeAll(() => { app = createApp(); });

describe('POST /api/channel_posts', () => {
  test('returns 200 with posts array', async () => {
    const user = await createTestUser();
    ApplyAlgorithm.mockResolvedValueOnce({ posts: [], status: 'success', message: null });
    const res = await supertest(app).post('/api/channel_posts').send({
      feedId: user.feed_id,
      channelId: user.channel_id,
      page: 1
    });
    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty('posts');
  });
});

describe('POST /api/content_vote', () => {
  test('returns 401 when not authenticated', async () => {
    const res = await supertest(app).post('/api/content_vote').send({
      postId: 'test',
      voteType: 'upvote'
    });
    expect(res.status).toBe(401);
  });

  test('records upvote when authenticated', async () => {
    const owner = await createTestUser();
    const { agent, user: voter } = await getAuthAgent(app);
    const post_id = await createTestPost(owner);
    const res = await agent.post('/api/content_vote').send({
      postId: post_id,
      voteType: 'upvote',
      feedId: voter.feed_id
    });
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
  });

  test('removes vote when voting same way twice', async () => {
    const owner = await createTestUser();
    const { agent, user: voter } = await getAuthAgent(app);
    const post_id = await createTestPost(owner);
    await agent.post('/api/content_vote').send({ postId: post_id, voteType: 'upvote', feedId: voter.feed_id });
    const res = await agent.post('/api/content_vote').send({ postId: post_id, voteType: 'upvote', feedId: voter.feed_id });
    expect(res.status).toBe(200);
  });
});

describe('GET /api/get_post_drafts', () => {
  test('returns 401 when not authenticated', async () => {
    const res = await supertest(app).get('/api/get_post_drafts').query({ channel_id: 'test' });
    expect(res.status).toBe(401);
  });

  test('returns empty drafts array', async () => {
    const { agent, user } = await getAuthAgent(app);
    const res = await agent.get('/api/get_post_drafts').query({
      channel_id: user.channel_id,
      poster_id: user.feed_id
    });
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.drafts)).toBe(true);
  });
});

describe('DELETE /api/remove_draft', () => {
  test('returns 401 when not authenticated', async () => {
    const res = await supertest(app).delete('/api/remove_draft').send({ draft: { draft_id: 'test' } });
    expect(res.status).toBe(401);
  });

  test('returns 200 for non-existent draft (route is idempotent)', async () => {
    const { agent } = await getAuthAgent(app);
    const res = await agent.delete('/api/remove_draft').send({ draft: { draft_id: uuidv4() } });
    expect(res.status).toBe(200);
  });

  test('deletes own draft successfully', async () => {
    const { agent, user } = await getAuthAgent(app);
    const draft_id = uuidv4();
    await PostDrafts.create({
      draft_id,
      feed_id: user.feed_id,
      channel_id: user.channel_id,
      poster_id: user.feed_id,
      content: '<p>Draft content</p>'
    });
    const res = await agent.delete('/api/remove_draft').send({ draft: { draft_id } });
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
  });
});

describe('DELETE /api/remove_post', () => {
  test('returns 401 when not authenticated', async () => {
    const res = await supertest(app).delete('/api/remove_post').send({ post: { post_id: 'test' } });
    expect(res.status).toBe(401);
  });

  test('returns 403 when deleting another user\'s post', async () => {
    const owner = await createTestUser();
    const { agent } = await getAuthAgent(app);
    const post_id = await createTestPost(owner);
    const res = await agent.delete('/api/remove_post').send({ post: { post_id } });
    expect(res.status).toBe(403);
  });

  test('deletes own post successfully', async () => {
    const { agent, user } = await getAuthAgent(app);
    const post_id = await createTestPost(user);
    const res = await agent.delete('/api/remove_post').send({ post: { post_id } });
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    const found = await Posts.findByPk(post_id);
    expect(found).toBeNull();
  });
});

describe('POST /api/increment_views', () => {
  test('returns 401 when not authenticated', async () => {
    const res = await supertest(app).post('/api/increment_views').send({ postId: 'test' });
    expect(res.status).toBe(401);
  });

  test('records view when authenticated', async () => {
    const owner = await createTestUser();
    const { agent, user } = await getAuthAgent(app);
    const post_id = await createTestPost(owner);
    const res = await agent.post('/api/increment_views').send({
      postId: post_id,
      viewerId: user.feed_id
    });
    expect(res.status).toBe(200);
  });
});

describe('GET /api/post_replies/:postId', () => {
  test('returns 200 with empty replies for post with no replies', async () => {
    const user = await createTestUser();
    const post_id = await createTestPost(user);
    const res = await supertest(app).get(`/api/post_replies/${post_id}`);
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body)).toBe(true);
  });
});

describe('POST /api/toggle_repost', () => {
  test('returns 401 when not authenticated', async () => {
    const res = await supertest(app).post('/api/toggle_repost').send({ postId: 'test' });
    expect(res.status).toBe(401);
  });

  test('creates a repost when authenticated', async () => {
    const owner = await createTestUser();
    const { agent, user } = await getAuthAgent(app);
    const post_id = await createTestPost(owner);
    const res = await agent.post('/api/toggle_repost').send({
      postId: post_id,
      feedId: user.feed_id,
      channelId: user.channel_id
    });
    expect(res.status).toBe(200);
  });
});

describe('POST /api/move_lesson', () => {
  test('returns 401 when not authenticated', async () => {
    const res = await supertest(app).post('/api/move_lesson').send({ postId: 'test' });
    expect(res.status).toBe(401);
  });
});
