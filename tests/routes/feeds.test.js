jest.mock('../../functions/media_handling/s3Handling.js');
jest.mock('../../functions/media_handling/deleteMedia.js');
jest.mock('../../functions/media_handling/imageUpload.js');
jest.mock('../../functions/lessons/lessonGenerator.js');
jest.mock('../../functions/lessons/pdfExtractor.js');
jest.mock('../../functions/lessons/concepts.js');
jest.mock('../../functions/lessons/api.js');

import supertest from 'supertest';
import { v4 as uuidv4 } from 'uuid';
import createApp from '../testApp.js';
import { createTestUser, getAuthAgent, createTestPost } from '../helpers.js';
import { DeepFeeds, DeepFeedContent, DeepFeedFollowers, Feeds, FeedChannels, Followers, UserSubjectXP, XPEvents } from '../../models/relationships.js';

let app;
beforeAll(() => { app = createApp(); });

describe('GET /api/feed/:feedName', () => {
  test('returns 200 for existing public feed', async () => {
    const user = await createTestUser({ username: 'feedowner', email: 'feedowner@test.com' });
    const res = await supertest(app).get(`/api/feed/${user.username}`);
    expect(res.status).toBe(200);
    expect(res.body.feedResult).toBeDefined();
  });

  test('returns 404 for non-existent feed', async () => {
    const res = await supertest(app).get('/api/feed/doesnotexist12345');
    expect(res.status).toBe(404);
  });
});

describe('GET /api/get_feed_channels/:feedId', () => {
  test('returns 200 with channels array', async () => {
    const user = await createTestUser();
    const res = await supertest(app).get(`/api/get_feed_channels/${user.feed_id}`);
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.channels)).toBe(true);
    expect(res.body.channels.length).toBeGreaterThanOrEqual(1);
  });
});

describe('POST /api/follow_feed', () => {
  test('returns 401 when not authenticated', async () => {
    const res = await supertest(app).post('/api/follow_feed').send({ followerId: 'test' });
    expect(res.status).toBe(401);
  });

  test('follows a public feed', async () => {
    const target = await createTestUser({ username: 'targetfeed', email: 'target@test.com' });
    const { agent, user } = await getAuthAgent(app);
    const res = await agent.post('/api/follow_feed').send({
      followerId: user.feed_id,
      followedFeedId: target.feed_id
    });
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
  });
});

describe('POST /api/unfollow_feed', () => {
  test('returns 401 when not authenticated', async () => {
    const res = await supertest(app).post('/api/unfollow_feed').send({ followerId: 'test' });
    expect(res.status).toBe(401);
  });

  test('unfollows a feed', async () => {
    const target = await createTestUser({ username: 'targetunfollow', email: 'targetunfollow@test.com' });
    const { agent, user } = await getAuthAgent(app);
    await Followers.create({
      follow_id: uuidv4(),
      follower_id: user.feed_id,
      feed_id: target.feed_id
    });
    await Feeds.increment('follower_count', { where: { feed_id: target.feed_id } });
    const res = await agent.post('/api/unfollow_feed').send({
      followerId: user.feed_id,
      followedFeedId: target.feed_id
    });
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
  });
});

describe('POST /api/create_feed', () => {
  test('returns 401 when not authenticated', async () => {
    const res = await supertest(app).post('/api/create_feed').send({ feedName: 'Test Feed' });
    expect(res.status).toBe(401);
  });

  test('creates a subject feed when authenticated', async () => {
    const { agent, user } = await getAuthAgent(app);
    const res = await agent.post('/api/create_feed').send({
      feedName: 'TestSubject',
      description: 'A test subject',
      type: 'public',
      isGroup: 'true',
      feedOwner: user.user_id,
      viewerFeedId: user.feed_id
    });
    expect([200, 201]).toContain(res.status);
    expect(res.body.success).toBe(true);
  });

  test('returns 400 for duplicate feed name', async () => {
    const user1 = await createTestUser({ username: 'dupfeedowner', email: 'dupfeedowner@test.com' });
    const { agent } = await getAuthAgent(app, { username: 'dupfeedowner2', email: 'dupfeedowner2@test.com' });
    await Feeds.create({
      feed_id: uuidv4(),
      feed_name: 'DuplicateFeedName',
      description: '',
      feed_photo: 'default.jpg',
      type: 'public',
      is_group: true,
      feed_owner: user1.user_id
    });
    const res = await agent.post('/api/create_feed').send({
      feedName: 'DuplicateFeedName',
      description: 'Duplicate',
      type: 'public',
      isGroup: 'true'
    });
    expect(res.status).toBe(400);
  });
});

