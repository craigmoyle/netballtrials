-- Roster snapshots had no reader and duplicated the audit log and plan records. Removing them
-- also removes their append-only trigger.
DROP TRIGGER IF EXISTS "RosterSnapshot_guard_update_trigger" ON "RosterSnapshot";
DROP TABLE "RosterSnapshot";
DROP FUNCTION IF EXISTS "RosterSnapshot_guard_update"();
