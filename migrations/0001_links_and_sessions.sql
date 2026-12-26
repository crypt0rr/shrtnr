CREATE TABLE links (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,  -- never reused, so an old tab can't change a newer link
  slug        TEXT    NOT NULL UNIQUE
              CHECK (length(slug) BETWEEN 1 AND 64 AND slug NOT GLOB '*[^a-z0-9_-]*'),
  destination TEXT    NOT NULL,
  enabled     INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
  expires_on  TEXT CHECK (expires_on IS date(expires_on)),  -- last working day, UTC; NULL means never
  created_at  INTEGER NOT NULL,                   -- Unix seconds
  version     INTEGER NOT NULL DEFAULT 1          -- goes up with every edit
) STRICT;

CREATE TABLE sessions (
  id         TEXT PRIMARY KEY,                    -- keyed hash of the cookie value
  expires_at INTEGER NOT NULL                     -- Unix seconds
) STRICT, WITHOUT ROWID;
