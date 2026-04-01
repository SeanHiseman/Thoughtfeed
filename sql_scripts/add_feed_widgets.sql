-- Add category column to feeds table
ALTER TABLE feeds ADD COLUMN category VARCHAR(20) NULL AFTER feed_id;

-- Create feed_widgets table
CREATE TABLE IF NOT EXISTS feed_widgets (
    widget_id VARCHAR(36) PRIMARY KEY,
    user_id VARCHAR(36) NOT NULL,
    widget_type VARCHAR(30) NOT NULL,
    source_post_id VARCHAR(36) NULL,
    concept_id VARCHAR(36) NULL,
    channel_id VARCHAR(36) NULL,
    feed_id VARCHAR(36) NULL,
    widget_data JSON NOT NULL,
    status VARCHAR(20) DEFAULT 'pending',
    score FLOAT NULL,
    completed_at DATETIME(3) NULL,
    created_at DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3),
    INDEX idx_fw_user_status (user_id, status),
    INDEX idx_fw_user_type (user_id, widget_type),
    INDEX idx_fw_concept (concept_id)
);

-- Create widget_results table
CREATE TABLE IF NOT EXISTS widget_results (
    result_id VARCHAR(36) PRIMARY KEY,
    widget_id VARCHAR(36) NOT NULL,
    user_id VARCHAR(36) NOT NULL,
    concept_id VARCHAR(36) NULL,
    score FLOAT NULL,
    details JSON NULL,
    created_at DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3),
    INDEX idx_wr_user_concept (user_id, concept_id)
);
