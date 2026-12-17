ALTER TABLE tasks ADD COLUMN jira_json TEXT CHECK(jira_json IS NULL OR json_valid(jira_json));
ALTER TABLE subtasks ADD COLUMN parent_id TEXT REFERENCES subtasks(id) ON DELETE SET NULL;
ALTER TABLE subtasks ADD COLUMN origin TEXT;
PRAGMA user_version=4;
