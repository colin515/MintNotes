use crate::{call, commands::Action, db, models::Opt, reminders::Reminder, Shared};
use anyhow::Result;
use chrono::{Duration, Local};
use serde_json::{json, Value};
use std::{collections::VecDeque, sync::Mutex};
use tauri::{
    menu::{CheckMenuItem, MenuBuilder},
    tray::TrayIconBuilder,
    Emitter, Manager, PhysicalPosition, WebviewUrl, WebviewWindowBuilder,
};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};
use tauri_plugin_notification::NotificationExt;

const DEFAULT_CAPTURE: &str = "Ctrl+Alt+Space";

#[derive(Default)]
struct Desktop {
    shortcut: Mutex<(String, Opt)>,
    queue: Mutex<VecDeque<(Reminder, u64)>>,
}

pub fn shortcut_plugin() -> tauri::plugin::TauriPlugin<tauri::Wry> {
    tauri_plugin_global_shortcut::Builder::new()
        .with_handler(|app, _, event| {
            if event.state() == ShortcutState::Pressed {
                if let Err(error) = show_capture(app) {
                    eprintln!("Quick Capture: {error}");
                }
            }
        })
        .build()
}

fn show_main(app: &tauri::AppHandle) {
    if let Some(main) = app.get_webview_window("main") {
        let _ = main.show();
        let _ = main.unminimize();
        let _ = main.set_focus();
    }
}

fn show_capture(app: &tauri::AppHandle) -> Result<()> {
    if let Some(window) = app.get_webview_window("capture") {
        window.show()?;
        window.set_focus()?;
    } else {
        WebviewWindowBuilder::new(
            app,
            "capture",
            WebviewUrl::App("index.html?window=capture".into()),
        )
        .title("MintNotes · Quick Capture")
        .inner_size(440., 305.)
        .resizable(false)
        .always_on_top(true)
        .center()
        .build()?;
    }
    Ok(())
}

fn configure_shortcut(app: &tauri::AppHandle, shortcut: &str) -> Result<()> {
    if app
        .try_state::<tauri_plugin_global_shortcut::GlobalShortcut<tauri::Wry>>()
        .is_none()
    {
        anyhow::bail!("Global Quick Capture is unavailable on this session");
    }
    let state = app.state::<Desktop>();
    let mut current = state
        .shortcut
        .lock()
        .map_err(|_| anyhow::anyhow!("Shortcut is busy"))?;
    if current.1.is_none() && current.0 == shortcut {
        return Ok(());
    }
    let old = current.clone();
    let result = if shortcut.trim().is_empty() {
        Ok(())
    } else if std::env::var("XDG_SESSION_TYPE").as_deref() == Ok("wayland")
        && std::env::var_os("DISPLAY").is_none()
    {
        Err(anyhow::anyhow!(
            "Global shortcuts need X11 or XWayland on this desktop"
        ))
    } else {
        app.global_shortcut()
            .register(shortcut)
            .map_err(anyhow::Error::from)
    };
    match result {
        Ok(()) => {
            if old.1.is_none() && !old.0.is_empty() {
                let _ = app.global_shortcut().unregister(old.0.as_str());
            }
            *current = (shortcut.to_owned(), None);
            Ok(())
        }
        Err(error) => {
            if old.0.is_empty() || old.1.is_some() {
                *current = (shortcut.into(), Some(error.to_string()));
            }
            Err(error)
        }
    }
}

