import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowUpRight, ClipboardPaste, Lightbulb } from "lucide-react";
import { useApp } from "../../lib/context";
import {
  groups,
  priorityOf,
  statusOf,
  suggest,
  type Group,
  type Story,
} from "../../lib/jira";
import { classifyComments, feedbackThread } from "../../lib/reviewImport";
import {
  matchTicket,
  readPaste,
  type Paste,
  type PasteKind,
} from "../../lib/smartPaste";
import { hashThread, type Thread } from "../../lib/prCommentParser";
import { extractTips, repeatedTip, tipFor } from "../../lib/tips";
import {
  active,
  taskTicket,
  type Action,
  type Task,
  type TipInput,
} from "../../lib/types";
import { Modal } from "../common/Modal";
import { AgentReview } from "../layout/AgentModal";
import type { ParsedPaste } from "../../lib/smartPaste.worker";

const metadata = {
  key: "Ticket key",
  url: "Jira URL",
  type: "Type",
  priority: "Priority",
  status: "Status",
  assignee: "Assignee",
  reporter: "Reporter",
  sprint: "Sprint",
  labels: "Labels",
  fix_version: "Fix version",
  completion: "Sub-task progress",
};
const blank = { html: "", text: "" };
const categories = [
  "PR Review",
  "Jira",
  "Code Style",
  "Validation",
  "Workflow",
];

