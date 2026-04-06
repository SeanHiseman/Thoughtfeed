-- Fix xp table collations to match the rest of the database.
-- Reads the collation from the users table and applies it to both xp tables,
-- so this works correctly on any environment regardless of MySQL version or config.

SET @collation = (
    SELECT CCSA.collation_name
    FROM information_schema.tables T
    INNER JOIN information_schema.collation_character_set_applicability CCSA
        ON CCSA.collation_name = T.table_collation
    WHERE T.table_schema = DATABASE()
      AND T.table_name = 'users'
);

SET @sql1 = CONCAT('ALTER TABLE xp_events CONVERT TO CHARACTER SET utf8mb4 COLLATE ', @collation);
SET @sql2 = CONCAT('ALTER TABLE user_subject_xp CONVERT TO CHARACTER SET utf8mb4 COLLATE ', @collation);

PREPARE stmt1 FROM @sql1; EXECUTE stmt1; DEALLOCATE PREPARE stmt1;
PREPARE stmt2 FROM @sql2; EXECUTE stmt2; DEALLOCATE PREPARE stmt2;
