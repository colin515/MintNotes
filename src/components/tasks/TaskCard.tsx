import {
  ChevronDown,
  ChevronUp,
  ChevronRight,
  GripVertical,
  Repeat2,
  Unlink,
  Clock3,
} from "lucide-react";
import { useSortable } from "@dnd-kit/sortable";
import { priorities, stages, type Task } from "../../lib/types";
import { useApp } from "../../lib/context";
import { PillDropdown } from "../common/PillDropdown";
import { InlineTitle } from "../common/InlineTitle";
import { ruleText } from "../../lib/recurrence";
export function Priority({ t }: { t: Task }) {
  const { change } = useApp();
  return (
    <PillDropdown
      title="Change priority"
      options={priorities}
      value={t.priority}
      onChange={(priority) =>
        change({ kind: "priority", id: t.id, priority }, "Priority updated")
      }
    />
  );
}
export function Status({ t }: { t: Task }) {
  const { status } = useApp();
  return (
    <PillDropdown
      title="Change status"
      options={stages(t.section)}
      value={t.status}
      onChange={(s) => status(t, s)}
    />
  );
}
export function Metadata({ t }: { t: Task }) {
  const { data, modal, today, view } = useApp();
  const subs = data.subtasks.filter((s) => s.task_id === t.id),
    done = subs.filter((s) => s.status === "done").length;
  const age = Math.max(
    0,
    Math.floor((Date.now() - Date.parse(t.status_changed_at)) / 60000),
  );
  return (
    <div className="meta">
      {!!subs.length && (
        <span className="ratio">
          <progress value={done} max={subs.length} />
          {done}/{subs.length}
        </span>
      )}
      {t.tags && <span className="badge">{t.tags}</span>}
      {view !== "upcoming" && t.due_date && (
        <span className={"badge " + (t.due_date < today ? "late" : "")}>
          <Clock3 size={12} />
          {t.due_date === today ? "Today" : t.due_date}
        </span>
      )}
      {t.due_time && <span className="badge">{t.due_time}</span>}
      {t.repo && <span className="tag">#{t.repo}</span>}
      {["in_pr_review", "ready_for_merge"].includes(t.status) && (
        <span
          className={
            "badge " + (age >= 1440 * data.settings.stale_days ? "stale" : "")
          }
        >
          <Clock3 size={12} />
          {age >= 1440
            ? Math.floor(age / 1440) + "d"
            : age >= 60
              ? Math.floor(age / 60) + "h"
              : age + "m"}
        </span>
      )}
      {t.recur_rule_json && (
        <>
          <button
            className="badge"
            onClick={() =>
              modal({ type: "create", section: "general", task: t })
            }
          >
            <Repeat2 size={13} />
            {ruleText(JSON.parse(t.recur_rule_json))}
          </button>
          {t.next_due! <= today && (
            <span
              className={"badge " + (t.next_due! < today ? "late" : "active")}
            >
              {t.next_due! < today
                ? "Overdue"
                : t.next_due === today
                  ? "Today"
                  : t.next_due}
            </span>
          )}
        </>
      )}
    </div>
  );
}
export function TaskCard({
  t,
  group,
  step,
  previous,
  next,
  zone,
  board = false,
}: {
  t: Task;
  group: Task[];
  step: number;
  previous?: Task;
  next?: Task;
  zone?: string;
  board?: boolean;
}) {
  const { open, change, menu, expanded, expand, selected } = useApp();
  const { setNodeRef, attributes, listeners, isDragging } = useSortable({
    id: t.id,
    data: { task: t, head: group[0].id },
  });
  const shown = expanded.has(group[0].id),
    locked = step > 0,
    linked = group.length > 1;
  const move = (to: Task, after: boolean) =>
    change({ kind: "move", id: t.id, target: to.id, after }, "Task moved");
  return (
    <div
      ref={setNodeRef}
      className={[
        "task-card",
        t.section === "general" ? "general-task-row" : "",
        selected?.id === t.id ? "current" : "",
        zone,
        locked ? "step" : "",
        isDragging ? "dragging" : "",
        board ? "compact" : "",
      ].join(" ")}
      style={{
        marginLeft: Math.min(step * (board ? 10 : 28), board ? 30 : 112),
        animationDelay: step * 30 + "ms",
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        menu(t, e.clientX, e.clientY);
      }}
      onClick={(e) => {
        if (!(e.target as Element).closest("button,input,.title")) open(t);
      }}
      {...(!shown || !linked ? listeners : {})}
    >
      {shown && linked && (
        <button
          className="grip"
          {...attributes}
          {...listeners}
          title="Drag step"
        >
          <GripVertical />
        </button>
      )}
      {t.section === "general" ? (
        <i className={`due-indicator ${t.priority}`} title={t.priority} />
      ) : locked ? (
        <>
          <span className="badge">#{step + 1}</span>
          <span className="pill locked">Locked • #{step + 1}</span>
        </>
      ) : (
        <>
          <Priority t={t} />
          <Status t={t} />
        </>
      )}
      <div className="grow">
        {t.section === "general" ? (
          <button className="quiet general-task-title" onClick={() => open(t)}>
            <span className="clip">{t.title}</span>
          </button>
        ) : (
          <InlineTitle
            value={t.title}
            save={(title) =>
              change({ kind: "edit", id: t.id, title }, "Title updated")
            }
          />
        )}
        <Metadata t={t} />
      </div>
      <div className="actions">
        {!locked && linked && (
          <button
            className="badge"
            title={shown ? "Collapse chain" : "Expand chain"}
            onClick={() => expand(t.id)}
          >
            {shown ? <ChevronUp /> : <ChevronDown />}
            {group.length}
          </button>
        )}
        {shown && linked && (
          <button
            title="Unlink"
            onClick={() =>
              change({ kind: "unlink", id: t.id }, "Task unlinked")
            }
          >
            <Unlink />
          </button>
        )}
        {!locked && t.section !== "general" && (
          <>
            <button
              title="Move up"
              disabled={!previous}
              onClick={() => move(previous!, false)}
            >
              <ChevronUp />
            </button>
            <button
              title="Move down"
              disabled={!next}
              onClick={() => move(next!, true)}
            >
              <ChevronDown />
            </button>
          </>
        )}
        <button title="Open details" onClick={() => open(t)}>
          <ChevronRight />
        </button>
      </div>
      {zone === "link" && (
        <span className="drop-hint">Drop to link into chain</span>
      )}
    </div>
  );
}
