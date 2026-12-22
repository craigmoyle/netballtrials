BEGIN;
-- A resolved verification failure is history, not a reason to suppress the next failure.
DROP INDEX IF EXISTS "ReviewItem_registrationId_reason_key";
CREATE UNIQUE INDEX "ReviewItem_registrationId_reason_key"
ON "ReviewItem" ("registrationId", "reason")
WHERE "registrationId" IS NOT NULL
  AND ("reason" <> 'email_verification_failed' OR "resolvedAt" IS NULL);
COMMIT;