export function SmartPasteModal({ task }: { task?: Task }) {
  const { data, change, modal, open, go } = useApp();
  const [parsed, setParsed] = useState<ParsedPaste>();
  const worker = useRef<Worker | undefined>(undefined);
  const [limit, setLimit] = useState(30);
  const [raw, setRaw] = useState("");
  const [kind, setKind] = useState<PasteKind>("PR Comments");
  const [story, setStory] = useState<Story>();
  const [target, setTarget] = useState(
    task?.section === "coding" ? task.id : "",
  );
  const [title, setTitle] = useState("");
  const [key, setKey] = useState("");
  const [selected, setSelected] = useState<Record<number, boolean>>({});
  const [edited, setEdited] = useState<Record<number, string>>({});
  const [tipDraft, setTipDraft] = useState<Record<string, TipInput | null>>({});
  const [dependency, setDependency] = useState("");
  const [enabled, setEnabled] = useState<readonly Group[]>(groups);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [warning, setWarning] = useState("");
  const aiEnabled = !!data.settings.ai_enabled;
  const candidates = data.tasks.filter(
    (t) => active(t) && t.section === "coding",
  );
  const existing = candidates.find((t) => t.id === target);
  const close = () => modal(null);
  function parse(paste: Paste) {
    setLoading(true);
    setWarning("");
    setRaw(paste.text);
    if (!paste.text.trim() && !paste.html.trim()) {
      setWarning(
        "Clipboard is empty. Paste review comments or a Jira story below.",
      );
      setLoading(false);
      return;
    }
    worker.current?.terminate();
    const job = new Worker(
      new URL("../../lib/smartPaste.worker.ts", import.meta.url),
      { type: "module" },
    );
    worker.current = job;
    job.onmessage = ({
      data: result,
    }: MessageEvent<ParsedPaste | { error: string }>) => {
      if (worker.current !== job) return;
      job.terminate();
      worker.current = undefined;
      setLoading(false);
      if ("error" in result) {
        setWarning(result.error);
        return;
      }
      const draft = result.story;
      const matched =
        task?.section === "coding"
          ? task
          : matchTicket(
              candidates,
              result.ticketKeys,
              draft.title,
              result.prUrl,
            );
      setTarget(matched?.id ?? "");
      setParsed(result);
      setStory(draft);
      setKind(
        result.kind === "AI Actions" && !aiEnabled
          ? "PR Comments"
          : result.kind,
      );
      setRaw(result.text || result.storyText);
      setTitle(
        result.kind === "Jira Story" ? draft.title : result.visibleTitle || "",
      );
      setKey(
        draft.key || result.ticketKeys.find((v) => v.startsWith("XIVY-")) || "",
      );
      setSelected({});
      setEdited({});
      setTipDraft({});
      setLimit(30);
    };
    job.onerror = () => {
      if (worker.current !== job) return;
      job.terminate();
      worker.current = undefined;
      setLoading(false);
      setWarning(
        "Could not parse clipboard content. The original text is still available.",
      );
    };
    job.postMessage({ paste, existingUrl: task?.pr_url ?? task?.jira_url });
  }
  function read() {
    setLoading(true);
    readPaste()
      .then(parse)
      .catch(() => {
        setLoading(false);
        setWarning("Paste into the text box, then choose Detect content.");
      });
  }
  useEffect(() => {
    read();
    return () => {
      worker.current?.terminate();
      worker.current = undefined;
    };
  }, []);
  const threads = useMemo<Thread[]>(() => {
    if (!parsed) return [];
    if (kind === "Jira Story")
      return (
        story?.comments
          .filter((c) => c.body.trim())
          .map((c) => feedbackThread(c)) ?? []
      );
    return parsed.comments;
  }, [parsed, kind, story?.comments]);
  const rows = useMemo(
    () =>
      classifyComments(
        threads,
        data.review_comments.filter((c) => c.task_id === target),
      ),
    [threads, data.review_comments, target],
  );
  const checked = (i: number) => selected[i] ?? rows[i].state === "New";
  const tips = useMemo(
    () =>
      rows.flatMap((row, i) =>
        row.state === "Already imported"
          ? []
          : extractTips(row.thread).map((tip, j) => ({
              i,
              key: `${i}:${j}`,
              tip,
            })),
      ),
    [rows],
  );
  const addedTips = Object.entries(tipDraft)
    .filter(([k, v]) => k.endsWith(":manual") && v !== null)
    .map(([k, tip]) => ({ i: Number(k.split(":")[0]), key: k, tip: tip! }));
  const tipsToShow = [...tips, ...addedTips];
  const steps = story && kind === "Jira Story" ? suggest(story, enabled) : [];
  const field = (name: keyof Story, label: string, area = false) => {
    if (
      !story ||
      typeof story[name] !== "string" ||
      (!story[name] && name !== "title")
    )
      return null;
    return (
      <label className="field" key={name}>
        {label}
        {area ? (
          <textarea
            rows={name === "description" ? 5 : 2}
            value={String(story[name])}
            onChange={(e) => setStory({ ...story, [name]: e.target.value })}
          />
        ) : (
          <input
            value={String(story[name])}
            onChange={(e) => setStory({ ...story, [name]: e.target.value })}
          />
        )}
      </label>
    );
  };
  async function apply() {
    if (!parsed || busy) return;
    const jira = kind === "Jira Story" ? story : undefined;
    const ticket = jira?.key.trim() || key.trim();
    const taskTitle = (jira?.title || title || ticket).trim();
    if (!existing && !taskTitle) {
      setWarning("Select a Coding ticket or enter a title for the new one.");
      return;
    }
    const id = existing?.id ?? crypto.randomUUID();
    const actions: Action[] = [];
    const description = jira?.description ?? "";
    const status = jira ? statusOf(jira.status, "coding") : "open";
    const metadata = jira
      ? (({ title: _title, description: _description, ...value }) => value)(
          jira,
        )
      : undefined;
    const jiraImport = metadata ? { metadata, status, steps } : undefined;
    if (!existing) {
      actions.push({
        kind: "create",
        section: "coding",
        request_id: id,
        title: taskTitle,
        priority: priorityOf(jira?.priority ?? ""),
        description_md: description,
        ticket_key: ticket || undefined,
        pr_url: parsed.prUrl || undefined,
        jira_url: jira?.url || parsed.jiraUrl || undefined,
        attach: dependency || undefined,
        jira: jiraImport ? { ...jiraImport, status: "open" } : undefined,
      });
    } else if (jiraImport) {
      actions.push({
        kind: "jira_update",
        id,
        jira: jiraImport,
        description_md: description,
      });
    }
    const comments = rows.flatMap((row, i) => {
      if (row.state === "Already imported" || !checked(i)) return [];
      if (edited[i] === undefined) return [row.thread];
      const item = { ...row.thread, body: edited[i] };
      item.dedupeHash = hashThread(item);
      return [item];
    });
    const round =
      Math.max(
        0,
        ...data.review_rounds
          .filter((r) => r.task_id === id)
          .map((r) => r.round_number),
      ) + 1;
    if (comments.length || (existing && (parsed.prUrl || parsed.jiraUrl)))
      actions.push({
        kind: "review",
        id,
        round,
        comments,
        pr_url: parsed.prUrl || undefined,
        jira_url: jira?.url || parsed.jiraUrl || undefined,
      });
    for (const entry of tipsToShow) {
      const tip =
        tipDraft[entry.key] === undefined ? entry.tip : tipDraft[entry.key];
      if (!tip || (entry.key.endsWith(":manual") ? false : !checked(entry.i)))
        continue;
      const row = rows[entry.i];
      const body = edited[entry.i];
      const commentHash =
        body === undefined
          ? row.thread.dedupeHash
          : hashThread({ ...row.thread, body });
      const prior = repeatedTip(tip, data.tips);
      actions.push({
        kind: "tip_save",
        tip: {
          ...tip,
          source_task_id: id,
          source_comment_id: row.old?.id,
          source_comment_hash: commentHash,
          source_key: `${id}:${row.thread.externalId ?? commentHash}`,
          dedupe_hash: prior?.dedupe_hash ?? tip.dedupe_hash,
        },
      });
    }
    if (!existing && jiraImport && status !== "open")
      actions.push({ kind: "status", id, status });
    if (!actions.length) {
      close();
      return;
    }
    setBusy(true);
    if (
      await change(
        { kind: "batch", actions },
        `${comments.length} comment${comments.length === 1 ? "" : "s"} imported`,
      )
    ) {
      go(status === "merged" && !existing ? "archive" : "coding");
      open({ id });
      close();
    }
    setBusy(false);
  }
  const counts = (state: (typeof rows)[number]["state"]) =>
    rows.filter((r) => r.state === state).length;
  return (
    <Modal title="Smart Paste" close={close} wide>
      <div className="row wrap paste-controls">
        {parsed && (
          <span className="pill detection">
            Detected ·{" "}
            {parsed.kind === "AI Actions" && !aiEnabled ? "Text" : parsed.kind}
          </span>
        )}
        {parsed && (
          <div className="seg" aria-label="Content type">
            {(
              [
                "PR Comments",
                "Jira Story",
                ...(aiEnabled ? ["AI Actions"] : []),
              ] as PasteKind[]
            ).map((item) => (
              <button
                key={item}
                className={item === kind ? "selected" : ""}
                onClick={() => {
                  setKind(item);
                  setSelected({});
                  setEdited({});
                  setTipDraft({});
                }}
              >
                {item}
              </button>
            ))}
          </div>
        )}
        <button className="quiet end" onClick={read}>
          <ClipboardPaste />
          Paste from Clipboard
        </button>
      </div>
      {loading && <p aria-live="polite">Reading clipboard…</p>}
      {warning && (
        <p role="status" className="banner">
          {warning}
        </p>
      )}
      {!parsed && !loading && (
        <>
          <textarea
            autoFocus
            rows={10}
            placeholder="Paste copied content here"
            value={raw}
            onChange={(e) => setRaw(e.target.value)}
            onPaste={(e) => {
              const html = e.clipboardData.getData("text/html");
              if (html) {
                e.preventDefault();
                parse({ html, text: e.clipboardData.getData("text/plain") });
              }
            }}
          />
          <footer>
            <button
              className="primary"
              onClick={() => parse({ ...blank, text: raw })}
            >
              Detect content
            </button>
          </footer>
        </>
      )}
      {parsed && kind === "AI Actions" && aiEnabled && (
        <AgentReview initial={raw} close={close} />
      )}
      {parsed && kind !== "AI Actions" && (
        <>
          <div className="row wrap paste-target">
            <label className="row">
              Import to{" "}
              <select
                aria-label="Import target"
                value={target}
                onChange={(e) => {
                  setTarget(e.target.value);
                  setSelected({});
                }}
              >
                <option value="">New Coding ticket</option>
                {candidates.map((t) => (
                  <option key={t.id} value={t.id}>
                    {[taskTicket(t), t.title].filter(Boolean).join(" · ")}
                  </option>
                ))}
              </select>
            </label>
            {parsed.prUrl && (
              <span className="pill" title={parsed.prUrl}>
                PR link <ArrowUpRight />
              </span>
            )}
            {parsed.jiraUrl && (
              <span className="pill" title={parsed.jiraUrl}>
                Jira link <ArrowUpRight />
              </span>
            )}
          </div>
          {!existing && kind !== "Jira Story" && (
            <div className="row">
              <input
                aria-label="New ticket key"
                placeholder="XIVY-12345"
                value={key}
                onChange={(e) => setKey(e.target.value)}
              />
              <input
                className="grow"
                aria-label="New ticket title"
                placeholder="Ticket title"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
              />
            </div>
          )}
          {kind === "Jira Story" && story && (
            <>
              {field("title", "Title")}
              <div className="jira-grid">
                {Object.entries(metadata).map(([k, v]) =>
                  field(k as keyof typeof metadata, v),
                )}
              </div>
              {field("description", "Description", true)}
              {field("criteria", "Acceptance criteria", true)}
              {field("linked", "Linked issues", true)}
              {field("children", "Jira sub-tasks", true)}
              {story.attachments.length > 0 && (
                <div className="panel stack tight">
                  <h3>Attachments · {story.attachments.length}</h3>
                  {story.attachments.map((item, i) => (
                    <div className="row attachment" key={i}>
                      {(["name", "date", "author"] as const).map((prop) => (
                        <input
                          key={prop}
                          aria-label={`Attachment ${prop}`}
                          placeholder={prop}
                          value={item[prop]}
                          onChange={(e) =>
                            setStory({
                              ...story,
                              attachments: story.attachments.map((value, j) =>
                                j === i
                                  ? { ...value, [prop]: e.target.value }
                                  : value,
                              ),
                            })
                          }
                        />
                      ))}
                    </div>
                  ))}
                </div>
              )}
              <div className="panel stack tight">
                <h3>Suggested subtasks · {steps.length}</h3>
                <div className="row wrap">
                  {groups.map((group) => (
                    <label key={group}>
                      <input
                        type="checkbox"
                        checked={enabled.includes(group)}
                        onChange={(e) =>
                          setEnabled(
                            e.target.checked
                              ? [...enabled, group]
                              : enabled.filter((v) => v !== group),
                          )
                        }
                      />
                      {group}
                    </label>
                  ))}
                </div>
                <div className="step-preview">
                  {steps.map((step, i) => (
                    <div key={i} className="row">
                      <span>
                        {step.parent !== null ? "↳ " : ""}
                        {step.title}
                      </span>
                      <small className="end">{step.priority}</small>
                    </div>
                  ))}
                </div>
              </div>
              {data.settings.advanced_details &&
                !existing &&
                candidates.length > 0 && (
                  <label className="field">
                    Link after local ticket
                    <select
                      value={dependency}
                      onChange={(e) => setDependency(e.target.value)}
                    >
                      <option value="">No dependency</option>
                      {[...candidates]
                        .sort(
                          (a, b) =>
                            Number(
                              story.linked.includes(taskTicket(b) ?? " "),
                            ) -
                            Number(story.linked.includes(taskTicket(a) ?? " ")),
                        )
                        .map((candidate) => (
                          <option key={candidate.id} value={candidate.id}>
                            {[taskTicket(candidate), candidate.title]
                              .filter(Boolean)
                              .join(" · ")}
                          </option>
                        ))}
                    </select>
                  </label>
                )}
              {!!story.extra && (
                <details>
                  <summary>Unparsed Jira text</summary>
                  {field("extra", "Unparsed text", true)}
                </details>
              )}
            </>
          )}
          <div className="row comment-summary">
            <h3>Comment preview</h3>
            <strong className="end">
              {counts("New")} new · {counts("Already imported")} already
              imported · {counts("Updated / Similar")} updated
            </strong>
          </div>
          {rows.slice(0, limit).map((row, i) => (
            <details
              key={i}
              className={`paste-comment ${row.state === "Already imported" ? "already" : ""}`}
              open={row.state !== "Already imported" || undefined}
            >
              <summary>
                <span
                  className={`pill ${row.state === "New" ? "merge-ready" : row.state === "Updated / Similar" ? "needs-action" : ""}`}
                >
                  {row.state}
                </span>
                <span>
                  {[
                    row.thread.filePath &&
                      `${row.thread.filePath}:${row.thread.lineStart ?? ""}`,
                    row.thread.reviewer,
                    row.reason,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              </summary>
              <div className="row">
                <label>
                  <input
                    type="checkbox"
                    checked={checked(i)}
                    disabled={row.state === "Already imported"}
                    onChange={(e) =>
                      setSelected({ ...selected, [i]: e.target.checked })
                    }
                  />
                  {row.state === "Updated / Similar"
                    ? "Update saved comment"
                    : "Import comment"}
                </label>
                <small className="end">{row.thread.date}</small>
                <button
                  className="icon quiet"
                  title="Save as Tip"
                  aria-label="Save as Tip"
                  onClick={() =>
                    setTipDraft({
                      ...tipDraft,
                      [`${i}:manual`]: tipFor(edited[i] ?? row.thread.body, {
                        reviewer: row.thread.reviewer,
                        date: row.thread.date,
                        type: row.thread.sourceType,
                        hash: row.thread.dedupeHash,
                      }),
                    })
                  }
                >
                  <Lightbulb />
                </button>
              </div>
              {row.state === "Updated / Similar" && row.old && (
                <div className="diff-field">
                  <small>Saved comment</small>
                  <del className="preserve">{row.old.body}</del>
                </div>
              )}
              <textarea
                rows={Math.min(
                  7,
                  Math.max(
                    2,
                    (edited[i] ?? row.thread.body).split("\n").length,
                  ),
                )}
                aria-label="Comment body"
                readOnly={row.state === "Already imported"}
                value={edited[i] ?? row.thread.body}
                onChange={(e) => setEdited({ ...edited, [i]: e.target.value })}
              />
            </details>
          ))}
          {rows.length > limit && (
            <button onClick={() => setLimit(limit + 30)}>
              Show 30 more comments
            </button>
          )}
          {tipsToShow.length > 0 && (
            <section className="panel stack">
              <h3>Tips &amp; Suggestions Detected</h3>
              <datalist id="paste-tip-categories">
                {categories.map((value) => (
                  <option key={value}>{value}</option>
                ))}
              </datalist>
              {tipsToShow.slice(0, limit).map((entry) => {
                const item = tipDraft[entry.key] ?? entry.tip;
                const repeat = repeatedTip(item, data.tips);
                const patch = (diff: Partial<TipInput>) =>
                  setTipDraft({
                    ...tipDraft,
                    [entry.key]: { ...item, ...diff },
                  });
                return (
                  <div key={entry.key} className="tip-preview stack tight">
                    <div className="row">
                      <label>
                        <input
                          type="checkbox"
                          checked={tipDraft[entry.key] !== null}
                          onChange={(e) =>
                            setTipDraft({
                              ...tipDraft,
                              [entry.key]: e.target.checked ? item : null,
                            })
                          }
                        />
                        {repeat
                          ? `Count repeat ×${repeat.seen_count + 1}`
                          : "Save tip"}
                      </label>
                      <small className="end">{item.author}</small>
                    </div>
                    <input
                      aria-label="Tip title"
                      value={item.title}
                      onChange={(e) => patch({ title: e.target.value })}
                    />
                    <textarea
                      aria-label="Tip body"
                      rows={2}
                      value={item.body}
                      onChange={(e) => patch({ body: e.target.value })}
                    />
                    <div className="row">
                      <input
                        list="paste-tip-categories"
                        aria-label="Tip category"
                        value={item.category}
                        onChange={(e) => patch({ category: e.target.value })}
                      />
                      <input
                        aria-label="Tip date"
                        value={item.tip_date ?? ""}
                        onChange={(e) => patch({ tip_date: e.target.value })}
                      />
                    </div>
                  </div>
                );
              })}
            </section>
          )}
          <details className="raw-paste">
            <summary>Original paste</summary>
            <textarea
              rows={7}
              aria-label="Original paste"
              value={raw}
              onChange={(e) => setRaw(e.target.value)}
            />
            <button onClick={() => parse({ ...blank, text: raw })}>
              Detect content again
            </button>
          </details>
          <footer>
            <button onClick={close}>Cancel</button>
            <button className="primary" disabled={busy} onClick={apply}>
              Import{" "}
              {
                rows.filter(
                  (r, i) => r.state !== "Already imported" && checked(i),
                ).length
              }{" "}
              comments{kind === "Jira Story" ? " & Jira details" : ""}
            </button>
          </footer>
        </>
      )}
    </Modal>
  );
}
