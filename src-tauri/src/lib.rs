mod backup;
mod commands;
mod db;
mod jira;
mod models;
mod reminders;
mod search;
use anyhow::{ensure, Context, Result};
use commands::Action;
use models::*;
use rusqlite::Connection;
use serde_json::{json, Value};
use std::{path::PathBuf, sync::Mutex};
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
        let purge = matches!(action, Action::Purge { .. });
        let pref = matches!(action, Action::Setting { .. });
        next.apply(action)?;
        db::save(&tx, &old, &next, false)?;
        tx.commit()?;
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
        db::save(&tx, &old, &next, false)?;
        tx.commit()?;
        self.history.pop();
        Ok(next)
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
        db::save(&tx, &old, &incoming, true)?;
        tx.commit()?;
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
fn read(s: Shared) -> Result<Data, String> {
    call(s, |s| db::load(&s.db))
}
#[tauri::command]
fn change(s: Shared, action: Action) -> Result<Data, String> {
    call(s, |s| s.change(action))
}
#[tauri::command]
fn undo(s: Shared) -> Result<Data, String> {
    call(s, Store::undo)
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
fn import_backup(s: Shared, merge: bool) -> Result<Data, String> {
    call(s, |s| s.import(merge))
}
#[tauri::command]
fn copy_code(text: String) {
    let clipboard = gtk::Clipboard::get(&gtk::gdk::SELECTION_CLIPBOARD);
    clipboard.set_text(&text);
    clipboard.store();
}

pub fn run() {
    let base = dirs::data_dir()
        .expect("A local data directory is required")
        .join("mintnotes");
    let dir = base.join("backups");
    std::fs::create_dir_all(&dir).expect("Cannot create data directory");
    let mut db = db::open(&base.join("mintnotes.db")).expect("Cannot open MintNotes database");
    backup::daily(&mut db, &dir, &today()).expect("Daily backup failed");
    tauri::Builder::default()
        .plugin(tauri_plugin_notification::init())
        .manage(Mutex::new(Store {
            db,
            dir,
            history: vec![],
            preview: None,
        }))
        .invoke_handler(tauri::generate_handler![
            read,
            reminders::start_reminders,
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
