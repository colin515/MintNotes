use crate::models::*;
use anyhow::{ensure, Context, Result};
use serde::Deserialize;
use serde_json::Value;

#[derive(Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum Action {
    Create {
        title: String,
        section: String,
        priority: String,
        repo: Opt,
        description_md: String,
        rule: Opt,
        due: Opt,
        due_date: Opt,
        due_time: Opt,
        tags: Opt,
        attach: Opt,
        jira: Option<Box<crate::jira::Import>>,
    },
    Edit {
        id: String,
        title: Opt,
        description_md: Opt,
        repo: Opt,
        rule: Opt,
        due: Opt,
        due_date: Opt,
        due_time: Opt,
        tags: Opt,
        schedule: Option<bool>,
    },
    Priority {
        id: String,
        priority: String,
    },
    Status {
        id: String,
        status: String,
        note: Opt,
        next_due: Opt,
    },
    Link {
        id: String,
        target: String,
    },
    Unlink {
        id: String,
    },
    Move {
        id: String,
        target: String,
        after: bool,
    },
    Trash {
        id: String,
    },
    Restore {
        id: String,
    },
    Purge {
        id: String,
    },
    Reopen {
        id: String,
    },
    AddSubs {
        id: String,
        titles: Vec<String>,
    },
    Sub {
        id: String,
        sub: String,
        title: Opt,
        status: Opt,
        priority: Opt,
        flag: Option<bool>,
        remove: Option<bool>,
        target: Opt,
    },
    Review {
        id: String,
        round: u32,
        reviewer: Opt,
        summary: Opt,
        comments: Vec<Incoming>,
    },
    Comment {
        id: String,
        comment: String,
        title: Opt,
        status: Opt,
        reason: Opt,
    },
    Setting {
        key: String,
        value: Value,
    },
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Incoming {
    file_path: String,
    file_name: String,
    line_start: Option<u32>,
    line_end: Option<u32>,
    reviewer: Opt,
    title: String,
    body: String,
    suggestion_arrow: Opt,
    diff_context: String,
    suggested_changes: Vec<Suggestion>,
    is_outdated: bool,
    github_status_hint: Opt,
    dedupe_hash: String,
}
fn clean(v: Opt) -> Opt {
    v.map(|s| s.trim().to_owned()).filter(|s| !s.is_empty())
}
impl Data {
    fn bottom(&self, section: &str, priority: &str) -> f64 {
        self.tasks
            .iter()
            .filter(|t| t.section == section && t.priority == priority)
            .map(|t| t.sort_order)
            .fold(0., f64::max)
            + 1.
    }
    fn live(&self, id: &str) -> Result<&Task> {
        let t = self.task(id)?;
        ensure!(t.active(), "Archived records are read-only");
        Ok(t)
    }
    fn chain(&self, id: &str) -> Result<Vec<String>> {
        let mut head = self.live(id)?;
        while let Some(p) = &head.depends_on_id {
            head = self.live(p)?;
        }
        let mut ids = vec![head.id.clone()];
        while let Some(next) = self
            .tasks
            .iter()
            .find(|t| t.depends_on_id.as_ref() == ids.last())
        {
            ids.push(next.id.clone());
        }
        Ok(ids)
    }
    fn wire(&mut self, ids: &[String], priority: &str) -> Result<()> {
        let mut prev = None;
        for id in ids {
            let t = self.task_mut(id)?;
            t.depends_on_id = prev;
            t.priority = priority.into();
            t.updated_at = now();
            prev = Some(id.clone());
        }
        Ok(())
    }
    fn detach(&mut self, id: &str) -> Result<()> {
        let t = self.live(id)?.clone();
        if let Some(child) = self
            .tasks
            .iter_mut()
            .find(|c| c.depends_on_id.as_deref() == Some(id))
        {
            child.depends_on_id = t.depends_on_id;
            if child.depends_on_id.is_none() {
                child.sort_order = t.sort_order;
            }
            child.updated_at = now();
        }
        let order = self.bottom(&t.section, &t.priority);
        let step = self.task_mut(id)?;
        step.depends_on_id = None;
        step.sort_order = order;
        step.updated_at = now();
        Ok(())
    }
    fn link(&mut self, id: &str, target: &str) -> Result<()> {
        let mut group = self.chain(target)?;
        let incoming = self.chain(id)?;
        ensure!(!group.contains(&id.to_string()), "Dependency cycle");
        let a = self.live(id)?;
        let b = self.live(target)?;
        ensure!(a.section == b.section, "Cannot link different sections");
        let p = PRIORITIES[rank(&a.priority).min(rank(&b.priority))];
        group.extend(incoming);
        self.wire(&group, p)
    }
    pub fn apply(&mut self, action: Action) -> Result<()> {
        use Action::*;
        let stamp = now();
        match action {
            Create {
                title,
                section,
                priority,
                repo,
                description_md,
                rule,
                due,
                due_date,
                due_time,
                tags,
                attach,
                jira,
            } => {
                let sort_order = self.bottom(&section, &priority);
                let id = uuid();
                self.tasks.push(Task {
                    id: id.clone(),
                    title: title.trim().into(),
                    section,
                    priority,
                    description_md,
                    sort_order,
                    repo: clean(repo),
                    recur_rule_json: rule,
                    next_due: due,
                    due_date,
                    due_time,
                    tags: clean(tags),
                    jira_json: jira
                        .as_ref()
                        .map(|j| serde_json::to_string(&j.metadata))
                        .transpose()?,
                    status: "open".into(),
                    status_changed_at: stamp.clone(),
                    status_note: None,
                    depends_on_id: None,
                    completed_at: None,
                    done_date: None,
                    is_recurring_snapshot: 0,
                    source_task_id: None,
                    deleted_at: None,
                    created_at: stamp.clone(),
                    updated_at: stamp,
                });
                if let Some(import) = jira {
                    crate::jira::insert_steps(self, &id, import.steps)?;
                    if import.status != "open" {
                        self.apply(Status {
                            id: id.clone(),
                            status: import.status,
                            note: None,
                            next_due: None,
                        })?;
                    }
                }
                if let Some(parent) = attach {
                    self.link(&id, &parent)?;
                }
            }
            Edit {
                id,
                title,
                description_md,
                repo,
                rule,
                due,
                due_date,
                due_time,
                tags,
                schedule,
            } => {
                self.live(&id)?;
                let t = self.task_mut(&id)?;
                if let Some(s) = title {
                    t.title = s.trim().into();
                }
                if let Some(s) = description_md {
                    t.description_md = s;
                }
                if repo.is_some() {
                    t.repo = clean(repo);
                }
                if tags.is_some() {
                    t.tags = clean(tags);
                }
                if schedule == Some(true) {
                    t.due_date = due_date;
                    t.due_time = due_time;
                    t.recur_rule_json = rule;
                    t.next_due = due;
                }
                t.updated_at = stamp;
            }
            Priority { id, priority } => {
                let ids = self.chain(&id)?;
                self.wire(&ids, &priority)?;
            }
            Link { id, target } => self.link(&id, &target)?,
            Unlink { id } => self.detach(&id)?,
            Move { id, target, after } => {
                if id == target {
                    return Ok(());
                }
                let mut group = self.chain(&id)?;
                let inside = group.contains(&target);
                let a = self.live(&id)?;
                let b = self.live(&target)?;
                let p = a.priority.clone();
                let order = self.task(&group[0])?.sort_order;
                if !inside {
                    ensure!(
                        a.depends_on_id.is_none()
                            && b.depends_on_id.is_none()
                            && a.section == b.section
                            && p == b.priority
                            && a.status == b.status
                            && a.scope() == b.scope(),
                        "Move within the same group"
                    );
                    let mut list = self
                        .tasks
                        .iter()
                        .filter(|t| {
                            t.active()
                                && t.depends_on_id.is_none()
                                && t.section == a.section
                                && t.priority == p
                                && t.status == a.status
                                && t.scope() == a.scope()
                        })
                        .collect::<Vec<_>>();
                    list.sort_by(|a, b| a.sort_order.total_cmp(&b.sort_order));
                    group = list.into_iter().map(|t| t.id.clone()).collect();
                }
                group.retain(|x| x != &id);
                let index = group
                    .iter()
                    .position(|x| x == &target)
                    .context("Invalid destination")?;
                group.insert(index + usize::from(after), id);
                if inside {
                    self.wire(&group, &p)?;
                    self.task_mut(&group[0])?.sort_order = order;
                } else {
                    for (i, key) in group.iter().enumerate() {
                        let t = self.task_mut(key)?;
                        t.sort_order = i as f64;
                        t.updated_at = stamp.clone();
                    }
                }
            }
            Status {
                id,
                status,
                note,
                next_due,
            } => {
                let mut original = self.live(&id)?.clone();
                ensure!(
                    original.depends_on_id.is_none(),
                    "Complete earlier steps first"
                );
                if original.status == status {
                    return Ok(());
                }
                if matches!(status.as_str(), "done" | "merged") {
                    self.detach(&id)?;
                    if original.recur_rule_json.is_some() {
                        ensure!(
                            status == "done" && next_due.as_ref().is_some_and(|d| d > &today()),
                            "Invalid next due date"
                        );
                        original.id = uuid();
                        original.source_task_id = Some(id.clone());
                        original.is_recurring_snapshot = 1;
                        original.status = status;
                        original.recur_rule_json = None;
                        original.next_due = None;
                        original.due_time = None;
                        original.status_changed_at = stamp.clone();
                        original.completed_at = Some(stamp.clone());
                        original.done_date = Some(today());
                        original.updated_at = stamp.clone();
                        let copies: std::collections::HashMap<_, _> = self
                            .subtasks
                            .iter()
                            .filter(|s| s.task_id == id)
                            .map(|s| (s.id.clone(), uuid()))
                            .collect();
                        let saved: Vec<_> = self
                            .subtasks
                            .iter_mut()
                            .filter(|s| s.task_id == id)
                            .map(|s| {
                                let mut copy = s.clone();
                                copy.id = copies[&s.id].clone();
                                copy.parent_id = s.parent_id.as_ref().map(|p| copies[p].clone());
                                copy.task_id = original.id.clone();
                                s.status = "open".into();
                                s.updated_at = stamp.clone();
                                copy
                            })
                            .collect();
                        self.subtasks.extend(saved);
                        self.tasks.push(original);
                        let t = self.task_mut(&id)?;
                        t.status = "open".into();
                        t.next_due = next_due;
                        t.status_changed_at = stamp.clone();
                        t.updated_at = stamp;
                        return self.validate();
                    }
                    let t = self.task_mut(&id)?;
                    t.completed_at = Some(stamp.clone());
                    t.done_date = Some(today());
                }
                let t = self.task_mut(&id)?;
                t.status = status;
                t.status_note = clean(note);
                t.status_changed_at = stamp.clone();
                t.updated_at = stamp;
            }
            Trash { id } => {
                self.detach(&id)?;
                self.task_mut(&id)?.deleted_at = Some(stamp);
            }
            Restore { id } => {
                let t = self.task_mut(&id)?;
                t.deleted_at = None;
                t.updated_at = stamp;
            }
            Purge { id } => {
                ensure!(
                    self.task(&id)?.deleted_at.is_some(),
                    "Only trash can be removed permanently"
                );
                self.tasks.retain(|t| t.id != id);
                self.subtasks.retain(|s| s.task_id != id);
                self.review_comments.retain(|c| c.task_id != id);
                self.review_rounds.retain(|r| r.task_id != id);
            }
            Reopen { id } => {
                let t = self.task_mut(&id)?;
                ensure!(
                    t.completed_at.is_some() && t.deleted_at.is_none(),
                    "Not completed"
                );
                t.status = "open".into();
                t.completed_at = None;
                t.done_date = None;
                t.status_changed_at = stamp.clone();
                t.updated_at = stamp;
                t.is_recurring_snapshot = 0;
                t.source_task_id = None;
            }
            AddSubs { id, titles } => {
                self.live(&id)?;
                let mut order = self
                    .subtasks
                    .iter()
                    .filter(|s| s.task_id == id)
                    .map(|s| s.sort_order)
                    .fold(0., f64::max);
                for title in titles {
                    order += 1.;
                    self.subtasks.push(Subtask {
                        parent_id: None,
                        origin: None,
                        id: uuid(),
                        task_id: id.clone(),
                        title: title.trim().into(),
                        status: "open".into(),
                        priority: None,
                        sort_order: order,
                        created_at: stamp.clone(),
                        updated_at: stamp.clone(),
                    });
                }
            }
            Sub {
                id,
                sub,
                title,
                status,
                priority,
                flag,
                remove,
                target,
            } => {
                self.live(&id)?;
                let s = self
                    .subtasks
                    .iter_mut()
                    .find(|s| s.task_id == id && s.id == sub)
                    .context("Unknown subtask")?;
                if let Some(text) = title {
                    s.title = text.trim().into();
                }
                if let Some(v) = status {
                    s.status = v;
                }
                if flag == Some(true) {
                    s.priority = priority;
                }
                s.updated_at = stamp.clone();
                let parent = s.parent_id.clone();
                if let Some(dest) = target {
                    let mut items = self
                        .subtasks
                        .iter_mut()
                        .filter(|s| s.task_id == id)
                        .collect::<Vec<_>>();
                    items.sort_by(|a, b| a.sort_order.total_cmp(&b.sort_order));
                    let to = items
                        .iter()
                        .position(|s| s.id == dest)
                        .context("Unknown subtask")?;
                    let from = items
                        .iter()
                        .position(|s| s.id == sub)
                        .context("Unknown subtask")?;
                    let row = items.remove(from);
                    items.insert(to, row);
                    for (i, s) in items.iter_mut().enumerate() {
                        s.sort_order = i as f64;
                        s.updated_at = stamp.clone();
                    }
                }
                if remove == Some(true) {
                    for child in self
                        .subtasks
                        .iter_mut()
                        .filter(|c| c.parent_id.as_ref() == Some(&sub))
                    {
                        child.parent_id = parent.clone();
                    }
                    self.subtasks.retain(|s| s.id != sub);
                }
            }
            Review {
                id,
                round,
                reviewer,
                summary,
                comments,
            } => {
                ensure!(self.live(&id)?.section == "coding", "Coding only");
                let mut fresh = Vec::new();
                for x in comments {
                    if let Some(c) = self
                        .review_comments
                        .iter_mut()
                        .find(|c| c.task_id == id && c.dedupe_hash == x.dedupe_hash)
                    {
                        if x.github_status_hint.as_deref() == Some("resolved")
                            && c.status != "resolved"
                        {
                            c.status = "resolved".into();
                            c.resolved_at = Some(stamp.clone());
                        }
                        if x.github_status_hint.is_some() {
                            c.github_status_hint = x.github_status_hint;
                        }
                        c.is_outdated |= u8::from(x.is_outdated);
                        c.title = x.title;
                        c.updated_at = stamp.clone();
                    } else {
                        fresh.push(x);
                    }
                }
                if !fresh.is_empty() || summary.is_some() {
                    let round_id = if let Some(r) = self
                        .review_rounds
                        .iter_mut()
                        .find(|r| r.task_id == id && r.round_number == round)
                    {
                        if let Some(body) = summary {
                            r.summary_body = body;
                            r.reviewer = reviewer;
                        }
                        r.id.clone()
                    } else {
                        let key = uuid();
                        self.review_rounds.push(Round {
                            id: key.clone(),
                            task_id: id.clone(),
                            round_number: round,
                            summary_body: summary.unwrap_or_default(),
                            reviewer,
                            created_at: stamp.clone(),
                        });
                        key
                    };
                    for x in fresh {
                        if self
                            .review_comments
                            .iter()
                            .any(|c| c.task_id == id && c.dedupe_hash == x.dedupe_hash)
                        {
                            continue;
                        }
                        let resolved = x.github_status_hint.as_deref() == Some("resolved");
                        self.review_comments.push(crate::models::Comment {
                            id: uuid(),
                            round_id: round_id.clone(),
                            task_id: id.clone(),
                            file_path: x.file_path,
                            file_name: x.file_name,
                            line_start: x.line_start,
                            line_end: x.line_end,
                            reviewer: x.reviewer,
                            title: x.title,
                            body: x.body,
                            suggestion_arrow: x.suggestion_arrow,
                            diff_context: x.diff_context,
                            suggested_changes_json: serde_json::to_string(&x.suggested_changes)?,
                            is_outdated: x.is_outdated.into(),
                            github_status_hint: x.github_status_hint,
                            status: if resolved { "resolved" } else { "open" }.into(),
                            wont_fix_reason: None,
                            dedupe_hash: x.dedupe_hash,
                            created_at: stamp.clone(),
                            resolved_at: resolved.then(|| stamp.clone()),
                            updated_at: stamp.clone(),
                        });
                    }
                }
            }
            Comment {
                id,
                comment,
                title,
                status,
                reason,
            } => {
                self.live(&id)?;
                let c = self
                    .review_comments
                    .iter_mut()
                    .find(|c| c.task_id == id && c.id == comment)
                    .context("Unknown comment")?;
                if let Some(s) = title {
                    c.title = s;
                }
                if let Some(v) = status {
                    c.resolved_at =
                        matches!(v.as_str(), "resolved" | "wont_fix").then(|| stamp.clone());
                    c.wont_fix_reason = clean(reason);
                    ensure!(
                        v != "wont_fix" || c.wont_fix_reason.is_some(),
                        "Provide a reason"
                    );
                    c.status = v;
                }
                c.updated_at = stamp;
            }
            Setting { key, value } => {
                ensure!(
                    matches!(
                        key.as_str(),
                        "theme"
                            | "accent"
                            | "sidebar_collapsed"
                            | "stale_days"
                            | "notifications"
                            | "lead"
                            | "digest"
                            | "toasts"
                    ),
                    "Unknown setting"
                );
                self.settings.insert(key, value);
            }
        }
        self.validate()
    }
}
