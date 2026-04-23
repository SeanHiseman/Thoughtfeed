jest.mock('nodemailer');
jest.mock('passport-google-oauth20');
jest.mock('../../functions/media_handling/deleteMedia.js');

import supertest from 'supertest';
import jwt from 'jsonwebtoken';
import createApp from '../testApp.js';
import { createTestUser, loginUser, getAuthAgent } from '../helpers.js';
import { Users } from '../../models/relationships.js';

let app;
beforeAll(() => { app = createApp(); });

describe('POST /api/join', () => {
  test('creates user and returns 200 with valid data', async () => {
    const res = await supertest(app).post('/api/join').send({
      email: 'new@test.com',
      username: 'newuser',
      password: 'Password123!'
    });
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
  });

  test('returns 409 if email already registered', async () => {
    await createTestUser({ email: 'dup@test.com', username: 'dupuser' });
    const res = await supertest(app).post('/api/join').send({
      email: 'dup@test.com',
      username: 'newuser2',
      password: 'Password123!'
    });
    expect(res.status).toBe(409);
  });

  test('returns 409 if username already taken', async () => {
    await createTestUser({ username: 'takenuser', email: 'taken@test.com' });
    const res = await supertest(app).post('/api/join').send({
      email: 'newemail@test.com',
      username: 'takenuser',
      password: 'Password123!'
    });
    expect(res.status).toBe(409);
  });

  test('returns 400 for invalid email', async () => {
    const res = await supertest(app).post('/api/join').send({
      email: 'not-an-email',
      username: 'testuser',
      password: 'Password123!'
    });
    expect(res.status).toBe(400);
  });
});

describe('POST /api/login', () => {
  test('returns 200 with valid credentials', async () => {
    const user = await createTestUser({ email: 'login@test.com', username: 'loginuser', verified: true });
    const res = await supertest(app).post('/api/login').send({
      usernameOrEmail: user.email,
      password: user.password
    });
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.user).toBeDefined();
  });

  test('returns 401 for wrong password', async () => {
    const user = await createTestUser({ email: 'wrongpass@test.com', username: 'wrongpassuser' });
    const res = await supertest(app).post('/api/login').send({
      usernameOrEmail: user.email,
      password: 'WrongPassword!'
    });
    expect(res.status).toBe(401);
  });

  test('returns 401 if email not verified', async () => {
    const user = await createTestUser({ email: 'unverified@test.com', username: 'unverifieduser', verified: false });
    const res = await supertest(app).post('/api/login').send({
      usernameOrEmail: user.email,
      password: user.password
    });
    expect(res.status).toBe(401);
    expect(res.body.message).toMatch(/verify/i);
  });

  test('returns 401 for non-existent user', async () => {
    const res = await supertest(app).post('/api/login').send({
      usernameOrEmail: 'nobody@test.com',
      password: 'AnyPassword123!'
    });
    expect(res.status).toBe(401);
  });

  test('can login with username instead of email', async () => {
    const user = await createTestUser({ email: 'byuser@test.com', username: 'loginbyusername' });
    const res = await supertest(app).post('/api/login').send({
      usernameOrEmail: user.username,
      password: user.password
    });
    expect(res.status).toBe(200);
  });
});

describe('POST /api/logout', () => {
  test('returns 200', async () => {
    const { agent } = await getAuthAgent(app);
    const res = await agent.post('/api/logout');
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
  });
});

describe('GET /api/check_authentication', () => {
  test('returns 403 when not authenticated', async () => {
    const res = await supertest(app).get('/api/check_authentication');
    expect(res.status).toBe(403);
    expect(res.body.authenticated).toBe(false);
  });

  test('returns 200 and user data when authenticated', async () => {
    const { agent } = await getAuthAgent(app);
    const res = await agent.get('/api/check_authentication');
    expect(res.status).toBe(200);
    expect(res.body.authenticated).toBe(true);
  });
});

