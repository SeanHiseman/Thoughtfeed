import { BOOLEAN, DATE, DataTypes, STRING, INTEGER, TEXT } from 'sequelize';
import sequelize from '../databaseSetup.js';
import { Users } from "./users.js";

const DeepFeeds = sequelize.define('deep_feeds', {
    deep_feed_id: { type: STRING(36), primaryKey: true },
    name: { type: STRING(36), allowNull: false },
    owner_id: { type: STRING(36), allowNull: false },
    parent_id: { type: STRING(36), allowNull: true, references: { model: 'DeepFeeds', key: 'deep_feed_id' } },
    feed_type: { type: STRING(10), allowNull: false, defaultValue: 'users' },
    description: { type: STRING(500), allowNull: true },
    follower_count: { type: INTEGER, defaultValue: 0 },
    is_public: { type: BOOLEAN, defaultValue: false },
}, { tableName: 'deep_feeds', timestamps: false });

const DeepFeedContent = sequelize.define('deep_feed_content', {
    content_id: { type: STRING(36), primaryKey: true },
    deep_feed_id: { type: STRING(36), allowNull: false, references: { model: 'DeepFeeds', key: 'deep_feed_id' } },
    feed_id: { type: STRING(36), allowNull: true },
    display_order: { type: INTEGER, defaultValue: 0 },
}, { tableName: 'deep_feed_content', timestamps: false });

const DeepFeedFollowers = sequelize.define('deep_feed_followers', {
    follower_id: { type: STRING(36), primaryKey: true },
    deep_feed_id: { type: STRING(36), primaryKey: true },
    followed_at: { type: DataTypes.DATE(3), defaultValue: sequelize.literal('CURRENT_TIMESTAMP(3)') },
}, { tableName: 'deep_feed_followers', timestamps: false });

const Feeds = sequelize.define('feeds', {
    category: { type: STRING(20), allowNull: true },
    feed_id: { type: STRING(36), primaryKey: true },
    feed_name: { type: STRING(100), allowNull: false },
    description: { type: STRING(1000), allowNull: true },
    feed_photo: { type: TEXT, allowNull: true },
    follower_count: { type: INTEGER, defaultValue: 0 },
    follow_requests: { type: INTEGER, defaultValue: 0 },
    connections: { type: INTEGER, defaultValue: 0 },
    connect_requests: { type: INTEGER, defaultValue: 0 },
    post_count: { type: INTEGER, defaultValue: 0 },
    type: { type: STRING(10), defaultValue: 'public' },
    is_group: { type: BOOLEAN, defaultValue: false },
    feed_owner: { type: STRING(36), allowNull: false, references: { model: Users, key: 'user_id' } },
    is_locked: { type: BOOLEAN, defaultValue: false },
    created_at: { type: DataTypes.DATE(3), defaultValue: sequelize.literal('CURRENT_TIMESTAMP(3)') },
    updated_at: { type: DataTypes.DATE(3), defaultValue: sequelize.literal('CURRENT_TIMESTAMP(3)') },
}, {
	tableName: 'feeds',
	timestamps: false,
	indexes: [
		{ fields: ['feed_owner'] },
        { fields: ['follower_count', 'created_at'] },
		{ name: 'idx_fulltext_feeds', type: 'FULLTEXT', fields: ['feed_name', 'description'] }
	]
});

const FeedChannels = sequelize.define('feed_channels', { 
    channel_id: { type: STRING(36), primaryKey: true }, 
    channel_name: { type: STRING(100), allowNull: false },     
    description: { type: STRING(1000), allowNull: true },
    feed_id: { type: STRING(36), allowNull: false }, 
    is_posts: { type: BOOLEAN, defaultValue: true},
    is_chat: { type: BOOLEAN, defaultValue: true},
    display_order: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    post_count: { type: INTEGER, defaultValue: 0 },
    created_at: { type: DataTypes.DATE(3), defaultValue: sequelize.literal('CURRENT_TIMESTAMP(3)') },
    updated_at: { type: DataTypes.DATE(3), defaultValue: sequelize.literal('CURRENT_TIMESTAMP(3)') }
}, { tableName: 'feed_channels', timestamps: false }); 

