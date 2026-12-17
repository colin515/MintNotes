use crate::Store;
use anyhow::{ensure, Result};
use chrono::{Duration, Local, NaiveDateTime, NaiveTime};
use rusqlite::{params, Connection, TransactionBehavior};
use serde_json::Value;
use std::{
    collections::BTreeMap,
    sync::{Mutex, Once},
};
use tauri::{Emitter, Manager};
use tauri_plugin_notification::NotificationExt;

pub fn parse_time(v: &str) -> Result<NaiveTime> {
    ensure!(v.len() == 5, "Use HH:MM for reminder times");
    Ok(NaiveTime::parse_from_str(v, "%H:%M")?)
}

#[derive(serde::Deserialize)]
#[serde(default)]
pub struct Preferences {
    notifications: bool,
    lead: i64,
    digest: String,
    toasts: bool,
}
impl Default for Preferences {
    fn default() -> Self {
        Self {
            notifications: true,
            lead: 15,
            digest: "09:00".into(),
            toasts: true,
        }
    }
}
pub fn preferences(settings: &BTreeMap<String, Value>) -> Result<Preferences> {
    let prefs: Preferences = serde_json::from_value(serde_json::to_value(settings)?)?;
    ensure!(
        matches!(prefs.lead, 0 | 15 | 60 | 1440),
        "Invalid lead time"
    );
    parse_time(&prefs.digest)?;
    Ok(prefs)
}

#[derive(Clone, Debug, serde::Serialize)]
pub struct Reminder {
    pub id: String,
    pub title: String,
    pub ticket: Option<String>,
    pub when: String,
    pub note: String,
}

#[cfg(test)]
pub fn check(
    db: &mut Connection,
    now: NaiveDateTime,
    dispatch: impl FnOnce(&str, bool) -> Result<()>,
) -> Result<()> {
    collect(db, now, |body, toast, _| dispatch(body, toast))
}

// Check local wall-clock deadlines even while WebKit timers are suspended.
// Serialize dispatch with other windows. A failed submission rolls back the claims.
pub fn collect(
    db: &mut Connection,
    now: NaiveDateTime,
    dispatch: impl FnOnce(&str, bool, Vec<Reminder>) -> Result<()>,
) -> Result<()> {
    let tx = db.transaction_with_behavior(TransactionBehavior::Immediate)?;
    let settings = tx
        .prepare("SELECT key,value FROM app_settings")?
        .query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))?
        .map(|r| {
            let (k, v) = r?;
            Ok((k, serde_json::from_str(&v)?))
        })
        .collect::<Result<_>>()?;
    let prefs = preferences(&settings)?;
    if !prefs.notifications
        || settings.get("reminders_muted").and_then(Value::as_bool) == Some(true)
    {
        return Ok(());
    }
    let digest = parse_time(&prefs.digest)?;
    let mut items = vec![];
    let migrated: i32 = tx.query_row("PRAGMA user_version", [], |r| r.get(0))?;
    {
        let mut q = tx.prepare(
            "SELECT id,title,coalesce(next_due,due_date),due_time,ticket_key,description_md FROM tasks
             WHERE completed_at IS NULL AND deleted_at IS NULL
               AND coalesce(next_due,due_date) IS NOT NULL
               AND NOT EXISTS (
                 SELECT 1 FROM reminder_log WHERE task_id=tasks.id
                 AND occurrence=coalesce(next_due,due_date)||'T'||coalesce(due_time,'')
               )
             ORDER BY coalesce(next_due,due_date),due_time",
        )?;
        let mut rows = q.query([])?;
        while let Some(row) = rows.next()? {
            let id: String = row.get(0)?;
            let date: String = row.get(2)?;
            let time: Option<String> = row.get(3)?;
            let occurrence = format!("{}T{}", date, time.as_deref().unwrap_or(""));
            let due = date.parse::<chrono::NaiveDate>()?.and_time(match &time {
                Some(t) => parse_time(t)?,
                None => digest,
            });
            let lead = if time.is_some() { prefs.lead } else { 0 };
            if now < due - Duration::minutes(lead) {
                continue;
            }
            if tx.execute(
                "INSERT OR IGNORE INTO reminder_log VALUES(?,?,?)",
                params![id, occurrence, now.to_string()],
            )? == 1
            {
                let title: String = row.get(1)?;
                let when = if date < now.date().to_string()
                    || (time.is_some() && now > due + Duration::minutes(1))
                {
                    "Overdue"
                } else {
                    "Due"
                };
                items.push(Reminder {
                    id,
                    title,
                    ticket: row.get(4)?,
                    when: format!("{when} {date} {}", time.unwrap_or_default())
                        .trim()
                        .into(),
                    note: row.get::<_, String>(5)?.chars().take(180).collect(),
                });
            }
        }
    }
    if migrated >= 5 {
        let mut q = tx.prepare("SELECT t.id,t.title,t.ticket_key,t.description_md FROM reminder_snoozes s JOIN tasks t ON t.id=s.task_id WHERE s.until_local<=?1 AND t.deleted_at IS NULL AND t.completed_at IS NULL")?;
        let due = q
            .query_map([now.to_string()], |row| {
                Ok(Reminder {
                    id: row.get(0)?,
                    title: row.get(1)?,
                    ticket: row.get(2)?,
                    when: "Snoozed reminder".into(),
                    note: row.get::<_, String>(3)?.chars().take(180).collect(),
                })
            })?
            .collect::<rusqlite::Result<Vec<_>>>()?;
        for item in due {
            tx.execute("DELETE FROM reminder_snoozes WHERE task_id=?1", [&item.id])?;
            items.push(item);
        }
    }
    if !items.is_empty() {
        let mut body = items
            .iter()
            .take(3)
            .map(|i| format!("{} · {}", i.when, i.title))
            .collect::<Vec<_>>()
            .join("\n");
        if items.len() > 3 {
            body.push_str(&format!("\n+ {} more", items.len() - 3));
        }
        dispatch(&body, prefs.toasts, items)?;
    }
    tx.commit()?;
    Ok(())
}

pub fn start(app: tauri::AppHandle) {
    static START: Once = Once::new();
    START.call_once(move || {
        std::thread::spawn(move || loop {
            let store = app.state::<Mutex<Store>>();
            if let Ok(mut s) = store.lock() {
                let duration =
                    s.db.query_row(
                        "SELECT value FROM app_settings WHERE key='popup_seconds'",
                        [],
                        |r| r.get::<_, String>(0),
                    )
                    .ok()
                    .and_then(|v| v.parse().ok())
                    .unwrap_or(60);
                if let Err(err) = collect(
                    &mut s.db,
                    Local::now().naive_local(),
                    |body, toast, items| {
                        if let Err(error) = app
                            .notification()
                            .builder()
                            .title("MintNotes · Reminders")
                            .body(body)
                            .show()
                        {
                            eprintln!("Native notification unavailable: {error}");
                        }
                        if toast {
                            let _ = app.emit("reminder", body);
                        }
                        crate::desktop::queue_popup(&app, items, duration)?;
                        Ok(())
                    },
                ) {
                    eprintln!("Reminder error: {err}");
                }
            }
            std::thread::sleep(std::time::Duration::from_secs(30));
        });
    });
}
