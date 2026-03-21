-- Deepfeed Database Schema
-- Run this file to create all tables from scratch:
--   mysql -u <user> -p <database> < schema.sql

SET FOREIGN_KEY_CHECKS = 0;

-- ============================================================
-- USERS
-- ============================================================

CREATE TABLE IF NOT EXISTS `users` (
    `user_id` VARCHAR(36) NOT NULL,
    `username` VARCHAR(120) NOT NULL,
    `password` VARCHAR(120) NOT NULL,
    `email` VARCHAR(120) NOT NULL UNIQUE,
    `created_at` DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3),
    `last_active_at` DATETIME(3) DEFAULT NULL,
    `has_membership` TINYINT(1) DEFAULT 0,
    `stripe_subscription_id` VARCHAR(255) DEFAULT NULL,
    `subscription_expires_at` DATETIME(3) DEFAULT NULL,
    `theme` VARCHAR(1000) DEFAULT '{"border":"#3e3f41","dark":"#232527","darkest":"#0f0f0f","light":"#737484","lightest":"#dddddd"}',
    `usage_count` INT NOT NULL DEFAULT 0,
    `storage_count` FLOAT NOT NULL DEFAULT 0,
    `email_verified` TINYINT(1) DEFAULT 0,
    `verification_token` TEXT DEFAULT NULL,
    `verification_token_expires` DATETIME(3) DEFAULT NULL,
    `reset_token` TEXT DEFAULT NULL,
    `reset_token_expires` DATETIME(3) DEFAULT NULL,
    `google_id` VARCHAR(255) DEFAULT NULL UNIQUE,
    `lesson_settings` json DEFAULT NULL,
    PRIMARY KEY (`user_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ============================================================
-- FEEDBACK
-- ============================================================

CREATE TABLE IF NOT EXISTS `feedback` (
    `id` VARCHAR(36) NOT NULL,
    `user_id` VARCHAR(36) DEFAULT NULL,
    `message` TEXT NOT NULL,
    `is_resolved` TINYINT(1) NOT NULL DEFAULT 0,
    `is_deletion` TINYINT(1) NOT NULL DEFAULT 0,
    `created_at` DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (`id`),
    INDEX `idx_feedback_user_id` (`user_id`),
    INDEX `idx_feedback_created_at` (`created_at`),
    INDEX `idx_feedback_is_resolved` (`is_resolved`),
    INDEX `idx_feedback_is_deletion` (`is_deletion`),
    CONSTRAINT `fk_feedback_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`user_id`) ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ============================================================
-- FEEDS
-- ============================================================

