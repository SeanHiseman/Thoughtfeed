-- Spaced repetition scheduling for concept mastery.
-- review_interval_days grows as a concept is repeatedly answered correctly and
-- resets when it is missed; next_review_at is when the concept becomes due again.

ALTER TABLE user_concept_mastery
    ADD COLUMN review_interval_days FLOAT NOT NULL DEFAULT 1,
    ADD COLUMN next_review_at DATETIME(3) DEFAULT NULL;

-- Seed next_review_at for existing rows from their last test + default interval.
UPDATE user_concept_mastery
SET next_review_at = DATE_ADD(COALESCE(last_tested_at, created_at), INTERVAL 1 DAY)
WHERE next_review_at IS NULL;

CREATE INDEX idx_ucm_user_due ON user_concept_mastery (user_id, next_review_at);