describe('POST /api/add_feed_channel', () => {
  test('returns 401 when not authenticated', async () => {
    const res = await supertest(app).post('/api/add_feed_channel').send({ feedId: 'test', channelName: 'New' });
    expect(res.status).toBe(401);
  });

  test('adds a channel to own feed', async () => {
    const { agent, user } = await getAuthAgent(app);
    const res = await agent.post('/api/add_feed_channel').send({
      feedId: user.feed_id,
      channelName: 'NewChannel',
      isChat: false
    });
    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
  });
});

describe('POST /api/change_description', () => {
  test('returns 401 when not authenticated', async () => {
    const res = await supertest(app).post('/api/change_description').send({ feedId: 'test', description: 'New' });
    expect(res.status).toBe(401);
  });

  test('updates feed description', async () => {
    const { agent, user } = await getAuthAgent(app);
    const res = await agent.post('/api/change_description').send({
      feedId: user.feed_id,
      description: 'Updated description'
    });
    expect(res.status).toBe(200);
  });
});

describe('POST /api/toggle_private', () => {
  test('returns 401 when not authenticated', async () => {
    const res = await supertest(app).post('/api/toggle_private').send({ feedId: 'test' });
    expect(res.status).toBe(401);
  });

  test('toggles feed privacy', async () => {
    const { agent, user } = await getAuthAgent(app);
    const res = await agent.post('/api/toggle_private').send({ feedId: user.feed_id });
    expect(res.status).toBe(200);
  });
});

describe('POST /api/toggle_lock', () => {
  test('returns 401 when not authenticated', async () => {
    const res = await supertest(app).post('/api/toggle_lock').send({ feedId: 'test' });
    expect(res.status).toBe(401);
  });
});

describe('POST /api/explore_feeds', () => {
  test('returns 200 with feeds array', async () => {
    const res = await supertest(app).post('/api/explore_feeds').send({ limit: 10, offset: 0 });
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.feeds)).toBe(true);
  });

  test('returns only subjects, never user feeds', async () => {
    const owner = await createTestUser({ username: 'exploreuser', email: 'exploreuser@test.com' });
    const subjectId = uuidv4();
    await Feeds.create({
      feed_id: subjectId,
      feed_name: 'exploresubject',
      description: '',
      feed_photo: 'default.jpg',
      type: 'public',
      is_group: true,
      feed_owner: owner.user_id,
      follower_count: 0,
      follow_requests: 0,
      connections: 0,
      connect_requests: 0,
      post_count: 0
    });
    const res = await supertest(app).post('/api/explore_feeds').send({ limit: 60, offset: 0 });
    expect(res.status).toBe(200);
    expect(res.body.feeds.every(f => f.is_group === true)).toBe(true);
    expect(res.body.feeds.some(f => f.feed_id === subjectId)).toBe(true);
  });
});

describe('POST /api/save_post', () => {
  test('returns 401 when not authenticated', async () => {
    const res = await supertest(app).post('/api/save_post').send({ postId: 'test' });
    expect(res.status).toBe(401);
  });
});

describe('GET /api/get_saved_posts', () => {
  test('returns 401 when not authenticated', async () => {
    const res = await supertest(app).get('/api/get_saved_posts').query({ channelId: 'test' });
    expect(res.status).toBe(401);
  });

  test('returns empty array when no saved posts', async () => {
    const { agent, user } = await getAuthAgent(app);
    const { SavedPostChannels } = await import('../../models/relationships.js');
    const savedChannel = await SavedPostChannels.findOne({ where: { saver_id: user.feed_id } });
    const res = await agent.get('/api/get_saved_posts').query({ channelId: savedChannel.channel_id });
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.posts)).toBe(true);
  });
});

