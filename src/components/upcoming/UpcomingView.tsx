import { CalendarDays } from "lucide-react";
import { useApp } from "../../lib/context";
import { active } from "../../lib/types";
import { parseDate, shifted } from "../../lib/recurrence";
import { Priority, Metadata } from "../tasks/TaskCard";
import { EmptyState } from "../common/EmptyState";
import { InlineTitle } from "../common/InlineTitle";
export function UpcomingView() {
  const { data, today, open, change, menu } = useApp();
  const items = data.tasks
    .filter((t) => active(t) && t.next_due && t.next_due > today)
    .sort((a, b) => a.next_due!.localeCompare(b.next_due!));
  if (!items.length)
    return (
      <EmptyState
        icon={CalendarDays}
        message="No upcoming routines"
        hint="Press N and choose a repeat schedule"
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
            {t.next_due === shifted(today, 1)
              ? "Tomorrow"
              : parseDate(t.next_due!).toLocaleDateString("en-US", {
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
                  rule: t.recur_rule_json!,
                  due: today,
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
