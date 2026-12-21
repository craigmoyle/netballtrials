-- A Number identifies one player within an event and is never reused there. Removed players keep
-- theirs, so only unassigned (NULL) numbers may repeat. Fails loudly if existing data breaks this.
CREATE UNIQUE INDEX "Registration_event_bib_unique" ON "Registration"("eventId", "bibNumber") WHERE "bibNumber" IS NOT NULL;

-- Roster snapshots are append-only evidence of who was on the roster. The retention job may replace
-- a snapshot's data with the scrubbed marker; nothing else about a row may change.
CREATE FUNCTION "RosterSnapshot_guard_update"() RETURNS TRIGGER AS $$
BEGIN
  IF NEW."id" IS DISTINCT FROM OLD."id"
    OR NEW."eventId" IS DISTINCT FROM OLD."eventId"
    OR NEW."revision" IS DISTINCT FROM OLD."revision"
    OR NEW."reconstructed" IS DISTINCT FROM OLD."reconstructed"
    OR NEW."createdAt" IS DISTINCT FROM OLD."createdAt"
    OR (NEW."data" IS DISTINCT FROM OLD."data" AND NEW."data" IS DISTINCT FROM '{"scrubbed": true}'::jsonb) THEN
    RAISE EXCEPTION 'RosterSnapshot rows are append-only' USING ERRCODE = '23000';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "RosterSnapshot_guard_update_trigger"
  BEFORE UPDATE ON "RosterSnapshot"
  FOR EACH ROW EXECUTE FUNCTION "RosterSnapshot_guard_update"();
