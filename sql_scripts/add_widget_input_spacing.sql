-- Migration: space out re-served widgets after a wrong answer.
-- A wrong answer keeps the widget 'pending' but sets next_review_at ~24h ahead so it
-- doesn't reappear in the same session. NULL means immediately eligible.

ALTER TABLE feed_widgets
    ADD COLUMN next_review_at DATETIME(3) NULL AFTER feed_id;