CREATE TABLE IF NOT EXISTS `feeds` (
    `feed_id` VARCHAR(36) NOT NULL,
    `feed_name` VARCHAR(100) NOT NULL,
    `description` VARCHAR(1000) DEFAULT NULL,
    `feed_photo` TEXT DEFAULT NULL,
    `follower_count` INT DEFAULT 0,
    `follow_requests` INT DEFAULT 0,
    `connections` INT DEFAULT 0,
    `connect_requests` INT DEFAULT 0,
    `post_count` INT DEFAULT 0,
    `type` VARCHAR(10) DEFAULT 'public',
    `is_group` TINYINT(1) DEFAULT 0,
    `feed_owner` VARCHAR(36) NOT NULL,
    `is_locked` TINYINT(1) DEFAULT 0,
    `created_at` DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (`feed_id`),
    INDEX (`feed_owner`),
    INDEX (`follower_count`, `created_at`),
    FULLTEXT INDEX `idx_fulltext_feeds` (`feed_name`, `description`),
    CONSTRAINT `fk_feeds_owner` FOREIGN KEY (`feed_owner`) REFERENCES `users` (`user_id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ============================================================
-- FEED CHANNELS
-- ============================================================

CREATE TABLE IF NOT EXISTS `feed_channels` (
    `channel_id` VARCHAR(36) NOT NULL,
    `channel_name` VARCHAR(100) NOT NULL,
    `description` VARCHAR(1000) DEFAULT NULL,
    `feed_id` VARCHAR(36) NOT NULL,
    `is_posts` TINYINT(1) DEFAULT 1,
    `is_chat` TINYINT(1) DEFAULT 1,
    `display_order` INT NOT NULL DEFAULT 0,
    `post_count` INT DEFAULT 0,
    `created_at` DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (`channel_id`),
    CONSTRAINT `fk_channels_feed` FOREIGN KEY (`feed_id`) REFERENCES `feeds` (`feed_id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ============================================================
-- FEED CHANNEL MESSAGES
-- ============================================================

CREATE TABLE IF NOT EXISTS `feed_channel_messages` (
    `message_id` VARCHAR(36) NOT NULL,
    `content` VARCHAR(1000) NOT NULL,
    `channel_id` VARCHAR(36) NOT NULL,
    `sender_id` VARCHAR(36) NOT NULL,
    `media` JSON DEFAULT NULL,
    `created_at` DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (`message_id`),
    CONSTRAINT `fk_channel_messages_channel` FOREIGN KEY (`channel_id`) REFERENCES `feed_channels` (`channel_id`) ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT `fk_channel_messages_sender` FOREIGN KEY (`sender_id`) REFERENCES `feeds` (`feed_id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ============================================================
-- FEED CHANNEL VIEWS
-- ============================================================

CREATE TABLE IF NOT EXISTS `feed_channel_views` (
    `view_id` VARCHAR(36) NOT NULL,
    `viewer_id` VARCHAR(36) NOT NULL,
    `channel_id` VARCHAR(36) NOT NULL,
    `last_seen_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (`view_id`),
    UNIQUE INDEX (`viewer_id`, `channel_id`),
    INDEX (`channel_id`),
    CONSTRAINT `fk_channel_views_viewer` FOREIGN KEY (`viewer_id`) REFERENCES `feeds` (`feed_id`) ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT `fk_channel_views_channel` FOREIGN KEY (`channel_id`) REFERENCES `feed_channels` (`channel_id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ============================================================
-- FOLLOWERS
-- ============================================================

CREATE TABLE IF NOT EXISTS `followers` (
    `follow_id` VARCHAR(36) NOT NULL,
    `follower_id` VARCHAR(36) NOT NULL,
    `feed_id` VARCHAR(36) NOT NULL,
    `is_mod` TINYINT(1) DEFAULT 0,
    `is_admin` TINYINT(1) DEFAULT 0,
    `created_at` DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (`follow_id`),
    CONSTRAINT `fk_followers_follower` FOREIGN KEY (`follower_id`) REFERENCES `feeds` (`feed_id`) ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT `fk_followers_feed` FOREIGN KEY (`feed_id`) REFERENCES `feeds` (`feed_id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ============================================================
-- FOLLOW REQUESTS
-- ============================================================

CREATE TABLE IF NOT EXISTS `follow_requests` (
    `request_id` VARCHAR(36) NOT NULL,
    `sender_id` VARCHAR(36) NOT NULL,
    `receiver_id` VARCHAR(36) NOT NULL,
    `timestamp` DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (`request_id`),
    CONSTRAINT `fk_follow_requests_sender` FOREIGN KEY (`sender_id`) REFERENCES `feeds` (`feed_id`) ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT `fk_follow_requests_receiver` FOREIGN KEY (`receiver_id`) REFERENCES `feeds` (`feed_id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ============================================================
-- DEEP FEEDS
-- ============================================================

CREATE TABLE IF NOT EXISTS `deep_feeds` (
    `deep_feed_id` VARCHAR(36) NOT NULL,
    `name` VARCHAR(36) NOT NULL,
    `owner_id` VARCHAR(36) NOT NULL,
    `parent_id` VARCHAR(36) DEFAULT NULL,
    PRIMARY KEY (`deep_feed_id`),
    CONSTRAINT `fk_deep_feeds_parent` FOREIGN KEY (`parent_id`) REFERENCES `deep_feeds` (`deep_feed_id`) ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ============================================================
-- DEEP FEED CONTENT
-- ============================================================

CREATE TABLE IF NOT EXISTS `deep_feed_content` (
    `content_id` VARCHAR(36) NOT NULL,
    `deep_feed_id` VARCHAR(36) NOT NULL,
    `feed_id` VARCHAR(36) DEFAULT NULL,
    PRIMARY KEY (`content_id`),
    CONSTRAINT `fk_deep_feed_content_deep_feed` FOREIGN KEY (`deep_feed_id`) REFERENCES `deep_feeds` (`deep_feed_id`) ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT `fk_deep_feed_content_feed` FOREIGN KEY (`feed_id`) REFERENCES `feeds` (`feed_id`) ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ============================================================
-- POSTS
-- ============================================================

CREATE TABLE IF NOT EXISTS `posts` (
    `post_id` VARCHAR(36) NOT NULL,
    `parent_id` VARCHAR(36) DEFAULT NULL,
    `quoted_post_id` VARCHAR(36) DEFAULT NULL,
    `feed_id` VARCHAR(36) NOT NULL,
    `channel_id` VARCHAR(36) NOT NULL,
    `title` VARCHAR(120) DEFAULT NULL,
    `content` LONGTEXT NOT NULL,
    `replies` INT NOT NULL DEFAULT 0,
    `views` INT NOT NULL DEFAULT 0,
    `rank_hotness` DOUBLE DEFAULT NULL,
    `rank_updated_at` DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
    `upvotes` INT NOT NULL DEFAULT 0,
    `downvotes` INT NOT NULL DEFAULT 0,
    `created_at` DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
    `poster_id` VARCHAR(36) NULL,
    `text_length` int DEFAULT '0',
    `text_body` LONGTEXT NOT NULL,
    `is_private` TINYINT(1) DEFAULT 0,
    `boost_amount` FLOAT DEFAULT 1.0,
    `repost_count` INT DEFAULT 0,
    `notification_seen` TINYINT(1) DEFAULT 0,
    `is_lesson` TINYINT(1) DEFAULT 0,
    `lesson_content` JSON DEFAULT NULL,
    PRIMARY KEY (`post_id`),
    INDEX `idx_posts_parent_id` (`parent_id`),
    INDEX `idx_posts_quoted_post_id` (`quoted_post_id`),
    INDEX `idx_posts_poster_id` (`poster_id`),
    INDEX `idx_feed_id` (`feed_id`),
    INDEX `idx_channel_id` (`channel_id`),
    INDEX `idx_feed_rank` (`feed_id`, `rank_hotness` DESC, `post_id`),
    INDEX `idx_feed_created` (`feed_id`, `created_at` DESC, `post_id`),
    INDEX `idx_rank_hotness_desc` (`rank_hotness` DESC, `post_id`),
    INDEX `idx_created_desc` (`created_at` DESC, `post_id`),
    FULLTEXT INDEX `idx_fulltext_posts` (`title`, `text_body`),
    CONSTRAINT `fk_posts_parent` FOREIGN KEY (`parent_id`) REFERENCES `posts` (`post_id`) ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT `fk_posts_quoted` FOREIGN KEY (`quoted_post_id`) REFERENCES `posts` (`post_id`) ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT `fk_posts_feed` FOREIGN KEY (`feed_id`) REFERENCES `feeds` (`feed_id`) ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT `fk_posts_channel` FOREIGN KEY (`channel_id`) REFERENCES `feed_channels` (`channel_id`) ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT `fk_posts_poster` FOREIGN KEY (`poster_id`) REFERENCES `feeds` (`feed_id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ============================================================
-- POST DRAFTS
-- ============================================================

CREATE TABLE IF NOT EXISTS `post_drafts` (
    `draft_id` VARCHAR(36) NOT NULL,
    `parent_id` VARCHAR(36) DEFAULT NULL,
    `feed_id` VARCHAR(36) NOT NULL,
    `channel_id` VARCHAR(36) NOT NULL,
    `title` VARCHAR(120) DEFAULT NULL,
    `content` TEXT NOT NULL,
    `poster_id` VARCHAR(36) NOT NULL,
    `created_at` DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
    PRIMARY KEY (`draft_id`),
    INDEX (`channel_id`),
    CONSTRAINT `fk_drafts_feed` FOREIGN KEY (`feed_id`) REFERENCES `feeds` (`feed_id`) ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT `fk_drafts_channel` FOREIGN KEY (`channel_id`) REFERENCES `feed_channels` (`channel_id`) ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT `fk_drafts_poster` FOREIGN KEY (`poster_id`) REFERENCES `feeds` (`feed_id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ============================================================
-- POST VOTES
-- ============================================================

CREATE TABLE IF NOT EXISTS `post_votes` (
    `vote_id` VARCHAR(36) NOT NULL,
    `post_id` VARCHAR(36) NOT NULL,
    `voter_id` VARCHAR(36) NOT NULL,
    `upvotes` INT DEFAULT 0,
    `downvotes` INT DEFAULT 0,
    `created_at` DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (`vote_id`),
    CONSTRAINT `fk_votes_post` FOREIGN KEY (`post_id`) REFERENCES `posts` (`post_id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ============================================================
-- REPOSTS
-- ============================================================

CREATE TABLE IF NOT EXISTS `reposts` (
    `repost_id` VARCHAR(36) NOT NULL,
    `post_id` VARCHAR(36) NOT NULL,
    `reposter_id` VARCHAR(36) NOT NULL,
    `created_at` DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (`repost_id`),
    INDEX (`post_id`),
    INDEX (`reposter_id`),
    INDEX (`created_at`),
    UNIQUE INDEX (`post_id`, `reposter_id`),
    CONSTRAINT `fk_reposts_post` FOREIGN KEY (`post_id`) REFERENCES `posts` (`post_id`) ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT `fk_reposts_reposter` FOREIGN KEY (`reposter_id`) REFERENCES `feeds` (`feed_id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ============================================================
-- PROMPTS
-- ============================================================

CREATE TABLE IF NOT EXISTS `prompts` (
    `prompt_id` VARCHAR(36) NOT NULL,
    `prompt_content` MEDIUMTEXT NOT NULL,
    `response_content` MEDIUMTEXT NOT NULL,
    `created_at` DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (`prompt_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ============================================================
-- VIEWED POSTS
-- ============================================================

CREATE TABLE IF NOT EXISTS `viewed_posts` (
    `post_id` VARCHAR(36) NOT NULL,
    `viewer_id` VARCHAR(36) NOT NULL,
    `views` INT NOT NULL DEFAULT 1,
    `created_at` DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (`post_id`),
    CONSTRAINT `fk_viewed_posts_post` FOREIGN KEY (`post_id`) REFERENCES `posts` (`post_id`) ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT `fk_viewed_posts_viewer` FOREIGN KEY (`viewer_id`) REFERENCES `feeds` (`feed_id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ============================================================
-- CHATS
-- ============================================================

CREATE TABLE IF NOT EXISTS `chats` (
    `chat_id` VARCHAR(36) NOT NULL,
    `title` VARCHAR(256) NOT NULL DEFAULT 'New chat',
    `created_at` DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (`chat_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ============================================================
-- CONNECTIONS
-- ============================================================

CREATE TABLE IF NOT EXISTS `connections` (
    `connection_id` VARCHAR(36) NOT NULL,
    `feed1_id` VARCHAR(36) NOT NULL,
    `feed2_id` VARCHAR(36) NOT NULL,
    `created_at` DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (`connection_id`),
    CONSTRAINT `fk_connections_feed1` FOREIGN KEY (`feed1_id`) REFERENCES `feeds` (`feed_id`) ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT `fk_connections_feed2` FOREIGN KEY (`feed2_id`) REFERENCES `feeds` (`feed_id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ============================================================
-- CONNECT REQUESTS
-- ============================================================

CREATE TABLE IF NOT EXISTS `connect_requests` (
    `request_id` VARCHAR(36) NOT NULL,
    `sender_id` VARCHAR(36) NOT NULL,
    `receiver_id` VARCHAR(36) NOT NULL,
    `timestamp` DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (`request_id`),
    CONSTRAINT `fk_connect_requests_sender` FOREIGN KEY (`sender_id`) REFERENCES `feeds` (`feed_id`) ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT `fk_connect_requests_receiver` FOREIGN KEY (`receiver_id`) REFERENCES `feeds` (`feed_id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ============================================================
-- FEED CHATS (junction table)
-- ============================================================

CREATE TABLE IF NOT EXISTS `feed_chats` (
    `feed_id` VARCHAR(36) NOT NULL,
    `chat_id` VARCHAR(36) NOT NULL,
    `updated_at` DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (`feed_id`, `chat_id`),
    CONSTRAINT `fk_feed_chats_feed` FOREIGN KEY (`feed_id`) REFERENCES `feeds` (`feed_id`) ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT `fk_feed_chats_chat` FOREIGN KEY (`chat_id`) REFERENCES `chats` (`chat_id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ============================================================
-- MESSAGES
-- ============================================================

CREATE TABLE IF NOT EXISTS `messages` (
    `message_id` VARCHAR(36) NOT NULL,
    `content` VARCHAR(1000) DEFAULT NULL,
    `chat_id` VARCHAR(36) NOT NULL,
    `sender_id` VARCHAR(36) NOT NULL,
    `receiver_id` VARCHAR(36) NOT NULL,
    `shared_post_id` VARCHAR(36) DEFAULT NULL,
    `media` JSON DEFAULT NULL,
    `is_read` TINYINT(1) DEFAULT 0,
    `created_at` DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (`message_id`),
    CONSTRAINT `fk_messages_chat` FOREIGN KEY (`chat_id`) REFERENCES `chats` (`chat_id`) ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT `fk_messages_sender` FOREIGN KEY (`sender_id`) REFERENCES `feeds` (`feed_id`) ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT `fk_messages_receiver` FOREIGN KEY (`receiver_id`) REFERENCES `feeds` (`feed_id`) ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT `fk_messages_shared_post` FOREIGN KEY (`shared_post_id`) REFERENCES `posts` (`post_id`) ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ============================================================
-- SAVED POST CHANNELS
-- ============================================================

CREATE TABLE IF NOT EXISTS `saved_post_channels` (
    `channel_id` VARCHAR(36) NOT NULL,
    `channel_name` VARCHAR(50) NOT NULL,
    `created_at` DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3),
    `display_order` INT NOT NULL DEFAULT 0,
    `saver_id` VARCHAR(36) NOT NULL,
    `updated_at` DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
    PRIMARY KEY (`channel_id`),
    CONSTRAINT `fk_saved_channels_saver` FOREIGN KEY (`saver_id`) REFERENCES `feeds` (`feed_id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ============================================================
-- SAVED POSTS
-- ============================================================

CREATE TABLE IF NOT EXISTS `saved_posts` (
    `post_id` VARCHAR(36) NOT NULL,
    `saver_id` VARCHAR(36) NOT NULL,
    `feed_id` VARCHAR(36) NOT NULL,
    `channel_id` VARCHAR(36) NOT NULL,
    `saved_channel_id` VARCHAR(36) NOT NULL,
    `created_at` DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
    PRIMARY KEY (`post_id`, `saver_id`, `saved_channel_id`),
    INDEX (`post_id`),
    INDEX (`saver_id`),
    INDEX (`saved_channel_id`),
    UNIQUE INDEX (`post_id`, `saver_id`, `saved_channel_id`),
    CONSTRAINT `fk_saved_posts_post` FOREIGN KEY (`post_id`) REFERENCES `posts` (`post_id`) ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT `fk_saved_posts_feed` FOREIGN KEY (`feed_id`) REFERENCES `feeds` (`feed_id`) ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT `fk_saved_posts_channel` FOREIGN KEY (`saved_channel_id`) REFERENCES `saved_post_channels` (`channel_id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ============================================================
-- COURSE PROGRESS
-- ============================================================

CREATE TABLE IF NOT EXISTS `course_progress` (
    `progress_id` VARCHAR(36) NOT NULL,
    `post_id` VARCHAR(36) NOT NULL,
    `user_id` VARCHAR(36) NOT NULL,
    `current_part` INT NOT NULL DEFAULT 1,
    `completed_parts` JSON NOT NULL DEFAULT ('[]'),
    `part_scores` JSON NOT NULL DEFAULT ('{}'),
    `final_test_score` JSON DEFAULT NULL,
    `is_completed` TINYINT(1) DEFAULT 0,
    `created_at` DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
    PRIMARY KEY (`progress_id`),
    UNIQUE INDEX `idx_course_progress_post_user` (`post_id`, `user_id`),
    CONSTRAINT `fk_course_progress_post` FOREIGN KEY (`post_id`) REFERENCES `posts` (`post_id`) ON DELETE CASCADE,
    CONSTRAINT `fk_course_progress_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`user_id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE knowledge_graphs (
    graph_id VARCHAR(36) PRIMARY KEY,
    title VARCHAR(200) NOT NULL,
    description TEXT,
    subject VARCHAR(500) NOT NULL,
    creator_id VARCHAR(36),
    topic_id VARCHAR(36),
    node_count INT DEFAULT 0,
    is_public BOOLEAN DEFAULT TRUE,
    created_at DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3),
    updated_at DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
    INDEX idx_kg_creator (creator_id),
    INDEX idx_kg_public (is_public),
    INDEX idx_kg_topic (topic_id)
);

CREATE TABLE knowledge_nodes (
    node_id VARCHAR(36) PRIMARY KEY,
    graph_id VARCHAR(36) NOT NULL,
    title VARCHAR(200) NOT NULL,
    description VARCHAR(1000),
    post_id VARCHAR(36),
    lesson_id VARCHAR(36),
    position_x FLOAT DEFAULT 0,
    position_y FLOAT DEFAULT 0,
    depth INT DEFAULT 0,
    prerequisites JSON DEFAULT (JSON_ARRAY()),
    is_generating BOOLEAN DEFAULT FALSE,
    created_at DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3),
    INDEX idx_kn_graph (graph_id),
    INDEX idx_kn_post (post_id),
    INDEX idx_kn_lesson (lesson_id)
);

CREATE TABLE user_node_progress (
    progress_id VARCHAR(36) PRIMARY KEY,
    user_id VARCHAR(36) NOT NULL,
    node_id VARCHAR(36) NOT NULL,
    graph_id VARCHAR(36) NOT NULL,
    status VARCHAR(20) DEFAULT 'locked',
    score FLOAT,
    completed_at DATETIME(3),
    created_at DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3),
    updated_at DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
    UNIQUE INDEX idx_unp_user_node (user_id, node_id),
    INDEX idx_unp_graph (graph_id),
    INDEX idx_unp_user_graph (user_id, graph_id)
);

CREATE TABLE learning_insights (
    insight_id VARCHAR(36) PRIMARY KEY,
    user_id VARCHAR(36) NOT NULL,
    post_id VARCHAR(36) NULL,
    feed_id VARCHAR(36) NULL,
    channel_id VARCHAR(36) NULL,
    summary TEXT NOT NULL,
    section_title VARCHAR(200) NULL,
    created_at DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3),
    INDEX idx_li_user (user_id),
    INDEX idx_li_user_channel (user_id, channel_id),
    INDEX idx_li_user_post (user_id, post_id)
);

CREATE TABLE lesson_conversations (                                                                                                                                                                                                conversation_id VARCHAR(36) PRIMARY KEY,
    user_id VARCHAR(36) NOT NULL,                                                                                                                                                                                            
    post_id VARCHAR(36) NULL,
    channel_id VARCHAR(36) NULL,
    messages LONGTEXT NOT NULL,
    updated_at DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3),
    UNIQUE INDEX idx_lc_user_post (user_id, post_id)
);

-- ============================================================
-- CONCEPTS
-- ============================================================

CREATE TABLE IF NOT EXISTS `concepts` (
    `concept_id` VARCHAR(36) NOT NULL,
    `name` VARCHAR(200) NOT NULL,
    `slug` VARCHAR(200) NOT NULL,
    `channel_id` VARCHAR(36) DEFAULT NULL,
    `node_id` VARCHAR(36) DEFAULT NULL,
    `created_at` DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (`concept_id`),
    UNIQUE INDEX `idx_concept_slug_channel` (`slug`, `channel_id`),
    INDEX `idx_concept_channel` (`channel_id`),
    INDEX `idx_concept_node` (`node_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ============================================================
-- LESSON CONCEPTS (many-to-many: posts <-> concepts)
-- ============================================================

CREATE TABLE IF NOT EXISTS `lesson_concepts` (
    `id` VARCHAR(36) NOT NULL,
    `post_id` VARCHAR(36) NOT NULL,
    `concept_id` VARCHAR(36) NOT NULL,
    `created_at` DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (`id`),
    UNIQUE INDEX `idx_lc_post_concept` (`post_id`, `concept_id`),
    INDEX `idx_lc_concept` (`concept_id`),
    CONSTRAINT `fk_lc_post` FOREIGN KEY (`post_id`) REFERENCES `posts` (`post_id`) ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT `fk_lc_concept` FOREIGN KEY (`concept_id`) REFERENCES `concepts` (`concept_id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ============================================================
-- USER CONCEPT MASTERY
-- ============================================================

CREATE TABLE IF NOT EXISTS `user_concept_mastery` (
    `mastery_id` VARCHAR(36) NOT NULL,
    `user_id` VARCHAR(36) NOT NULL,
    `concept_id` VARCHAR(36) NOT NULL,
    `mastery` FLOAT NOT NULL DEFAULT 0,
    `attempts` INT DEFAULT 0,
    `last_tested_at` DATETIME(3) DEFAULT NULL,
    `created_at` DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
    PRIMARY KEY (`mastery_id`),
    UNIQUE INDEX `idx_ucm_user_concept` (`user_id`, `concept_id`),
    INDEX `idx_ucm_user` (`user_id`),
    CONSTRAINT `fk_ucm_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`user_id`) ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT `fk_ucm_concept` FOREIGN KEY (`concept_id`) REFERENCES `concepts` (`concept_id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ============================================================
-- LESSON SECTIONS (indexed content sections for fast retrieval)
-- ============================================================

CREATE TABLE IF NOT EXISTS `lesson_sections` (
    `section_id` VARCHAR(36) NOT NULL,
    `post_id` VARCHAR(36) NOT NULL,
    `section_index` INT NOT NULL,
    `part_key` VARCHAR(20) DEFAULT NULL,
    `type` VARCHAR(20) NOT NULL,
    `title` VARCHAR(500) DEFAULT NULL,
    `body` LONGTEXT DEFAULT NULL,
    `concept_id` VARCHAR(36) DEFAULT NULL,
    `channel_id` VARCHAR(36) DEFAULT NULL,
    `created_at` DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (`section_id`),
    INDEX `idx_lsec_post` (`post_id`),
    INDEX `idx_lsec_concept` (`concept_id`),
    INDEX `idx_lsec_channel_type` (`channel_id`, `type`),
    CONSTRAINT `fk_lsec_post` FOREIGN KEY (`post_id`) REFERENCES `posts` (`post_id`) ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT `fk_lsec_concept` FOREIGN KEY (`concept_id`) REFERENCES `concepts` (`concept_id`) ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ============================================================
-- LESSON SCORES (flat lesson score persistence)
-- ============================================================

CREATE TABLE IF NOT EXISTS `lesson_scores` (
    `score_id` VARCHAR(36) NOT NULL,
    `post_id` VARCHAR(36) NOT NULL,
    `user_id` VARCHAR(36) NOT NULL,
    `score` INT NOT NULL,
    `total` INT NOT NULL,
    `completed_at` DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (`score_id`),
    UNIQUE INDEX `idx_ls_post_user` (`post_id`, `user_id`),
    CONSTRAINT `fk_ls_post` FOREIGN KEY (`post_id`) REFERENCES `posts` (`post_id`) ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT `fk_ls_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`user_id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

SET FOREIGN_KEY_CHECKS = 1;