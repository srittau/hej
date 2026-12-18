-- Schema: hej
-- Dialect: sqlite
-- Version: 5
-- API-Level: 1

CREATE TABLE attachments(
    uuid BLOB PRIMARY KEY,
    note_uuid BLOB NOT NULL REFERENCES notes(uuid) ON DELETE CASCADE,
    filename TEXT NOT NULL COLLATE NOCASE,
    mime_type TEXT NOT NULL,
    size INTEGER NOT NULL,
    upload_date TEXT NOT NULL,
    UNIQUE (note_uuid, filename)
);
