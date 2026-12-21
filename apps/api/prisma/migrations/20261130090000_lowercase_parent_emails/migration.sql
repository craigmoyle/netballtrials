-- Parent email lookups now use exact equality (ILIKE treated "_" as a wildcard).
-- Normalise any legacy mixed-case rows so those lookups keep matching.
UPDATE "Registration" SET "parentEmail" = lower(trim("parentEmail")) WHERE "parentEmail" <> lower(trim("parentEmail"));
UPDATE "ParentAccessToken" SET "email" = lower(trim("email")) WHERE "email" <> lower(trim("email"));
UPDATE "ParentAccessToken" SET "newEmail" = lower(trim("newEmail")) WHERE "newEmail" IS NOT NULL AND "newEmail" <> lower(trim("newEmail"));
UPDATE "ParentAccessSession" SET "email" = lower(trim("email")) WHERE "email" <> lower(trim("email"));
UPDATE "EmailLog" SET "to" = lower(trim("to")) WHERE "to" <> lower(trim("to"));
