mod backup;
mod commands;
mod db;
mod desktop;
mod jira;
mod models;
mod reminders;
mod search;
mod workspace;
use anyhow::{ensure, Context, Result};
use commands::Action;
use models::*;
use rusqlite::Connection;
use serde_json::{json, Value};
use std::{path::PathBuf, sync::Mutex, time::Duration};
use tauri::State;

struct Store {
    db: Connection,
    dir: PathBuf,
    history: Vec<(i64, Data)>,
    preview: Option<Data>,
}
impl Store {
    fn change(&mut self, action: Action) -> Result<Data> {
        let tx = self
            .db
            .transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
        let old = db::load(&tx)?;
        let revision: i64 = tx.query_row("PRAGMA data_version", [], |row| row.get(0))?;
        let mut next = old.clone();
        let purge = matches!(
            &action,
            Action::Purge { .. }
                | Action::EmptyTrash
                | Action::PageDelete { .. }
                | Action::ImageRemove { .. }
                | Action::NotePurge { .. }
        ) || matches!(&action, Action::TipState { operation, .. } if operation == "purge");
        let pref = matches!(action, Action::Setting { .. });
        next.apply(action)?;
        if old.local_images != next.local_images {
            workspace::check_images(&next.local_images)?;
        }
        db::save(&tx, &old, &next, false)?;
        tx.commit()?;
        self.sync_images(&old, &next);
        if purge {
            self.history.clear()
        } else if !pref && old != next {
            if self.history.len() == 30 {
                self.history.remove(0);
            }
            self.history.push((revision, old));
        }
        Ok(next)
    }
    fn undo(&mut self) -> Result<Data> {
        let (revision, mut next) = self.history.last().context("Nothing to undo")?.clone();
        let tx = self
            .db
            .transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
        // Never undo another process's changes with a local session snapshot.
        let current: i64 = tx.query_row("PRAGMA data_version", [], |row| row.get(0))?;
        ensure!(
            current == revision,
            "The database changed in another window. Reopen MintNotes before undoing."
        );
        let old = db::load(&tx)?;
        next.settings = old.settings.clone();
        next.custom_page_storage = old
            .custom_page_storage
            .iter()
            .filter(|row| next.custom_pages.iter().any(|p| p.id == row.page_id))
            .cloned()
            .collect();
        db::save(&tx, &old, &next, false)?;
        tx.commit()?;
        self.sync_images(&old, &next);
        self.history.pop();
        Ok(next)
    }
    fn sync_images(&self, old: &Data, new: &Data) {
        if old.local_images != new.local_images {
            if let Some(base) = self.dir.parent() {
                if let Err(error) = workspace::sync_images(
                    &base.join("attachments"),
                    &old.local_images,
                    &new.local_images,
                ) {
                    eprintln!("Could not synchronize local image files: {error}");
                }
            }
        }
    }
    fn import(&mut self, merge: bool) -> Result<Data> {
        let mut incoming = self.preview.clone().context("Select a backup first")?;
        let tx = self
            .db
            .transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
        let old = db::load(&tx)?;
        backup::write(
            &self.dir.join(format!(
                "mintnotes-pre-import-{}.json",
                chrono::Utc::now().format("%Y%m%d-%H%M%S-%f")
            )),
            &old,
        )?;
        if merge {
            incoming = backup::merge(old.clone(), incoming);
        }
        incoming
            .settings
            .insert("last_auto_backup_date".into(), json!(today()));
        workspace::check_images(&incoming.local_images)?;
        db::save(&tx, &old, &incoming, true)?;
        tx.commit()?;
        self.sync_images(&old, &incoming);
        self.preview = None;
        self.history.clear();
        Ok(incoming)
    }
}
type Shared<'a> = State<'a, Mutex<Store>>;
fn call<T>(s: Shared<'_>, f: impl FnOnce(&mut Store) -> Result<T>) -> Result<T, String> {
    let mut store = s.lock().map_err(|_| "Database is busy")?;
    f(&mut store).map_err(|e| e.to_string())
}
#[tauri::command]
fn read(s: Shared) -> Result<Value, String> {
    call(s, |s| client_data(db::load(&s.db)?))
}
#[tauri::command]
fn change(s: Shared, action: Action) -> Result<Value, String> {
    call(s, |s| client_data(s.change(action)?))
}
fn client_data(mut data: Data) -> Result<Value> {
    for image in &mut data.local_images {
        image.data_base64.clear();
    }
    data.custom_page_storage.clear();
    data.tip_sources.clear();
    Ok(serde_json::to_value(data)?)
}
#[tauri::command]
fn undo(s: Shared) -> Result<Value, String> {
    call(s, |s| client_data(s.undo()?))
}
#[tauri::command]
async fn search(s: Shared<'_>, query: String) -> Result<Vec<Value>, String> {
    call(s, |s| db::search(&s.db, &query))
}
#[tauri::command]
fn backups(s: Shared) -> Result<Vec<Value>, String> {
    call(s, |s| backup::list(&s.dir))
}
#[tauri::command]
fn open_folder(s: Shared) -> Result<(), String> {
    call(s, |s| {
        std::process::Command::new("xdg-open").arg(&s.dir).spawn()?;
        Ok(())
    })
}
#[tauri::command]
async fn export(s: Shared<'_>, markdown: bool) -> Result<bool, String> {
    let ext = if markdown { "md" } else { "json" };
    let file = rfd::AsyncFileDialog::new()
        .set_file_name(format!("mintnotes-{}.{ext}", today()))
        .add_filter("MintNotes", &[ext])
        .save_file()
        .await;
    let Some(file) = file else { return Ok(false) };
    call(s, |s| {
        let data = db::load(&s.db)?;
        if markdown {
            std::fs::write(file.path(), backup::markdown(&data))?;
        } else {
            backup::write(file.path(), &data)?;
        }
        Ok(true)
    })
}
#[tauri::command]
async fn preview(s: Shared<'_>, name: Opt) -> Result<Option<Value>, String> {
    let path = if let Some(name) = name {
        let locked = s.lock().map_err(|_| "Database is busy")?;
        if !backup::list(&locked.dir)
            .map_err(|e| e.to_string())?
            .iter()
            .any(|v| v["name"] == name)
        {
            return Err("Unknown backup".into());
        }
        locked.dir.join(name)
    } else if let Some(file) = rfd::AsyncFileDialog::new()
        .add_filter("JSON", &["json"])
        .pick_file()
        .await
    {
        file.path().to_owned()
    } else {
        return Ok(None);
    };
    call(s, |s| {
        let data: Data = serde_json::from_slice(&std::fs::read(path)?)?;
        data.validate()?;
        ensure!(data.version == 1, "Invalid version");
        let summary = json!({"tasks":data.tasks.len(),"subtasks":data.subtasks.len(),"rounds":data.review_rounds.len(),"comments":data.review_comments.len()});
        s.preview = Some(data);
        Ok(Some(summary))
    })
}
#[tauri::command]
fn import_backup(s: Shared, merge: bool) -> Result<Value, String> {
    call(s, |s| client_data(s.import(merge)?))
}
#[tauri::command]
fn copy_code(text: String) {
    let clipboard = gtk::Clipboard::get(&gtk::gdk::SELECTION_CLIPBOARD);
    clipboard.set_text(&text);
    clipboard.store();
}

