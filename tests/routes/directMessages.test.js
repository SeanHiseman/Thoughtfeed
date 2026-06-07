jest.mock('../../functions/media_handling/s3Handling.js');
jest.mock('../../functions/media_handling/deleteMedia.js');

import supertest from 'supertest';
import { v4 as uuidv4 } from 'uuid';
import createApp from '../testApp.js';
import { createTestUser, getAuthAgent } from '../helpers.js';
import { Connections, ConnectRequests } from '../../models/relationships.js';

let app;
beforeAll(() => { app = createApp(); });

describe('POST /api/send_connect_request', () => {
  test('returns 401 when not authenticated', async () => {
    const res = await supertest(app).post('/api/send_connect_request').send({ receiverId: 'test' });
    expect(res.status).toBe(401);
  });

  test('sends a connect request', async () => {
    const receiver = await createTestUser({ username: 'connreceiver', email: 'connreceiver@test.com' });
    const { agent, user } = await getAuthAgent(app);
    const res = await agent.post('/api/send_connect_request').send({
      receiverId: receiver.feed_id,
      senderId: user.feed_id
    });
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
  });
});

describe('GET /api/get_connect_requests', () => {
  test('returns 401 when not authenticated', async () => {
    const res = await supertest(app).get('/api/get_connect_requests');
    expect(res.status).toBe(401);
  });

  test('returns empty list when no requests', async () => {
    const { agent, user } = await getAuthAgent(app);
    const res = await agent.get('/api/get_connect_requests').query({ feedId: user.feed_id });
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.requests)).toBe(true);
  });
});

describe('POST /api/accept_connect_request', () => {
  test('returns 401 when not authenticated', async () => {
    const res = await supertest(app).post('/api/accept_connect_request').send({ requestId: 'test' });
    expect(res.status).toBe(401);
  });

  test('accepts a connect request', async () => {
    const sender = await createTestUser({ username: 'connsender', email: 'connsender@test.com' });
    const { agent, user } = await getAuthAgent(app);
    const request_id = uuidv4();
    await ConnectRequests.create({
      request_id,
      sender_id: sender.feed_id,
      receiver_id: user.feed_id
    });
    const res = await agent.post('/api/accept_connect_request').send({
      requestId: request_id,
      senderId: sender.feed_id,
      receiverId: user.feed_id
    });
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
  });
});

describe('DELETE /api/delete_connect_request', () => {
  test('returns 401 when not authenticated', async () => {
    const res = await supertest(app).delete('/api/delete_connect_request').send({ requestId: 'test' });
    expect(res.status).toBe(401);
  });

  test('deletes a connect request', async () => {
    const receiver = await createTestUser({ username: 'delconnrec', email: 'delconnrec@test.com' });
    const { agent, user } = await getAuthAgent(app);
    const request_id = uuidv4();
    await ConnectRequests.create({
      request_id,
      sender_id: user.feed_id,
      receiver_id: receiver.feed_id
    });
    const res = await agent.delete('/api/delete_connect_request').send({
      senderId: user.feed_id,
      receiverId: receiver.feed_id
    });
    expect(res.status).toBe(200);
  });
});

describe('GET /api/get_connections', () => {
  test('returns 401 when not authenticated', async () => {
    const res = await supertest(app).get('/api/get_connections');
    expect(res.status).toBe(401);
  });

  test('returns connections list', async () => {
    const { agent, user } = await getAuthAgent(app);
    const res = await agent.get('/api/get_connections').query({ feedId: user.feed_id });
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.connections)).toBe(true);
  });

  test('returns connection_date for the connection, not the feed created_at', async () => {
    const other = await createTestUser({ username: 'connectiondate', email: 'connectiondate@test.com' });
    const { agent, user } = await getAuthAgent(app);
    const connectionDate = new Date('2020-01-01T00:00:00.000Z');
    await Connections.create({
      connection_id: uuidv4(),
      feed1_id: user.feed_id,
      feed2_id: other.feed_id,
      created_at: connectionDate
    });
    const res = await agent.get('/api/get_connections').query({ feedId: user.feed_id });
    expect(res.status).toBe(200);
    const connection = res.body.connections.find(c => c.feed_id === other.feed_id);
    expect(connection).toBeDefined();
    expect(new Date(connection.connection_date).toISOString()).toBe(connectionDate.toISOString());
    //The feed's own created_at must not stand in for the connection date
    expect(new Date(connection.created_at).toISOString()).not.toBe(connectionDate.toISOString());
  });
});

