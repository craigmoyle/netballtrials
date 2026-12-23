-- Lead time 2 (final payment reminder); lead time 1 is the existing reminderLeadHours column.
ALTER TABLE "AutomaticEmailSettings" ADD COLUMN "finalReminderLeadHours" INTEGER NOT NULL DEFAULT 1;
