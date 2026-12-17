import { useState } from "react";
import { FileInput, Plus, X } from "lucide-react";
import { useApp } from "../../lib/context";
import {
  groups,
  parseJira,
  priorityOf,
  statusOf,
  suggest,
  type Story,
  type Group,
} from "../../lib/jira";
import {
  active,
  chain,
  titleCase,
  type Section,
  type Task,
} from "../../lib/types";
import { Modal } from "../common/Modal";
import { LinkPicker } from "../tasks/LinkPicker";

const fields = {
  key: "Issue key",
  type: "Type",
  priority: "Priority",
  status: "Status",
  assignee: "Assignee",
  sprint: "Sprint",
  labels: "Labels",
  completion: "Sub-task progress",
};
export function ImportJiraModal() {
  const { data, view, change, modal, go, repo, expand } = useApp();
  const [raw, setRaw] = useState(""),
    [draft, setDraft] = useState<Story>(),
    [section, select] = useState<Section>(
      view === "coding" ? "coding" : "general",
    ),
    [enabled, toggle] = useState<readonly Group[]>(groups),
    [dependency, attach] = useState<Task | null>(),
    [busy, setBusy] = useState(false);
  const close = () => modal(null);
  if (!draft)
    return (
      <Modal title="Import Jira Story" wide close={close}>
        <small>
          Paste a story or part of one in English or German. You can complete
          missing fields in the preview.
        </small>
        <textarea
          rows={15}
          autoFocus
          placeholder="Paste Jira text…"
          value={raw}
          onChange={(e) => setRaw(e.target.value)}
        />
        <footer>
          <button onClick={close}>Cancel</button>
          <button className="primary" onClick={() => setDraft(parseJira(raw))}>
            <FileInput />
            Preview story
          </button>
        </footer>
      </Modal>
    );
  const story = draft;
  const patch = (changes: Partial<Story>) => setDraft({ ...story, ...changes });
  const steps = suggest(story, enabled),
    status = statusOf(story.status, section),
    priority = priorityOf(story.priority);
  const archived = status === "merged" || status === "done";
  const matches = data.tasks.filter((t) => {
    if (!active(t) || t.section !== section || !t.jira_json) return false;
    const key = JSON.parse(t.jira_json).key;
    return key && story.linked.split(/[^\w-]+/).includes(key);
  });
  async function submit() {
    if (busy) return;
    const { title, description, ...metadata } = story;
    setBusy(true);
    const ok = await change(
      {
        kind: "create",
        section,
        title: title.trim() || story.key.trim() || "Untitled Jira story",
        priority,
        repo: section === "coding" ? repo : undefined,
        description_md: description,
        tags: story.labels,
        attach: archived ? undefined : dependency?.id,
        jira: { metadata, status, steps },
      },
      "Jira story imported",
    );
    setBusy(false);
    if (ok) {
      if (dependency && !archived)
        expand(chain(data.tasks, dependency)[0].id, true);
      go(archived ? "archive" : section);
    }
  }
  function area(
    field: "criteria" | "description" | "linked" | "children" | "extra",
    label: string,
    rows = 2,
  ) {
    return (
      <label className="field">
        {label}
        <textarea
          rows={rows}
          value={story[field]}
          onChange={(e) => patch({ [field]: e.target.value })}
        />
      </label>
    );
  }
  return (
    <Modal title="Review Jira Story" close={close} wide>
      <div className="row wrap">
        <div className="seg">
          {(["general", "coding"] as const).map((s) => (
            <button
              key={s}
              aria-pressed={s === section}
              className={s === section ? "selected" : ""}
              onClick={() => {
                select(s);
                attach(undefined);
              }}
            >
              {titleCase(s)}
            </button>
          ))}
        </div>
        <small className="end">
          MintNotes · {titleCase(priority)} · {titleCase(status)}{" "}
          {archived && "· Archive"}
        </small>
      </div>
      <label className="field">
        Title
        <input
          autoFocus
          placeholder={story.key || "Untitled Jira story"}
          value={story.title}
          onChange={(e) => patch({ title: e.target.value })}
        />
      </label>
      <div className="jira-grid">
        {(Object.keys(fields) as (keyof typeof fields)[]).map((key) => (
          <label key={key} className="field">
            {fields[key]}
            <input
              value={story[key]}
              onChange={(e) => patch({ [key]: e.target.value })}
            />
          </label>
        ))}
      </div>
      {area("description", "Description", 7)}
      {area("criteria", "Acceptance criteria")}
      {area("linked", "Linked items")}
      {!archived && (
        <div className="stack tight">
          <div className="row wrap">
            <button
              onClick={() =>
                attach(dependency === undefined ? null : undefined)
              }
            >
              {dependency
                ? "Remove dependency"
                : dependency === null
                  ? "Cancel"
                  : "Link after local task"}
            </button>
            {dependency ? (
              <span className="clip">{dependency.title}</span>
            ) : (
              matches.map((t) => (
                <button key={t.id} className="clip" onClick={() => attach(t)}>
                  After {t.title}
                </button>
              ))
            )}
          </div>
          {dependency === null && (
            <LinkPicker section={section} choose={attach} />
          )}
        </div>
      )}
      {area("children", "Jira sub-tasks")}
      <div className="stack tight">
        <div className="row">
          <h3>Attachments · {story.attachments.length}</h3>
          <button
            className="quiet end"
            onClick={() =>
              patch({
                attachments: [
                  ...story.attachments,
                  { name: "", date: "", author: "" },
                ],
              })
            }
          >
            <Plus />
            Add row
          </button>
        </div>
        {story.attachments.map((a, i) => (
          <div key={i} className="row attachment">
            {(["name", "date", "author"] as const).map((k) => (
              <input
                key={k}
                aria-label={"Attachment " + k}
                placeholder={
                  { name: "Name", date: "Added on", author: "Added by" }[k]
                }
                value={a[k]}
                onChange={(e) =>
                  patch({
                    attachments: story.attachments.map((v, j) =>
                      i === j ? { ...v, [k]: e.target.value } : v,
                    ),
                  })
                }
              />
            ))}
            <button
              className="icon"
              aria-label="Remove attachment"
              onClick={() =>
                patch({
                  attachments: story.attachments.filter((_, j) => i !== j),
                })
              }
            >
              <X />
            </button>
          </div>
        ))}
      </div>
      <div className="stack tight">
        <div className="row">
          <h3>Comments · {story.comments.length}</h3>
          <button
            className="quiet end"
            onClick={() =>
              patch({
                comments: [
                  ...story.comments,
                  { author: "", date: "", body: "" },
                ],
              })
            }
          >
            <Plus />
            Add comment
          </button>
        </div>
        {story.comments.map((c, i) => {
          const update = (key: keyof typeof c, value: string) =>
            patch({
              comments: story.comments.map((v, j) =>
                i === j ? { ...v, [key]: value } : v,
              ),
            });
          return (
            <div className="panel stack tight" key={i}>
              <div className="row">
                <input
                  aria-label="Comment author"
                  placeholder="Author"
                  value={c.author}
                  onChange={(e) => update("author", e.target.value)}
                />
                <input
                  aria-label="Comment date"
                  placeholder="Date"
                  value={c.date}
                  onChange={(e) => update("date", e.target.value)}
                />
                <button
                  className="icon"
                  aria-label="Remove comment"
                  onClick={() =>
                    patch({
                      comments: story.comments.filter((_, j) => i !== j),
                    })
                  }
                >
                  <X />
                </button>
              </div>
              <textarea
                aria-label="Feedback"
                rows={6}
                value={c.body}
                onChange={(e) => update("body", e.target.value)}
              />
            </div>
          );
        })}
      </div>
      {story.extra !== "" && area("extra", "Other pasted text")}
      <div className="panel stack">
        <h3>Suggested subtasks · {steps.length}</h3>
        <div className="row wrap">
          {groups.map((g) => (
            <label key={g}>
              <input
                type="checkbox"
                checked={enabled.includes(g)}
                onChange={(e) =>
                  toggle(
                    e.target.checked
                      ? [...enabled, g]
                      : enabled.filter((v) => v !== g),
                  )
                }
              />
              {g}
            </label>
          ))}
        </div>
        <div className="step-preview">
          {steps.map((s, i) => {
            let depth = 0,
              p = s.parent;
            while (p !== null) {
              depth++;
              p = steps[p].parent;
            }
            return (
              <div
                className="row"
                key={i}
                style={{ paddingLeft: Math.min(8, depth) * 15 }}
              >
                <span className="grow">
                  {depth > 0 ? "↳ " : ""}
                  {s.title}
                </span>
                <small>
                  {titleCase(s.priority)} · {titleCase(s.status)}
                </small>
              </div>
            );
          })}
        </div>
      </div>
      <details>
        <summary>Original paste</summary>
        <pre className="preserve">{raw}</pre>
      </details>
      <footer>
        <button onClick={() => setDraft(undefined)}>Back to paste</button>
        <button className="primary" disabled={busy} onClick={submit}>
          Import story · {steps.length} subtasks
        </button>
      </footer>
    </Modal>
  );
}
