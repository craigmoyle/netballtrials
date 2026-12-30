-- Event emails now link to the selection policy instead of attaching a copy of the PDF.
ALTER TABLE "ScheduledMessage" DROP COLUMN "policyAttachment";
