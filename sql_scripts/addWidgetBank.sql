-- Migration: add widget_bank table and content_id column to feed_widgets

CREATE TABLE IF NOT EXISTS widget_bank (
    bank_id        VARCHAR(36)  NOT NULL,
    channel_id     VARCHAR(36)  NULL,
    created_at     DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    feed_id        VARCHAR(36)  NULL,
    source_post_id VARCHAR(36)  NULL,
    template_id    VARCHAR(36)  NULL,
    use_count      INT          NOT NULL DEFAULT 0,
    widget_data    JSON         NOT NULL,
    widget_type    VARCHAR(30)  NOT NULL,
    PRIMARY KEY (bank_id),
    INDEX idx_wb_feed_type (feed_id, widget_type),
    INDEX idx_wb_template  (template_id, feed_id),
    INDEX idx_wb_post      (source_post_id)
);

ALTER TABLE feed_widgets
    ADD COLUMN content_id VARCHAR(36) NULL AFTER concept_id;
