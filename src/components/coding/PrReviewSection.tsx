import { useRef, useState, type KeyboardEvent } from "react";
import {
  ArrowUpRight,
  Check,
  ChevronLeft,
  ChevronRight,
  ClipboardPaste,
  Lightbulb,
  Pencil,
  Plus,
} from "lucide-react";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { useApp } from "../../lib/context";
import { api } from "../../lib/api";
import { commentClosed, type Review, type Task } from "../../lib/types";
import { tipFor } from "../../lib/tips";
import { DiffCodeBlock } from "./DiffCodeBlock";
import { LocalImages, useImagePaste } from "../common/LocalImages";

export function Comment({
  c,
  locked,
  match,
  current,
  select,
  resolve,
}: {
  c: Review;
  locked: boolean;
  match?: string;
  current?: boolean;
  select?: () => void;
  resolve: () => void;
}) {
  const { change } = useApp();
  const [draft, edit] = useState<string>();
  const paste = useImagePaste(c.task_id, c.id);
  const closed = commentClosed(c);
  const saveTip = () =>
    change(
      {
        kind: "tip_save",
        tip: tipFor(c.body || c.title, {
          reviewer: c.reviewer,
          date: c.comment_date ?? c.created_at,
          type: c.source_type,
          task: c.task_id,
          comment: c.id,
          hash: c.dedupe_hash,
        }),
      },
      "Tip saved",
    );
  return (
    <article
      data-entity={c.id}
      data-triage={locked ? undefined : c.id}
      tabIndex={0}
      className={`review-item ${closed ? "resolved" : ""} ${current ? "current-comment" : ""}`}
      onPaste={locked ? undefined : paste}
      onFocus={select}
      onClick={select}
    >
      <label
        className="resolve-check"
        title={closed ? "Reopen comment" : "Resolve comment"}
      >
        <input
          type="checkbox"
          aria-label={closed ? "Reopen comment" : "Resolve comment"}
          checked={closed}
          disabled={locked}
          onChange={resolve}
        />
      </label>
      <div className="review-content">
        <div className="row review-heading">
          <span className="path clip">
            {c.file_path
              ? `${c.file_path}${c.line_start ? ":" + c.line_start : ""}`
              : c.source_type === "jira"
                ? "Jira feedback"
                : "PR comment"}
          </span>
          {c.is_outdated > 0 && <small>Outdated</small>}
          <button
            className="icon quiet end"
            title="Save as Tip"
            aria-label="Save as Tip"
            onClick={saveTip}
          >
            <Lightbulb />
          </button>
          {!locked && (
            <button
              className="icon quiet"
              title="Edit comment"
              aria-label="Edit comment"
              onClick={() => edit(c.body)}
            >
              <Pencil />
            </button>
          )}
        </div>
        {draft !== undefined ? (
          <div className="stack tight">
            <textarea
              aria-label="Comment text"
              value={draft}
              rows={4}
              onChange={(e) => edit(e.target.value)}
            />
            <div className="row">
              <button onClick={() => edit(undefined)}>Cancel</button>
              <button
                onClick={async () => {
                  if (
                    await change(
                      {
                        kind: "comment",
                        id: c.task_id,
                        comment: c.id,
                        body: draft,
                      },
                      "Comment saved",
                    )
                  )
                    edit(undefined);
                }}
              >
                Save
              </button>
            </div>
          </div>
        ) : (
          <div className="markdown">
            <Markdown
              skipHtml
              remarkPlugins={[remarkGfm]}
              components={{
                img: ({ alt }) => <span>{alt}</span>,
                a: ({ children }) => <span className="link">{children}</span>,
              }}
            >
              {c.body ||
                (!c.suggestion_arrow && !c.diff_context ? c.title : "")}
            </Markdown>
          </div>
        )}
        <DiffCodeBlock c={c} show={match === c.id} />
        <LocalImages id={c.task_id} comment={c.id} editable={!locked} />
        <small className="byline">
          {[c.reviewer, c.comment_date].filter(Boolean).join(" · ")}
        </small>
      </div>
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
  const { data, modal, status, change, notify } = useApp();
  const [current, setCurrent] = useState<string>();
  const [filter, setFilter] = useState<"Open" | "Resolved" | "All">("Open");
  const area = useRef<HTMLElement>(null);
  const rounds = data.review_rounds
    .filter((r) => r.task_id === task.id)
    .sort((a, b) => b.round_number - a.round_number);
  const all = data.review_comments.filter((c) => c.task_id === task.id);
  const done = all.filter(commentClosed);
  const queue = rounds.flatMap((round) =>
    all.filter((c) => c.round_id === round.id && !commentClosed(c)),
  );
  const currentIndex = Math.max(
    0,
    queue.findIndex((c) => c.id === current),
  );
  const currentComment = queue[currentIndex];
  function stepTo(index: number) {
    const row = queue[index];
    if (!row) return;
    setFilter("Open");
    setCurrent(row.id);
    window.requestAnimationFrame(() => {
      const el = area.current?.querySelector<HTMLElement>(
        `[data-triage="${CSS.escape(row.id)}"]`,
      );
      if (el) {
        el.closest("details")?.setAttribute("open", "");
        el.focus({ preventScroll: true });
        el.scrollIntoView({ block: "nearest" });
      }
    });
  }
  async function resolve(c: Review) {
    if (locked) return;
    const closed = commentClosed(c);
    const index = queue.findIndex((item) => item.id === c.id);
    const next =
      index !== -1 ? (queue[index + 1] ?? queue[index - 1]) : undefined;
    if (
      !(await change(
        {
          kind: "comment",
          id: task.id,
          comment: c.id,
          status: closed ? "open" : "resolved",
        },
        closed ? "Comment reopened" : "",
      ))
    )
      return;
    if (closed) {
      setFilter("Open");
      setCurrent(c.id);
      return;
    }
    setCurrent(next?.id);
    window.requestAnimationFrame(() => {
      const el = next
        ? area.current?.querySelector<HTMLElement>(
            `[data-triage="${CSS.escape(next.id)}"]`,
          )
        : area.current?.querySelector<HTMLElement>(".all-resolved button");
      if (el) {
        el.focus({ preventScroll: true });
        el.scrollIntoView({ block: "nearest" });
      }
    });
  }
  function triage(e: KeyboardEvent<HTMLElement>) {
    if (
      locked ||
      e.altKey ||
      e.ctrlKey ||
      e.metaKey ||
      (e.target as HTMLElement).closest("input,button,textarea,select,summary")
    )
      return;
    const rows = Array.from(
      area.current?.querySelectorAll<HTMLElement>("[data-triage]") ?? [],
    ).filter((r) => r.getClientRects().length);
    if (!rows.length) return;
    const current = rows.indexOf(
      (e.target as HTMLElement).closest<HTMLElement>("[data-triage]") ??
        rows[0],
    );
    const key = e.key.toLowerCase();
    if (key === " " && current >= 0) {
      const c = all.find(
        (comment) => comment.id === rows[current].dataset.triage,
      );
      if (!c) return;
      e.preventDefault();
      void resolve(c);
    } else if (["j", "k", "arrowdown", "arrowup"].includes(key)) {
      e.preventDefault();
      const step = key === "j" || key === "arrowdown" ? 1 : -1;
      rows[(current + rows.length + step) % rows.length].focus();
    }
  }
  const card = (c: Review) => (
    <Comment
      key={c.id}
      c={c}
      locked={locked}
      match={match}
      current={filter !== "Resolved" && currentComment?.id === c.id}
      select={commentClosed(c) ? undefined : () => setCurrent(c.id)}
      resolve={() => {
        void resolve(c);
      }}
    />
  );
  return (
    <section
      className="comments-pane stack"
      ref={area}
      tabIndex={0}
      onKeyDown={triage}
      aria-label="Comment triage"
    >
      <div className="row wrap comments-toolbar">
        <h2>Open Comments</h2>
        <div className="seg end" aria-label="Comment filter">
          {(["Open", "Resolved", "All"] as const).map((value) => (
            <button
              key={value}
              className={value === filter ? "selected" : ""}
              onClick={() => setFilter(value)}
            >
              {value}
            </button>
          ))}
        </div>
        {!locked && (
          <button
            className="icon quiet"
            title="Add comment"
            aria-label="Add comment"
            onClick={() => modal({ type: "manual", task })}
          >
            <Plus />
          </button>
        )}
      </div>
      {!locked &&
        task.late_comments > 0 &&
        ["in_pr_review", "ready_for_merge"].includes(task.status) && (
          <div className="late-banner row wrap">
            <span>
              New comments added <b>+{task.late_comments}</b>
            </span>
            <button
              className="quiet end"
              onClick={() => status(task, "in_progress")}
            >
              Move back to Working?
            </button>
          </div>
        )}
      {!locked && currentComment && filter !== "Resolved" && (
        <div className="row triage-bar" aria-label="Open comment queue">
          <span className="queue-count">
            Open {currentIndex + 1} of {queue.length}
          </span>
          <button
            className="icon quiet"
            title="Previous open comment"
            aria-label="Previous open comment"
            disabled={currentIndex === 0}
            onClick={() => stepTo(currentIndex - 1)}
          >
            <ChevronLeft />
          </button>
          <button
            className="icon quiet"
            title="Next open comment"
            aria-label="Next open comment"
            disabled={currentIndex >= queue.length - 1}
            onClick={() => stepTo(currentIndex + 1)}
          >
            <ChevronRight />
          </button>
          <button
            className="end primary"
            onClick={() => resolve(currentComment)}
          >
            <Check />
            {queue.length === 1 ? "Resolve last comment" : "Resolve & Next"}
          </button>
        </div>
      )}
      {!locked && all.length > 0 && done.length === all.length && (
        <div className="all-resolved banner row wrap">
          <strong>All {all.length} resolved locally</strong>
          {task.pr_url && (
            <button
              className="quiet"
              onClick={() =>
                api.link(task.pr_url!).catch((e) => notify(String(e)))
              }
            >
              Open PR on GitHub <ArrowUpRight />
            </button>
          )}
          {task.status !== "in_pr_review" &&
            task.status !== "ready_for_merge" && (
              <button
                className="quiet"
                onClick={() => status(task, "in_pr_review")}
              >
                Move to Review
              </button>
            )}
          {task.status === "in_pr_review" && (
            <button
              className="quiet"
              onClick={() => status(task, "ready_for_merge")}
            >
              Ready for Merge
            </button>
          )}
        </div>
      )}
      {!all.length && !rounds.some((r) => r.summary_body) && (
        <div className="pane-placeholder">
          <p>No comments yet.</p>
          {!locked && (
            <button onClick={() => modal({ type: "smart", task })}>
              <ClipboardPaste />
              Smart Paste
            </button>
          )}
        </div>
      )}
      {rounds.map((r) => {
        const comments = all.filter((c) => c.round_id === r.id);
        const resolved = comments.filter(commentClosed);
        const shown = comments.filter(
          (c) =>
            c.id === match ||
            filter === "All" ||
            (filter === "Resolved" ? commentClosed(c) : !commentClosed(c)),
        );
        if (!shown.length && !r.summary_body) return null;
        return (
          <details
            key={r.id}
            className="review-round"
            open={
              shown.some((c) => c.id === match) ||
              filter === "Resolved" ||
              resolved.length < comments.length ||
              undefined
            }
          >
            <summary>
              Round {r.round_number}{" "}
              <small>
                {resolved.length}/{comments.length} resolved
              </small>
            </summary>
            {r.summary_body && (
              <p className="preserve" data-entity={r.id}>
                {r.summary_body}
              </p>
            )}
            {shown.map(card)}
          </details>
        );
      })}
      {filter === "Open" && done.length > 0 && (
        <details
          className="review-round"
          open={done.some((c) => c.id === match) || undefined}
        >
          <summary>Resolved ({done.length})</summary>
          {rounds
            .filter((r) => done.some((c) => c.round_id === r.id))
            .map((r) => (
              <div key={r.id}>
                <small className="resolved-round-label">
                  Round {r.round_number}
                </small>
                {done
                  .filter((c) => c.round_id === r.id && c.id !== match)
                  .map(card)}
              </div>
            ))}
        </details>
      )}
    </section>
  );
}