describe('DELETE /api/remove_saved_post', () => {
  test('returns 401 when not authenticated', async () => {
    const res = await supertest(app).delete('/api/remove_saved_post').send({ postId: 'test' });
    expect(res.status).toBe(401);
  });
});

describe('POST /api/mark_channel_seen', () => {
  test('returns 401 when not authenticated', async () => {
    const res = await supertest(app).post('/api/mark_channel_seen').send({ channelId: 'test' });
    expect(res.status).toBe(401);
  });

  test('marks channel as seen', async () => {
    const { agent, user } = await getAuthAgent(app);
    const res = await agent.post('/api/mark_channel_seen').send({
      channelId: user.channel_id,
      viewerId: user.feed_id
    });
    expect(res.status).toBe(200);
  });
});

describe('GET /api/follow_requests/:feedId', () => {
  test('returns 401 when not authenticated', async () => {
    const user = await createTestUser({ username: 'follrequser', email: 'follrequser@test.com' });
    const res = await supertest(app).get(`/api/follow_requests/${user.feed_id}`);
    expect(res.status).toBe(401);
  });

  test('returns empty array for own feed', async () => {
    const { agent, user } = await getAuthAgent(app);
    const res = await agent.get(`/api/follow_requests/${user.feed_id}`);
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.requests)).toBe(true);
  });
});

describe('GET /api/get_feed_followers/:feedId', () => {
  test('returns 401 when not authenticated', async () => {
    const user = await createTestUser({ username: 'followersuser', email: 'followersuser@test.com' });
    const res = await supertest(app).get(`/api/get_feed_followers/${user.feed_id}`);
    expect(res.status).toBe(401);
  });

  test('returns followers list for own feed', async () => {
    const { agent, user } = await getAuthAgent(app);
    const res = await agent.get(`/api/get_feed_followers/${user.feed_id}`);
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.followers)).toBe(true);
  });
});

describe('GET /api/user_reposts/:feedId', () => {
  test('returns 200 with empty reposts', async () => {
    const user = await createTestUser({ username: 'repostuser', email: 'repostuser@test.com' });
    const res = await supertest(app).get(`/api/user_reposts/${user.feed_id}`);
    expect(res.status).toBe(200);
  });
});

describe('GET /api/feed_channel_messages', () => {
  test('returns 200 with messages', async () => {
    const user = await createTestUser({ username: 'chanmsguser', email: 'chanmsguser@test.com' });
    const res = await supertest(app).get('/api/feed_channel_messages').query({
      channelId: user.channel_id,
      feedId: user.feed_id
    });
    expect(res.status).toBe(200);
  });
});

describe('POST /api/accept_follow_request', () => {
  test('returns 401 when not authenticated', async () => {
    const res = await supertest(app).post('/api/accept_follow_request').send({ requestId: 'test' });
    expect(res.status).toBe(401);
  });
});

describe('DELETE /api/delete_follow_request', () => {
  test('returns 401 when not authenticated', async () => {
    const res = await supertest(app).delete('/api/delete_follow_request').send({ requestId: 'test' });
    expect(res.status).toBe(401);
  });
});

describe('POST /api/send_follow_request', () => {
  test('returns 401 when not authenticated', async () => {
    const res = await supertest(app).post('/api/send_follow_request').send({ feedId: 'test' });
    expect(res.status).toBe(401);
  });
});

