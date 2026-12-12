-- A short lease prevents overlapping cron invocations from sending the same pending job concurrently.
ALTER TABLE push_reminder_jobs ADD COLUMN lease_until INTEGER;
