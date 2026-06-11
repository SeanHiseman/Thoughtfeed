jest.mock('node-cron');
jest.mock('stripe');
jest.mock('nodemailer');

import supertest from 'supertest';
import { v4 as uuidv4 } from 'uuid';
import createApp from '../testApp.js';
import { createTestUser, getAuthAgent, loginUser } from '../helpers.js';
import { Feeds, UserSubjectXP, Users } from '../../models/relationships.js';

let app;
beforeAll(() => { app = createApp(); });

describe('POST /api/change_username', () => {
  test('returns 401 when not authenticated', async () => {
    const res = await supertest(app).post('/api/change_username').send({
      newName: 'newname',
      user_id: 'test',
      feed_id: 'test'
    });
    expect(res.status).toBe(401);
  });

  test('updates username successfully', async () => {
    const { agent, user } = await getAuthAgent(app);
    const res = await agent.post('/api/change_username').send({
      newName: 'updatedname123',
      user_id: user.user_id,
      feed_id: user.feed_id
    });
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    const updated = await Users.findByPk(user.user_id);
    expect(updated.username).toBe('updatedname123');
  });

  test('returns 409 when username already taken', async () => {
    await createTestUser({ username: 'existingname', email: 'existingname@test.com' });
    const { agent, user } = await getAuthAgent(app);
    const res = await agent.post('/api/change_username').send({
      newName: 'existingname',
      user_id: user.user_id,
      feed_id: user.feed_id
    });
    expect(res.status).toBe(409);
  });

  test('returns 200 when name is unchanged', async () => {
    const { agent, user } = await getAuthAgent(app);
    const res = await agent.post('/api/change_username').send({
      newName: user.username,
      user_id: user.user_id,
      feed_id: user.feed_id
    });
    expect(res.status).toBe(200);
  });
});

describe('POST /api/change_theme', () => {
  test('returns 401 when not authenticated', async () => {
    const res = await supertest(app).post('/api/change_theme').send({ theme: '{}' });
    expect(res.status).toBe(401);
  });

  test('updates theme successfully', async () => {
    const { agent } = await getAuthAgent(app);
    const theme = { dark: '#111', light: '#eee', border: '#333', darkest: '#000', lightest: '#fff' };
    const res = await agent.post('/api/change_theme').send({ theme });
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
  });
});

describe('POST /api/change_lesson_settings', () => {
  test('returns 401 when not authenticated', async () => {
    const res = await supertest(app).post('/api/change_lesson_settings').send({ lessonSettings: {} });
    expect(res.status).toBe(401);
  });

  test('updates lesson settings successfully', async () => {
    const { agent } = await getAuthAgent(app);
    const settings = {
      difficulty: 'Advanced',
      lessonLength: 'Long',
      sectionLength: 'Long',
      courseLength: 'Long',
      includeQuiz: true,
      includeWritten: false
    };
    const res = await agent.post('/api/change_lesson_settings').send({ lessonSettings: settings });
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
  });

  test('returns 400 for invalid settings', async () => {
    const { agent } = await getAuthAgent(app);
    const res = await agent.post('/api/change_lesson_settings').send({ lessonSettings: 'not-an-object' });
    expect(res.status).toBe(400);
  });
});

describe('GET /api/my_xp_stats', () => {
  test('returns 401 when not authenticated', async () => {
    const res = await supertest(app).get('/api/my_xp_stats');
    expect(res.status).toBe(401);
  });

  test('returns xp stats for authenticated user', async () => {
    const { agent } = await getAuthAgent(app);
    const res = await agent.get('/api/my_xp_stats');
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body).toHaveProperty('totalXp');
    expect(res.body).toHaveProperty('level');
  });
});

