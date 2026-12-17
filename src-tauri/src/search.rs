use crate::models::{today, Opt};
use anyhow::Result;
use rusqlite::{params_from_iter, Connection};
use serde_json::{json, Value};
use std::borrow::Cow;
use unicode_normalization::{char::is_combining_mark, UnicodeNormalization};

fn fold(text: &str) -> String {
    text.nfc()
        .collect::<String>()
        .to_lowercase()
        .replace('ä', "ae")
        .replace('ö', "oe")
        .replace('ü', "ue")
        .replace('ß', "ss")
        .nfd()
        .filter(|c| !is_combining_mark(*c))
        .collect()
}

// One insertion, deletion, substitution or adjacent transposition.
fn typo(a: &str, b: &str) -> bool {
    if a.len() < 4 || a.len().abs_diff(b.len()) > 1 || !a.is_ascii() || !b.is_ascii() {
        return false;
    }
    let (a, b) = if a.len() >= b.len() {
        (a.as_bytes(), b.as_bytes())
    } else {
        (b.as_bytes(), a.as_bytes())
    };
    let i = a.iter().zip(b).take_while(|(x, y)| x == y).count();
    if i == b.len() {
        return true;
    }
    if a.len() != b.len() {
        return a[i + 1..] == b[i..];
    }
    a[i + 1..] == b[i + 1..]
        || (i + 1 < a.len() && a[i] == b[i + 1] && a[i + 1] == b[i] && a[i + 2..] == b[i + 2..])
}

// Expand against distinct FTS terms, never the much larger task bodies.
// MATCH still operates on the original text so snippets retain their spelling.
fn expression(db: &Connection, words: &[String]) -> Result<String> {
    let mut choices: Vec<Vec<(u8, String)>> = vec![Vec::new(); words.len()];
    if words.iter().any(|w| w.len() >= 2) {
        let mut query = db.prepare("SELECT term FROM search_terms")?;
        let mut rows = query.query([])?;
        while let Some(row) = rows.next()? {
            let raw = row.get_ref(0)?.as_str()?;
            if raw.len() > 256 {
                continue;
            }
            let term = if raw.is_ascii() {
                Cow::Borrowed(raw)
            } else {
                Cow::Owned(fold(raw))
            };
            for (word, options) in words.iter().zip(&mut choices) {
                if raw.starts_with(word) {
                    continue;
                }
                let score = if term.starts_with(word) {
                    0
                } else if word.len() >= 3 && term.contains(word) {
                    1
                } else if typo(word, &term) {
                    2
                } else {
                    continue;
                };
                if options.len() < 24 || score < options.last().unwrap().0 {
                    options.push((score, raw.to_owned()));
                    options.sort_by_key(|p| p.0);
                    options.truncate(24);
                }
            }
        }
    }
    Ok(words
        .iter()
        .zip(choices)
        .map(|(w, options)| {
            let mut clause = format!("(\"{w}\"*");
            for (_, term) in options {
                clause.push_str(&format!(" OR \"{term}\""));
            }
            clause + ")"
        })
        .collect::<Vec<_>>()
        .join(" AND "))
}

pub fn search(db: &Connection, query: &str) -> Result<Vec<Value>> {
    let mut words = vec![];
    let mut conditions = vec![];
    let mut values = vec![today()];
    // Only fixed SQL fragments are interpolated. Filter values are bound.
    for token in query.to_lowercase().split_whitespace().take(64) {
        let (key, value) = token.split_once(':').unwrap_or(("", ""));
        let condition = match (key, value) {
            ("in", "archive") => "s.scope IN ('archive','recurring_log')",
            ("in", "tips") => "s.scope='tips'",
            ("in", "trash") => "s.scope='trash'",
            ("in", "general" | "coding") => {
                values.push(value.to_owned());
                "t.section=?"
            }
            ("status", v) if !v.is_empty() => {
                let status = v.replace('-', "_");
                if status == "working" { "t.section='coding' AND t.status IN ('open','in_progress')" } else {
                    values.push(match status.as_str() { "review" => "in_pr_review".into(), "archive" => "merged".into(), _ => status });
                    "t.status=?"
                }
            }
            ("prio", v) if !v.is_empty() => {
                values.push(if v == "high" { "important" } else { v }.to_owned());
                "t.priority=?"
            }
            ("has", "comment") =>
                "(EXISTS(SELECT 1 FROM review_comments WHERE task_id=t.id)
                  OR EXISTS(SELECT 1 FROM review_rounds WHERE task_id=t.id AND summary_body!='')
                  OR json_array_length(t.jira_json,'$.comments')>0)",
            ("has", "subtask") => "EXISTS(SELECT 1 FROM subtasks WHERE task_id=t.id)",
            ("due", "today") => "coalesce(t.next_due,t.due_date)=?1",
            ("due", "overdue") =>
                "(coalesce(t.next_due,t.due_date)<?1 OR
                  (coalesce(t.next_due,t.due_date)=?1 AND t.due_time<strftime('%H:%M','now','localtime')))",
            ("is", "recurring") => "t.recur_rule_json IS NOT NULL",
            _ => {
                words.extend(
                    fold(token)
                        .split(|c: char| !c.is_alphanumeric())
                        .filter(|s| !s.is_empty())
                        .take(32)
                        .map(str::to_owned),
                );
                continue;
            }
        };
        conditions.push(condition);
    }
    words.truncate(32);
    let (snippet, sort) = if words.is_empty() {
        if conditions.is_empty() {
            return Ok(vec![]);
        }
        conditions.push("s.entity_type IN ('task','tip','page','trashed_note')");
        ("substr(s.content,1,160)", "t.updated_at DESC")
    } else {
        conditions.push("search_index MATCH ?");
        values.push(expression(db, &words)?);
        ("snippet(search_index,6,char(1),char(2),'…',24)", "rank")
    };
    if !query
        .split_whitespace()
        .any(|part| part.eq_ignore_ascii_case("in:trash"))
    {
        conditions.push("s.scope!='trash'");
    }
    let sql = format!(
        "SELECT s.task_id,s.entity_type,s.entity_id,s.label,s.reviewer,{snippet},
        CASE WHEN s.scope='upcoming' AND t.next_due<=?1 THEN 'active' ELSE s.scope END
        FROM search_index s LEFT JOIN tasks t ON t.id=s.task_id
        WHERE {} ORDER BY {sort} LIMIT 100",
        conditions.join(" AND ")
    );
    let mut q = db.prepare(&sql)?;
    let matches = q.query_map(params_from_iter(values), |r| {
        Ok(json!({
            "task_id": r.get::<_, String>(0)?,
            "entity_type": r.get::<_, String>(1)?,
            "entity_id": r.get::<_, String>(2)?,
            "label": r.get::<_, String>(3)?,
            "reviewer": r.get::<_, Opt>(4)?,
            "snippet": r.get::<_, String>(5)?,
            "scope": r.get::<_, String>(6)?
        }))
    })?;
    Ok(matches.collect::<rusqlite::Result<_>>()?)
}
