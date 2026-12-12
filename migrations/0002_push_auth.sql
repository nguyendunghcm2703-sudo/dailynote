-- Add per-subscription capability authentication and test throttling.
ALTER TABLE push_subscriptions ADD COLUMN token_hash TEXT;
ALTER TABLE push_subscriptions ADD COLUMN last_test_at INTEGER;
CREATE UNIQUE INDEX IF NOT EXISTS idx_push_subscriptions_token_hash
  ON push_subscriptions(token_hash);
