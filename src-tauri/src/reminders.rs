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

// Check local wall-clock deadlines even while WebKit timers are suspended.
// Serialize dispatch with other windows. A failed submission rolls back the claims.
pub fn check(
    db: &mut Connection,
    now: NaiveDateTime,
    dispatch: impl FnOnce(&str, bool) -> Result<()>,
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
    if !prefs.notifications {
        return Ok(());
    }
    let digest = parse_time(&prefs.digest)?;
    let mut items = vec![];
    {
        let mut q = tx.prepare(
            "SELECT id,title,coalesce(next_due,due_date),due_time FROM tasks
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
                items.push(format!(
                    "{when} {date} {} · {title}",
                    time.unwrap_or_default()
                ));
            }
        }
    }
    if !items.is_empty() {
        let mut body = items[..items.len().min(3)].join("\n");
        if items.len() > 3 {
            body.push_str(&format!("\n+ {} more", items.len() - 3));
        }
        dispatch(&body, prefs.toasts)?;
    }
    tx.commit()?;
    Ok(())
}

#[tauri::command]
pub fn start_reminders(app: tauri::AppHandle) {
    static START: Once = Once::new();
    START.call_once(move || {
        std::thread::spawn(move || loop {
            let store = app.state::<Mutex<Store>>();
            if let Ok(mut s) = store.lock() {
                if let Err(err) = check(&mut s.db, Local::now().naive_local(), |body, toast| {
                    app.notification()
                        .builder()
                        .title("MintNotes · Reminders")
                        .body(body)
                        .show()?;
                    if toast {
                        let _ = app.emit("reminder", body);
                    }
                    Ok(())
                }) {
                    eprintln!("Reminder error: {err}");
                }
            }
            std::thread::sleep(std::time::Duration::from_secs(30));
        });
    });
}