describe('GET /api/verify-email', () => {
  test('returns 400 for missing token', async () => {
    const res = await supertest(app).get('/api/verify-email');
    expect(res.status).toBe(400);
  });

  test('returns 400 for invalid token', async () => {
    const res = await supertest(app).get('/api/verify-email?token=invalidtoken');
    expect(res.status).toBe(400);
  });

  test('returns 200 for valid token', async () => {
    const user = await createTestUser({ email: 'verify@test.com', username: 'verifyuser', verified: false });
    const token = jwt.sign(
      { email: user.email, userId: user.user_id, type: 'email_verification' },
      process.env.JWT_SECRET,
      { expiresIn: '24h' }
    );
    const expiry = new Date(Date.now() + 24 * 60 * 60 * 1000);
    await Users.update(
      { verification_token: token, verification_token_expires: expiry },
      { where: { user_id: user.user_id } }
    );
    const res = await supertest(app).get(`/api/verify-email?token=${token}`);
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
  });
});

describe('POST /api/forgot-password', () => {
  test('returns 200 even if user not found (security)', async () => {
    const res = await supertest(app).post('/api/forgot-password').send({
      email: 'nobody@test.com'
    });
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
  });

  test('returns 200 and sends reset email for existing user', async () => {
    const user = await createTestUser({ email: 'forgot@test.com', username: 'forgotuser' });
    const res = await supertest(app).post('/api/forgot-password').send({
      email: user.email
    });
    expect(res.status).toBe(200);
  });

  test('returns 400 for invalid email format', async () => {
    const res = await supertest(app).post('/api/forgot-password').send({
      email: 'not-valid'
    });
    expect(res.status).toBe(400);
  });
});

describe('POST /api/reset-password', () => {
  test('returns 400 for invalid token', async () => {
    const res = await supertest(app).post('/api/reset-password').send({
      password: 'NewPassword123!',
      token: 'invalid-token'
    });
    expect(res.status).toBe(400);
  });

  test('returns 200 for valid reset token', async () => {
    const user = await createTestUser({ email: 'reset@test.com', username: 'resetuser' });
    const token = jwt.sign(
      { email: user.email, userId: user.user_id, type: 'password_reset' },
      process.env.JWT_SECRET,
      { expiresIn: '1h' }
    );
    const expiry = new Date(Date.now() + 60 * 60 * 1000);
    await Users.update(
      { reset_token: token, reset_token_expires: expiry },
      { where: { user_id: user.user_id } }
    );
    const res = await supertest(app).post('/api/reset-password').send({
      password: 'NewPassword123!',
      token
    });
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
  });
});

describe('POST /api/resend-verification', () => {
  test('returns 404 for unknown email', async () => {
    const res = await supertest(app).post('/api/resend-verification').send({
      email: 'nobody@test.com'
    });
    expect(res.status).toBe(404);
  });

  test('returns 400 if already verified', async () => {
    const user = await createTestUser({ email: 'alreadyverified@test.com', username: 'alreadyverified', verified: true });
    const res = await supertest(app).post('/api/resend-verification').send({
      email: user.email
    });
    expect(res.status).toBe(400);
  });

  test('returns 200 for unverified user', async () => {
    const user = await createTestUser({ email: 'resend@test.com', username: 'resenduser', verified: false });
    const res = await supertest(app).post('/api/resend-verification').send({
      email: user.email
    });
    expect(res.status).toBe(200);
  });
});

describe('POST /api/change_password', () => {
  test('returns 401 when not authenticated', async () => {
    const res = await supertest(app).post('/api/change_password').send({
      password: 'NewPassword123!',
      user_id: 'some-id'
    });
    expect(res.status).toBe(401);
  });

  test('returns 200 when authenticated', async () => {
    const { agent, user } = await getAuthAgent(app);
    const res = await agent.post('/api/change_password').send({
      password: 'NewPassword123!',
      user_id: user.user_id
    });
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
  });
});

describe('POST /api/complete_onboarding', () => {
  test('returns 401 when not authenticated', async () => {
    const res = await supertest(app).post('/api/complete_onboarding');
    expect(res.status).toBe(401);
  });

  test('returns 200 when authenticated', async () => {
    const { agent } = await getAuthAgent(app);
    const res = await agent.post('/api/complete_onboarding');
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
  });
});

describe('DELETE /api/delete_account', () => {
  test('returns 401 when not authenticated', async () => {
    const res = await supertest(app).delete('/api/delete_account').send({ userId: 'test' });
    expect(res.status).toBe(401);
  });

  test('returns 200 and deletes account when authenticated', async () => {
    const { agent, user } = await getAuthAgent(app);
    const res = await agent.delete('/api/delete_account').send({ userId: user.user_id });
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    const found = await Users.findByPk(user.user_id);
    expect(found).toBeNull();
  });
});
