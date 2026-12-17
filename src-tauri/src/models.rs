use anyhow::{ensure, Result};
use chrono::{Local, NaiveDate, Utc};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::{BTreeMap, HashSet};
use uuid::Uuid;

pub type Opt = Option<String>;
pub fn now() -> String {
    Utc::now().to_rfc3339()
}
pub fn today() -> String {
    Local::now().date_naive().to_string()
}
pub fn uuid() -> String {
    Uuid::new_v4().to_string()
}
pub const PRIORITIES: [&str; 4] = ["blocker", "important", "normal", "unimportant"];
pub fn rank(p: &str) -> usize {
    PRIORITIES.iter().position(|&v| v == p).unwrap_or(4)
}

macro_rules! record {
 ($name:ident {$($(#[$attr:meta])* $field:ident:$ty:ty),* $(,)?})=>{
 #[derive(Serialize,Deserialize,Clone,Debug,PartialEq)]
 pub struct $name {$($(#[$attr])* pub $field:$ty),*}
 };
}
record!(Task {
    id: String,
    section: String,
    title: String,
    description_md: String,
    priority: String,
    status: String,
    status_changed_at: String,
    status_note: Opt,
    sort_order: f64,
    depends_on_id: Opt,
    repo: Opt,
    recur_rule_json: Opt,
    next_due: Opt,
    due_date: Opt,
    due_time: Opt,
    tags: Opt,
    jira_json: Opt,
    ticket_key: Opt,
    pr_url: Opt,
    jira_url: Opt,
    #[serde(default)]
    late_comments: u32,
    completed_at: Opt,
    done_date: Opt,
    is_recurring_snapshot: u8,
    source_task_id: Opt,
    deleted_at: Opt,
    created_at: String,
    updated_at: String
});
record!(Subtask {
    parent_id: Opt,
    origin: Opt,
    id: String,
    task_id: String,
    title: String,
    status: String,
    priority: Opt,
    sort_order: f64,
    created_at: String,
    updated_at: String
});
record!(Round {
    id: String,
    task_id: String,
    round_number: u32,
    reviewer: Opt,
    summary_body: String,
    created_at: String
});
record!(Comment{id:String,round_id:String,task_id:String,file_path:String,file_name:String,line_start:Option<u32>,line_end:Option<u32>,reviewer:Opt,title:String,body:String,suggestion_arrow:Opt,diff_context:String,suggested_changes_json:String,is_outdated:u8,github_status_hint:Opt,status:String,wont_fix_reason:Opt,dedupe_hash:String,external_id:Opt,external_url:Opt,comment_date:Opt,#[serde(default = "pr")] source_type:String,created_at:String,resolved_at:Opt,updated_at:String});
fn pr() -> String {
    "pr".into()
}
record!(Tip {
    id: String,
    title: String,
    body: String,
    category: String,
    author: Opt,
    tip_date: Opt,
    imported_at: String,
    source_task_id: Opt,
    source_comment_id: Opt,
    source_type: String,
    pinned: u8,
    seen_count: u32,
    dedupe_hash: String,
    deleted_at: Opt
});
record!(TipSource {
    id: String,
    tip_id: String,
    source_key: String
});
record!(TrashedNote {
    id: String,
    task_id: String,
    body: String,
    deleted_at: String
});
record!(LocalImage {
    id: String,
    task_id: String,
    comment_id: Opt,
    note_id: Opt,
    mime: String,
    data_base64: String,
    created_at: String
});
record!(CustomPage {
    id: String,
    slug: String,
    name: String,
    icon: String,
    description: String,
    html_code: String,
    allow_read_tasks: u8,
    sort_order: i64,
    enabled: u8,
    created_at: String,
    updated_at: String
});
record!(PageStorage {
    id: String,
    page_id: String,
    key: String,
    value_json: String,
    updated_at: String
});
record!(Suggestion {
    label: String,
    before: String,
    after: String,
    raw: String
});
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct Data {
    #[serde(rename = "schemaVersion")]
    pub version: u32,
    pub settings: BTreeMap<String, Value>,
    pub tasks: Vec<Task>,
    pub subtasks: Vec<Subtask>,
    pub review_rounds: Vec<Round>,
    pub review_comments: Vec<Comment>,
    #[serde(default)]
    pub tips: Vec<Tip>,
    #[serde(default)]
    pub tip_sources: Vec<TipSource>,
    #[serde(default)]
    pub local_images: Vec<LocalImage>,
    #[serde(default)]
    pub trashed_notes: Vec<TrashedNote>,
    #[serde(default)]
    pub custom_pages: Vec<CustomPage>,
    #[serde(default)]
    pub custom_page_storage: Vec<PageStorage>,
}
impl Task {
    pub fn active(&self) -> bool {
        self.completed_at.is_none() && self.deleted_at.is_none()
    }
    pub fn scope(&self) -> &'static str {
        if self.deleted_at.is_some() {
            "trash"
        } else if self.is_recurring_snapshot == 1 {
            "recurring_log"
        } else if self.completed_at.is_some() {
            "archive"
        } else if self.next_due.as_ref().is_some_and(|x| x > &today()) {
            "upcoming"
        } else {
            "active"
        }
    }
}
pub fn validate_rule(s: &str) -> Result<()> {
    let r: Value = serde_json::from_str(s)?;
    ensure!(
        match r["freq"].as_str() {
            Some("daily") => true,
            Some("weekly" | "biweekly") => r["days"].as_array().is_some_and(
                |a| !a.is_empty() && a.iter().all(|d| matches!(d.as_u64(), Some(0..=6)))
            ),
            Some("monthly-day") => matches!(r["dayOfMonth"].as_u64(), Some(1..=31)),
            Some("monthly-weekday") =>
                matches!(r["nth"].as_i64(), Some(-1 | 1..=4))
                    && matches!(r["weekday"].as_u64(), Some(0..=6)),
            _ => false,
        },
        "Invalid recurrence rule"
    );
    Ok(())
}
impl Data {
    pub fn task(&self, id: &str) -> Result<&Task> {
        self.tasks
            .iter()
            .find(|t| t.id == id)
            .ok_or_else(|| anyhow::anyhow!("Unknown task"))
    }
    pub fn task_mut(&mut self, id: &str) -> Result<&mut Task> {
        self.tasks
            .iter_mut()
            .find(|t| t.id == id)
            .ok_or_else(|| anyhow::anyhow!("Unknown task"))
    }
    pub fn validate(&self) -> Result<()> {
        ensure!(self.version == 1, "Unsupported backup version");
        let s = &self.settings;
        ensure!(
            matches!(
                s.get("theme").and_then(Value::as_str),
                Some("light" | "dark" | "system")
            ) && matches!(
                s.get("accent").and_then(Value::as_str),
                Some("mint" | "slate" | "indigo")
            ) && s.get("sidebar_collapsed").is_some_and(Value::is_boolean)
                && matches!(s.get("stale_days").and_then(Value::as_u64), Some(1..)),
            "Invalid settings"
        );
        crate::reminders::preferences(s)?;
        crate::workspace::validate(self)?;
        let mut ids = HashSet::new();
        for id in self
            .tasks
            .iter()
            .map(|t| &t.id)
            .chain(self.subtasks.iter().map(|t| &t.id))
            .chain(self.review_rounds.iter().map(|t| &t.id))
            .chain(self.review_comments.iter().map(|t| &t.id))
        {
            ensure!(
                Uuid::parse_str(id)?.get_version_num() == 4 && ids.insert(id),
                "Invalid or duplicate ID"
            );
        }
        let mut parents = HashSet::new();
        for t in &self.tasks {
            ensure!(
                !t.title.trim().is_empty() && rank(&t.priority) < 4,
                "Invalid title or priority"
            );
            for ts in [&t.created_at, &t.updated_at, &t.status_changed_at]
                .into_iter()
                .chain(&t.completed_at)
                .chain(&t.deleted_at)
            {
                chrono::DateTime::parse_from_rfc3339(ts)?;
            }
            ensure!(
                t.repo
                    .as_ref()
                    .is_none_or(|v| !v.is_empty() && v == v.trim()),
                "Invalid repository"
            );
            let status = t.status.as_str();
            ensure!(
                match t.section.as_str() {
                    "general" =>
                        matches!(status, "open" | "in_progress" | "done") && t.repo.is_none(),
                    "coding" =>
                        matches!(
                            status,
                            "open" | "in_progress" | "in_pr_review" | "ready_for_merge" | "merged"
                        ) && t.recur_rule_json.is_none()
                            && t.is_recurring_snapshot == 0,
                    _ => false,
                },
                "Invalid section or status"
            );
            ensure!(
                t.completed_at.is_some() == matches!(status, "done" | "merged")
                    && t.done_date.is_some() == t.completed_at.is_some()
                    && t.recur_rule_json.is_some() == t.next_due.is_some(),
                "Inconsistent dates"
            );
            ensure!(
                t.is_recurring_snapshot == 0
                    || (t.is_recurring_snapshot == 1
                        && t.source_task_id.is_some()
                        && status == "done"
                        && t.next_due.is_none()),
                "Invalid snapshot"
            );
            ensure!(
                t.due_date.is_none() || t.next_due.is_none(),
                "Conflicting due dates"
            );
            if let Some(time) = &t.due_time {
                ensure!(
                    t.next_due.is_some() || t.due_date.is_some(),
                    "A time needs a date"
                );
                crate::reminders::parse_time(time)?;
            }
            for date in t
                .next_due
                .iter()
                .chain(t.done_date.iter())
                .chain(t.due_date.iter())
            {
                date.parse::<NaiveDate>()?;
            }
            if let Some(raw) = &t.jira_json {
                serde_json::from_str::<crate::jira::Jira>(raw)?;
            }
            if let Some(rule) = &t.recur_rule_json {
                validate_rule(rule)?;
            }
            if let Some(parent) = &t.depends_on_id {
                ensure!(parents.insert(parent), "A task can have only one successor");
            }
            let mut seen = HashSet::new();
            let mut node = t;
            while let Some(id) = &node.depends_on_id {
                ensure!(seen.insert(id), "Dependency cycle");
                node = self.task(id)?;
                ensure!(
                    node.active()
                        && t.active()
                        && t.section == node.section
                        && t.priority == node.priority,
                    "Invalid chain"
                );
            }
        }
        let subs: std::collections::HashMap<_, _> =
            self.subtasks.iter().map(|s| (&s.id, s)).collect();
        for sub in &self.subtasks {
            let mut seen = HashSet::new();
            let mut node = sub;
            while let Some(parent) = &node.parent_id {
                ensure!(seen.insert(parent), "Subtask cycle");
                node = subs
                    .get(parent)
                    .ok_or_else(|| anyhow::anyhow!("Missing parent subtask"))?;
                ensure!(node.task_id == sub.task_id, "Invalid subtask parent");
            }
            self.task(&sub.task_id)?;
            ensure!(
                !sub.title.trim().is_empty()
                    && matches!(sub.status.as_str(), "open" | "in_progress" | "done")
                    && sub.priority.as_ref().is_none_or(|p| rank(p) < 4),
                "Invalid subtask"
            );
        }
        let mut numbers = HashSet::new();
        for r in &self.review_rounds {
            ensure!(
                self.task(&r.task_id)?.section == "coding"
                    && r.round_number > 0
                    && numbers.insert((&r.task_id, r.round_number)),
                "Invalid review round"
            );
        }
        for c in &self.review_comments {
            ensure!(
                self.review_rounds
                    .iter()
                    .any(|r| r.id == c.round_id && r.task_id == c.task_id)
                    && matches!(
                        c.status.as_str(),
                        "open" | "in_progress" | "resolved" | "wont_fix"
                    )
                    && !c.title.trim().is_empty()
                    && c.is_outdated <= 1
                    && matches!(
                        c.github_status_hint.as_deref(),
                        None | Some("resolved" | "outdated")
                    )
                    && (c.status != "wont_fix"
                        || c.wont_fix_reason
                            .as_ref()
                            .is_some_and(|reason| !reason.trim().is_empty())),
                "Invalid comment"
            );
            serde_json::from_str::<Vec<Suggestion>>(&c.suggested_changes_json)?;
        }
        Ok(())
    }
}
