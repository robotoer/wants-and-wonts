-- "Report a problem / suggest something": only what the person typed, plus fixed
-- facts about the app (no menu, no link, no account). Read through database
-- access; deleted after 90 days (cron.ts).
CREATE TABLE feedback (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL CHECK (kind IN ('problem', 'idea', 'other')),
  message TEXT NOT NULL CHECK (length(message) BETWEEN 1 AND 2000),
  page TEXT,
  version TEXT,
  browser TEXT,
  error_type TEXT,
  created_at INTEGER NOT NULL
) STRICT;

CREATE INDEX feedback_by_creation ON feedback (created_at);
