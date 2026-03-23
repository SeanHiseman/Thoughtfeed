-- Migration: Move knowledge graphs from per-topic to per-subject.
--
-- Changes:
-- 1. knowledge_graphs: rename topic_id → feed_id (populated from channel's feed_id)
-- 2. knowledge_nodes: add topic_id column (populated from graph's old topic_id)

SET @old_safe = @@SQL_SAFE_UPDATES;
SET SQL_SAFE_UPDATES = 0;

START TRANSACTION;

-- 1. Add feed_id column to knowledge_graphs
ALTER TABLE knowledge_graphs ADD COLUMN feed_id VARCHAR(36) DEFAULT NULL;

-- 2. Populate feed_id from topic_id (looking up channel's feed_id)
UPDATE knowledge_graphs kg
LEFT JOIN feed_channels fc ON kg.topic_id = fc.channel_id
SET kg.feed_id = fc.feed_id
WHERE kg.feed_id IS NULL AND kg.topic_id IS NOT NULL;

-- 3. Add topic_id column to knowledge_nodes
ALTER TABLE knowledge_nodes ADD COLUMN topic_id VARCHAR(36) DEFAULT NULL;

-- 4. Populate topic_id on nodes from graph's old topic_id
UPDATE knowledge_nodes kn
JOIN knowledge_graphs kg ON kn.graph_id = kg.graph_id
SET kn.topic_id = kg.topic_id
WHERE kn.topic_id IS NULL AND kg.topic_id IS NOT NULL;

-- 5. Remove topic_id column from knowledge_graphs
ALTER TABLE knowledge_graphs DROP COLUMN topic_id;

-- 6. Add indexes
CREATE INDEX idx_kg_feed ON knowledge_graphs (feed_id);
CREATE INDEX idx_kn_topic ON knowledge_nodes (topic_id);

-- 7. Remove old index
DROP INDEX idx_kg_topic ON knowledge_graphs;

COMMIT;

SET SQL_SAFE_UPDATES = @old_safe;
