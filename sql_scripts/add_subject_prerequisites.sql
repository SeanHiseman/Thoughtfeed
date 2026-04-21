CREATE TABLE IF NOT EXISTS subject_prerequisites (
    prereq_id VARCHAR(36) NOT NULL COLLATE utf8mb4_unicode_ci,
    subject_id VARCHAR(36) NOT NULL COLLATE utf8mb4_unicode_ci,
    prerequisite_id VARCHAR(36) NOT NULL COLLATE utf8mb4_unicode_ci,
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (prereq_id),
    UNIQUE KEY idx_sp_unique (subject_id, prerequisite_id),
    KEY idx_sp_subject (subject_id),
    KEY idx_sp_prereq (prerequisite_id),
    CONSTRAINT fk_sp_subject FOREIGN KEY (subject_id) REFERENCES feeds (feed_id) ON DELETE CASCADE,
    CONSTRAINT fk_sp_prerequisite FOREIGN KEY (prerequisite_id) REFERENCES feeds (feed_id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
