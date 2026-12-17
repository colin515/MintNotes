import { useState } from "react";
import { Plus, Pin, CircleDot } from "lucide-react";
import { useApp } from "../../lib/context";
import {
  reviewStates,
  titleCase,
  unique,
  type Review,
  type Task,
} from "../../lib/types";
import { InlineTitle } from "../common/InlineTitle";
import { PillDropdown } from "../common/PillDropdown";
import { DiffCodeBlock } from "./DiffCodeBlock";
const closed = (c: Review) =>
  c.status === "resolved" || c.status === "wont_fix";
function Comment({
  c,
  locked,
  match,
}: {
  c: Review;
  locked: boolean;
  match?: string;
}) {
  const { change } = useApp(),
    [reason, set] = useState<string>();
  const base = { kind: "comment" as const, id: c.task_id, comment: c.id };
  const cycle = () =>
    change(
      {
        ...base,
        status: reviewStates[(reviewStates.indexOf(c.status) + 1) % 3],
      },
      "Comment updated",
    );
  return (
    <article
      className="panel stack tight"
      data-entity={c.id}
      tabIndex={0}
      onKeyDown={(e) => {
        if (!locked && e.target === e.currentTarget && e.code === "Space") {
          e.preventDefault();
          cycle();
        }
      }}
    >
      <div className="row wrap">
        {c.file_name && (
          <span className="tag" title={c.file_path}>
            {c.file_name}
            {c.line_start
              ? ":L" + c.line_start + (c.line_end ? "–" + c.line_end : "")
              : ""}
          </span>
        )}
        {c.reviewer && <span className="badge">{c.reviewer}</span>}
        {!!c.is_outdated && <span className="badge stale">Outdated</span>}
        {locked ? (
          <span className={"pill " + c.status}>{titleCase(c.status)}</span>
        ) : (
          <>
            <button
              className="icon"
              title="Cycle comment status"
              aria-label="Cycle comment status"
              onClick={cycle}
            >
              <CircleDot />
            </button>
            <PillDropdown
              options={reviewStates}
              value={c.status}
              onChange={(v) => {
                if (v === "wont_fix") set("");
                else {
                  set(undefined);
                  change({ ...base, status: v }, "Comment updated");
                }
              }}
            />
          </>
        )}
      </div>
      <InlineTitle
        readOnly={locked}
        value={c.title}
        save={(title) => change({ ...base, title }, "Comment updated")}
      />
      {c.body && <p className="preserve">{c.body}</p>}
      {c.suggestion_arrow && (
        <span className="tag arrow">→ {c.suggestion_arrow}</span>
      )}
      {c.wont_fix_reason && <p>Reason • {c.wont_fix_reason}</p>}
      {reason !== undefined && (
        <div className="row">
          <input
            value={reason}
            autoFocus
            onChange={(e) => set(e.target.value)}
            placeholder="Reason for closing"
          />
          <button onClick={() => set(undefined)}>Cancel</button>
          <button
            disabled={!reason.trim()}
            onClick={() => {
              change({ ...base, status: "wont_fix", reason }, "Comment closed");
              set(undefined);
            }}
          >
            Save
          </button>
        </div>
      )}
      <DiffCodeBlock c={c} show={match === c.id} />
    </article>
  );
}
export function PrReviewSection({
  task,
  locked,
  match,
}: {
  task: Task;
  locked: boolean;
  match?: string;
}) {
  const { data, modal, status } = useApp(),
    [byFile, set] = useState(true);
  const rounds = data.review_rounds
    .filter((r) => r.task_id === task.id)
    .sort((a, b) => b.round_number - a.round_number);
  const all = data.review_comments.filter((c) => c.task_id === task.id);
  const card = (c: Review) => (
    <Comment key={c.id} c={c} locked={locked} match={match} />
  );
  if (!rounds.length && (locked || task.status !== "in_pr_review")) return null;
  return (
    <section className="stack">
      <h2>PR Review</h2>
      {!locked && (
        <div className="row wrap">
          <button
            className="primary"
            onClick={() => modal({ type: "import", task })}
          >
            <Plus />
            Import PR Comments <kbd>I</kbd>
          </button>
          <button onClick={() => modal({ type: "manual", task })}>
            <Plus />
            Add Comment
          </button>
        </div>
      )}
      {!!all.length && (
        <div className="seg">
          <button
            className={byFile ? "selected" : ""}
            onClick={() => set(true)}
          >
            By file
          </button>
          <button
            className={!byFile ? "selected" : ""}
            onClick={() => set(false)}
          >
            Open first
          </button>
        </div>
      )}
      {!locked &&
        !task.depends_on_id &&
        all.length > 0 &&
        all.every(closed) &&
        task.status === "in_pr_review" && (
          <button
            className="primary"
            onClick={() => status(task, "ready_for_merge")}
          >
            All resolved → Move to Ready for Merge
          </button>
        )}
      {rounds.map((r) => {
        const comments = all
          .filter((c) => c.round_id === r.id)
          .sort((a, b) => (a.line_start ?? 0) - (b.line_start ?? 0));
        const done = comments.filter(closed);
        return (
          <div key={r.id} className="stack">
            <h3>Round {r.round_number}</h3>
            {r.summary_body && (
              <div data-entity={r.id} className="banner">
                <strong className="row">
                  <Pin />
                  Reviewer Summary {r.reviewer}
                </strong>
                <p className="preserve">{r.summary_body}</p>
              </div>
            )}
            {byFile ? (
              unique(comments.map((c) => c.file_path || " ")).map((file) => (
                <div key={file} className="stack tight">
                  <small className="path">
                    {file.trim() || "General comments"}
                  </small>
                  {comments
                    .filter((c) => (c.file_path || " ") === file)
                    .map(card)}
                </div>
              ))
            ) : (
              <>
                {comments.filter((c) => !closed(c)).map(card)}
                {!!done.length && (
                  <details open={done.some((c) => c.id === match) || undefined}>
                    <summary>Resolved ({done.length})</summary>
                    {done.map(card)}
                  </details>
                )}
              </>
            )}
          </div>
        );
      })}
    </section>
  );
}
