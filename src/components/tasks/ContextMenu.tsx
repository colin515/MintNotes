import { useState, useRef, useEffect } from "react";
import { ChevronRight, Link2, Unlink, Trash2, PanelRight } from "lucide-react";
import {
  chain,
  priorities,
  stageLabel,
  stages,
  titleCase,
  type Task,
} from "../../lib/types";
import { useApp } from "../../lib/context";
import { LinkPicker } from "./LinkPicker";
export function ContextMenu({
  task,
  x,
  y,
  close,
}: {
  task: Task;
  x: number;
  y: number;
  close: () => void;
}) {
  const { change, status, open, data, expand } = useApp(),
    [mode, set] = useState(""),
    ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const dismiss = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) close();
    };
    window.addEventListener("pointerdown", dismiss);
    return () => window.removeEventListener("pointerdown", dismiss);
  }, [close]);
  return (
    <div
      className="context"
      ref={ref}
      style={{
        left: Math.min(x, innerWidth - 252),
        top: Math.min(y, innerHeight - 310),
      }}
    >
      {mode === "link" ? (
        <LinkPicker
          section={task.section}
          current={task}
          choose={async (t) => {
            close();
            if (
              await change(
                { kind: "link", id: task.id, target: t.id },
                "Tasks linked",
              )
            )
              expand(chain(data.tasks, t)[0].id, true);
          }}
        />
      ) : mode === "priority" ? (
        priorities.map((p) => (
          <button
            key={p}
            onClick={() => {
              close();
              change(
                { kind: "priority", id: task.id, priority: p },
                "Priority updated",
              );
            }}
          >
            {titleCase(p)}
          </button>
        ))
      ) : mode === "status" ? (
        stages(task.section).map((s) => (
          <button
            key={s}
            onClick={() => {
              close();
              status(task, s);
            }}
          >
            {task.section === "coding" ? stageLabel(s) : titleCase(s)}
          </button>
        ))
      ) : (
        <>
          <button
            onClick={() => {
              close();
              open(task);
            }}
          >
            <PanelRight />
            Open details
          </button>
          <button onClick={() => set("priority")}>
            Change priority
            <ChevronRight className="end" />
          </button>
          <button disabled={!!task.depends_on_id} onClick={() => set("status")}>
            Change status
            <ChevronRight className="end" />
          </button>
          <button onClick={() => set("link")}>
            <Link2 />
            Link into chain…
          </button>
          <button
            disabled={chain(data.tasks, task).length < 2}
            onClick={() => {
              close();
              change({ kind: "unlink", id: task.id }, "Task unlinked");
            }}
          >
            <Unlink />
            Unlink from chain
          </button>
          <button
            onClick={() => {
              close();
              change({ kind: "trash", id: task.id }, "Moved to Trash");
            }}
          >
            <Trash2 />
            Move to Trash
          </button>
        </>
      )}
    </div>
  );
}
