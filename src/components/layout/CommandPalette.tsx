import { useState, useEffect, useRef } from "react";
import { Search, ArrowRight, Archive } from "lucide-react";
import { useApp } from "../../lib/context";
import { taskTicket, titleCase } from "../../lib/types";
import type { Hit } from "../../lib/types";
import { useSearch } from "../../hooks/useSearch";
import { Modal } from "../common/Modal";
import { Snippet } from "../archive/ArchiveView";
const archived = (scope: string) =>
  ["archive", "recurring_log"].includes(scope);
const filters = [
  "in:general",
  "in:coding",
  "in:tips",
  "in:archive",
  "in:trash",
  "prio:important",
  "status:review",
  "has:comment",
  "has:subtask",
  "due:today",
  "due:overdue",
  "is:recurring",
];

export function CommandPalette({
  selectTip,
}: {
  selectTip: (id: string) => void;
}) {
  const { data, modal, open, go, today } = useApp();
  const [q, set] = useState("");
  const [idx, choose] = useState(0);
  const [showArchived, showArchive] = useState(true);
  const input = useRef<HTMLInputElement>(null),
    list = useRef<HTMLDivElement>(null);
  const hits = useSearch(q);
  const close = () => modal(null);
  const tasks = new Map(data.tasks.map((t) => [t.id, t]));
  const items = [...hits]
    .filter(
      (h) => showArchived || q.includes("in:archive") || !archived(h.scope),
    )
    .sort((a, b) => Number(archived(a.scope)) - Number(archived(b.scope)))
    .flatMap((hit): { title: string; hit: Hit; run: () => void }[] => {
      const t = tasks.get(hit.task_id);
      if (t)
        return [
          {
            title: [taskTicket(t), t.title].filter(Boolean).join(" · "),
            hit,
            run: () => {
              go(
                t.deleted_at
                  ? "trash"
                  : t.completed_at
                    ? "archive"
                    : t.next_due && t.next_due > today
                      ? "upcoming"
                      : t.section,
              );
              open(t, hit);
            },
          },
        ];
      const note = data.trashed_notes.find((item) => item.id === hit.entity_id);
      if (note)
        return [
          {
            title:
              data.tasks.find((item) => item.id === note.task_id)?.title ??
              "Trashed note",
            hit,
            run: () => {
              go("trash");
              selectTip(note.id);
            },
          },
        ];
      const tip = data.tips.find((item) => item.id === hit.entity_id);
      if (tip)
        return [
          {
            title: tip.title,
            hit,
            run: () => {
              go(tip.deleted_at ? "trash" : "tips");
              selectTip(tip.id);
            },
          },
        ];
      const page = data.custom_pages.find(
        (item) => item.enabled && item.id === hit.entity_id,
      );
      return page
        ? [{ title: page.name, hit, run: () => go(`page:${page.id}`) }]
        : [];
    });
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
  function select(n: number) {
    if (items[n]) {
      close();
      items[n].run();
    }
  }
  useEffect(() => {
    list.current?.children[idx]?.scrollIntoView({ block: "nearest" });
  }, [idx, hits]);
  return (
    <Modal title="Search MintNotes" close={close} wide>
      <label className="search-field">
        <Search />
        <input
          ref={input}
          autoFocus
          aria-label="Search MintNotes"
          placeholder="Search tasks, comments, tips and pages…"
          value={q}
          onChange={(e) => {
            set(e.target.value);
            choose(0);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              select(idx);
            }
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
      <div className="row wrap search-filters">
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
      <div className="row">
        <label className="end">
          <input
            type="checkbox"
            checked={showArchived}
            onChange={(e) => {
              showArchive(e.target.checked);
              choose(0);
            }}
          />
          Include archive
        </label>
      </div>
      <div className="commands" ref={list}>
        {items.map((item, i) => (
          <button
            key={i}
            aria-current={i === idx}
            className={i === idx ? "active" : ""}
            onClick={() => select(i)}
          >
            {archived(item.hit.scope) ? <Archive /> : <ArrowRight />}
            <span>
              {item.title}
              <small>
                {" "}
                · {titleCase(item.hit.scope)} · {item.hit.label}
                {item.hit.reviewer && " · " + item.hit.reviewer}
              </small>
              <Snippet hit={item.hit} />
            </span>
          </button>
        ))}
      </div>
      {q.trim() && !items.length && <p>No matches</p>}
      <small>↑ ↓ Navigate　 Enter Open　 Esc Close</small>
    </Modal>
  );
}
