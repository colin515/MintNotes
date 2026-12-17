-- Keep next_due exclusively for the existing recurring General schedules.
ALTER TABLE tasks ADD COLUMN due_date TEXT;
ALTER TABLE tasks ADD COLUMN due_time TEXT;
ALTER TABLE tasks ADD COLUMN tags TEXT;
CREATE TABLE reminder_log (
  task_id TEXT NOT NULL,
  occurrence TEXT NOT NULL,
  notified_at TEXT NOT NULL,
  PRIMARY KEY(task_id, occurrence)
);
CREATE INDEX subtasks_task ON subtasks(task_id);
CREATE INDEX comments_task ON review_comments(task_id);
PRAGMA user_version=2;
