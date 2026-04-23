jest.mock('../../custom_algorithms/applyAlgorithm.js');
jest.mock('openai');

import supertest from 'supertest';
import createApp from '../testApp.js';
import { createTestUser, getAuthAgent } from '../helpers.js';
import { ApplyAlgorithm } from '../../custom_algorithms/applyAlgorithm.js';

let app;
beforeAll(() => { app = createApp(); });

describe('POST /api/search', () => {
  test('returns 400 for empty keyword', async () => {
    const res = await supertest(app).post('/api/search').send({ keyword: '' });
    expect(res.status).toBe(400);
  });

  test('returns 400 when keyword is missing', async () => {
    const res = await supertest(app).post('/api/search').send({});
    expect(res.status).toBe(400);
  });

  test('returns 200 with results for valid keyword', async () => {
    ApplyAlgorithm.mockResolvedValueOnce({ posts: [], status: 'success', message: null });
    const res = await supertest(app).post('/api/search').send({ keyword: 'test' });
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(Array.isArray(res.body.feeds)).toBe(true);
    expect(Array.isArray(res.body.posts)).toBe(true);
  });

  test('returns matching feeds in results', async () => {
    await createTestUser({ username: 'searchableuser', email: 'searchable@test.com' });
    ApplyAlgorithm.mockResolvedValueOnce({ posts: [], status: 'success', message: null });
    const res = await supertest(app).post('/api/search').send({ keyword: 'searchableuser' });
    expect(res.status).toBe(200);
    expect(res.body.feeds.length).toBeGreaterThanOrEqual(1);
  });
});

describe('POST /api/feedback', () => {
  test('returns 401 when not authenticated', async () => {
    const res = await supertest(app).post('/api/feedback').send({
      message: 'This is feedback',
      userId: 'test'
    });
    expect(res.status).toBe(401);
  });

  test('submits feedback when authenticated', async () => {
    const { agent, user } = await getAuthAgent(app);
    const res = await agent.post('/api/feedback').send({
      message: 'This is a valid test feedback message that is long enough.',
      userId: user.user_id,
      isDeletion: false
    });
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
  });

  test('returns 400 for message too short', async () => {
    const { agent, user } = await getAuthAgent(app);
    const res = await agent.post('/api/feedback').send({
      message: 'Too short',
      userId: user.user_id
    });
    expect(res.status).toBe(400);
  });
});

describe('POST /api/transcribe_voice', () => {
  test('returns 401 when not authenticated', async () => {
    const res = await supertest(app).post('/api/transcribe_voice');
    expect(res.status).toBe(401);
  });

  test('returns 400 when no audio file provided', async () => {
    const { agent } = await getAuthAgent(app);
    const res = await agent.post('/api/transcribe_voice');
    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
  });
});
