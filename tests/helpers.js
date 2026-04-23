import { hash } from 'bcrypt';
import supertest from 'supertest';
import { v4 as uuidv4 } from 'uuid';
import { FeedChannels, Feeds, Posts, SavedPostChannels, Users } from '../models/relationships.js';

export async function createTestUser(opts = {}) {
  const user_id = opts.user_id || uuidv4();
  const feed_id = opts.feed_id || uuidv4();
  const channel_id = opts.channel_id || uuidv4();
  const username = opts.username || `testuser_${user_id.substring(0, 8)}`;
  const email = opts.email || `${username}@test.com`;
  const password = opts.password || 'TestPassword123!';
  const verified = opts.verified !== undefined ? opts.verified : true;

  const hashedPassword = await hash(password, 10);

  await Users.create({
    user_id,
    username,
    password: hashedPassword,
    email,
    email_verified: verified,
    has_membership: false,
    total_xp: 0,
    level: 1
  });

  await Feeds.create({
    feed_id,
    feed_name: username,
    description: '',
    feed_photo: 'default.jpg',
    type: opts.feedType || 'public',
    is_group: false,
    feed_owner: user_id,
    follower_count: 0,
    follow_requests: 0,
    connections: 0,
    connect_requests: 0,
    post_count: 0
  });

  await FeedChannels.create({
    channel_id,
    channel_name: 'Main',
    feed_id,
    is_chat: false,
    is_posts: true,
    display_order: 0,
    post_count: 0
  });

  await SavedPostChannels.create({
    channel_id: uuidv4(),
    saver_id: feed_id,
    channel_name: 'Main',
    display_order: 0
  });

  return { user_id, feed_id, channel_id, username, email, password };
}

export async function loginUser(app, usernameOrEmail, password) {
  const agent = supertest.agent(app);
  const res = await agent.post('/api/login').send({ usernameOrEmail, password });
  return { agent, res };
}

export async function getAuthAgent(app, opts = {}) {
  const user = await createTestUser(opts);
  const { agent } = await loginUser(app, user.email, user.password);
  // Populate req.session.feed_id used by protected routes
  await agent.get('/api/check_authentication');
  return { agent, user };
}

export async function createTestPost(user, opts = {}) {
  const post_id = opts.post_id || uuidv4();
  await Posts.create({
    post_id,
    feed_id: user.feed_id,
    channel_id: user.channel_id,
    poster_id: user.feed_id,
    content: opts.content || '<p>Test content</p>',
    text_body: opts.text_body || 'Test content',
    text_length: 12,
    upvotes: 0,
    downvotes: 0,
    replies: 0,
    views: 0,
    repost_count: 0,
    is_lesson: opts.is_lesson || false,
    lesson_content: opts.lesson_content || null
  });
  return post_id;
}
