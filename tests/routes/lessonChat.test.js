jest.mock('openai');
jest.mock('../../functions/lessons/api.js');
jest.mock('../../functions/media_handling/s3Handling.js');
jest.mock('@anthropic-ai/sdk');

import supertest from 'supertest';
import { v4 as uuidv4 } from 'uuid';
import createApp from '../testApp.js';
import { createTestUser, getAuthAgent, createTestPost } from '../helpers.js';

let app;
beforeAll(() => { app = createApp(); });

describe('POST /api/lesson_chat', () => {
  test('returns 401 when not authenticated', async () => {
    const res = await supertest(app).post('/api/lesson_chat').send({ message: 'Hello' });
    expect(res.status).toBe(401);
  });

  test('returns 403 when no membership (checked before field validation)', async () => {
    const { agent } = await getAuthAgent(app);
    const res = await agent.post('/api/lesson_chat').send({});
    expect(res.status).toBe(403);
  });
});

describe('POST /api/lesson_chat/save_insight', () => {
  test('returns 401 when not authenticated', async () => {
    const res = await supertest(app).post('/api/lesson_chat/save_insight').send({ insight: 'test' });
    expect(res.status).toBe(401);
  });

  test('returns 400 when conversation is missing', async () => {
    const { agent } = await getAuthAgent(app);
    const res = await agent.post('/api/lesson_chat/save_insight').send({
      post_id: uuidv4(),
      channel_id: uuidv4()
    });
    expect(res.status).toBe(400);
  });
});

describe('GET /api/lesson_chat/insights/:channelId', () => {
  test('returns 401 when not authenticated', async () => {
    const res = await supertest(app).get('/api/lesson_chat/insights/test-channel');
    expect(res.status).toBe(401);
  });

  test('returns empty insights list', async () => {
    const { agent, user } = await getAuthAgent(app);
    const res = await agent.get(`/api/lesson_chat/insights/${user.channel_id}`);
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.insights)).toBe(true);
  });
});

describe('POST /api/widget/translate', () => {
  test('returns 401 when not authenticated', async () => {
    const res = await supertest(app).post('/api/widget/translate').send({ text: 'test', targetLang: 'fr' });
    expect(res.status).toBe(401);
  });

  test('returns 400 when missing text', async () => {
    const { agent } = await getAuthAgent(app);
    const res = await agent.post('/api/widget/translate').send({ targetLang: 'fr' });
    expect(res.status).toBe(400);
  });
});

describe('POST /api/widget/chat/start', () => {
  test('returns 401 when not authenticated', async () => {
    const res = await supertest(app).post('/api/widget/chat/start').send({ context: 'test' });
    expect(res.status).toBe(401);
  });

  test('returns 400 when missing context', async () => {
    const { agent } = await getAuthAgent(app);
    const res = await agent.post('/api/widget/chat/start').send({});
    expect(res.status).toBe(400);
  });
});

describe('POST /api/widget/chat', () => {
  test('returns 401 when not authenticated', async () => {
    const res = await supertest(app).post('/api/widget/chat').send({ message: 'Hello' });
    expect(res.status).toBe(401);
  });

  test('returns 403 when no membership (checked before field validation)', async () => {
    const { agent } = await getAuthAgent(app);
    const res = await agent.post('/api/widget/chat').send({});
    expect(res.status).toBe(403);
  });
});

describe('POST /api/widget/chat/complete', () => {
  test('returns 401 when not authenticated', async () => {
    const res = await supertest(app).post('/api/widget/chat/complete').send({ sessionId: 'test' });
    expect(res.status).toBe(401);
  });
});

describe('POST /api/widget/generate_problem', () => {
  test('returns 401 when not authenticated', async () => {
    const res = await supertest(app).post('/api/widget/generate_problem').send({ topic: 'algebra' });
    expect(res.status).toBe(401);
  });
});

describe('POST /api/widget/generate_discussion', () => {
  test('returns 401 when not authenticated', async () => {
    const res = await supertest(app).post('/api/widget/generate_discussion').send({ topic: 'test' });
    expect(res.status).toBe(401);
  });
});

describe('POST /api/widget/grade_response', () => {
  test('returns 401 when not authenticated', async () => {
    const res = await supertest(app).post('/api/widget/grade_response').send({ response: 'test' });
    expect(res.status).toBe(401);
  });
});

describe('POST /api/widget/bank/validate', () => {
  test('returns 401 when not authenticated', async () => {
    const res = await supertest(app).post('/api/widget/bank/validate').send({ bankId: 'test' });
    expect(res.status).toBe(401);
  });
});

describe('POST /api/widget/tts', () => {
  test('returns 401 when not authenticated', async () => {
    const res = await supertest(app).post('/api/widget/tts').send({ text: 'Hello' });
    expect(res.status).toBe(401);
  });

  test('returns 400 when missing text', async () => {
    const { agent } = await getAuthAgent(app);
    const res = await agent.post('/api/widget/tts').send({});
    expect(res.status).toBe(400);
  });
});