pub fn setup(app: &mut tauri::App) -> std::result::Result<(), Box<dyn std::error::Error>> {
    app.manage(Desktop::default());
    let handle = app.handle();
    let settings = crate::call(app.state(), |s| Ok(db::load(&s.db)?.settings))?;
    let muted = CheckMenuItem::with_id(
        app,
        "mute",
        "Mute Reminders",
        true,
        settings
            .get("reminders_muted")
            .and_then(Value::as_bool)
            .unwrap_or(false),
        None::<&str>,
    )?;
    let menu = MenuBuilder::new(app)
        .text("show", "Show MintNotes")
        .text("capture", "Quick Capture")
        .text("paste", "Smart Paste")
        .item(&muted)
        .separator()
        .text("quit", "Quit")
        .build()?;
    let mut tray = TrayIconBuilder::with_id("mintnotes")
        .menu(&menu)
        .tooltip("MintNotes")
        .on_menu_event(|app, event| match event.id().as_ref() {
            "show" => show_main(app),
            "capture" => {
                let _ = show_capture(app);
            }
            "paste" => {
                show_main(app);
                let _ = app.emit_to("main", "smart-paste", ());
            }
            "mute" => {
                let _ = crate::call(app.state(), |s| {
                    let muted = db::load(&s.db)?
                        .settings
                        .get("reminders_muted")
                        .and_then(Value::as_bool)
                        .unwrap_or(false);
                    s.change(Action::Setting {
                        key: "reminders_muted".into(),
                        value: json!(!muted),
                    })?;
                    Ok(())
                });
                let _ = app.emit_to("main", "workspace-refresh", ());
            }
            "quit" => app.exit(0),
            _ => {}
        });
    if let Some(icon) = app.default_window_icon() {
        tray = tray.icon(icon.clone());
    }
    if let Err(error) = tray.build(app) {
        eprintln!("System tray unavailable: {error}");
    }
    let shortcut = settings
        .get("capture_shortcut")
        .and_then(Value::as_str)
        .unwrap_or(DEFAULT_CAPTURE);
    if let Err(error) = handle.plugin(shortcut_plugin()) {
        *handle.state::<Desktop>().shortcut.lock().unwrap() =
            (shortcut.into(), Some(error.to_string()));
    } else if let Err(error) = configure_shortcut(handle, shortcut) {
        eprintln!("Global Quick Capture unavailable: {error}");
    }
    crate::reminders::start(handle.clone());
    Ok(())
}

pub fn window_event(window: &tauri::Window, event: &tauri::WindowEvent) {
    if let tauri::WindowEvent::CloseRequested { api, .. } = event {
        if window.label() == "main" {
            let tray = call(window.state(), |s| {
                Ok(db::load(&s.db)?
                    .settings
                    .get("tray_on_close")
                    .and_then(Value::as_bool)
                    .unwrap_or(true))
            })
            .unwrap_or(false);
            if tray && window.app_handle().tray_by_id("mintnotes").is_some() {
                api.prevent_close();
                let _ = window.hide();
            } else {
                window.app_handle().exit(0);
            }
        }
    }
}

