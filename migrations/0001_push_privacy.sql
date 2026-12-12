-- Web Push data minimization.
-- Never store note text, medication names, dose details, or user/device identifiers here.
-- The full PushSubscription JSON must be encrypted by the Worker before insertion.

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS push_subscriptions (
  subscription_id TEXT PRIMARY KEY,
  encrypted_subscription TEXT NOT NULL,
  encryption_key_version INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS push_reminder_jobs (
  job_id TEXT PRIMARY KEY,
  subscription_id TEXT NOT NULL,
  due_at INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'sent', 'cancelled')),
  created_at INTEGER NOT NULL,
  sent_at INTEGER,
  FOREIGN KEY (subscription_id)
    REFERENCES push_subscriptions(subscription_id)
    ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_push_jobs_due
  ON push_reminder_jobs(status, due_at);

CREATE INDEX IF NOT EXISTS idx_push_jobs_subscription
  ON push_reminder_jobs(subscription_id);
