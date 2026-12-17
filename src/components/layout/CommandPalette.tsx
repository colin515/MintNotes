import { useState, useEffect, useRef } from "react";
import { Search, ArrowRight } from "lucide-react";
import { useApp } from "../../lib/context";
import { api } from "../../lib/api";
import { titleCase, active } from "../../lib/types";
import { useSearch } from "../../hooks/useSearch";
import { Modal } from "../common/Modal";
import { Snippet } from "../archive/ArchiveView";
export function CommandPalette() {
  const { data, modal, open, go, change, today, notify } = useApp();
  const [q, set] = useState(""),
    [idx, choose] = useState(0),
    hits = useSearch(q),
    list = useRef<HTMLDivElement>(null);
  const close = () => modal(null);
  const actions = [
    ...(["general", "coding"] as const).map((section) => ({
      title: "New " + titleCase(section) + " Task",
      run: () => modal({ type: "create", section }),
    })),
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
            value: data.settings.theme === "dark" ? "light" : "dark",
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
  const results = q.trim()
    ? hits.flatMap((hit) => {
        const t = data.tasks.find((v) => v.id === hit.task_id);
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
          autoFocus
          placeholder="Search all tasks, code and commands…"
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
      <div className="commands" ref={list}>
        {items.map((item, i) => (
          <button
            key={i}
            className={idx === i ? "active" : ""}
            onClick={() => select(i)}
          >
            <ArrowRight />
            <span>
              {item.title}
              {i >= actions.length && (
                <>
                  <small> · {results[i - actions.length].hit.label}</small>
                  <Snippet hit={results[i - actions.length].hit} />
                </>
              )}
            </span>
          </button>
        ))}
        {!items.length && <p>No matches</p>}
      </div>
    </Modal>
  );
}