describe('DELETE /api/delete_feed', () => {
  test('returns 401 when not authenticated', async () => {
    const res = await supertest(app).delete('/api/delete_feed').send({ feedId: 'test' });
    expect(res.status).toBe(401);
  });

  test('deletes XP progress associated with the feed', async () => {
    const { agent, user } = await getAuthAgent(app);
    const feedId = uuidv4();

    await Feeds.create({
      feed_id: feedId,
      feed_name: 'DeleteFeedXP',
      description: '',
      feed_photo: 'default.jpg',
      type: 'public',
      is_group: true,
      feed_owner: user.user_id,
      follower_count: 0
    });

    await UserSubjectXP.create({
      id: uuidv4(),
      user_id: user.user_id,
      feed_id: feedId,
      xp: 120
    });

    await XPEvents.create({
      xp_id: uuidv4(),
      user_id: user.user_id,
      feed_id: feedId,
      post_id: null,
      source: 'quiz_correct',
      xp_earned: 20
    });

    const res = await agent.delete('/api/delete_feed').send({ feedId });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(await UserSubjectXP.findOne({ where: { feed_id: feedId } })).toBeNull();
    expect(await XPEvents.findOne({ where: { feed_id: feedId } })).toBeNull();
  });
});

describe('DELETE /api/delete_feed_channel', () => {
  test('returns 401 when not authenticated', async () => {
    const res = await supertest(app).delete('/api/delete_feed_channel').send({ channelId: 'test' });
    expect(res.status).toBe(401);
  });
});

describe('POST /api/create_deep_feed', () => {
  test('returns 401 when not authenticated', async () => {
    const res = await supertest(app).post('/api/create_deep_feed').send({ deepFeedName: 'Test' });
    expect(res.status).toBe(401);
  });

  test('creates a combined feed with two subject feeds', async () => {
    const owner = await createTestUser({ username: 'deepfeedowner', email: 'deepfeedowner@test.com' });
    const sub1_id = uuidv4();
    const sub2_id = uuidv4();
    await Feeds.create({ feed_id: sub1_id, feed_name: 'SubjectOne', description: '', feed_photo: 'default.jpg', type: 'public', is_group: true, feed_owner: owner.user_id, follower_count: 0 });
    await Feeds.create({ feed_id: sub2_id, feed_name: 'SubjectTwo', description: '', feed_photo: 'default.jpg', type: 'public', is_group: true, feed_owner: owner.user_id, follower_count: 0 });
    const { agent, user } = await getAuthAgent(app);
    const res = await agent.post('/api/create_deep_feed').send({
      deepFeedName: 'MyCombined',
      feedsToInclude: [sub1_id, sub2_id],
      viewerId: user.feed_id
    });
    expect([200, 201]).toContain(res.status);
    expect(res.body.success).toBe(true);
  });
});

describe('POST /api/add_to_deep_feed', () => {
  test('rejects mismatched feed type', async () => {
    const owner = await createTestUser({ username: 'atdf_owner', email: 'atdf_owner@test.com' });
    const deepFeedId = uuidv4();
    const subjectFeedId = uuidv4();
    const userFeedId = uuidv4();
    await DeepFeeds.create({ deep_feed_id: deepFeedId, name: 'SubjectPath', feed_type: 'subjects', owner_id: owner.user_id });
    await Feeds.create({ feed_id: subjectFeedId, feed_name: 'ASubject', description: '', feed_photo: 'default.jpg', type: 'public', is_group: true, feed_owner: owner.user_id, follower_count: 0 });
    await Feeds.create({ feed_id: userFeedId, feed_name: 'AUser', description: '', feed_photo: 'default.jpg', type: 'public', is_group: false, feed_owner: owner.user_id, follower_count: 0 });
    const { agent } = await getAuthAgent(app);
    const res = await agent.post('/api/add_to_deep_feed').send({ deepFeedId, feedId: userFeedId });
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/Cannot mix/);
  });

  test('adds a compatible subject feed successfully', async () => {
    const owner = await createTestUser({ username: 'atdf_owner2', email: 'atdf_owner2@test.com' });
    const deepFeedId = uuidv4();
    const subjectFeedId = uuidv4();
    await DeepFeeds.create({ deep_feed_id: deepFeedId, name: 'SubjectPath2', feed_type: 'subjects', owner_id: owner.user_id });
    await Feeds.create({ feed_id: subjectFeedId, feed_name: 'SubjectA', description: '', feed_photo: 'default.jpg', type: 'public', is_group: true, feed_owner: owner.user_id, follower_count: 0 });
    const { agent } = await getAuthAgent(app);
    const res = await agent.post('/api/add_to_deep_feed').send({ deepFeedId, feedId: subjectFeedId });
    expect([200, 201]).toContain(res.status);
    expect(res.body.success).toBe(true);
  });
});

