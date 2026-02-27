import { BOOLEAN, DataTypes, FLOAT, INTEGER, STRING, TEXT } from 'sequelize';
import { Feeds } from './feeds.js';
import sequelize from '../databaseSetup.js';

const Posts = sequelize.define('posts', {
    post_id: { type: STRING(36), primaryKey: true },
    parent_id: { type: STRING(36), allowNull: true },
    quoted_post_id: { type: STRING(36), allowNull: true },
    quoted_external_post_id: { type: STRING(255), allowNull: true },
    feed_id: { type: STRING(36), allowNull: false },
    channel_id: { type: STRING(36), allowNull: false },
    title: { type: STRING(120), allowNull: true },
    content: { type: DataTypes.TEXT('long'), allowNull: false },
    replies: { type: INTEGER, allowNull: false, defaultValue: 0 },
    views: { type: INTEGER, allowNull: false, defaultValue: 0 },
    rank_hotness: { type: DataTypes.DOUBLE, allowNull: true, defaultValue: null },
    rank_updated_at: { type: DataTypes.DATE(3), defaultValue: sequelize.literal('CURRENT_TIMESTAMP(3)'), onUpdate: sequelize.literal('CURRENT_TIMESTAMP(3)') },
    upvotes: { type: INTEGER, allowNull: false, defaultValue: 0 },
    downvotes: { type: INTEGER, allowNull: false, defaultValue: 0 },
    created_at: { type: DataTypes.DATE(3), defaultValue: sequelize.literal('CURRENT_TIMESTAMP(3)') },
    updated_at: { type: DataTypes.DATE(3), defaultValue: sequelize.literal('CURRENT_TIMESTAMP(3)'), onUpdate: sequelize.literal('CURRENT_TIMESTAMP(3)') },
    poster_id: { type: STRING(36), allowNull: false },
    text_body: { type: DataTypes.TEXT('long'), allowNull: false },
    text_length: { type: INTEGER, defaultValue: 0 }, //Character count
    word_count: { type: INTEGER, defaultValue: 0 }, 
    video_length: { type: DataTypes.FLOAT, defaultValue: 0 },
    sentence_count: { type: INTEGER, defaultValue: 0 },
    has_images: { type: BOOLEAN, defaultValue: false },
    has_videos: { type: BOOLEAN, defaultValue: false },
    has_interactive: { type: BOOLEAN, defaultValue: false },
    has_text: { type: BOOLEAN, defaultValue: false },
    image_count: { type: INTEGER, defaultValue: 0 },
    video_count: { type: INTEGER, defaultValue: 0 },
    sentiment_score: { type: FLOAT, defaultValue: 0.0 }, 
    language: { type: STRING(20), defaultValue: 'en' },
    tokens: { type: DataTypes.JSON, allowNull: false },
    embeddings: { type: DataTypes.JSON, allowNull: true },
    is_private: { type: BOOLEAN, defaultValue: false },
    boost_amount: { type: FLOAT, defaultValue: 1.0 },
    repost_count: { type: INTEGER, defaultValue: 0 },
    notification_seen: { type: BOOLEAN, defaultValue: false },
    is_lesson: { type: BOOLEAN, defaultValue: false },
    lesson_content: { type: DataTypes.JSON, allowNull: true }
}, {
    tableName: 'posts',
    timestamps: false,
    indexes: [
        { name: 'idx_posts_parent_id', fields: ['parent_id'] },
        { name: 'idx_posts_quoted_post_id', fields: ['quoted_post_id'] },
        { name: 'idx_posts_poster_id', fields: ['poster_id'] },
        { name: 'idx_feed_id', fields: ['feed_id'] }, 
        { name: 'idx_channel_id', fields: ['channel_id'] },
        { name: 'idx_feed_rank', fields: ['feed_id', { attribute: 'rank_hotness', order: 'DESC' }, 'post_id'] },
        { name: 'idx_feed_created', fields: ['feed_id', { attribute: 'created_at', order: 'DESC' }, 'post_id'] },
        { name: 'idx_rank_hotness_desc', fields: [{ attribute: 'rank_hotness', order: 'DESC' }, 'post_id'] },
        { name: 'idx_created_desc', fields: [{ attribute: 'created_at', order: 'DESC' }, 'post_id'] },
        { name: 'idx_fulltext_posts', type: 'FULLTEXT', fields: ['title', 'text_body'] },
        { name: 'idx_feed_videos', fields: ['feed_id', 'has_videos'] },
        { name: 'idx_sentiment', fields: ['sentiment_score'] },
        { name: 'idx_posts_word_count', fields: ['word_count'] },
        { name: 'idx_posts_video_length', fields: ['video_length'] },
    ]
});

