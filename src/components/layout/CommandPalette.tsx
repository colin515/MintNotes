import { useState, useEffect, useRef } from "react";
import { Search, ArrowRight, Archive } from "lucide-react";
import { useApp } from "../../lib/context";
import { api } from "../../lib/api";
import { titleCase, active } from "../../lib/types";
import { useSearch } from "../../hooks/useSearch";
import { Modal } from "../common/Modal";
import { Snippet } from "../archive/ArchiveView";
const archived = (scope: string) => !["upcoming", "active"].includes(scope);
const filters = [
  "in:general",
  "in:coding",
  "in:archive",
  "prio:important",
  "status:open",
  "has:comment",
  "has:subtask",
  "due:today",
  "due:overdue",
  "is:recurring",
];
export function CommandPalette() {
  const { data, modal, open, go, change, today, notify } = useApp();
  const [q, set] = useState(""),
    [idx, choose] = useState(0),
    input = useRef<HTMLInputElement>(null),
    hits = [...useSearch(q)].sort(
      (a, b) => Number(archived(a.scope)) - Number(archived(b.scope)),
    ),
    list = useRef<HTMLDivElement>(null);
  const close = () => modal(null);
  const actions = [
    { title: "Import Jira Story", run: () => modal({ type: "jira" }) },
    { title: "New Task", run: () => modal({ type: "create" }) },
    ...(["general", "coding", "upcoming", "archive", "settings"] as const).map(
      (v) => ({ title: "Go to " + titleCase(v), run: () => go(v) }),
    ),
    {
      title: "Toggle Dark/Light Theme",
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
    {
      title: "Export JSON Backup",
      run: () =>
        api
          .export()
          .then((saved) => {
            if (saved) notify("Backup saved");
          })
          .catch((e) => notify(String(e))),
    },
  ].filter((a) => a.title.toLowerCase().includes(q.toLowerCase()));
  const tasks = new Map(data.tasks.map((t) => [t.id, t]));
  const results = q.trim()
    ? hits.flatMap((hit) => {
        const t = tasks.get(hit.task_id);
        return t
          ? [
              {
                title: t.title,
                hit,
                run: () => {
                  go(
                    !active(t)
                      ? "archive"
                      : t.next_due && t.next_due > today
                        ? "upcoming"
                        : t.section,
                  );
                  open(t, hit);
                },
              },
            ]
          : [];
      })
    : [];
  const items = [...actions, ...results];
  const tokens = q.trim().split(/\s+/).filter(Boolean);
  function toggle(filter: string) {
    const key = filter.split(":")[0];
    const next = tokens.includes(filter)
      ? tokens.filter((t) => t !== filter)
      : [
          ...tokens.filter((t) => key === "has" || !t.startsWith(key + ":")),
          filter,
        ];
    set(next.join(" ") + " ");
    choose(0);
    input.current?.focus();
  }
  const select = (n: number) => {
    if (items[n]) {
      close();
      items[n].run();
    }
  };
  useEffect(() => {
    list.current?.children[idx]?.scrollIntoView({ block: "nearest" });
  }, [idx]);
  return (
    <Modal title="Command Palette" close={close} wide>
      <label className="search-field">
        <Search />
        <input
          ref={input}
          autoFocus
          placeholder="Search tasks, notes, Jira, reviews and commands…"
          value={q}
          onChange={(e) => {
            set(e.target.value);
            choose(0);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") select(idx);
            if (items.length && ["ArrowUp", "ArrowDown"].includes(e.key)) {
              e.preventDefault();
              choose(
                (idx + (e.key === "ArrowUp" ? -1 : 1) + items.length) %
                  items.length,
              );
            }
          }}
        />
      </label>
      <div className="row wrap filters search-filters">
        {filters.map((f) => (
          <button
            key={f}
            aria-pressed={tokens.includes(f)}
            className={tokens.includes(f) ? "active" : "quiet"}
            onClick={() => toggle(f)}
          >
            {f}
          </button>
        ))}
      </div>
      <div className="commands" ref={list}>
        {items.map((item, i) => {
          const hit = results[i - actions.length]?.hit;
          const archive = hit && archived(hit.scope);
          return (
            <button
              aria-current={idx === i}
              key={i}
              className={idx === i ? "active" : ""}
              onClick={() => select(i)}
            >
              {archive ? <Archive /> : <ArrowRight />}
              <span>
                {item.title}
                {hit && (
                  <>
                    <small>
                      {" "}
                      · {archive && hit.scope !== "archive" ? "Archive / " : ""}
                      {titleCase(hit.scope)} · {hit.label}
                      {hit.reviewer && " · " + hit.reviewer}
                    </small>
                    <Snippet hit={hit} />
                  </>
                )}
              </span>
            </button>
          );
        })}
        {!items.length && <p>No matches</p>}
      </div>
      <small>↑ ↓ Navigate　 Enter Open　 Esc Close</small>
    </Modal>
  );
}
