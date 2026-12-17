use crate::models::*;
pub use crate::search::search;
use anyhow::{Context, Result};
use rusqlite::{params, Connection, Transaction};
use serde::{de::DeserializeOwned, Serialize};
use std::{
    collections::{HashMap, HashSet},
    path::Path,
};

const SCHEMA_VERSION: i32 = 5;

pub fn open(path: &Path) -> Result<Connection> {
    let mut db = Connection::open(path)?;
    db.execute_batch("PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;")?;
    // Take the write lock before checking the version so concurrent launches
    // cannot both try to upgrade the same database.
    let tx = db.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
    let version: i32 = tx.query_row("PRAGMA user_version", [], |r| r.get(0))?;
    anyhow::ensure!(
        version <= SCHEMA_VERSION,
        "Database created by a newer MintNotes version"
    );
    if version > 0 && version < SCHEMA_VERSION {
        // Use the normal restore format, independent of daily backup rotation.
        let before = load(&tx)?;
        before.validate()?;
        let dir = path.with_file_name("backups");
        std::fs::create_dir_all(&dir)?;
        let name = format!(
            "mintnotes-pre-upgrade-v{version}-{}.json",
            chrono::Utc::now().format("%Y%m%d-%H%M%S-%f")
        );
        crate::backup::write(&dir.join(name), &before)
            .context("Cannot save pre-upgrade backup, database unchanged")?;
    }
    if version == 0 {
        tx.execute_batch(include_str!("001.sql"))?;
    }
    if version < 2 {
        tx.execute_batch(include_str!("002.sql"))?;
    }
    if version < 3 {
        tx.execute_batch(include_str!("003.sql"))?;
    }
    if version < 4 {
        tx.execute_batch(include_str!("004.sql"))?;
    }
    if version < 5 {
        tx.execute_batch(include_str!("005.sql"))?;
    }
    let data = load(&tx)?;
    data.validate()?;
    if version < SCHEMA_VERSION {
        rebuild_search_index(&tx, &data)?;
    }
    tx.commit()?;
    Ok(db)
}
// Table names come only from the fixed calls below. Bind record values as JSON.
fn columns(db: &Connection, table: &str) -> Result<Vec<String>> {
    let mut q = db.prepare(&format!("PRAGMA table_info({table})"))?;
    let rows = q.query_map([], |r| r.get(1))?;
    Ok(rows.collect::<rusqlite::Result<_>>()?)
}
fn rows<T: DeserializeOwned>(db: &Connection, table: &str) -> Result<Vec<T>> {
    let cols = columns(db, table)?;
    if cols.is_empty() {
        return Ok(Vec::new());
    }
    let fields = cols
        .iter()
        .map(|c| format!("'{c}',{c}"))
        .collect::<Vec<_>>()
        .join(",");
    let mut q = db.prepare(&format!(
        "SELECT json_object({fields}) FROM {table} ORDER BY rowid"
    ))?;
    let rows = q.query_map([], |r| r.get::<_, String>(0))?;
    rows.map(|r| Ok(serde_json::from_str(&r?)?)).collect()
}
pub fn load(db: &Connection) -> Result<Data> {
    let mut settings = std::collections::BTreeMap::new();
    let mut q = db.prepare("SELECT key,value FROM app_settings")?;
    for item in q.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))? {
        let (k, v) = item?;
        settings.insert(k, serde_json::from_str(&v)?);
    }
    Ok(Data {
        version: 1,
        settings,
        tasks: rows(db, "tasks")?,
        subtasks: rows(db, "subtasks")?,
        review_rounds: rows(db, "review_rounds")?,
        review_comments: rows(db, "review_comments")?,
        tips: rows(db, "tips")?,
        tip_sources: rows(db, "tip_sources")?,
        local_images: rows(db, "local_images")?,
        trashed_notes: rows(db, "trashed_notes")?,
        custom_pages: rows(db, "custom_pages")?,
        custom_page_storage: rows(db, "custom_page_storage")?,
    })
}
fn write_rows<T: Serialize + PartialEq>(
    tx: &Transaction,
    table: &str,
    old: &[T],
    new: &[T],
    id: fn(&T) -> &String,
    parent: fn(&T) -> &String,
    dirty: &mut HashSet<String>,
) -> Result<()> {
    let mut prev: HashMap<_, _> = old.iter().map(|v| (id(v), v)).collect();
    let cols = columns(tx, table)?;
    let values = cols
        .iter()
        .map(|c| format!("json_extract(?1,'$.{c}')"))
        .collect::<Vec<_>>()
        .join(",");
    let set = cols
        .iter()
        .map(|c| format!("{c}=excluded.{c}"))
        .collect::<Vec<_>>()
        .join(",");
    let mut q = tx.prepare(&format!(
        "INSERT INTO {table} ({}) VALUES ({values}) ON CONFLICT(id) DO UPDATE SET {set}",
        cols.join(",")
    ))?;
    for row in new {
        let prior = prev.remove(id(row));
        if prior == Some(row) {
            continue;
        }
        if let Some(p) = prior {
            dirty.insert(parent(p).clone());
        }
        q.execute([serde_json::to_string(row)?])?;
        dirty.insert(parent(row).clone());
    }
    for (key, row) in prev {
        tx.execute(&format!("DELETE FROM {table} WHERE id=?1"), [key])?;
        dirty.insert(parent(row).clone());
    }
    Ok(())
}
pub fn save(tx: &Transaction, old: &Data, new: &Data, full: bool) -> Result<()> {
    new.validate()?;
    tx.execute_batch("PRAGMA defer_foreign_keys=ON")?;
    if old.settings != new.settings {
        tx.execute("DELETE FROM app_settings", [])?;
        for (k, v) in &new.settings {
            tx.execute(
                "INSERT INTO app_settings VALUES(?1,?2)",
                params![k, v.to_string()],
            )?;
        }
    }
    let mut dirty = HashSet::new();
    if full {
        tx.execute_batch("DELETE FROM tasks; DELETE FROM tips; DELETE FROM custom_pages;")?;
    }
    macro_rules! sync {
        ($table:ident,$parent:ident) => {
            write_rows(
                tx,
                stringify!($table),
                if full { &[] } else { &old.$table },
                &new.$table,
                |r| &r.id,
                |r| &r.$parent,
                &mut dirty,
            )?;
        };
    }
    sync!(tasks, id);
    sync!(subtasks, task_id);
    sync!(review_rounds, task_id);
    sync!(review_comments, task_id);
    sync!(tips, id);
    sync!(tip_sources, id);
    sync!(local_images, task_id);
    sync!(trashed_notes, id);
    sync!(custom_pages, id);
    sync!(custom_page_storage, id);
    if full {
        rebuild_search_index(tx, new)?
    } else {
        for id in dirty {
            tx.execute("DELETE FROM search_index WHERE task_id=?1", [&id])?;
            if let Ok(task) = new.task(&id) {
                index_task(tx, new, task)?;
            }
            index_extra(tx, new, &id)?;
        }
    }
    Ok(())
}
fn rebuild_search_index(tx: &Transaction, data: &Data) -> Result<()> {
    tx.execute("DELETE FROM search_index", [])?;
    for t in &data.tasks {
        index_task(tx, data, t)?;
    }
    for id in data
        .tips
        .iter()
        .map(|t| &t.id)
        .chain(data.custom_pages.iter().map(|p| &p.id))
        .chain(data.trashed_notes.iter().map(|n| &n.id))
    {
        index_extra(tx, data, id)?;
    }
    Ok(())
}
fn index_extra(tx: &Transaction, data: &Data, id: &str) -> Result<()> {
    if let Some(note) = data.trashed_notes.iter().find(|n| n.id == id) {
        let task = data.task(&note.task_id)?;
        tx.execute(
            "INSERT INTO search_index VALUES(?,?,?,?,?,?,?)",
            params![
                id,
                "trashed_note",
                id,
                "trash",
                Option::<String>::None,
                "Note",
                format!("{} {}", task.title, note.body)
            ],
        )?;
    }
    if let Some(tip) = data.tips.iter().find(|t| t.id == id) {
        tx.execute(
            "INSERT INTO search_index VALUES(?,?,?,?,?,?,?)",
            params![
                id,
                "tip",
                id,
                if tip.deleted_at.is_some() {
                    "trash"
                } else {
                    "tips"
                },
                tip.author,
                "Tip",
                format!(
                    "{} {} {} {}",
                    tip.title,
                    tip.body,
                    tip.category,
                    tip.author.as_deref().unwrap_or("")
                )
            ],
        )?;
    }
    if let Some(page) = data
        .custom_pages
        .iter()
        .find(|p| p.id == id && p.enabled == 1)
    {
        tx.execute(
            "INSERT INTO search_index VALUES(?,?,?,?,?,?,?)",
            params![
                id,
                "page",
                id,
                "pages",
                Option::<String>::None,
                "Custom Page",
                format!("{} {}", page.name, page.description)
            ],
        )?;
    }
    Ok(())
}
fn index_task(tx: &Transaction, data: &Data, t: &Task) -> Result<()> {
    let id = t.id.as_str();
    let add =
        |kind: &str, key: &str, reviewer: Option<&str>, label: &str, content: &str| -> Result<()> {
            if !content.trim().is_empty() {
                tx.execute(
                    "INSERT INTO search_index VALUES(?,?,?,?,?,?,?)",
                    params![id, kind, key, t.scope(), reviewer, label, content],
                )?;
            }
            Ok(())
        };
    add(
        "task",
        id,
        None,
        if t.is_recurring_snapshot == 1 {
            "Recurring"
        } else {
            "Task"
        },
        &[
            &t.title,
            t.ticket_key.as_deref().unwrap_or_default(),
            t.pr_url.as_deref().unwrap_or_default(),
            t.jira_url.as_deref().unwrap_or_default(),
            t.repo.as_deref().unwrap_or_default(),
            t.tags.as_deref().unwrap_or_default(),
            &t.priority,
            &t.status,
            t.status_note.as_deref().unwrap_or_default(),
            t.next_due
                .as_deref()
                .or(t.due_date.as_deref())
                .unwrap_or_default(),
            t.due_time.as_deref().unwrap_or_default(),
        ]
        .join(" "),
    )?;
    add("note", id, None, "Note", &t.description_md)?;
    if let Some(raw) = &t.jira_json {
        let jira: crate::jira::Jira = serde_json::from_str(raw)?;
        add("jira", &format!("jira-{id}"), None, "Jira", &jira.details())?;
        for (i, a) in jira.attachments.iter().enumerate() {
            add(
                "attachment",
                &format!("attachment-{id}-{i}"),
                None,
                "Attachment",
                &format!("{} {} {}", a.name, a.date, a.author),
            )?;
        }
        for (i, c) in jira.comments.iter().enumerate() {
            add(
                "jira_comment",
                &format!("comment-{id}-{i}"),
                Some(&c.author),
                "Jira comment",
                &format!("{} {} {}", c.author, c.date, c.body),
            )?;
        }
    }
    for s in data.subtasks.iter().filter(|s| s.task_id == id) {
        add(
            "subtask",
            &s.id,
            None,
            "Subtask",
            &[
                s.title.as_str(),
                &s.status,
                s.priority.as_deref().unwrap_or_default(),
            ]
            .join(" "),
        )?;
    }
    for r in data.review_rounds.iter().filter(|r| r.task_id == id) {
        if !r.summary_body.is_empty() {
            add(
                "review_summary",
                &r.id,
                r.reviewer.as_deref(),
                "Reviewer Summary",
                &format!(
                    "{} {}",
                    r.reviewer.as_deref().unwrap_or_default(),
                    r.summary_body
                ),
            )?;
        }
    }
    for c in data.review_comments.iter().filter(|c| c.task_id == id) {
        let loc = format!(
            "{}{}",
            c.file_name,
            c.line_start.map(|x| format!(":{x}")).unwrap_or_default()
        );
        let body = [
            &c.title,
            &c.body,
            &c.status,
            &c.file_path,
            c.reviewer.as_deref().unwrap_or_default(),
            c.suggestion_arrow.as_deref().unwrap_or_default(),
            c.wont_fix_reason.as_deref().unwrap_or_default(),
        ]
        .join(" ");
        add(
            "review_comment",
            &c.id,
            c.reviewer.as_deref(),
            &format!("PR Comment • {loc}"),
            &body,
        )?;
        let mut code = c.diff_context.clone();
        for opt in serde_json::from_str::<Vec<Suggestion>>(&c.suggested_changes_json)? {
            code.push('\n');
            code.push_str(&opt.raw);
        }
        add(
            "review_code",
            &c.id,
            c.reviewer.as_deref(),
            &format!("Code • {loc}"),
            &code,
        )?;
    }
    Ok(())
}
