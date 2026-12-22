UPDATE "MemberAssociation"
SET "primaryContactEmail" = lower(trim("primaryContactEmail"))
WHERE "primaryContactEmail" <> lower(trim("primaryContactEmail"));
