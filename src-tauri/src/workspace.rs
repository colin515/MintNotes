use crate::{commands::Action, models::*};
use anyhow::{ensure, Context, Result};
use base64::{engine::general_purpose::STANDARD, Engine};
use chrono::{DateTime, Duration, Utc};
use serde::Deserialize;
use serde_json::Value;
use std::{collections::HashSet, path::Path};
use uuid::Uuid;

pub fn web_url(value: &str) -> bool {
    url::Url::parse(value).is_ok_and(|url| {
        matches!(url.scheme(), "https" | "http")
            && url.host().is_some()
            && url.username().is_empty()
            && url.password().is_none()
    })
}

fn image_bytes(image: &LocalImage) -> Result<Vec<u8>> {
    ensure!(image.data_base64.len() <= 14_000_000, "Image exceeds 10 MB");
    let bytes = STANDARD.decode(&image.data_base64)?;
    ensure!(
        match image.mime.as_str() {
            "image/png" => bytes.starts_with(b"\x89PNG\r\n\x1a\n"),
            "image/jpeg" => bytes.starts_with(b"\xff\xd8\xff"),
            "image/webp" => bytes.starts_with(b"RIFF") && bytes.get(8..12) == Some(b"WEBP"),
            "image/gif" => bytes.starts_with(b"GIF87a") || bytes.starts_with(b"GIF89a"),
            _ => false,
        },
        "Unsupported clipboard image"
    );
    Ok(bytes)
}

pub fn validate(data: &Data) -> Result<()> {
    let mut ids = HashSet::new();
    for id in data
        .tips
        .iter()
        .map(|t| &t.id)
        .chain(data.tip_sources.iter().map(|s| &s.id))
        .chain(data.local_images.iter().map(|a| &a.id))
        .chain(data.trashed_notes.iter().map(|n| &n.id))
        .chain(data.custom_pages.iter().map(|p| &p.id))
        .chain(data.custom_page_storage.iter().map(|s| &s.id))
    {
        ensure!(
            Uuid::parse_str(id)?.get_version_num() == 4 && ids.insert(id),
            "Invalid workspace ID"
        );
    }
    for task in &data.tasks {
        if let Some(key) = &task.ticket_key {
            let (project, number) = key
                .split_once('-')
                .context("Enter a ticket key such as XIVY-12345")?;
            ensure!(
                task.section == "coding"
                    && project.len() >= 2
                    && project.len() <= 32
                    && project.starts_with(|c: char| c.is_ascii_uppercase())
                    && project
                        .bytes()
                        .all(|b| b.is_ascii_uppercase() || b.is_ascii_digit())
                    && !number.is_empty()
                    && number.bytes().all(|b| b.is_ascii_digit()),
                "Invalid ticket key"
            );
        }
        for address in [&task.pr_url, &task.jira_url].into_iter().flatten() {
            ensure!(
                task.section == "coding" && web_url(address),
                "Invalid ticket link"
            );
        }
    }
    for tip in &data.tips {
        ensure!(
            !tip.title.trim().is_empty()
                && !tip.body.trim().is_empty()
                && !tip.category.trim().is_empty(),
            "A tip needs a title, body, and category"
        );
        ensure!(
            tip.pinned <= 1
                && tip.seen_count > 0
                && matches!(tip.source_type.as_str(), "pr" | "jira" | "manual"),
            "Invalid tip"
        );
        if let Some(task) = &tip.source_task_id {
            data.task(task)?;
        }
        if let Some(comment) = &tip.source_comment_id {
            ensure!(
                data.review_comments
                    .iter()
                    .any(|c| &c.id == comment && Some(&c.task_id) == tip.source_task_id.as_ref()),
                "Unknown source comment"
            );
        }
        if let Some(date) = &tip.deleted_at {
            DateTime::parse_from_rfc3339(date)?;
        }
    }
    for row in &data.tip_sources {
        ensure!(data.tips.iter().any(|t| t.id == row.tip_id), "Unknown tip");
    }
    for note in &data.trashed_notes {
        data.task(&note.task_id)?;
        DateTime::parse_from_rfc3339(&note.deleted_at)?;
    }
    for image in &data.local_images {
        data.task(&image.task_id)?;
        if let Some(id) = &image.comment_id {
            ensure!(
                data.review_comments
                    .iter()
                    .any(|c| &c.id == id && c.task_id == image.task_id),
                "Unknown image comment"
            );
        }
        if let Some(id) = &image.note_id {
            ensure!(
                image.comment_id.is_none()
                    && data
                        .trashed_notes
                        .iter()
                        .any(|n| &n.id == id && n.task_id == image.task_id),
                "Unknown image note"
            );
        }
        ensure!(image.data_base64.len() <= 14_000_000, "Image exceeds 10 MB");
    }
    for page in &data.custom_pages {
        ensure!(
            !page.name.trim().is_empty()
                && page.name.len() <= 80
                && page.html_code.len() <= 512_000
                && page.enabled <= 1
                && page.allow_read_tasks <= 1,
            "Invalid Custom Page"
        );
    }
    for row in &data.custom_page_storage {
        ensure!(
            data.custom_pages.iter().any(|p| p.id == row.page_id)
                && row.key.len() <= 128
                && row.value_json.len() <= 262_144
                && serde_json::from_str::<Value>(&row.value_json).is_ok(),
            "Invalid Custom Page storage"
        );
    }
    let settings = &data.settings;
    for key in [
        "tray_on_close",
        "ai_enabled",
        "reminders_muted",
        "advanced_details",
    ] {
        ensure!(
            settings.get(key).is_none_or(Value::is_boolean),
            "Invalid {key}"
        );
    }
    ensure!(
        settings
            .get("popup_seconds")
            .is_none_or(|v| matches!(v.as_u64(), Some(5..=300))),
        "Popup duration must be 5–300 seconds"
    );
    for key in ["capture_shortcut", "quick_actions_shortcut"] {
        ensure!(
            settings
                .get(key)
                .is_none_or(|v| v.as_str().is_some_and(|v| v.len() <= 64)),
            "Invalid shortcut"
        );
    }
    Ok(())
}

