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
