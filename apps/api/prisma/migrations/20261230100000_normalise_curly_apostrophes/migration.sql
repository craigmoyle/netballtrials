-- Names typed on an iPhone kept a curly apostrophe in the search and duplicate key. Strip it, as new
-- registrations now do. A row whose cleaned key matches another active registration for the same event
-- and date of birth is a real duplicate for an Admin to resolve, so it is left alone.
UPDATE "Registration" r
SET "playerNameNormalized" = translate(r."playerNameNormalized", '‘’', '')
WHERE r."playerNameNormalized" ~ '[‘’]'
  AND NOT (r."status" IN ('PENDING', 'PAID') AND EXISTS (
    SELECT 1 FROM "Registration" o
    WHERE o."id" <> r."id" AND o."eventId" = r."eventId" AND o."dateOfBirth" = r."dateOfBirth"
      AND o."status" IN ('PENDING', 'PAID')
      AND translate(o."playerNameNormalized", '‘’', '') = translate(r."playerNameNormalized", '‘’', '')
  ));