describe('GET /api/my_deep_feeds', () => {
  test('returns 401 when not authenticated', async () => {
    const res = await supertest(app).get('/api/my_deep_feeds');
    expect(res.status).toBe(401);
  });

  test('returns empty list when no combined feeds', async () => {
    const { agent } = await getAuthAgent(app);
    const res = await agent.get('/api/my_deep_feeds');
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.deepFeeds)).toBe(true);
  });
});

describe('GET /api/combined_subjects', () => {
  test('returns 200 with list', async () => {
    const res = await supertest(app).get('/api/combined_subjects');
    expect(res.status).toBe(200);
  });
});

async function createDeepFeed(ownerFeedId, name = 'TestDeepFeed') {
  const deep_feed_id = uuidv4();
  await DeepFeeds.create({ deep_feed_id, name, owner_id: ownerFeedId, feed_type: 'subjects', follower_count: 0, is_public: false });
  return deep_feed_id;
}

describe('DELETE /api/delete_deep_feed', () => {
  test('returns 401 when not authenticated', async () => {
    const res = await supertest(app).delete('/api/delete_deep_feed').send({ deepFeedId: uuidv4() });
    expect(res.status).toBe(401);
  });

  test('returns 404 for non-existent deep feed', async () => {
    const { agent } = await getAuthAgent(app);
    const res = await agent.delete('/api/delete_deep_feed').send({ deepFeedId: uuidv4() });
    expect(res.status).toBe(404);
  });

  test('returns 403 when requester is not the owner', async () => {
    const owner = await createTestUser({ username: 'dfowner1', email: 'dfowner1@test.com' });
    const deep_feed_id = await createDeepFeed(owner.feed_id);
    const { agent } = await getAuthAgent(app);
    const res = await agent.delete('/api/delete_deep_feed').send({ deepFeedId: deep_feed_id });
    expect(res.status).toBe(403);
  });

  test('deletes deep feed, its contents, and followers', async () => {
    const { agent, user } = await getAuthAgent(app);
    const deep_feed_id = await createDeepFeed(user.feed_id);
    const content_id = uuidv4();
    const subject_id = uuidv4();
    await Feeds.create({ feed_id: subject_id, feed_name: 'SubjectForDelete', description: '', feed_photo: 'default.jpg', type: 'public', is_group: true, feed_owner: user.user_id, follower_count: 0 });
    await DeepFeedContent.create({ content_id, deep_feed_id, feed_id: subject_id, display_order: 0 });
    await DeepFeedFollowers.create({ follower_id: user.feed_id, deep_feed_id });

    const res = await agent.delete('/api/delete_deep_feed').send({ deepFeedId: deep_feed_id });
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);

    expect(await DeepFeeds.findByPk(deep_feed_id)).toBeNull();
    expect(await DeepFeedContent.findOne({ where: { deep_feed_id } })).toBeNull();
    expect(await DeepFeedFollowers.findOne({ where: { deep_feed_id } })).toBeNull();
  });

  test('nullifies parent_id on child deep feeds', async () => {
    const { agent, user } = await getAuthAgent(app);
    const parent_id = await createDeepFeed(user.feed_id, 'ParentFeed');
    const child_id = uuidv4();
    await DeepFeeds.create({ deep_feed_id: child_id, name: 'ChildFeed', owner_id: user.feed_id, feed_type: 'subjects', follower_count: 0, is_public: false, parent_id });

    const res = await agent.delete('/api/delete_deep_feed').send({ deepFeedId: parent_id });
    expect(res.status).toBe(200);

    const child = await DeepFeeds.findByPk(child_id);
    expect(child).not.toBeNull();
    expect(child.parent_id).toBeNull();
  });
});
