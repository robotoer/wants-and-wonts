-- Only the deliberately submitted prompt, reviewed through database access.
CREATE TABLE template_suggestions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  prompt TEXT NOT NULL CHECK (length(prompt) BETWEEN 1 AND 300),
  created_at INTEGER NOT NULL
) STRICT;

CREATE INDEX template_suggestions_by_creation ON template_suggestions (created_at);
