-- Fix collation mismatch on xp tables to match existing tables (utf8mb4_unicode_ci)
ALTER TABLE xp_events      CONVERT TO CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
ALTER TABLE user_subject_xp CONVERT TO CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
