use crate::models::*;
use anyhow::{Context, Result};
use serde::{Deserialize, Serialize};

#[derive(Serialize, Deserialize)]
pub struct Attachment {
    pub name: String,
    pub date: String,
    pub author: String,
}
#[derive(Serialize, Deserialize)]
pub struct Feedback {
    pub author: String,
    pub date: String,
    pub body: String,
}
#[derive(Serialize, Deserialize)]
pub struct Jira {
    pub key: String,
    #[serde(default)]
    pub url: String,
    #[serde(default)]
    pub reporter: String,
    #[serde(default)]
    pub fix_version: String,
    pub priority: String,
    pub status: String,
    pub r#type: String,
    pub assignee: String,
    pub sprint: String,
    pub labels: String,
    pub criteria: String,
    pub linked: String,
    pub completion: String,
    pub children: String,
    pub extra: String,
    pub attachments: Vec<Attachment>,
    pub comments: Vec<Feedback>,
}
impl Jira {
    pub fn details(&self) -> String {
        [
            &self.key,
            &self.url,
            &self.reporter,
            &self.fix_version,
            &self.priority,
            &self.status,
            &self.r#type,
            &self.assignee,
            &self.sprint,
            &self.labels,
            &self.criteria,
            &self.linked,
            &self.completion,
            &self.children,
            &self.extra,
        ]
        .into_iter()
        .filter(|v| !v.is_empty())
        .map(String::as_str)
        .collect::<Vec<_>>()
        .join("\n")
    }
}
#[derive(Deserialize)]
pub struct Import {
    pub metadata: Jira,
    pub status: String,
    pub steps: Vec<Step>,
}
#[derive(Deserialize)]
pub struct Step {
    title: String,
    origin: String,
    parent: Option<usize>,
    priority: String,
    status: String,
}
pub fn insert_steps(data: &mut Data, id: &str, steps: Vec<Step>) -> Result<()> {
    // Parent offsets refer only to earlier items from this import, never to arbitrary local IDs.
    let mut ids: Vec<String> = vec![];
    let stamp = now();
    for (index, step) in steps.into_iter().enumerate() {
        let parent_id = step
            .parent
            .map(|i| ids.get(i).cloned().context("Invalid Jira hierarchy"))
            .transpose()?;
        if let Some(previous) = data.subtasks.iter().find(|sub| {
            sub.task_id == id
                && sub.title == step.title
                && sub.origin.as_deref() == Some(&step.origin)
                && sub.parent_id == parent_id
        }) {
            ids.push(previous.id.clone());
            continue;
        }
        let key = uuid();
        data.subtasks.push(Subtask {
            id: key.clone(),
            task_id: id.into(),
            parent_id,
            origin: Some(step.origin),
            title: step.title,
            status: step.status,
            priority: Some(step.priority),
            sort_order: index as f64,
            created_at: stamp.clone(),
            updated_at: stamp.clone(),
        });
        ids.push(key);
    }
    Ok(())
}
