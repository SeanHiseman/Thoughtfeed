jest.mock('../../functions/lessons/lessonGenerator.js');
jest.mock('../../functions/lessons/concepts.js');
jest.mock('../../functions/lessons/api.js');
jest.mock('../../functions/lessons/audioFlashcards.js');
jest.mock('../../functions/lessons/pdfExtractor.js');
jest.mock('../../functions/lessons/topicResolution.js');
jest.mock('../../functions/media_handling/s3Handling.js');
jest.mock('../../custom_algorithms/priorityEngine.js');
jest.mock('openai');

import supertest from 'supertest';
import { v4 as uuidv4 } from 'uuid';
import createApp from '../testApp.js';
import { createTestUser, getAuthAgent, createTestPost } from '../helpers.js';

let app;
beforeAll(() => { app = createApp(); });

describe('POST /api/generate_lesson', () => {
  test('returns 401 when not authenticated', async () => {
    const res = await supertest(app).post('/api/generate_lesson').send({ topic: 'Math' });
    expect(res.status).toBe(401);
  });
});

describe('GET /api/lesson_content/:postId', () => {
  test('returns 401 when not authenticated', async () => {
    const res = await supertest(app).get('/api/lesson_content/some-post-id');
    expect(res.status).toBe(401);
  });

  test('returns 404 for non-existent post', async () => {
    const { agent } = await getAuthAgent(app);
    const res = await agent.get(`/api/lesson_content/${uuidv4()}`);
    expect(res.status).toBe(404);
  });

  test('returns lesson content for existing lesson post', async () => {
    const { agent, user } = await getAuthAgent(app);
    const lessonContent = {
      title: 'Test Lesson',
      overview: 'Test overview',
      sections: [{ type: 'text', title: 'Intro', content: 'Hello' }]
    };
    const post_id = await createTestPost(user, {
      is_lesson: true,
      lesson_content: lessonContent
    });
    const res = await agent.get(`/api/lesson_content/${post_id}`);
    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty('lesson_content');
  });
});

describe('POST /api/award_question_xp', () => {
  test('returns 401 when not authenticated', async () => {
    const res = await supertest(app).post('/api/award_question_xp').send({ postId: 'test' });
    expect(res.status).toBe(401);
  });

  test('awards XP for question', async () => {
    const owner = await createTestUser({ username: 'xpowner', email: 'xpowner@test.com' });
    const { agent, user } = await getAuthAgent(app);
    const post_id = await createTestPost(owner, { is_lesson: true });
    const res = await agent.post('/api/award_question_xp').send({
      postId: post_id,
      feedId: owner.feed_id,
      xpAmount: 10,
      source: 'quiz_correct'
    });
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
  });
});

describe('POST /api/assess_answer', () => {
  test('returns 401 when not authenticated', async () => {
    const res = await supertest(app).post('/api/assess_answer').send({ answer: 'test' });
    expect(res.status).toBe(401);
  });

  test('returns 400 when missing required fields', async () => {
    const { agent } = await getAuthAgent(app);
    const res = await agent.post('/api/assess_answer').send({});
    expect(res.status).toBe(400);
  });
});

describe('POST /api/submit_lesson_score', () => {
  test('returns 401 when not authenticated', async () => {
    const res = await supertest(app).post('/api/submit_lesson_score').send({ postId: 'test', score: 85 });
    expect(res.status).toBe(401);
  });

  test('submits score for lesson', async () => {
    const owner = await createTestUser({ username: 'scoreowner', email: 'scoreowner@test.com' });
    const { agent, user } = await getAuthAgent(app);
    const post_id = await createTestPost(owner, { is_lesson: true });
    const res = await agent.post('/api/submit_lesson_score').send({
      postId: post_id,
      score: 90,
      total: 10
    });
    expect(res.status).toBe(200);
  });
});

describe('GET /api/my_concept_mastery', () => {
  test('returns 401 when not authenticated', async () => {
    const res = await supertest(app).get('/api/my_concept_mastery');
    expect(res.status).toBe(401);
  });

  test('returns empty concept mastery', async () => {
    const { agent } = await getAuthAgent(app);
    const res = await agent.get('/api/my_concept_mastery');
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.mastery)).toBe(true);
  });
});

describe('POST /api/publish_lesson', () => {
  test('returns 401 when not authenticated', async () => {
    const res = await supertest(app).post('/api/publish_lesson').send({ postId: 'test' });
    expect(res.status).toBe(401);
  });
});

describe('PUT /api/update_lesson_content', () => {
  test('returns 401 when not authenticated', async () => {
    const res = await supertest(app).put('/api/update_lesson_content').send({ postId: 'test' });
    expect(res.status).toBe(401);
  });
});

describe('POST /api/lesson_audio/:postId', () => {
  test('returns 401 when not authenticated', async () => {
    const res = await supertest(app).post('/api/lesson_audio/test-id');
    expect(res.status).toBe(401);
  });
});

describe('POST /api/lesson_flashcards/:postId', () => {
  test('returns 401 when not authenticated', async () => {
    const res = await supertest(app).post('/api/lesson_flashcards/test-id');
    expect(res.status).toBe(401);
  });
});
