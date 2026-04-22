-- Add feed_type to distinguish subject paths from user combined feeds
-- Add public discovery fields and ordering support

ALTER TABLE deep_feeds
    ADD COLUMN feed_type VARCHAR(10) NOT NULL DEFAULT 'users',
    ADD COLUMN description VARCHAR(500) DEFAULT NULL,
    ADD COLUMN follower_count INT NOT NULL DEFAULT 0,
    ADD COLUMN is_public TINYINT(1) NOT NULL DEFAULT 0;

ALTER TABLE deep_feed_content
    ADD COLUMN display_order INT NOT NULL DEFAULT 0;

-- Followers for public combined subject paths
CREATE TABLE IF NOT EXISTS deep_feed_followers (
    follower_id VARCHAR(36) NOT NULL,
    deep_feed_id VARCHAR(36) NOT NULL,
    followed_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (follower_id, deep_feed_id),
    KEY idx_dff_deep_feed (deep_feed_id),
    CONSTRAINT fk_dff_follower FOREIGN KEY (follower_id) REFERENCES feeds (feed_id) ON DELETE CASCADE,
    CONSTRAINT fk_dff_deep_feed FOREIGN KEY (deep_feed_id) REFERENCES deep_feeds (deep_feed_id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
