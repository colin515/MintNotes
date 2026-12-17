import { useEffect, useState, useRef } from "react";
import { X, Pencil, Trash2, Repeat2 } from "lucide-react";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { useApp } from "../../lib/context";
import { active, type Task, type Hit, titleCase } from "../../lib/types";
import { ruleText } from "../../lib/recurrence";
import { Priority, Status } from "./TaskCard";
import { InlineTitle } from "../common/InlineTitle";
import { SubtaskList } from "../subtasks/SubtaskList";
import { PrReviewSection } from "../coding/PrReviewSection";
import { JiraDetails } from "../jira/JiraDetails";
import { ArchiveDetailView } from "../archive/ArchiveDetailView";
function Note({ t, locked }: { t: Task; locked: boolean }) {
  const { change } = useApp(),
    [edit, set] = useState(false),
    [draft, update] = useState(t.description_md);
  if (!t.description_md && locked) return null;
  return (
    <section className="stack tight" data-entity={"note-" + t.id}>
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
            Edit Markdown
          </button>
        )}
      </div>
      {edit && !locked ? (
        <>
          <textarea
            autoFocus
            rows={7}
            value={draft}
            onChange={(e) => update(e.target.value)}
          />
          <footer>
            <button onClick={() => set(false)}>Cancel</button>
            <button
              className="primary"
              onClick={async () => {
                if (
                  await change(
                    { kind: "edit", id: t.id, description_md: draft },
                    "Notes saved",
                  )
                )
                  set(false);
              }}
            >
              Save
            </button>
          </footer>
        </>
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
            {t.description_md}
          </Markdown>
        </div>
      )}
    </section>
  );
}
export function DetailDrawer({ t, hit }: { t: Task; hit?: Hit }) {
  const { change, open, modal } = useApp(),
    locked = !active(t);
  const drawer = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!hit) return;
    const id = hit.entity_type === "note" ? "note-" + t.id : hit.entity_id;
    const timer = setTimeout(() => {
      const item = drawer.current?.querySelector<HTMLElement>(
        '[data-entity="' + CSS.escape(id) + '"]',
      );
      if (item) {
        item.scrollIntoView({ block: "center" });
        drawer.current?.querySelector(".match")?.classList.remove("match");
        item.classList.add("match");
        item.focus({ preventScroll: true });
      }
    }, 190);
    return () => clearTimeout(timer);
  }, [hit, t.id]);
  const edit = () => modal({ type: "create", section: t.section, task: t });
  return (
    <div
      className="scrim"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) open();
      }}
    >
      <div
        className="drawer"
        ref={drawer}
        role="dialog"
        aria-label="Task details"
      >
        <div className="drawer-head stack" data-entity={t.id}>
          <div className="row">
            <div className="grow">
              <InlineTitle
                readOnly={locked}
                value={t.title}
                save={(title) =>
                  change({ kind: "edit", id: t.id, title }, "Title updated")
                }
              />
            </div>
            {!locked && (
              <button className="icon" title="Edit task" onClick={edit}>
                <Pencil />
              </button>
            )}
            <button className="icon" title="Close" onClick={() => open()}>
              <X />
            </button>
          </div>
          <div className="row wrap">
            {locked ? (
              <>
                <span className={"pill " + t.priority}>
                  <i />
                  {titleCase(t.priority)}
                </span>
                <span className={"pill " + t.status}>
                  {titleCase(t.status)}
                </span>
                <small>{t.done_date ?? t.deleted_at?.slice(0, 10)}</small>
              </>
            ) : (
              <>
                <Priority t={t} />
                {t.depends_on_id ? (
                  <span className="pill locked">Locked</span>
                ) : (
                  <Status t={t} />
                )}
              </>
            )}
            {(t.next_due || t.due_date) && (
              <span className="badge">
                Due {t.next_due ?? t.due_date} {t.due_time}
              </span>
            )}
            {t.tags && <span className="badge">{t.tags}</span>}
            {t.repo && <span className="tag">#{t.repo}</span>}
            {!locked && t.section === "general" && (
              <button className="badge" onClick={edit}>
                <Repeat2 />
                {t.recur_rule_json
                  ? ruleText(JSON.parse(t.recur_rule_json))
                  : "Repeat"}
              </button>
            )}
          </div>
          {t.status_note && <small>{t.status_note}</small>}
        </div>
        <div className="drawer-body stack">
          <SubtaskList
            key={t.id + "-" + (t.status === "in_pr_review") + hit?.entity_id}
            reveal={hit?.entity_type === "subtask"}
            task={t}
            locked={locked}
          />
          {t.section === "coding" && (
            <PrReviewSection task={t} locked={locked} match={hit?.entity_id} />
          )}
          {t.jira_json && <JiraDetails id={t.id} raw={t.jira_json} />}
          <Note t={t} locked={locked} />
          {locked ? (
            <ArchiveDetailView task={t} />
          ) : (
            <footer>
              <small>
                Created {new Date(t.created_at).toLocaleDateString("en-US")}
              </small>
              <button
                className="quiet end"
                onClick={async () => {
                  if (
                    await change({ kind: "trash", id: t.id }, "Moved to Trash")
                  )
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
    </div>
  );
}