const FeedChannelMessages = sequelize.define('feed_channel_messages', {
    message_id: { type: STRING(36), primaryKey: true },
    content: { type: STRING(1000), allowNull: false },
    channel_id: { type: STRING(36), allowNull: false },
    sender_id: { type: STRING(36), allowNull: false},
    media: { type: DataTypes.JSON, allowNull: true },
    created_at: { type: DataTypes.DATE(3), defaultValue: sequelize.literal('CURRENT_TIMESTAMP(3)') },
    updated_at: { type: DataTypes.DATE(3), defaultValue: sequelize.literal('CURRENT_TIMESTAMP(3)') }
}, { tableName: 'feed_channel_messages', timestamps: false });

const FeedChannelViews = sequelize.define('feed_channel_views', {
    view_id: { type: STRING(36), primaryKey: true },
    viewer_id: { type: STRING(36), allowNull: false },
    channel_id: { type: STRING(36), allowNull: false },
    last_seen_at: { type: DataTypes.DATE(3), allowNull: false, defaultValue: sequelize.literal('CURRENT_TIMESTAMP(3)') }
}, {
    tableName: 'feed_channel_views',
    timestamps: false,
    indexes: [
        { unique: true, fields: ['viewer_id', 'channel_id'] },
        { fields: ['channel_id'] }
    ]
});

const Followers = sequelize.define('followers', {
    follow_id: { type: STRING(36), primaryKey: true },
    follower_id: { type: STRING(36), allowNull: false },
    feed_id: { type: STRING(36), allowNull: false },
    created_at: { type: DataTypes.DATE(3), defaultValue: sequelize.literal('CURRENT_TIMESTAMP(3)') },
    updated_at: { type: DataTypes.DATE(3), defaultValue: sequelize.literal('CURRENT_TIMESTAMP(3)') }
}, { tableName: 'followers', timestamps: false });

const FollowRequests = sequelize.define('follow_requests', {
    request_id: { type: STRING(36), primaryKey: true },
    sender_id: { type: STRING(36), allowNull: false},
    receiver_id: { type: STRING(36), allowNull: false},
    timestamp: { type: DataTypes.DATE(3), defaultValue: sequelize.literal('CURRENT_TIMESTAMP(3)') }
}, { tableName: 'follow_requests', timestamps: false });

const SavedPosts = sequelize.define('saved_posts', {
    post_id: { type: STRING(36), allowNull: false, primaryKey: true },
    saver_id: { type: STRING(36), allowNull: false, primaryKey: true },
    feed_id: { type: STRING(36), allowNull: false },
    channel_id: { type: STRING(36), allowNull: false },
    saved_channel_id: { type: STRING(36), allowNull: false, primaryKey: true },
    created_at: { type: DataTypes.DATE(3), defaultValue: sequelize.literal('CURRENT_TIMESTAMP(3)') },
    updated_at: { type: DataTypes.DATE(3), defaultValue: sequelize.literal('CURRENT_TIMESTAMP(3)'), onUpdate : sequelize.literal('CURRENT_TIMESTAMP(3)') },
}, {
    tableName: 'saved_posts',
    timestamps: false,
    indexes: [
        { fields: ['post_id'] },
        { fields: ['saver_id'] },
        { fields: ['saved_channel_id'] },
        { unique: true, fields: ['post_id', 'saver_id', 'saved_channel_id'] }
    ]
});

const SavedPostChannels = sequelize.define('saved_post_channels', {
    channel_id: { type: DataTypes.STRING(36), primaryKey: true },
    channel_name: { type: DataTypes.STRING(50), allowNull: false },
    created_at: { type: DataTypes.DATE(3), defaultValue: sequelize.literal('CURRENT_TIMESTAMP(3)') },
    display_order: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    saver_id: { type: DataTypes.STRING(36), allowNull: false },
    updated_at: { type: DataTypes.DATE(3), defaultValue: sequelize.literal('CURRENT_TIMESTAMP(3)'), onUpdate: sequelize.literal('CURRENT_TIMESTAMP(3)') }
}, { tableName: 'saved_post_channels', timestamps: false });

export {
    DeepFeeds,
    DeepFeedContent,
    DeepFeedFollowers,
    Feeds,
    FeedChannels,
    FeedChannelMessages,
    FeedChannelViews,
    Followers,
    FollowRequests,
    SavedPosts,
    SavedPostChannels,
}