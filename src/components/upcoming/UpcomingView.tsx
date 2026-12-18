import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  List,
  Plus,
  Repeat2,
} from "lucide-react";
import { useMemo, useState } from "react";
import { useApp } from "../../lib/context";
import { active, taskTicket, type Task } from "../../lib/types";
import {
  computeNextDue,
  localDate,
  parseDate,
  shifted,
  weekdays,
  type Rule,
} from "../../lib/recurrence";

const deadline = (t: Task) => t.next_due ?? t.due_date ?? "";
type Entry = { task: Task; date: string };
function expand(tasks: Task[], start: string, end: string) {
  const items: Entry[] = [];
  for (const task of tasks) {
    let date = deadline(task);
    if (!date || date > end) continue;
    if (task.recur_rule_json) {
      const rule: Rule = JSON.parse(task.recur_rule_json);
      if (rule.freq === "biweekly" && !rule.anchor) rule.anchor = date;
      if (date < start) date = computeNextDue(rule, start, true);
      for (let i = 0; date <= end && i < 100; i++) {
        items.push({ task, date });
        date = computeNextDue(rule, date);
      }
    } else if (date >= start) items.push({ task, date });
  }
  return items.sort(
    (a, b) =>
      a.date.localeCompare(b.date) ||
      (a.task.due_time ?? "").localeCompare(b.task.due_time ?? ""),
  );
}

export function UpcomingView() {
  const { data, today, open, modal, selected, calendar, showCalendar } =
    useApp();
  const [month, setMonth] = useState(today.slice(0, 7) + "-01");
  const [day, choose] = useState(today);
  const [first, last] = useMemo(() => {
    const start = shifted(month, -parseDate(month).getDay());
    return [start, shifted(start, 41)];
  }, [month]);
  const tasks = useMemo(
    () => data.tasks.filter((t) => active(t) && deadline(t)),
    [data.tasks],
  );
  const entries = useMemo(
    () =>
      expand(
        tasks,
        calendar ? first : today,
        calendar ? last : shifted(today, 59),
      ),
    [tasks, calendar, first, last, today],
  );
  const byDay = new Map<string, Entry[]>();
  for (const entry of entries) {
    const list = byDay.get(entry.date) ?? [];
    list.push(entry);
    byDay.set(entry.date, list);
  }
  const dueLabel = (date: string) =>
    date === today
      ? "Today"
      : date === shifted(today, 1)
        ? "Tomorrow"
        : parseDate(date).toLocaleDateString("en", {
            weekday: "short",
            month: "short",
            day: "numeric",
          });
  const newTask = (date: string) => modal({ type: "create", date });
  function move(step: number) {
    const next = parseDate(month);
    next.setMonth(next.getMonth() + step);
    const date = localDate(next);
    setMonth(date);
    choose(date);
  }
  const row = ({ task, date }: Entry, compact = false) => (
    <button
      key={`${task.id}-${date}`}
      className={`upcoming-row ${compact ? "compact" : ""} ${selected?.id === task.id ? "current" : ""}`}
      onClick={(e) => {
        e.stopPropagation();
        choose(date);
        open(task);
      }}
      title={task.title}
    >
      <i className={`due-indicator ${task.priority} ${task.section}`} />
      {task.due_time && <time>{task.due_time}</time>}
      {!compact && taskTicket(task) && <code>{taskTicket(task)}</code>}
      <span className="clip">{task.title}</span>
      {!compact && task.recur_rule_json && <Repeat2 className="end" />}
    </button>
  );
  return (
    <section className="upcoming-view stack">
      <div className="row wrap view-toolbar">
        <div className="seg">
          <button
            className={!calendar ? "selected" : ""}
            onClick={() => showCalendar(false)}
          >
            <List />
            List
          </button>
          <button
            className={calendar ? "selected" : ""}
            onClick={() => showCalendar(true)}
          >
            <CalendarDays />
            Calendar
          </button>
        </div>
        {calendar && (
          <div className="row end">
            <button
              className="icon"
              title="Previous month"
              onClick={() => move(-1)}
            >
              <ChevronLeft />
            </button>
            <strong>
              {parseDate(month).toLocaleDateString("en", {
                month: "long",
                year: "numeric",
              })}
            </strong>
            <button className="icon" title="Next month" onClick={() => move(1)}>
              <ChevronRight />
            </button>
            <button
              onClick={() => {
                setMonth(today.slice(0, 7) + "-01");
                choose(today);
              }}
            >
              Today
            </button>
          </div>
        )}
        <button
          className={!calendar ? "end" : ""}
          onClick={() => newTask(calendar ? day : today)}
        >
          <Plus />
          New scheduled task
        </button>
      </div>
      {calendar ? (
        <div className="calendar-layout">
          <div className="calendar-grid">
            {weekdays.map((name) => (
              <div className="weekday" key={name}>
                {name}
              </div>
            ))}
            {Array.from({ length: 42 }, (_, i) => {
              const date = shifted(first, i);
              const values = byDay.get(date) ?? [];
              return (
                <div
                  key={date}
                  className={`calendar-cell ${date === today ? "today" : ""} ${date === day ? "selected" : ""} ${date.slice(0, 7) !== month.slice(0, 7) ? "outside" : ""}`}
                  onClick={() => {
                    choose(date);
                    if (!values.length) newTask(date);
                  }}
                >
                  <button
                    title={date}
                    className="day-number quiet"
                    onClick={(e) => {
                      e.stopPropagation();
                      choose(date);
                      if (!values.length) newTask(date);
                    }}
                  >
                    {Number(date.slice(-2))}
                  </button>
                  {values.slice(0, 2).map((item) => row(item, true))}
                  {values.length > 2 && (
                    <button
                      className="quiet more-day"
                      onClick={(e) => {
                        e.stopPropagation();
                        choose(date);
                      }}
                    >
                      +{values.length - 2} more
                    </button>
                  )}
                </div>
              );
            })}
          </div>
          <section className="calendar-day stack tight">
            <div className="row">
              <h2>{dueLabel(day)}</h2>
              <button
                className="icon quiet end"
                title="Add task on selected day"
                onClick={() => newTask(day)}
              >
                <Plus />
              </button>
            </div>
            {(byDay.get(day) ?? []).map((item) => row(item))}
            {!byDay.get(day)?.length && <small>No items scheduled</small>}
          </section>
        </div>
      ) : (
        <>
          {!!tasks.filter((t) => deadline(t) < today).length && (
            <section className="upcoming-date">
              <h2>Overdue</h2>
              {tasks
                .filter((t) => deadline(t) < today)
                .sort((a, b) => deadline(a).localeCompare(deadline(b)))
                .map((task) => row({ task, date: deadline(task) }))}
            </section>
          )}
          {[...byDay].map(([date, values]) => (
            <section className="upcoming-date" key={date}>
              <h2>
                {dueLabel(date)} <small>{date}</small>
              </h2>
              {values.map((item) => row(item))}
            </section>
          ))}
          {!entries.length && !tasks.length && (
            <p className="pane-placeholder">No upcoming deadlines.</p>
          )}
        </>
      )}
    </section>
  );
}
