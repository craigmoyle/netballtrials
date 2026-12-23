-- Deleting an event must not erase its audit history.
ALTER TABLE "AuditEvent" DROP CONSTRAINT "AuditEvent_eventId_fkey";
ALTER TABLE "AuditEvent" ADD CONSTRAINT "AuditEvent_eventId_fkey"
FOREIGN KEY ("eventId") REFERENCES "Event"("id") ON DELETE SET NULL ON UPDATE CASCADE;
