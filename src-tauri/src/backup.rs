use crate::{db, models::*};
use anyhow::Result;
use rusqlite::Connection;
use serde_json::{json, Value};
use std::{fs, path::Path};

pub fn write(path: &Path, d: &Data) -> Result<()> {
    let temp = path.with_extension(format!("{}.tmp", uuid()));
    let mut options = fs::OpenOptions::new();
    options.write(true).create_new(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600);
    }
    let mut file = std::io::BufWriter::new(options.open(&temp)?);
    serde_json::to_writer_pretty(&mut file, d)?;
    file.into_inner()?.sync_all()?;
    fs::rename(temp, path)?;
    Ok(())
}
pub fn list(dir: &Path) -> Result<Vec<Value>> {
    let mut files = vec![];
    for entry in fs::read_dir(dir)? {
        let entry = entry?;
        let name = entry.file_name().to_string_lossy().to_string();
        if !entry.file_type()?.is_file()
            || !name.ends_with(".json")
            || !name.starts_with("mintnotes-")
        {
            continue;
        }
        let info = entry.metadata()?;
        files.push(json!({"name":name,"size":info.len(),"timestamp":chrono::DateTime::<chrono::Utc>::from(info.modified()?).to_rfc3339()}));
    }
    files.sort_by(|a, b| b["timestamp"].as_str().cmp(&a["timestamp"].as_str()));
    Ok(files)
}
pub fn daily(db: &mut Connection, dir: &Path, date: &str) -> Result<()> {
    fs::create_dir_all(dir)?;
    let tx = db.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
    let mut data = db::load(&tx)?;
    if data.settings.get("last_auto_backup_date") != Some(&json!(date)) {
        data.settings
            .insert("last_auto_backup_date".into(), json!(date));
        write(&dir.join(format!("mintnotes-{date}.json")), &data)?;
        tx.execute(
            "INSERT OR REPLACE INTO app_settings VALUES('last_auto_backup_date',?1)",
            [json!(date).to_string()],
        )?;
    }
    tx.commit()?;
    let mut names = list(dir)?
        .into_iter()
        .filter_map(|v| v["name"].as_str().map(String::from))
        .filter(|s| {
            s.len() == 25
                && s.get(10..20)
                    .is_some_and(|s| s.parse::<chrono::NaiveDate>().is_ok())
        })
        .collect::<Vec<_>>();
    names.sort();
    for name in names.into_iter().rev().skip(10) {
        fs::remove_file(dir.join(name))?;
    }
    Ok(())
}
pub fn merge(mut old: Data, incoming: Data) -> Data {
    macro_rules! combine {
        ($field:ident) => {
            for item in incoming.$field {
                if let Some(existing) = old.$field.iter_mut().find(|v| v.id == item.id) {
                    *existing = item;
                } else {
                    old.$field.push(item);
                }
            }
        };
    }
    combine!(tasks);
    combine!(subtasks);
    combine!(review_rounds);
    combine!(review_comments);
    combine!(tips);
    combine!(tip_sources);
    combine!(local_images);
    combine!(trashed_notes);
    combine!(custom_pages);
    combine!(custom_page_storage);
    old.settings.extend(incoming.settings);
    old
}
pub fn markdown(d: &Data) -> String {
    let mut out = "# MintNotes\n".to_string();
    let mut tasks = d.tasks.iter().collect::<Vec<_>>();
    tasks.sort_by_key(|t| (&t.section, &t.repo));
    let mut group = String::new();
    for t in tasks {
        let header = if t.section == "general" {
            "General".into()
        } else {
            format!("Coding / {}", t.repo.as_deref().unwrap_or("No repo"))
        };
        if group != header {
            out += &format!("\n## {header}\n");
            group = header;
        }
        out += &format!(
            "\n### {}\n\n{} · {} · {} · {}\n\n{}\n",
            t.title,
            t.priority,
            t.status.replace('_', " "),
            t.scope(),
            t.done_date
                .as_deref()
                .or(t.next_due.as_deref())
                .or(t.due_date.as_deref())
                .unwrap_or(&t.created_at),
            t.description_md
        );
        if let Some(time) = &t.due_time {
            out += &format!("\nDue time {time}\n");
        }
        if let Some(tags) = &t.tags {
            out += &format!("\nTags · {tags}\n");
        }
        if let Some(raw) = &t.jira_json {
            if let Ok(jira) = serde_json::from_str::<crate::jira::Jira>(raw) {
                out += &format!("\n#### Jira\n\n{}\n", jira.details());
                for a in jira.attachments {
                    out += &format!("- {} · {} · {}\n", a.name, a.date, a.author);
                }
                for c in jira.comments {
                    out += &format!("\n**{}** · {}\n\n{}\n", c.author, c.date, c.body);
                }
            }
        }
        for s in d.subtasks.iter().filter(|s| s.task_id == t.id) {
            out += &format!(
                "- [{}] {} ({})\n",
                if s.status == "done" { "x" } else { " " },
                s.title,
                s.status.replace('_', " ")
            );
        }
        for r in d.review_rounds.iter().filter(|r| r.task_id == t.id) {
            out += &format!(
                "\n#### Round {} {}\n\n{}\n",
                r.round_number,
                r.reviewer.as_deref().unwrap_or_default(),
                r.summary_body
            );
            for c in d.review_comments.iter().filter(|c| c.round_id == r.id) {
                out += &format!(
                    "\n- **{}** ({}) {}\n\n{}\n\n{}\n",
                    c.title,
                    c.status.replace('_', " "),
                    c.reviewer.as_deref().unwrap_or_default(),
                    c.body,
                    c.suggestion_arrow.as_deref().unwrap_or_default()
                );
            }
        }
    }
    out
}