#[tauri::command]
async fn read_clipboard(app: tauri::AppHandle) -> Result<Value, String> {
    let (send, mut receive) = tauri::async_runtime::channel(3);
    app.run_on_main_thread(move || {
        let clipboard = gtk::Clipboard::get(&gtk::gdk::SELECTION_CLIPBOARD);
        // The clipboard owner may offer just one format or stall on large transfers.
        let html = send.clone();
        clipboard.request_contents(&gtk::gdk::Atom::intern("text/html"), move |_, selection| {
            let value = if selection.length() > 0 {
                String::from_utf8_lossy(&selection.data())
                    .trim_end_matches('\0')
                    .to_owned()
            } else {
                String::new()
            };
            let _ = html.try_send(Some(("html", value)));
        });
        let text = send.clone();
        clipboard.request_text(move |_, value| {
            let _ = text.try_send(Some(("text", value.unwrap_or_default().to_owned())));
        });
        gtk::glib::timeout_add_local_once(Duration::from_secs(5), move || {
            let _ = send.try_send(None);
        });
    })
    .map_err(|error| error.to_string())?;
    let mut paste = json!({"html": "", "text": ""});
    for _ in 0..2 {
        let Some(Some((format, value))) = receive.recv().await else {
            break;
        };
        paste[format] = json!(value);
    }
    Ok(paste)
}
#[tauri::command]
fn open_link(url: String) -> Result<(), String> {
    if !workspace::web_url(&url) {
        return Err("Invalid web link".into());
    }
    std::process::Command::new("xdg-open")
        .arg(&url)
        .spawn()
        .map_err(|e| e.to_string())?;
    Ok(())
}
#[tauri::command]
fn image_data(s: Shared, id: String) -> Result<String, String> {
    call(s, |s| {
        let (mime, bytes): (String, String) = s.db.query_row(
            "SELECT mime,data_base64 FROM local_images WHERE id=?1",
            [&id],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )?;
        Ok(format!("data:{mime};base64,{bytes}"))
    })
}
#[tauri::command]
fn page_request(
    s: Shared,
    id: String,
    method: String,
    key: Opt,
    value: Option<Value>,
) -> Result<Value, String> {
    call(s, |s| {
        let tx =
            s.db.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
        let allowed: u8 = tx.query_row(
            "SELECT allow_read_tasks FROM custom_pages WHERE id=?1 AND enabled=1",
            [&id],
            |r| r.get(0),
        )?;
        let key = key.unwrap_or_default();
        ensure!(key.len() <= 128, "Storage key is too long");
        let result = match method.as_str() {
            "tasks.list" => {
                ensure!(
                    allowed == 1,
                    "Enable read-only access in Custom Pages settings"
                );
                let data = db::load(&tx)?;
                let filter = value.unwrap_or(Value::Null);
                let tasks: Vec<_> = data
                    .tasks
                    .into_iter()
                    .filter(|t| {
                        t.active()
                            && filter["section"].as_str().is_none_or(|v| v == t.section)
                            && filter["status"].as_str().is_none_or(|v| v == t.status)
                    })
                    .collect();
                let tips: Vec<_> = data
                    .tips
                    .into_iter()
                    .filter(|t| t.deleted_at.is_none())
                    .collect();
                json!({"tasks": tasks, "tips": tips})
            }
            "storage.listKeys" => {
                let mut q = tx
                    .prepare("SELECT key FROM custom_page_storage WHERE page_id=?1 ORDER BY key")?;
                let keys = q
                    .query_map([&id], |r| r.get::<_, String>(0))?
                    .collect::<rusqlite::Result<Vec<_>>>()?;
                json!(keys)
            }
            "storage.get" => {
                use rusqlite::OptionalExtension;
                let raw: Option<String> = tx
                    .query_row(
                        "SELECT value_json FROM custom_page_storage WHERE page_id=?1 AND key=?2",
                        rusqlite::params![id, key],
                        |r| r.get(0),
                    )
                    .optional()?;
                serde_json::from_str(raw.as_deref().unwrap_or("null"))?
            }
            "storage.set" => {
                let raw = serde_json::to_string(&value)?;
                ensure!(
                    !key.is_empty() && raw.len() <= 262_144,
                    "Invalid storage key or value"
                );
                let existing: i64 = tx.query_row("SELECT coalesce(sum(length(value_json)),0) FROM custom_page_storage WHERE page_id=?1 AND key!=?2", rusqlite::params![id,key], |r| r.get(0))?;
                ensure!(
                    existing + raw.len() as i64 <= 2_097_152,
                    "Page storage is full"
                );
                tx.execute("INSERT INTO custom_page_storage VALUES(?1,?2,?3,?4,?5) ON CONFLICT(page_id,key) DO UPDATE SET value_json=excluded.value_json,updated_at=excluded.updated_at", rusqlite::params![uuid(),id,key,raw,now()])?;
                Value::Null
            }
            "storage.remove" => {
                tx.execute(
                    "DELETE FROM custom_page_storage WHERE page_id=?1 AND key=?2",
                    rusqlite::params![id, key],
                )?;
                Value::Null
            }
            _ => anyhow::bail!("Unsupported Custom Page request"),
        };
        tx.commit()?;
        Ok(result)
    })
}
pub fn run() {
    let base = dirs::data_dir()
        .expect("A local data directory is required")
        .join("mintnotes");
    let dir = base.join("backups");
    std::fs::create_dir_all(&dir).expect("Cannot create data directory");
    let mut db = db::open(&base.join("mintnotes.db")).expect("Cannot open MintNotes database");
    backup::daily(&mut db, &dir, &today()).expect("Daily backup failed");
    {
        let tx = db
            .transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)
            .expect("Cannot start trash cleanup");
        let old = db::load(&tx).expect("Cannot read workspace");
        let mut data = old.clone();
        workspace::purge(&mut data, false).expect("Cannot expire trash");
        db::save(&tx, &old, &data, false).expect("Cannot save trash cleanup");
        tx.commit().expect("Cannot finish trash cleanup");
        if let Err(error) =
            workspace::sync_images(&base.join("attachments"), &[], &data.local_images)
        {
            eprintln!("Could not synchronize local image files: {error}");
        }
    }
    tauri::Builder::default()
        .plugin(tauri_plugin_notification::init())
        .setup(desktop::setup)
        .on_window_event(desktop::window_event)
        .manage(Mutex::new(Store {
            db,
            dir,
            history: vec![],
            preview: None,
        }))
        .invoke_handler(tauri::generate_handler![
            read,
            read_clipboard,
            open_link,
            image_data,
            page_request,
            desktop::test_notification,
            desktop::open_capture,
            desktop::shortcut_status,
            desktop::set_shortcut,
            desktop::popup_action,
            desktop::popup_read,
            copy_code,
            change,
            undo,
            search,
            backups,
            open_folder,
            export,
            preview,
            import_backup
        ])
        .run(tauri::generate_context!())
        .expect("MintNotes could not start");
}
#[cfg(test)]
mod tests;
