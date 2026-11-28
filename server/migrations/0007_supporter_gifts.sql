-- Only the SHA-256 digest of a gift token reaches storage. A claim records the
-- account until the link expires so that a lost response can be retried safely.
CREATE TABLE supporter_gifts (
  token_hash TEXT PRIMARY KEY,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  redeemed_at INTEGER,
  redeemed_by TEXT,
  CHECK (expires_at > created_at),
  CHECK ((redeemed_at IS NULL) = (redeemed_by IS NULL)),
  CHECK (redeemed_at < expires_at)
) STRICT;

CREATE INDEX supporter_gifts_by_expiry ON supporter_gifts (expires_at);

-- The Worker only updates an unclaimed gift for an eligible account. Granting
-- access in the same SQL statement rolls both writes back if either fails.
CREATE TRIGGER grant_supporter_gift
AFTER UPDATE OF redeemed_by ON supporter_gifts
WHEN OLD.redeemed_by IS NULL AND NEW.redeemed_by IS NOT NULL
BEGIN
  INSERT INTO accounts (account_id, status, created_at, updated_at)
  VALUES (NEW.redeemed_by, 'lifetime', NEW.redeemed_at, NEW.redeemed_at)
  ON CONFLICT(account_id) DO UPDATE SET
    status = 'lifetime', plan = NULL, paid_through = NULL,
    cancel_at_period_end = 0, lapsed_at = NULL, updated_at = excluded.updated_at;
END;
