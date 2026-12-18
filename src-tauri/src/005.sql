ALTER TABLE tasks ADD COLUMN ticket_key TEXT;
ALTER TABLE tasks ADD COLUMN pr_url TEXT;
ALTER TABLE tasks ADD COLUMN jira_url TEXT;
ALTER TABLE tasks ADD COLUMN late_comments INTEGER NOT NULL DEFAULT 0;
UPDATE tasks SET ticket_key = upper(json_extract(jira_json, '$.key'))
 WHERE section = 'coding'
 AND upper(json_extract(jira_json, '$.key')) GLOB '[A-Z][A-Z0-9]*-[0-9]*'
 AND length(substr(json_extract(jira_json, '$.key'), 1, instr(json_extract(jira_json, '$.key'), '-') - 1)) BETWEEN 2 AND 32
 AND upper(substr(json_extract(jira_json, '$.key'), 1, instr(json_extract(jira_json, '$.key'), '-') - 1)) NOT GLOB '*[^A-Z0-9]*'
 AND substr(json_extract(jira_json, '$.key'), instr(json_extract(jira_json, '$.key'), '-') + 1) NOT GLOB '*[^0-9]*';
CREATE INDEX coding_ticket_key ON tasks(ticket_key COLLATE NOCASE) WHERE section='coding';

ALTER TABLE review_comments ADD COLUMN external_id TEXT;
ALTER TABLE review_comments ADD COLUMN external_url TEXT;
ALTER TABLE review_comments ADD COLUMN comment_date TEXT;
ALTER TABLE review_comments ADD COLUMN source_type TEXT NOT NULL DEFAULT 'pr';
CREATE INDEX review_external ON review_comments(task_id, external_id);

CREATE TABLE tips (
  id TEXT PRIMARY KEY, title TEXT NOT NULL, body TEXT NOT NULL,
  category TEXT NOT NULL, author TEXT, tip_date TEXT, imported_at TEXT NOT NULL,
  source_task_id TEXT REFERENCES tasks(id) ON DELETE SET NULL,
  source_comment_id TEXT REFERENCES review_comments(id) ON DELETE SET NULL,
  source_type TEXT NOT NULL CHECK(source_type IN ('pr','jira','manual')),
  pinned INTEGER NOT NULL DEFAULT 0 CHECK(pinned IN (0,1)),
  seen_count INTEGER NOT NULL DEFAULT 1 CHECK(seen_count > 0),
  dedupe_hash TEXT NOT NULL UNIQUE, deleted_at TEXT
);
CREATE TABLE tip_sources (
  id TEXT PRIMARY KEY, tip_id TEXT NOT NULL REFERENCES tips(id) ON DELETE CASCADE,
  source_key TEXT NOT NULL, UNIQUE(tip_id, source_key)
);
CREATE TABLE trashed_notes (
  id TEXT PRIMARY KEY, task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  body TEXT NOT NULL, deleted_at TEXT NOT NULL
);
CREATE TABLE local_images (
  id TEXT PRIMARY KEY, task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  comment_id TEXT REFERENCES review_comments(id) ON DELETE CASCADE,
  note_id TEXT REFERENCES trashed_notes(id) ON DELETE CASCADE,
  mime TEXT NOT NULL, data_base64 TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE TABLE custom_pages (
  id TEXT PRIMARY KEY, slug TEXT NOT NULL UNIQUE, name TEXT NOT NULL, icon TEXT NOT NULL,
  description TEXT NOT NULL, html_code TEXT NOT NULL,
  allow_read_tasks INTEGER NOT NULL DEFAULT 0 CHECK(allow_read_tasks IN (0,1)),
  sort_order INTEGER NOT NULL, enabled INTEGER NOT NULL DEFAULT 1 CHECK(enabled IN (0,1)),
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE TABLE custom_page_storage (
  id TEXT PRIMARY KEY, page_id TEXT NOT NULL REFERENCES custom_pages(id) ON DELETE CASCADE,
  key TEXT NOT NULL, value_json TEXT NOT NULL CHECK(json_valid(value_json)),
  updated_at TEXT NOT NULL, UNIQUE(page_id,key)
);
CREATE TABLE reminder_snoozes (task_id TEXT PRIMARY KEY REFERENCES tasks(id) ON DELETE CASCADE, until_local TEXT NOT NULL);
PRAGMA user_version=5;