#[derive(Deserialize)]
pub struct TipInput {
    title: String,
    body: String,
    category: String,
    author: Opt,
    tip_date: Opt,
    source_task_id: Opt,
    source_comment_id: Opt,
    source_type: Opt,
    dedupe_hash: Opt,
    source_key: Opt,
    source_comment_hash: Opt,
}
pub fn save_tip(data: &mut Data, id: Opt, input: TipInput) -> Result<()> {
    if let Some(id) = id {
        let tip = data
            .tips
            .iter_mut()
            .find(|t| t.id == id && t.deleted_at.is_none())
            .context("Unknown tip")?;
        tip.title = input.title;
        tip.body = input.body;
        tip.category = input.category;
        tip.author = input.author;
        tip.tip_date = input.tip_date;
        return Ok(());
    }
    let hash = input.dedupe_hash.unwrap_or_else(uuid);
    let source_comment_id = input.source_comment_id.or_else(|| {
        let hash = input.source_comment_hash.as_ref()?;
        data.review_comments
            .iter()
            .find(|c| &c.dedupe_hash == hash && Some(&c.task_id) == input.source_task_id.as_ref())
            .map(|c| c.id.clone())
    });
    let source_key = input.source_key.or_else(|| source_comment_id.clone());
    let tip_id = if let Some(tip) = data.tips.iter_mut().find(|t| t.dedupe_hash == hash) {
        let Some(ref key) = source_key else {
            return Ok(());
        };
        if data
            .tip_sources
            .iter()
            .any(|s| s.tip_id == tip.id && &s.source_key == key)
        {
            return Ok(());
        }
        tip.seen_count = tip.seen_count.saturating_add(1);
        tip.id.clone()
    } else {
        let id = uuid();
        data.tips.push(Tip {
            id: id.clone(),
            title: input.title,
            body: input.body,
            category: input.category,
            author: input.author,
            tip_date: input.tip_date,
            imported_at: now(),
            source_task_id: input.source_task_id,
            source_comment_id,
            source_type: input.source_type.unwrap_or_else(|| "manual".into()),
            pinned: 0,
            seen_count: 1,
            dedupe_hash: hash,
            deleted_at: None,
        });
        id
    };
    if let Some(key) = source_key {
        data.tip_sources.push(TipSource {
            id: uuid(),
            tip_id,
            source_key: key,
        });
    }
    Ok(())
}

pub fn tip_state(data: &mut Data, id: &str, operation: &str) -> Result<()> {
    let tip = data
        .tips
        .iter_mut()
        .find(|t| t.id == id)
        .context("Unknown tip")?;
    match operation {
        "pin" => tip.pinned ^= 1,
        "trash" => tip.deleted_at = Some(now()),
        "restore" => tip.deleted_at = None,
        "purge" => {
            ensure!(
                tip.deleted_at.is_some(),
                "Only trashed tips can be removed permanently"
            );
            data.tip_sources.retain(|s| s.tip_id != id);
            data.tips.retain(|t| t.id != id);
        }
        _ => anyhow::bail!("Unknown tip action"),
    }
    Ok(())
}

