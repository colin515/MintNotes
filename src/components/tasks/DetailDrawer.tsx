import { useEffect, useState, useRef } from "react";
import {
  ArrowUpRight,
  ClipboardPaste,
  Pencil,
  Repeat2,
  Trash2,
  X,
} from "lucide-react";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { useApp } from "../../lib/context";
import { api } from "../../lib/api";
import {
  active,
  codingStage,
  commentClosed,
  pipeline,
  stageLabel,
  taskTicket,
  type Task,
  type Hit,
  type Status as TaskStatus,
} from "../../lib/types";
import { ruleText } from "../../lib/recurrence";
import { Priority, Status } from "./TaskCard";
import { InlineTitle } from "../common/InlineTitle";
import { SubtaskList } from "../subtasks/SubtaskList";
import { PrReviewSection } from "../coding/PrReviewSection";
import { JiraDetails } from "../jira/JiraDetails";
import { ArchiveDetailView } from "../archive/ArchiveDetailView";
import { LocalImages, useImagePaste } from "../common/LocalImages";

function Note({ t, locked }: { t: Task; locked: boolean }) {
  const { change, data } = useApp();
  const [edit, set] = useState(false);
  const [draft, update] = useState(t.description_md);
  const paste = useImagePaste(t.id);
  const hasNote =
    !!t.description_md ||
    data.local_images.some(
      (a) => a.task_id === t.id && !a.note_id && !a.comment_id,
    );
  return (
    <section
      className="stack tight notes-section"
      data-entity={"note-" + t.id}
      tabIndex={0}
      onPaste={locked ? undefined : paste}
    >
      <div className="row">
        <h3>Notes</h3>
        {!locked && !edit && (
          <button
            className="quiet end"
            onClick={() => {
              update(t.description_md);
              set(true);
            }}
          >
            <Pencil />
            Edit notes
          </button>
        )}
        {!locked && !edit && hasNote && (
          <button
            className="icon quiet"
            title="Move notes to Trash"
            onClick={() =>
              change({ kind: "note_trash", id: t.id }, "Notes moved to Trash")
            }
          >
            <Trash2 />
          </button>
        )}
      </div>
      {edit && !locked ? (
        <form
          className="stack tight"
          onSubmit={async (e) => {
            e.preventDefault();
            if (
              await change(
                { kind: "edit", id: t.id, description_md: draft },
                "Notes saved",
              )
            )
              set(false);
          }}
        >
          <textarea
            autoFocus
            aria-label="Notes"
            rows={7}
            value={draft}
            onChange={(e) => update(e.target.value)}
          />
          <footer>
            <button type="button" onClick={() => set(false)}>
              Cancel
            </button>
            <button className="primary">Save</button>
          </footer>
        </form>
      ) : (
        <div className="markdown">
          {t.description_md ? (
            <Markdown
              skipHtml
              remarkPlugins={[remarkGfm]}
              components={{
                img: ({ alt }) => <span>{alt}</span>,
                a: ({ children }) => <span className="link">{children}</span>,
              }}
            >
              {t.description_md}
            </Markdown>
          ) : (
            !locked && (
              <small>Add Markdown notes or paste a screenshot here.</small>
            )
          )}
        </div>
      )}
      <LocalImages id={t.id} editable={!locked} />
    </section>
  );
}

