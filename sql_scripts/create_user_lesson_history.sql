-- Create user_lesson_history table for tracking lessons removed from feed

CREATE TABLE IF NOT EXISTS user_lesson_history (
    history_id VARCHAR(36) PRIMARY KEY,
    user_id VARCHAR(36) NOT NULL,
    post_id VARCHAR(36) NOT NULL,
    node_id VARCHAR(36) DEFAULT NULL,
    graph_id VARCHAR(36) DEFAULT NULL,
    action VARCHAR(20) NOT NULL DEFAULT 'dismissed',
    created_at DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3),
    INDEX idx_ulh_user (user_id),
    INDEX idx_ulh_user_post (user_id, post_id),
    INDEX idx_ulh_user_action (user_id, action)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
