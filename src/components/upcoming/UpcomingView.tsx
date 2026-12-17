import { CalendarDays } from "lucide-react";
import { useApp } from "../../lib/context";
import { active, type Task } from "../../lib/types";
import { parseDate, shifted } from "../../lib/recurrence";
import { Priority, Metadata } from "../tasks/TaskCard";
import { EmptyState } from "../common/EmptyState";
import { InlineTitle } from "../common/InlineTitle";
const deadline = (t: Task) => t.next_due ?? t.due_date ?? "";
export function UpcomingView() {
  const { data, today, open, change, menu } = useApp();
  const items = data.tasks
    .filter((t) => active(t) && deadline(t) > today)
    .sort(
      (a, b) =>
        deadline(a).localeCompare(deadline(b)) ||
        (a.due_time ?? "").localeCompare(b.due_time ?? ""),
    );
  if (!items.length)
    return (
      <EmptyState
        icon={CalendarDays}
        message="No upcoming deadlines"
        hint="Press N and set a due date or repeat schedule"
      />
    );
  return (
    <>
      {items.map((t) => (
        <div
          key={t.id}
          className="task-card"
          onContextMenu={(e) => {
            e.preventDefault();
            menu(t, e.clientX, e.clientY);
          }}
        >
          <Priority t={t} />
          <span className="date">
            {deadline(t) === shifted(today, 1)
              ? "Tomorrow"
              : parseDate(deadline(t)).toLocaleDateString("en-US", {
                  weekday: "short",
                  month: "short",
                  day: "numeric",
                })}
          </span>
          <div className="grow">
            <InlineTitle
              value={t.title}
              save={(title) =>
                change({ kind: "edit", id: t.id, title }, "Title updated")
              }
            />
            <Metadata t={t} />
          </div>
          <button onClick={() => open(t)}>Details</button>
          <button
            className="active"
            onClick={() =>
              change(
                {
                  kind: "edit",
                  id: t.id,
                  schedule: true,
                  ...(t.recur_rule_json
                    ? { rule: t.recur_rule_json, due: today }
                    : { due_date: today }),
                  due_time: t.due_time ?? undefined,
                },
                "Moved to today",
              )
            }
          >
            Do now
          </button>
        </div>
      ))}
    </>
  );
}