#[tauri::command]
pub fn open_capture(app: tauri::AppHandle) -> std::result::Result<(), String> {
    show_capture(&app).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn shortcut_status(app: tauri::AppHandle) -> std::result::Result<Value, String> {
    let state = app.state::<Desktop>();
    let current = state
        .shortcut
        .lock()
        .map_err(|_| "Shortcut status unavailable")?;
    Ok(json!({"binding": current.0, "error": current.1}))
}

#[tauri::command]
pub fn set_shortcut(
    app: tauri::AppHandle,
    s: Shared<'_>,
    binding: String,
) -> std::result::Result<Value, String> {
    if binding.trim().len() > 64 {
        return Err("Shortcut is too long".into());
    }
    configure_shortcut(&app, binding.trim()).map_err(|e| e.to_string())?;
    call(s, |s| {
        crate::client_data(s.change(Action::Setting {
            key: "capture_shortcut".into(),
            value: json!(binding.trim()),
        })?)
    })
}

pub fn queue_popup(app: &tauri::AppHandle, reminders: Vec<Reminder>, duration: u64) -> Result<()> {
    let state = app.state::<Desktop>();
    state
        .queue
        .lock()
        .map_err(|_| anyhow::anyhow!("Reminder queue is busy"))?
        .extend(reminders.into_iter().map(|item| (item, duration)));
    let handle = app.clone();
    app.run_on_main_thread(move || {
        if let Err(error) = show_popup(&handle) {
            eprintln!("Floating reminder: {error}");
        }
    })?;
    Ok(())
}

fn show_popup(app: &tauri::AppHandle) -> Result<()> {
    const WIDTH: f64 = 422.;
    const HEIGHT: f64 = 218.;
    if app.get_webview_window("reminder-popup").is_some() {
        return Ok(());
    }
    let popup = WebviewWindowBuilder::new(
        app,
        "reminder-popup",
        WebviewUrl::App("index.html?window=reminder".into()),
    )
    .title("MintNotes · Reminder")
    .inner_size(WIDTH, HEIGHT)
    .decorations(false)
    .resizable(false)
    .always_on_top(true)
    .focused(false)
    .focusable(false)
    .visible(false)
    .build()?;
    if let Some(monitor) = popup.primary_monitor()? {
        let area = monitor.work_area();
        // Until GTK maps the window, its reported size can still be 1×1.
        let inset = (20. * monitor.scale_factor()).round() as u32;
        let width = (WIDTH * monitor.scale_factor()).ceil() as u32;
        let height = (HEIGHT * monitor.scale_factor()).ceil() as u32;
        popup.set_position(PhysicalPosition::new(
            area.position.x + area.size.width.saturating_sub(width + inset) as i32,
            area.position.y + area.size.height.saturating_sub(height + inset) as i32,
        ))?;
    }
    popup.show()?;
    let _ = popup.request_user_attention(Some(tauri::UserAttentionType::Informational));
    Ok(())
}

#[tauri::command]
pub fn test_notification(app: tauri::AppHandle, s: Shared<'_>) -> std::result::Result<(), String> {
    call(s, |s| {
        let duration = db::load(&s.db)?
            .settings
            .get("popup_seconds")
            .and_then(Value::as_u64)
            .unwrap_or(60);
        let item = Reminder {
            id: String::new(),
            title: "Test reminder".into(),
            ticket: None,
            when: "Due now".into(),
            note: "MintNotes can keep reminders visible while you work.".into(),
        };
        let notification = app
            .notification()
            .builder()
            .title("MintNotes")
            .body(&item.note)
            .show();
        queue_popup(&app, vec![item], duration)?;
        notification?;
        Ok(())
    })
}

#[tauri::command]
pub fn popup_read(app: tauri::AppHandle) -> std::result::Result<Value, String> {
    let state = app.state::<Desktop>();
    let queue = state.queue.lock().map_err(|_| "Reminder queue is busy")?;
    Ok(queue
        .front()
        .map(|(item, seconds)| json!({"item": item, "seconds": seconds}))
        .unwrap_or(Value::Null))
}

#[tauri::command]
pub fn popup_action(
    app: tauri::AppHandle,
    s: Shared<'_>,
    id: String,
    action: String,
    next_due: Opt,
) -> std::result::Result<Value, String> {
    let state = app.state::<Desktop>();
    let mut queue = state.queue.lock().map_err(|_| "Reminder queue is busy")?;
    if queue.front().is_none_or(|(item, _)| item.id != id) {
        return Err("Reminder changed".into());
    }
    if !id.is_empty() {
        match action.as_str() {
            "done" => {
                call(s, |s| {
                    let data = db::load(&s.db)?;
                    let task = data.task(&id)?;
                    let status = if task.section == "coding" {
                        "merged"
                    } else {
                        "done"
                    };
                    s.change(Action::Status {
                        id: id.clone(),
                        status: status.into(),
                        note: None,
                        next_due,
                    })?;
                    Ok(())
                })?;
                let _ = app.emit_to("main", "workspace-refresh", ());
            }
            "snooze" => {
                call(s, |s| {
                    let until = Local::now().naive_local() + Duration::minutes(10);
                    s.db.execute("INSERT INTO reminder_snoozes VALUES(?1,?2) ON CONFLICT(task_id) DO UPDATE SET until_local=excluded.until_local", rusqlite::params![id,until.to_string()])?;
                    Ok(())
                })?;
            }
            "open" => {
                show_main(&app);
                let _ = app.emit_to("main", "open-task", &id);
            }
            "dismiss" => {}
            _ => return Err("Unknown reminder action".into()),
        }
    }
    queue.pop_front();
    let next = queue
        .front()
        .map(|(item, seconds)| json!({"item": item, "seconds": seconds}))
        .unwrap_or(Value::Null);
    if next.is_null() {
        if let Some(popup) = app.get_webview_window("reminder-popup") {
            let _ = popup.destroy();
        }
    }
    Ok(next)
}