const PostDrafts = sequelize.define('post_drafts', {
    draft_id: { type: STRING(36), primaryKey: true },
    parent_id: { type: STRING(36), allowNull: true },
    feed_id: { type: STRING(36), allowNull: false },
    channel_id: { type: STRING(36), allowNull: false },
    title: { type: STRING(120), allowNull: true },
    content: { type: TEXT, allowNull: false },
    poster_id: { type: STRING(36), allowNull: false },
    created_at: { type: DataTypes.DATE(3), defaultValue: sequelize.literal('CURRENT_TIMESTAMP(3)') },
    updated_at: { type: DataTypes.DATE(3), defaultValue: sequelize.literal('CURRENT_TIMESTAMP(3)'), onUpdate : sequelize.literal('CURRENT_TIMESTAMP(3)') },
}, { tableName: 'post_drafts', timestamps: false, indexes: [{ fields: ['channel_id'] }] });

const PostVotes = sequelize.define('post_votes', {
    vote_id: { type: STRING(36), primaryKey: true },
    post_id: { type: STRING(36), allowNull: false },
    voter_id: { type: STRING(36), allowNull: false },
    upvotes: {type: INTEGER, defaultValue: 0},
    downvotes: {type: INTEGER, defaultValue: 0},
    created_at: { type: DataTypes.DATE(3), defaultValue: sequelize.literal('CURRENT_TIMESTAMP(3)') },
    updated_at: { type: DataTypes.DATE(3), allowNull: false, defaultValue: sequelize.literal('CURRENT_TIMESTAMP(3)') },
}, { tableName: 'post_votes', timestamps: false });

const Reposts = sequelize.define('reposts', {
    repost_id: { type: STRING(36), primaryKey: true },
    post_id: { type: STRING(36), allowNull: false },
    reposter_id: { type: STRING(36), allowNull: false },
    is_external: { type: BOOLEAN, defaultValue: false },
    created_at: { type: DataTypes.DATE(3), defaultValue: sequelize.literal('CURRENT_TIMESTAMP(3)') }
}, {
    tableName: 'reposts',
    timestamps: false,
    indexes: [
        { fields: ['post_id'] },
        { fields: ['reposter_id'] },
        { fields: ['created_at'] },
        { unique: true, fields: ['post_id', 'reposter_id'] }
    ]
});

const Prompts = sequelize.define('prompts', {
    prompt_id: { type: STRING(36), primaryKey: true },
    prompt_content: { type: STRING(100000), allowNull: false },
    response_content: { type: STRING(100000), allowNull: false },
    created_at: { type: DataTypes.DATE(3), defaultValue: sequelize.literal('CURRENT_TIMESTAMP(3)') },
}, { tableName: 'prompts', timestamps: false });

const CourseProgress = sequelize.define('course_progress', {
    progress_id: { type: STRING(36), primaryKey: true },
    post_id: { type: STRING(36), allowNull: false },
    user_id: { type: STRING(36), allowNull: false },
    current_part: { type: INTEGER, allowNull: false, defaultValue: 1 },
    completed_parts: { type: DataTypes.JSON, allowNull: false, defaultValue: [] },
    part_scores: { type: DataTypes.JSON, allowNull: false, defaultValue: {} },
    final_test_score: { type: DataTypes.JSON, allowNull: true, defaultValue: null },
    is_completed: { type: BOOLEAN, defaultValue: false },
    created_at: { type: DataTypes.DATE(3), defaultValue: sequelize.literal('CURRENT_TIMESTAMP(3)') },
    updated_at: { type: DataTypes.DATE(3), defaultValue: sequelize.literal('CURRENT_TIMESTAMP(3)'), onUpdate: sequelize.literal('CURRENT_TIMESTAMP(3)') },
}, {
    tableName: 'course_progress',
    timestamps: false,
    indexes: [
        { unique: true, fields: ['post_id', 'user_id'] }
    ]
});

const ViewedPosts = sequelize.define('viewed_posts', {
    post_id: { type: STRING(36), primaryKey: true, references: { model: Posts, key: 'post_id' }},
    viewer_id: { type: STRING(36), allowNull: false, references: { model: Feeds, key: 'feed_id' }},
    views: { type: INTEGER, allowNull: false, defaultValue: 1 },
    created_at: { type: DataTypes.DATE(3), defaultValue: sequelize.literal('CURRENT_TIMESTAMP(3)') },
    updated_at: { type: DataTypes.DATE(3), defaultValue: sequelize.literal('CURRENT_TIMESTAMP(3)') },
}, { tableName: 'viewed_posts', timestamps: false });

export {
    CourseProgress,
    Posts,
    PostDrafts,
    PostVotes,
    Prompts,
    Reposts,
    ViewedPosts
}