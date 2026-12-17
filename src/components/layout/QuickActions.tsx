import { useEffect, useRef, useState } from "react";
import { ArrowRight, Clock3, Search } from "lucide-react";
import { useApp } from "../../lib/context";
import { api } from "../../lib/api";
import {
  active,
  pipeline,
  stageLabel,
  taskTicket,
  titleCase,
  type Action,
  type View,
} from "../../lib/types";
import { Modal } from "../common/Modal";

let recents: string[] = [];
function score(value: string, query: string) {
  const text = value.toLowerCase(),
    term = query.trim().toLowerCase();
  if (!term) return 0;
  if (text.includes(term)) return text.indexOf(term);
  let index = -1;
  for (const char of term) {
    index = text.indexOf(char, index + 1);
    if (index < 0) return Infinity;
  }
  return 20 + index;
}

export function QuickActions() {
  const {
    data,
    selected,
    go,
    modal,
    status,
    change,
    today,
    showCalendar,
    notify,
  } = useApp();
  const [query, setQuery] = useState("");
  const [index, select] = useState(0);
  const list = useRef<HTMLDivElement>(null);
  const coding =
    selected?.section === "coding" && active(selected) ? selected : undefined;
  const close = () => modal(null);
  const test = () => api.testReminder().catch((e) => notify(String(e)));
  const items = [
    {
      title: "Smart Paste from Clipboard",
      run: () => modal({ type: "smart", task: coding }),
    },
    ...(coding
      ? [
          ...pipeline.map((stage) => ({
            title: `Move to ${stageLabel(stage)}`,
            run: () => status(coding, stage),
          })),
          { title: "Archive ticket", run: () => status(coding, "merged") },
          ...(coding.pr_url
            ? [
                {
                  title: "Open PR on GitHub",
                  run: () =>
                    api.link(coding.pr_url!).catch((e) => notify(String(e))),
                },
              ]
            : []),
          ...(taskTicket(coding)
            ? [
                {
                  title: "Copy XIVY ID",
                  run: () =>
                    api
                      .copy(taskTicket(coding)!)
                      .then(() => notify("Copied"))
                      .catch((e) => notify(String(e))),
                },
              ]
            : []),
        ]
      : []),
    {
      title: "New General Task",
      run: () => modal({ type: "create", section: "general" }),
    },
    {
      title: "New Coding Task",
      run: () => modal({ type: "create", section: "coding" }),
    },
    { title: "New Tip", run: () => modal({ type: "new-tip" }) },
    {
      title: "Quick Capture",
      run: () => api.capture().catch((e) => notify(String(e))),
    },
    ...(
      [
        "general",
        "coding",
        "upcoming",
        "tips",
        "archive",
        "trash",
        "settings",
      ] as const
    ).map((view) => ({
      title: `Go to ${titleCase(view)}`,
      run: () => {
        if (view === "upcoming") showCalendar(false);
        go(view);
      },
    })),
    {
      title: "Go to Calendar",
      run: () => {
        showCalendar(true);
        go("upcoming");
      },
    },
    ...data.custom_pages
      .filter((p) => p.enabled)
      .map((page) => ({
        title: `Go to ${page.name}`,
        run: () => go(`page:${page.id}` as View),
      })),
    {
      title: "Reschedule overdue tasks to today",
      run: () => {
        const actions: Action[] = data.tasks
          .filter(
            (task) =>
              active(task) && (task.next_due ?? task.due_date ?? today) < today,
          )
          .map((task) => ({
            kind: "edit",
            id: task.id,
            schedule: true,
            rule: task.recur_rule_json ?? undefined,
            due: task.recur_rule_json ? today : undefined,
            due_date: task.recur_rule_json ? undefined : today,
            due_time: task.due_time ?? undefined,
          }));
        if (actions.length)
          void change(
            { kind: "batch", actions },
            `${actions.length} tasks moved to today`,
          );
        else notify("No overdue tasks");
      },
    },
    { title: "Send Test Notification", run: test },
    {
      title: "Toggle Dark / Light theme",
      run: () =>
        change(
          {
            kind: "setting",
            key: "theme",
            value:
              document.documentElement.dataset.theme === "dark"
                ? "light"
                : "dark",
          },
          "",
        ),
    },
    ...(data.settings.ai_enabled
      ? [
          { title: "Copy for AI Agent", run: () => modal({ type: "ai" }) },
          { title: "Paste AI Actions", run: () => modal({ type: "smart" }) },
        ]
      : []),
  ]
    .map((item, i) => ({
      ...item,
      i,
      score: score(item.title, query),
      recent: recents.indexOf(item.title),
    }))
    .filter((item) => Number.isFinite(item.score))
    .sort(
      (a, b) =>
        a.score - b.score ||
        (a.i === 0
          ? -1
          : b.i === 0
            ? 1
            : (a.recent < 0 ? 99 : a.recent) -
              (b.recent < 0 ? 99 : b.recent)) ||
        a.i - b.i,
    );
  function run(i: number) {
    const item = items[i];
    if (!item) return;
    recents = [item.title, ...recents.filter((v) => v !== item.title)].slice(
      0,
      8,
    );
    close();
    item.run();
  }
  useEffect(() => {
    list.current?.children[index]?.scrollIntoView({ block: "nearest" });
  }, [index]);
  return (
    <Modal title="Quick Actions" close={close}>
      <label className="search-field">
        <Search />
        <input
          autoFocus
          aria-label="Filter actions"
          placeholder="Find an action…"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            select(0);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              run(index);
            }
            const direction =
              e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
            if (direction && items.length) {
              e.preventDefault();
              select((index + direction + items.length) % items.length);
            }
          }}
        />
      </label>
      <div className="commands" ref={list}>
        {items.map((item, i) => (
          <button
            key={item.title}
            aria-current={index === i}
            className={i === index ? "active" : ""}
            onClick={() => run(i)}
          >
            {item.recent >= 0 ? <Clock3 /> : <ArrowRight />}
            {item.title}
          </button>
        ))}
      </div>
      {!items.length && <small>No matching actions</small>}
      <small>↑ ↓ Navigate　 Enter Run　 Esc Close</small>
    </Modal>
  );
}