pub fn purge(data: &mut Data, all: bool) -> Result<()> {
    let cutoff = Utc::now() - Duration::days(30);
    let expired = |value: &Opt| {
        value
            .as_ref()
            .is_some_and(|s| all || DateTime::parse_from_rfc3339(s).is_ok_and(|d| d < cutoff))
    };
    let tasks: Vec<_> = data
        .tasks
        .iter()
        .filter(|t| expired(&t.deleted_at))
        .map(|t| t.id.clone())
        .collect();
    let tips: Vec<_> = data
        .tips
        .iter()
        .filter(|t| expired(&t.deleted_at))
        .map(|t| t.id.clone())
        .collect();
    let notes: Vec<_> = data
        .trashed_notes
        .iter()
        .filter(|n| expired(&Some(n.deleted_at.clone())))
        .map(|n| n.id.clone())
        .collect();
    for id in tasks {
        data.apply(Action::Purge { id })?;
    }
    for id in notes {
        data.apply(Action::NotePurge { id })?;
    }
    for id in tips {
        tip_state(data, &id, "purge")?;
    }
    Ok(())
}

#[derive(Deserialize)]
pub struct PageInput {
    name: Opt,
    icon: Opt,
    description: Opt,
    html_code: Opt,
    allow_read_tasks: Option<bool>,
    sort_order: Option<i64>,
    enabled: Option<bool>,
}
pub fn save_page(data: &mut Data, id: Opt, input: PageInput) -> Result<()> {
    let id = if let Some(id) = id {
        id
    } else {
        let id = uuid();
        let order = data
            .custom_pages
            .iter()
            .map(|p| p.sort_order)
            .max()
            .unwrap_or(0)
            + 1;
        data.custom_pages.push(CustomPage {
            id: id.clone(),
            slug: id.clone(),
            name: String::new(),
            icon: "layers".into(),
            description: String::new(),
            html_code: String::new(),
            allow_read_tasks: 0,
            sort_order: order,
            enabled: 1,
            created_at: now(),
            updated_at: now(),
        });
        id
    };
    let page = data
        .custom_pages
        .iter_mut()
        .find(|p| p.id == id)
        .context("Unknown page")?;
    if let Some(v) = input.name {
        page.name = v.trim().to_owned();
    }
    if let Some(v) = input.icon {
        page.icon = v;
    }
    if let Some(v) = input.description {
        page.description = v;
    }
    if let Some(v) = input.html_code {
        page.html_code = v;
    }
    if let Some(v) = input.allow_read_tasks {
        page.allow_read_tasks = u8::from(v);
    }
    if let Some(v) = input.enabled {
        page.enabled = u8::from(v);
    }
    if let Some(v) = input.sort_order {
        page.sort_order = v;
    }
    page.updated_at = now();
    Ok(())
}

pub fn sync_images(path: &Path, old: &[LocalImage], new: &[LocalImage]) -> Result<()> {
    if old.is_empty() && new.is_empty() && !path.exists() {
        return Ok(());
    }
    std::fs::create_dir_all(path)?;
    let expected: HashSet<_> = new.iter().map(|a| a.id.as_str()).collect();
    for image in new {
        let target = path.join(&image.id);
        if !target.exists()
            || old
                .iter()
                .find(|a| a.id == image.id)
                .is_some_and(|a| a != image)
        {
            let bytes = image_bytes(image)?;
            let draft = path.join(format!("{}.tmp", uuid()));
            let mut options = std::fs::OpenOptions::new();
            options.write(true).create_new(true);
            #[cfg(unix)]
            {
                use std::os::unix::fs::OpenOptionsExt;
                options.mode(0o600);
            }
            use std::io::Write;
            let mut file = options.open(&draft)?;
            file.write_all(&bytes)?;
            std::fs::rename(draft, target)?;
        }
    }
    for file in std::fs::read_dir(path)? {
        let file = file?;
        let name = file.file_name();
        let name = name.to_string_lossy();
        let id = name.trim_end_matches(".tmp");
        if Uuid::parse_str(id).is_ok() && (name != id || !expected.contains(id)) {
            std::fs::remove_file(file.path())?;
        }
    }
    Ok(())
}

pub fn check_images(images: &[LocalImage]) -> Result<()> {
    for image in images {
        image_bytes(image)?;
    }
    Ok(())
}
