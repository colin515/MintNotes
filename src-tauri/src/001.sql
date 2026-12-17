CREATE TABLE app_settings(key TEXT PRIMARY KEY, value TEXT NOT NULL CHECK(json_valid(value)));
INSERT INTO app_settings VALUES ('theme','"dark"'),('accent','"mint"'),('stale_days','3'),('sidebar_collapsed','false'),('last_auto_backup_date','null');
CREATE TABLE tasks(
 id TEXT PRIMARY KEY, section TEXT NOT NULL CHECK(section IN ('general','coding')),
 title TEXT NOT NULL, description_md TEXT NOT NULL DEFAULT '',
 priority TEXT NOT NULL DEFAULT 'normal' CHECK(priority IN ('blocker','important','normal','unimportant')),
 status TEXT NOT NULL, status_changed_at TEXT NOT NULL, status_note TEXT, sort_order REAL NOT NULL,
 depends_on_id TEXT REFERENCES tasks(id) ON DELETE SET NULL, repo TEXT, recur_rule_json TEXT,
 next_due TEXT, completed_at TEXT, done_date TEXT, is_recurring_snapshot INTEGER NOT NULL DEFAULT 0,
 source_task_id TEXT, deleted_at TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
 CHECK ((section='coding' AND status IN ('open','in_progress','in_pr_review','ready_for_merge','merged') AND recur_rule_json IS NULL AND next_due IS NULL)
 OR (section='general' AND status IN ('open','in_progress','done') AND repo IS NULL))
);
CREATE TABLE subtasks(
 id TEXT PRIMARY KEY,task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
 title TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','in_progress','done')),
 priority TEXT CHECK(priority IS NULL OR priority IN ('blocker','important','normal','unimportant')),
 sort_order REAL NOT NULL,created_at TEXT NOT NULL,updated_at TEXT NOT NULL
);
CREATE TABLE review_rounds(
 id TEXT PRIMARY KEY, task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
 round_number INTEGER NOT NULL,reviewer TEXT, summary_body TEXT NOT NULL DEFAULT '',
 created_at TEXT NOT NULL, UNIQUE(task_id,round_number)
);
CREATE TABLE review_comments(
 id TEXT PRIMARY KEY, round_id TEXT NOT NULL REFERENCES review_rounds(id) ON DELETE CASCADE,
 task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
 file_path TEXT NOT NULL DEFAULT '',file_name TEXT NOT NULL DEFAULT '',line_start INTEGER,line_end INTEGER,
 reviewer TEXT,title TEXT NOT NULL,body TEXT NOT NULL DEFAULT '',suggestion_arrow TEXT,
 diff_context TEXT NOT NULL DEFAULT '',suggested_changes_json TEXT NOT NULL DEFAULT '[]',
 is_outdated INTEGER NOT NULL DEFAULT 0,github_status_hint TEXT,
 status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','in_progress','resolved','wont_fix')),
 wont_fix_reason TEXT,dedupe_hash TEXT NOT NULL,created_at TEXT NOT NULL,resolved_at TEXT,updated_at TEXT NOT NULL
);
CREATE VIRTUAL TABLE search_index USING fts5(
 task_id UNINDEXED, entity_type UNINDEXED, entity_id UNINDEXED, section UNINDEXED, scope UNINDEXED,
 priority UNINDEXED, repo UNINDEXED, reviewer UNINDEXED, date_ymd UNINDEXED, label UNINDEXED,
 content, tokenize='unicode61 remove_diacritics 2'
);
PRAGMA user_version=1;
