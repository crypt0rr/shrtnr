-- No ON DELETE CASCADE: with it, a later migration that rebuilds links would silently delete every count.
CREATE TABLE clicks (
  link_id INTEGER NOT NULL REFERENCES links (id),
  day     TEXT    NOT NULL,                       -- YYYY-MM-DD, UTC
  count   INTEGER NOT NULL,
  PRIMARY KEY (link_id, day)
) STRICT, WITHOUT ROWID;
