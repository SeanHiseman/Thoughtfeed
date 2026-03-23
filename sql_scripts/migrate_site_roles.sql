-- Migration: Add site-wide roles to users table
-- site_role values: NULL (regular user), 'mod' (moderator), 'admin' (administrator)

SET @old_safe = @@SQL_SAFE_UPDATES;
SET SQL_SAFE_UPDATES = 0;

-- 1. Add site_role column to users
ALTER TABLE users ADD COLUMN site_role VARCHAR(10) DEFAULT NULL;

-- 2. Set ADMIN_ID user as admin
UPDATE users SET site_role = 'admin' WHERE user_id = 'ID_HERE';

-- 3. Set ADMIN_ID as owner of all existing group feeds
UPDATE feeds SET feed_owner = 'ID_HERE' WHERE is_group = 1;

SET SQL_SAFE_UPDATES = @old_safe;
