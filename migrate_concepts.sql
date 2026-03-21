CREATE TABLE IF NOT EXISTS `concepts` (
    `concept_id` VARCHAR(36) NOT NULL,
    `name` VARCHAR(200) NOT NULL,
    `slug` VARCHAR(200) NOT NULL,
    `channel_id` VARCHAR(36) DEFAULT NULL,
    `created_at` DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (`concept_id`),
    UNIQUE INDEX `idx_concept_slug_channel` (`slug`, `channel_id`),
    INDEX `idx_concept_channel` (`channel_id`)
);

CREATE TABLE IF NOT EXISTS `lesson_concepts` (
    `id` VARCHAR(36) NOT NULL,
    `post_id` VARCHAR(36) NOT NULL,
    `concept_id` VARCHAR(36) NOT NULL,
    `created_at` DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (`id`),
    UNIQUE INDEX `idx_lc_post_concept` (`post_id`, `concept_id`),
    INDEX `idx_lc_concept` (`concept_id`)
);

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
    INDEX `idx_ucm_user` (`user_id`)
);

ALTER TABLE `concepts` ADD COLUMN `node_id` VARCHAR(36) DEFAULT NULL;
ALTER TABLE `concepts` ADD INDEX `idx_concept_node` (`node_id`);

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
    INDEX `idx_ls_post` (`post_id`),
    INDEX `idx_ls_concept` (`concept_id`),
    INDEX `idx_ls_channel_type` (`channel_id`, `type`)
);

CREATE TABLE IF NOT EXISTS `lesson_scores` (
    `score_id` VARCHAR(36) NOT NULL,
    `post_id` VARCHAR(36) NOT NULL,
    `user_id` VARCHAR(36) NOT NULL,
    `score` INT NOT NULL,
    `total` INT NOT NULL,
    `completed_at` DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (`score_id`),
    UNIQUE INDEX `idx_ls_post_user` (`post_id`, `user_id`)
);