export function DetailDrawer({ t, hit }: { t: Task; hit?: Hit }) {
  const { data, change, open, modal, status, notify } = useApp();
  const locked = !active(t);
  const coding = t.section === "coding";
  const advanced = !!data.settings.advanced_details;
  const area = useRef<HTMLDivElement>(null);
  const ticket = taskTicket(t);
  const comments = coding
    ? data.review_comments.filter((c) => c.task_id === t.id)
    : [];
  const revealDetails =
    hit &&
    ["note", "jira", "jira_comment", "attachment", "subtask"].includes(
      hit.entity_type,
    );
  useEffect(() => {
    if (!hit) return;
    const id = hit.entity_type === "note" ? "note-" + t.id : hit.entity_id;
    const timer = setTimeout(() => {
      const item = area.current?.querySelector<HTMLElement>(
        '[data-entity="' + CSS.escape(id) + '"]',
      );
      if (item) {
        let details = item.parentElement?.closest("details");
        while (details) {
          details.open = true;
          details = details.parentElement?.closest("details");
        }
        item.scrollIntoView({ block: "center" });
        item.classList.add("match");
        item.focus({ preventScroll: true });
      }
    }, 100);
    return () => clearTimeout(timer);
  }, [hit, t.id]);
  const edit = () => modal({ type: "create", section: t.section, task: t });
  const link = (url: string) => api.link(url).catch((e) => notify(String(e)));
  const title = (
    <InlineTitle
      readOnly={locked}
      value={t.title}
      save={(value) =>
        change({ kind: "edit", id: t.id, title: value }, "Title updated")
      }
    />
  );
  const details = (
    <>
      <SubtaskList
        key={t.id + "-" + (t.status === "in_pr_review")}
        reveal={hit?.entity_type === "subtask"}
        task={t}
        locked={locked}
      />
      {coding && t.jira_json && (advanced || revealDetails) && (
        <JiraDetails id={t.id} raw={t.jira_json} />
      )}
      <Note t={t} locked={locked} />
    </>
  );
  return (
    <div className="task-detail" ref={area} aria-label="Task details">
      <div className="task-detail-header" data-entity={t.id}>
        <div className="row detail-title">
          {coding && ticket && (
            <button
              className="ticket-key"
              title="Copy ticket key"
              onClick={() =>
                api
                  .copy(ticket)
                  .then(() => notify("Copied"))
                  .catch((e) => notify(String(e)))
              }
            >
              {ticket}
            </button>
          )}
          <div className="grow">{title}</div>
          {coding && (
            <span className="progress-count" title="Resolved comments">
              {comments.filter(commentClosed).length}/{comments.length}
            </span>
          )}
          {coding && !locked && (
            <select
              aria-label="Stage"
              className="stage-select"
              value={codingStage(t.status)}
              disabled={!!t.depends_on_id}
              onChange={(e) => status(t, e.target.value as TaskStatus)}
            >
              {[...pipeline, "merged" as const].map((stage) => (
                <option key={stage} value={stage}>
                  {stageLabel(stage)}
                </option>
              ))}
            </select>
          )}
          {!locked && (
            <button
              className="icon quiet"
              title="Edit task"
              aria-label="Edit task"
              onClick={edit}
            >
              <Pencil />
            </button>
          )}
          <button
            className="icon quiet detail-close"
            title="Close details"
            aria-label="Close details"
            onClick={() => open()}
          >
            <X />
          </button>
        </div>
        <div className="row wrap detail-meta">
          {!coding && !locked && (
            <>
              {advanced && <Priority t={t} />}{" "}
              {t.depends_on_id ? (
                <span className="pill locked">Locked</span>
              ) : (
                <Status t={t} />
              )}
            </>
          )}
          {!coding && (t.next_due || t.due_date) && (
            <span className="badge">
              Due {t.next_due ?? t.due_date} {t.due_time}
            </span>
          )}
          {!coding && !locked && (
            <button className="badge" onClick={edit}>
              <Repeat2 />
              {t.recur_rule_json
                ? ruleText(JSON.parse(t.recur_rule_json))
                : "Repeat"}
            </button>
          )}
          {coding && t.pr_url && (
            <button onClick={() => link(t.pr_url!)}>
              Open PR <ArrowUpRight />
            </button>
          )}
          {coding && t.jira_url && (
            <button onClick={() => link(t.jira_url!)}>
              Open Jira <ArrowUpRight />
            </button>
          )}
          {!locked && (
            <button
              className="quiet"
              title="Smart Paste · Ctrl+Shift+V"
              onClick={() => modal({ type: "smart", task: t })}
            >
              <ClipboardPaste />
              Smart Paste
            </button>
          )}
          {locked && <small>{t.done_date ?? t.deleted_at?.slice(0, 10)}</small>}
        </div>
        {t.status_note && <small>{t.status_note}</small>}
      </div>
      <div className="task-detail-body stack">
        {coding ? (
          <>
            <PrReviewSection task={t} locked={locked} match={hit?.entity_id} />
            <details
              className="details-notes"
              open={revealDetails || undefined}
            >
              <summary>Details &amp; Notes</summary>
              <div className="stack">{details}</div>
            </details>
          </>
        ) : (
          details
        )}
        {locked ? (
          <ArchiveDetailView task={t} />
        ) : (
          <footer className="detail-footer">
            <button
              className="quiet"
              onClick={async () => {
                if (await change({ kind: "trash", id: t.id }, "Moved to Trash"))
                  open();
              }}
            >
              <Trash2 />
              Move to Trash
            </button>
          </footer>
        )}
      </div>
    </div>
  );
}