describe('DELETE /api/delete_connection', () => {
  test('returns 401 when not authenticated', async () => {
    const res = await supertest(app).delete('/api/delete_connection').send({ connectionId: 'test' });
    expect(res.status).toBe(401);
  });
});

describe('POST /api/create_chat', () => {
  test('returns 401 when not authenticated', async () => {
    const res = await supertest(app).post('/api/create_chat').send({ connectionId: 'test' });
    expect(res.status).toBe(401);
  });
});

describe('GET /api/get_chats/:feedId', () => {
  test('returns 401 when not authenticated', async () => {
    const user = await createTestUser({ username: 'getchartsuser', email: 'getchatsuser@test.com' });
    const res = await supertest(app).get(`/api/get_chats/${user.feed_id}`);
    expect(res.status).toBe(401);
  });
});

describe('GET /api/get_connection/:connectionName', () => {
  test('returns 401 when not authenticated', async () => {
    const res = await supertest(app).get('/api/get_connection/someuser');
    expect(res.status).toBe(401);
  });
});

describe('DELETE /api/delete_chat', () => {
  test('returns 401 when not authenticated', async () => {
    const res = await supertest(app).delete('/api/delete_chat').send({ chatId: 'test' });
    expect(res.status).toBe(401);
  });
});

describe('POST /api/change_chat_name', () => {
  test('returns 401 when not authenticated', async () => {
    const res = await supertest(app).post('/api/change_chat_name').send({ chatId: 'test', name: 'New Name' });
    expect(res.status).toBe(401);
  });
});

describe('GET /api/get_chat_messages', () => {
  test('returns 401 when not authenticated', async () => {
    const res = await supertest(app).get('/api/get_chat_messages').query({ chatId: 'test' });
    expect(res.status).toBe(401);
  });
});

describe('GET /api/get_notifications', () => {
  test('returns 401 when not authenticated', async () => {
    const res = await supertest(app).get('/api/get_notifications');
    expect(res.status).toBe(401);
  });

  test('returns empty notifications list', async () => {
    const { agent, user } = await getAuthAgent(app);
    const res = await agent.get('/api/get_notifications').query({ feedId: user.feed_id });
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.notifications)).toBe(true);
  });
});

describe('POST /api/mark_notification_seen', () => {
  test('returns 401 when not authenticated', async () => {
    const res = await supertest(app).post('/api/mark_notification_seen').send({ postId: 'test' });
    expect(res.status).toBe(401);
  });
});

describe('POST /api/mark_notifications_seen', () => {
  test('returns 401 when not authenticated', async () => {
    const res = await supertest(app).post('/api/mark_notifications_seen');
    expect(res.status).toBe(401);
  });

  test('marks notifications seen with post ids', async () => {
    const { agent } = await getAuthAgent(app);
    const res = await agent.post('/api/mark_notifications_seen').send({ postIds: [uuidv4()] });
    expect(res.status).toBe(200);
  });
});

describe('GET /api/unread_messages_count/:feed_id', () => {
  test('returns 200 with count', async () => {
    const user = await createTestUser({ username: 'unreaduser', email: 'unreaduser@test.com' });
    const res = await supertest(app).get(`/api/unread_messages_count/${user.feed_id}`);
    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty('total');
  });
});

describe('POST /api/send_shared_post', () => {
  test('returns 401 when not authenticated', async () => {
    const res = await supertest(app).post('/api/send_shared_post').send({ postId: 'test' });
    expect(res.status).toBe(401);
  });
});
