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
        ticket_key: Opt,
        pr_url: Opt,
        jira_url: Opt,
        request_id: Opt,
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
        ticket_key: Opt,
        pr_url: Opt,
        jira_url: Opt,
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
        pr_url: Opt,
        jira_url: Opt,
    },
    Comment {
        id: String,
        comment: String,
        title: Opt,
        status: Opt,
        reason: Opt,
        body: Opt,
    },
    Batch {
        actions: Vec<Action>,
    },
    JiraUpdate {
        id: String,
        jira: Box<crate::jira::Import>,
        description_md: String,
    },
    TipSave {
        id: Opt,
        tip: crate::workspace::TipInput,
    },
    TipState {
        id: String,
        operation: String,
    },
    ImageAdd {
        id: String,
        comment: Opt,
        mime: String,
        data_base64: String,
    },
    ImageRemove {
        id: String,
    },
    NoteTrash {
        id: String,
    },
    NoteRestore {
        id: String,
    },
    NotePurge {
        id: String,
    },
    PageSave {
        id: Opt,
        page: crate::workspace::PageInput,
    },
    PageDelete {
        id: String,
    },
    EmptyTrash,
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
    external_id: Opt,
    external_url: Opt,
    date: Opt,
    source_type: Opt,
    update_id: Opt,
    request_id: Opt,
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
                ticket_key,
                pr_url,
                jira_url,
                request_id,
            } => {
                let sort_order = self.bottom(&section, &priority);
                let id = request_id.unwrap_or_else(uuid);
                let ticket_key = clean(ticket_key).or_else(|| {
                    jira.as_ref()
                        .and_then(|j| clean(Some(j.metadata.key.clone())))
                });
                let jira_url = clean(jira_url).or_else(|| {
                    jira.as_ref()
                        .and_then(|j| clean(Some(j.metadata.url.clone())))
                });
                self.tasks.push(Task {
                    id: id.clone(),
                    title: title.trim().into(),
                    section: section.clone(),
                    priority,
                    description_md,
                    sort_order,
                    repo: clean(repo),
                    recur_rule_json: rule,
                    next_due: due,
                    due_date,
                    due_time,
                    tags: clean(tags),
                    ticket_key: if section == "coding" {
                        ticket_key.map(|key| key.to_uppercase())
                    } else {
                        None
                    },
                    pr_url: if section == "coding" {
                        clean(pr_url)
                    } else {
                        None
                    },
                    jira_url: if section == "coding" { jira_url } else { None },
                    late_comments: 0,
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
                ticket_key,
                pr_url,
                jira_url,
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
                if t.section == "coding" {
                    if ticket_key.is_some() {
                        t.ticket_key = clean(ticket_key).map(|s| s.to_uppercase());
                    }
                    if pr_url.is_some() {
                        t.pr_url = clean(pr_url);
                    }
                    if jira_url.is_some() {
                        t.jira_url = clean(jira_url);
                    }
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
                t.late_comments = 0;
                t.status_note = clean(note);
                t.status_changed_at = stamp.clone();
                t.updated_at = stamp;
            }
            Trash { id } => {
                if self.task(&id)?.active() {
                    self.detach(&id)?;
                }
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
                self.local_images.retain(|a| a.task_id != id);
                self.trashed_notes.retain(|n| n.task_id != id);
                for tip in self
                    .tips
                    .iter_mut()
                    .filter(|t| t.source_task_id.as_deref() == Some(&id))
                {
                    tip.source_task_id = None;
                    tip.source_comment_id = None;
                }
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
                pr_url,
                jira_url,
            } => {
                ensure!(self.live(&id)?.section == "coding", "Coding only");
                let task = self.task_mut(&id)?;
                if pr_url.is_some() {
                    task.pr_url = clean(pr_url);
                }
                if jira_url.is_some() {
                    task.jira_url = clean(jira_url);
                }
                let mut fresh = Vec::new();
                let mut added = 0;
                for x in comments {
                    if let Some(c) = self.review_comments.iter_mut().find(|c| {
                        c.task_id == id
                            && (c.dedupe_hash == x.dedupe_hash
                                || x.update_id.as_deref() == Some(&c.id)
                                || (x.external_id.is_some() && x.external_id == c.external_id))
                    }) {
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
                        if x.update_id.as_deref() == Some(&c.id) {
                            c.title = x.title;
                            c.body = x.body;
                            c.diff_context = x.diff_context;
                            c.suggestion_arrow = x.suggestion_arrow;
                            c.suggested_changes_json = serde_json::to_string(&x.suggested_changes)?;
                            c.dedupe_hash = x.dedupe_hash;
                        }
                        if x.external_id.is_some() {
                            c.external_id = x.external_id;
                        }
                        if x.external_url.is_some() {
                            c.external_url = x.external_url;
                        }
                        if c.comment_date.is_none() {
                            c.comment_date = x.date;
                        }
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
                        if self.review_comments.iter().any(|c| {
                            c.task_id == id
                                && (c.dedupe_hash == x.dedupe_hash
                                    || (x.external_id.is_some() && x.external_id == c.external_id))
                        }) {
                            continue;
                        }
                        let resolved = x.github_status_hint.as_deref() == Some("resolved");
                        added += 1;
                        self.review_comments.push(crate::models::Comment {
                            id: x.request_id.unwrap_or_else(uuid),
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
                            external_id: x.external_id,
                            external_url: x.external_url,
                            comment_date: x.date,
                            source_type: x.source_type.unwrap_or_else(|| "pr".into()),
                            created_at: stamp.clone(),
                            resolved_at: resolved.then(|| stamp.clone()),
                            updated_at: stamp.clone(),
                        });
                    }
                }
                let task = self.task_mut(&id)?;
                if matches!(task.status.as_str(), "in_pr_review" | "ready_for_merge") {
                    task.late_comments += added;
                }
            }
            Comment {
                id,
                comment,
                title,
                status,
                reason,
                body,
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
                if let Some(body) = body {
                    c.body = body;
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
            Batch { actions } => {
                ensure!(actions.len() <= 2_000, "Too many changes");
                for action in actions {
                    ensure!(
                        !matches!(
                            action,
                            Batch { .. }
                                | Purge { .. }
                                | NotePurge { .. }
                                | EmptyTrash
                                | Setting { .. }
                        ),
                        "Unsupported batch action"
                    );
                    self.apply(action)?;
                }
            }
            JiraUpdate {
                id,
                jira,
                description_md,
            } => {
                self.live(&id)?;
                let t = self.task_mut(&id)?;
                if !description_md.is_empty() {
                    t.description_md = description_md;
                }
                if t.section == "coding" {
                    if !jira.metadata.key.is_empty() {
                        t.ticket_key = Some(jira.metadata.key.to_uppercase());
                    }
                    if !jira.metadata.url.is_empty() {
                        t.jira_url = Some(jira.metadata.url.clone());
                    }
                }
                let next = serde_json::to_value(jira.metadata)?;
                let mut metadata: serde_json::Map<String, Value> = t
                    .jira_json
                    .as_deref()
                    .map(serde_json::from_str)
                    .transpose()?
                    .unwrap_or_default();
                for (k, v) in next.as_object().context("Invalid Jira metadata")? {
                    if !(v.as_str() == Some("") || v.as_array().is_some_and(Vec::is_empty))
                        || !metadata.contains_key(k)
                    {
                        metadata.insert(k.clone(), v.clone());
                    }
                }
                t.jira_json = Some(serde_json::to_string(&metadata)?);
                t.updated_at = stamp;
                crate::jira::insert_steps(self, &id, jira.steps)?;
            }
            TipSave { id, tip } => crate::workspace::save_tip(self, id, tip)?,
            TipState { id, operation } => crate::workspace::tip_state(self, &id, &operation)?,
            ImageAdd {
                id,
                comment,
                mime,
                data_base64,
            } => {
                self.live(&id)?;
                self.local_images.push(LocalImage {
                    id: uuid(),
                    task_id: id,
                    comment_id: comment,
                    note_id: None,
                    mime,
                    data_base64,
                    created_at: stamp,
                });
            }
            ImageRemove { id } => self.local_images.retain(|a| a.id != id),
            NoteTrash { id } => {
                self.live(&id)?;
                let body = std::mem::take(&mut self.task_mut(&id)?.description_md);
                let note = uuid();
                self.trashed_notes.push(TrashedNote {
                    id: note.clone(),
                    task_id: id.clone(),
                    body,
                    deleted_at: stamp,
                });
                for image in self
                    .local_images
                    .iter_mut()
                    .filter(|a| a.task_id == id && a.comment_id.is_none() && a.note_id.is_none())
                {
                    image.note_id = Some(note.clone());
                }
            }
            NoteRestore { id } => {
                let note = self
                    .trashed_notes
                    .iter()
                    .find(|n| n.id == id)
                    .context("Unknown note")?
                    .clone();
                self.live(&note.task_id)?;
                let text = &mut self.task_mut(&note.task_id)?.description_md;
                if !text.is_empty() && !note.body.is_empty() {
                    text.push_str("\n\n");
                }
                text.push_str(&note.body);
                for image in self
                    .local_images
                    .iter_mut()
                    .filter(|a| a.note_id.as_deref() == Some(&id))
                {
                    image.note_id = None;
                }
                self.trashed_notes.retain(|n| n.id != id);
            }
            NotePurge { id } => {
                self.local_images
                    .retain(|a| a.note_id.as_deref() != Some(&id));
                self.trashed_notes.retain(|n| n.id != id);
            }
            PageSave { id, page } => crate::workspace::save_page(self, id, page)?,
            PageDelete { id } => {
                self.custom_page_storage.retain(|row| row.page_id != id);
                self.custom_pages.retain(|page| page.id != id);
            }
            EmptyTrash => crate::workspace::purge(self, true)?,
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
                            | "tray_on_close"
                            | "popup_seconds"
                            | "capture_shortcut"
                            | "quick_actions_shortcut"
                            | "ai_enabled"
                            | "advanced_details"
                            | "reminders_muted"
                    ),
                    "Unknown setting"
                );
                self.settings.insert(key, value);
            }
        }
        self.validate()
    }
}