describe('GET /api/xp_stats/:feedName', () => {
  test('returns 404 for unknown user', async () => {
    const res = await supertest(app).get('/api/xp_stats/unknownuser99999');
    expect(res.status).toBe(404);
  });

  test('returns xp stats for existing user', async () => {
    const user = await createTestUser({ username: 'xpstatsuser', email: 'xpstats@test.com' });
    const res = await supertest(app).get(`/api/xp_stats/${user.username}`);
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
  });

  test('hides private subject xp on public profile views', async () => {
    const user = await createTestUser({ username: 'xpprivateuser', email: 'xpprivate@test.com' });
    const publicSubjectId = uuidv4();
    const privateSubjectId = uuidv4();

    await Feeds.create({
      feed_id: publicSubjectId,
      feed_name: 'PublicSubjectXP',
      description: '',
      feed_photo: 'default.jpg',
      type: 'public',
      is_group: true,
      feed_owner: user.user_id,
      follower_count: 0
    });

    await Feeds.create({
      feed_id: privateSubjectId,
      feed_name: 'PrivateSubjectXP',
      description: '',
      feed_photo: 'default.jpg',
      type: 'private',
      is_group: true,
      feed_owner: user.user_id,
      follower_count: 0
    });

    await UserSubjectXP.bulkCreate([
      { id: uuidv4(), user_id: user.user_id, feed_id: publicSubjectId, xp: 50 },
      { id: uuidv4(), user_id: user.user_id, feed_id: privateSubjectId, xp: 80 }
    ]);

    const publicRes = await supertest(app).get(`/api/xp_stats/${user.username}`);
    expect(publicRes.status).toBe(200);
    expect(publicRes.body.subjects).toHaveLength(1);
    expect(publicRes.body.subjects[0].feed_id).toBe(publicSubjectId);

    const { agent } = await getAuthAgent(app, { username: 'xpviewer', email: 'xpviewer@test.com' });
    const ownRes = await agent.get(`/api/xp_stats/${user.username}`);
    expect(ownRes.status).toBe(200);
    expect(ownRes.body.subjects).toHaveLength(1);
    expect(ownRes.body.subjects[0].feed_id).toBe(publicSubjectId);

    const { agent: ownerAgent } = await loginUser(app, user.email, user.password);
    const ownerRes = await ownerAgent.get(`/api/xp_stats/${user.username}`);
    expect(ownerRes.status).toBe(200);
    expect(ownerRes.body.subjects).toHaveLength(2);
    expect(ownerRes.body.subjects.map(s => s.feed_id).sort()).toEqual([privateSubjectId, publicSubjectId].sort());
  });
});

describe('GET /api/subscription_status', () => {
  test('returns 401 when not authenticated', async () => {
    const res = await supertest(app).get('/api/subscription_status');
    expect(res.status).toBe(401);
  });

  test('returns subscription status for authenticated user', async () => {
    const { agent } = await getAuthAgent(app);
    const res = await agent.get('/api/subscription_status');
    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty('has_membership');
  });
});

describe('POST /api/create_checkout_session', () => {
  test('returns 401 when not authenticated', async () => {
    const res = await supertest(app).post('/api/create_checkout_session').send({ planType: 'monthly' });
    expect(res.status).toBe(401);
  });

  test('returns checkout URL when authenticated', async () => {
    const { agent } = await getAuthAgent(app);
    const res = await agent.post('/api/create_checkout_session').send({ planType: 'monthly' });
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.url).toBeDefined();
  });
});

describe('POST /api/cancel_subscription', () => {
  test('returns 401 when not authenticated', async () => {
    const res = await supertest(app).post('/api/cancel_subscription');
    expect(res.status).toBe(401);
  });

  test('returns 400 when no active subscription', async () => {
    const { agent } = await getAuthAgent(app);
    const res = await agent.post('/api/cancel_subscription');
    expect(res.status).toBe(400);
  });
});

describe('POST /api/change_email', () => {
  test('returns 401 when not authenticated', async () => {
    const res = await supertest(app).post('/api/change_email').send({ email: 'new@test.com', userId: 'test' });
    expect(res.status).toBe(401);
  });
});
