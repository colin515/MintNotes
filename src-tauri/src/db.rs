use crate::models::*;
use anyhow::Result;
use rusqlite::{params, Connection, Transaction};
use serde::{de::DeserializeOwned, Serialize};
use serde_json::{json, Value};
use std::{
    collections::{HashMap, HashSet},
    path::Path,
};

pub fn open(path: &Path) -> Result<Connection> {
    let mut db = Connection::open(path)?;
    db.execute_batch("PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;")?;
    let version: i32 = db.query_row("PRAGMA user_version", [], |r| r.get(0))?;
    anyhow::ensure!(
        version <= 2,
        "Database created by a newer MintNotes version"
    );
    let tx = db.transaction()?;
    if version == 0 {
        tx.execute_batch(include_str!("001.sql"))?;
    }
    if version < 2 {
        tx.execute_batch(include_str!("002.sql"))?;
    }
    let data = load(&tx)?;
    data.validate()?;
    rebuild_search_index(&tx, &data)?;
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
    let fields = columns(db, table)?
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
        tx.execute("DELETE FROM tasks", [])?;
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
    if full {
        rebuild_search_index(tx, new)?
    } else {
        for id in dirty {
            reindex_task(tx, new, &id)?;
        }
    }
    Ok(())
}
fn rebuild_search_index(tx: &Transaction, data: &Data) -> Result<()> {
    tx.execute("DELETE FROM search_index", [])?;
    for t in &data.tasks {
        reindex_task(tx, data, &t.id)?;
    }
    Ok(())
}
fn reindex_task(tx: &Transaction, data: &Data, id: &str) -> Result<()> {
    tx.execute("DELETE FROM search_index WHERE task_id=?1", [id])?;
    let Ok(t) = data.task(id) else { return Ok(()) };
    let date = t
        .deleted_at
        .as_ref()
        .map(|v| v.chars().take(10).collect::<String>())
        .or_else(|| t.done_date.clone())
        .unwrap_or_else(|| t.created_at.chars().take(10).collect());
    let add =
        |kind: &str, key: &str, reviewer: Option<&str>, label: &str, content: &str| -> Result<()> {
            if !content.trim().is_empty() {
                tx.execute(
                    "INSERT INTO search_index VALUES(?,?,?,?,?,?,?,?,?,?,?)",
                    params![
                        id,
                        kind,
                        key,
                        t.section,
                        t.scope(),
                        t.priority,
                        t.repo,
                        reviewer,
                        date,
                        label,
                        content
                    ],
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
        &format!("{} {}", t.title, t.repo.as_deref().unwrap_or_default()),
    )?;
    add("note", id, None, "Note", &t.description_md)?;
    for s in data.subtasks.iter().filter(|s| s.task_id == id) {
        add("subtask", &s.id, None, "Subtask", &s.title)?;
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
pub fn search(db: &Connection, query: &str) -> Result<Vec<Value>> {
    let expr = query
        .split(|c: char| !c.is_alphanumeric())
        .filter(|s| !s.is_empty())
        .take(32)
        .map(|s| format!("\"{s}\"*"))
        .collect::<Vec<_>>()
        .join(" AND ");
    if expr.is_empty() {
        return Ok(vec![]);
    }
    let mut q=db.prepare("SELECT task_id, entity_type, entity_id, label, reviewer,
        snippet(search_index,10,char(1),char(2),'…',24),
        CASE WHEN scope='upcoming' AND (SELECT next_due FROM tasks WHERE id=search_index.task_id)<=?2
        THEN 'active' ELSE scope END
        FROM search_index WHERE search_index MATCH ?1 ORDER BY rank")?;
    let matches=q.query_map([expr,today()],|r|Ok(json!({"task_id":r.get::<_,String>(0)?,"entity_type":r.get::<_,String>(1)?,"entity_id":r.get::<_,String>(2)?,"label":r.get::<_,String>(3)?,"reviewer":r.get::<_,Opt>(4)?,"snippet":r.get::<_,String>(5)?,"scope":r.get::<_,String>(6)?})))?;
    Ok(matches.collect::<rusqlite::Result<_>>()?)
}
