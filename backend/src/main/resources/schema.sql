-- Safe schema migration: add columns used for blockchain tracking if missing
-- This file will be executed by Spring Boot on startup if present
-- It uses MySQL 8+ syntax `ADD COLUMN IF NOT EXISTS` so it is idempotent.

ALTER TABLE notes
  ADD COLUMN IF NOT EXISTS `address` VARCHAR(255) DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS `txhash` VARCHAR(255) DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS `status` VARCHAR(50) DEFAULT 'Pending';
