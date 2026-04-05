-- Migration: Add XP and levelling system
-- Adds total_xp and level to users, creates xp_events and user_subject_xp tables
-- NOTE: collation must match existing tables (utf8mb4_unicode_ci)

-- 1. Add XP fields to users
ALTER TABLE users
    ADD COLUMN total_xp INT NOT NULL DEFAULT 0,
    ADD COLUMN level INT NOT NULL DEFAULT 1;

-- 2. XP event log (one row per award)
CREATE TABLE `xp_events` (
    `xp_id`      VARCHAR(36)  NOT NULL,
    `user_id`    VARCHAR(36)  NOT NULL,
    `feed_id`    VARCHAR(36)  DEFAULT NULL,
    `post_id`    VARCHAR(36)  DEFAULT NULL,
    `source`     VARCHAR(30)  NOT NULL,  -- quiz_complete | written_answer
    `xp_earned`  INT          NOT NULL,
    `created_at` DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (`xp_id`),
    INDEX `idx_xpe_user`      (`user_id`),
    INDEX `idx_xpe_user_feed` (`user_id`, `feed_id`),
    INDEX `idx_xpe_created`   (`created_at`)
) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- 3. Cumulative XP per user per subject
CREATE TABLE `user_subject_xp` (
    `id`         VARCHAR(36)  NOT NULL,
    `user_id`    VARCHAR(36)  NOT NULL,
    `feed_id`    VARCHAR(36)  NOT NULL,
    `xp`         INT          NOT NULL DEFAULT 0,
    `updated_at` DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (`id`),
    UNIQUE INDEX `idx_usxp_user_feed` (`user_id`, `feed_id`),
    INDEX        `idx_usxp_user`      (`user_id`)
) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
