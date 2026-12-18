import { useState } from "react";
import { Check, Plus } from "lucide-react";
import { useApp } from "../../lib/context";
import {
  active,
  commentClosed,
  order,
  pipeline,
  stageLabel,
  taskTicket,
  type Task,
} from "../../lib/types";

const filters = [
  "All",
  "Open",
  "Open Comments",
  "Review",
  "Ready for Merge",
  "Waiting >2d",
] as const;
function age(stamp: string) {
  const hours = Math.max(
    0,
    Math.floor((Date.now() - Date.parse(stamp)) / 3_600_000),
  );
  return hours < 1
    ? "<1h"
    : hours < 24
      ? `${hours}h`
      : `${Math.floor(hours / 24)}d`;
}

export function CodingList({ board = false }: { board?: boolean }) {
  const { data, selected, open, change, status, menu, repo } = useApp();
  const [filter, setFilter] = useState<(typeof filters)[number]>("All");
  const [ticket, setTicket] = useState("");
  const [title, setTitle] = useState("");
  const [busy, saving] = useState(false);
  const comments = new Map<string, { open: number; last: string }>();
  for (const comment of data.review_comments) {
    const item = comments.get(comment.task_id) ?? { open: 0, last: "" };
    if (!commentClosed(comment)) item.open++;
    if (comment.created_at && comment.created_at > item.last)
      item.last = comment.created_at;
    comments.set(comment.task_id, item);
  }
  const items = data.tasks
    .filter(
      (t) => t.section === "coding" && active(t) && (!repo || t.repo === repo),
    )
    .sort(order);
  function row(t: Task) {
    const info = comments.get(t.id);
    const count = info?.open ?? 0;
    return (
      <button
        type="button"
        key={t.id}
        className={`ticket-row ${selected?.id === t.id ? "current" : ""}`}
        aria-pressed={selected?.id === t.id}
        onClick={() => open(t)}
        onContextMenu={(e) => {
          e.preventDefault();
          menu(t, e.clientX, e.clientY);
        }}
        draggable={board}
        onDragStart={(e) => e.dataTransfer.setData("text/plain", t.id)}
      >
        {taskTicket(t) && <code className="ticket-key">{taskTicket(t)}</code>}
        <span className="ticket-title">{t.title}</span>
        <span
          className={`pill ticket-count ${count ? "needs-action" : t.status === "ready_for_merge" ? "merge-ready" : ""}`}
          title={count ? `${count} open comments` : "No open comments"}
        >
          {count ? `${count} open` : <Check />}
        </span>
        {(t.status === "in_pr_review" || t.status === "ready_for_merge") && (
          <small className={t.late_comments > 0 ? "late-count" : "waiting"}>
            {t.late_comments > 0
              ? `+${t.late_comments} new`
              : info?.last && info.last > t.status_changed_at
                ? `Last comment ${age(info.last)} ago`
                : `Waiting ${age(t.status_changed_at)}`}
          </small>
        )}
      </button>
    );
  }
  const visible = items.filter((t) => {
    if (filter === "Open") return t.status === "open";
    if (filter === "Open Comments") return (comments.get(t.id)?.open ?? 0) > 0;
    if (filter === "Review") return t.status === "in_pr_review";
    if (filter === "Ready for Merge") return t.status === "ready_for_merge";
    if (filter === "Waiting >2d")
      return (
        (t.status === "in_pr_review" || t.status === "ready_for_merge") &&
        Date.now() - Date.parse(t.status_changed_at) > 172_800_000
      );
    return true;
  });
  return (
    <div className="coding-list">
      <form
        className="quick-add"
        onSubmit={async (e) => {
          e.preventDefault();
          if (busy || !title.trim()) return;
          const id = crypto.randomUUID();
          const value = ticket.trim();
          const ticket_key = value
            ? /^\d+$/.test(value)
              ? "XIVY-" + value
              : value.toUpperCase()
            : undefined;
          saving(true);
          const newTask = {
            kind: "create",
            request_id: id,
            section: "coding",
            priority: "normal",
            title,
            description_md: "",
            ticket_key,
            repo: repo || undefined,
          } as const;
          if (await change(newTask, "Ticket created")) {
            open({ id });
            setFilter((current) => (current === "All" ? current : "Open"));
            setTitle("");
            setTicket("");
          }
          saving(false);
        }}
      >
        <input
          aria-label="Ticket key"
          className="key-input"
          placeholder="XIVY-"
          value={ticket}
          onChange={(e) => setTicket(e.target.value)}
        />
        <input
          aria-label="Ticket title"
          placeholder="Ticket title"
          required
          value={title}
          onChange={(e) => setTitle(e.target.value)}
        />
        <button aria-label="Add ticket" disabled={busy}>
          <Plus />
        </button>
      </form>
      <div className="filter-chips" aria-label="Ticket filters">
        {filters.map((label) => (
          <button
            key={label}
            className={filter === label ? "active" : ""}
            aria-pressed={filter === label}
            onClick={() => setFilter(label)}
          >
            {label}
          </button>
        ))}
      </div>
      <div className={board ? "ticket-board" : "ticket-groups"}>
        {pipeline.map((stage) => {
          const grouped = visible.filter((t) => t.status === stage);
          if (!board && !grouped.length && filter !== "All") return null;
          return (
            <section
              className="ticket-group"
              key={stage}
              onDragOver={(e) => {
                if (board) e.preventDefault();
              }}
              onDrop={(e) => {
                if (!board) return;
                const task = items.find(
                  (t) => t.id === e.dataTransfer.getData("text/plain"),
                );
                if (task && task.status !== stage) status(task, stage);
              }}
            >
              <h2>
                {stageLabel(stage)} <small>{grouped.length}</small>
              </h2>
              {grouped.map(row)}
            </section>
          );
        })}
      </div>
      {!visible.length && (
        <p className="pane-placeholder">No tickets match this view.</p>
      )}
    </div>
  );
}
