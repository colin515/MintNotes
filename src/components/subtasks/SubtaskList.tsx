import { useState } from "react";
import {
  Circle,
  CircleCheck,
  CircleDot,
  GripVertical,
  Flag,
  Trash2,
  Ellipsis,
  ChevronDown,
  ChevronRight,
} from "lucide-react";
import {
  DndContext,
  PointerSensor,
  useSensor,
  useSensors,
  closestCenter,
} from "@dnd-kit/core";
import {
  SortableContext,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { useApp } from "../../lib/context";
import {
  general,
  priorities,
  order,
  type Task,
  type Subtask,
  titleCase,
} from "../../lib/types";
import { InlineTitle } from "../common/InlineTitle";
import { PillDropdown } from "../common/PillDropdown";
const clean = (s: string) =>
  s
    .trim()
    .replace(/^(?:(?:[-*•☐]|\[[ xX]\]|\d+[.)])\s+)+/, "")
    .trim();
// Keep each imported specification tree together when priorities change.
function hierarchy(rows: Subtask[]) {
  const children = new Map<string | null, Subtask[]>();
  for (const row of rows) {
    const siblings = children.get(row.parent_id) ?? [];
    siblings.push(row);
    children.set(row.parent_id, siblings);
  }
  const pending = (children.get(null) ?? [])
    .map((s) => ({ s, depth: 0 }))
    .reverse();
  const list: typeof pending = [];
  while (pending.length) {
    const item = pending.pop()!;
    list.push(item);
    const nested = children.get(item.s.id) ?? [];
    for (let i = nested.length - 1; i >= 0; i--)
      pending.push({ s: nested[i], depth: item.depth + 1 });
  }
  return list;
}
function Item({
  s,
  locked,
  depth,
}: {
  s: Subtask;
  locked: boolean;
  depth: number;
}) {
  const { change } = useApp();
  const base = { kind: "sub" as const, id: s.task_id, sub: s.id };
  const n = general.indexOf(s.status),
    Icon = [Circle, CircleDot, CircleCheck][n];
  const { setNodeRef, attributes, listeners, transform, transition } =
    useSortable({ id: s.id, disabled: locked });
  const cycle = () =>
    change({ ...base, status: general[(n + 1) % 3] }, "Subtask updated");
  return (
    <div
      className={"row sub " + s.status}
      data-entity={s.id}
      title={s.origin ?? undefined}
      tabIndex={0}
      ref={setNodeRef}
      style={{
        marginLeft: Math.min(depth, 6) * 14,
        transform: CSS.Transform.toString(transform),
        transition,
      }}
      onKeyDown={(e) => {
        if (!locked && e.target === e.currentTarget && e.code === "Space") {
          e.preventDefault();
          cycle();
        }
      }}
    >
      {!locked && (
        <button className="grip" {...attributes} {...listeners}>
          <GripVertical />
        </button>
      )}
      <button
        className="icon"
        title={titleCase(s.status)}
        disabled={locked}
        onClick={cycle}
      >
        <Icon />
      </button>
      <div className="grow">
        <InlineTitle
          readOnly={locked}
          value={s.title}
          save={(title) => change({ ...base, title }, "Subtask updated")}
        />
      </div>
      {locked ? (
        s.priority && (
          <span className={"pill " + s.priority}>{titleCase(s.priority)}</span>
        )
      ) : (
        <>
          <PillDropdown
            kind={s.priority ? "pill" : "icon reveal"}
            title="Subtask priority"
            value={s.priority ?? "clear"}
            options={[...priorities, "clear"] as const}
            onChange={(v) =>
              change(
                { ...base, flag: true, priority: v === "clear" ? null : v },
                "Priority updated",
              )
            }
          >
            {!s.priority ? <Flag /> : undefined}
          </PillDropdown>
          <button
            className="icon reveal"
            title="Remove subtask"
            onClick={() => change({ ...base, remove: true }, "Subtask removed")}
          >
            <Trash2 />
          </button>
        </>
      )}
    </div>
  );
}
export function SubtaskList({
  task,
  locked,
  reveal,
}: {
  task: Task;
  locked: boolean;
  reveal?: boolean;
}) {
  const { data, change, status } = useApp(),
    [value, set] = useState(""),
    [bulk, paste] = useState(""),
    [multiple, toggle] = useState(false);
  const review = task.status === "in_pr_review",
    [fold, collapse] = useState(review && !reveal);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
  );
  const tree = hierarchy(
      data.subtasks.filter((s) => s.task_id === task.id).sort(order),
    ),
    subs = tree.map((item) => item.s),
    done = subs.filter((s) => s.status === "done").length;
  const all = done > 0 && done === subs.length,
    lines = bulk.split(/\r?\n/).map(clean).filter(Boolean);
  const add = async (titles: string[]) => {
    if (
      titles.length &&
      (await change(
        { kind: "add_subs", id: task.id, titles },
        "Subtasks added",
      ))
    ) {
      set("");
      paste("");
      toggle(false);
    }
  };
  if (locked && !subs.length) return null;
  return (
    <section className="stack tight">
      <div className="row">
        <button className="quiet" onClick={() => collapse(!fold)}>
          {fold ? <ChevronRight /> : <ChevronDown />}
          {review ? "Prep Subtasks" : "Subtasks"} ({done}/{subs.length} done)
        </button>
        {!locked && (
          <PillDropdown
            kind="icon end"
            title="Subtask options"
            options={["Paste multiple lines…"]}
            value=""
            label={(v) => v}
            onChange={() => {
              toggle(true);
              collapse(false);
            }}
          >
            <Ellipsis />
          </PillDropdown>
        )}
      </div>
      {!fold && (
        <>
          <DndContext
            sensors={sensors}
            collisionDetection={closestCenter}
            onDragEnd={({ active, over }) => {
              if (over && over.id !== active.id)
                change(
                  {
                    kind: "sub",
                    id: task.id,
                    sub: String(active.id),
                    target: String(over.id),
                  },
                  "Subtasks reordered",
                );
            }}
          >
            <SortableContext
              items={subs}
              strategy={verticalListSortingStrategy}
            >
              {tree.map(({ s, depth }) => (
                <Item depth={depth} key={s.id} s={s} locked={locked} />
              ))}
            </SortableContext>
          </DndContext>
          {!locked && (
            <>
              {multiple ? (
                <div className="stack">
                  <textarea
                    autoFocus
                    rows={4}
                    placeholder="One subtask per line"
                    value={bulk}
                    onChange={(e) => paste(e.target.value)}
                  />
                  <div className="row">
                    <button
                      onClick={() => {
                        paste("");
                        toggle(false);
                      }}
                    >
                      Cancel
                    </button>
                    <button disabled={!lines.length} onClick={() => add(lines)}>
                      Add subtasks
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  <input
                    placeholder="Add a subtask"
                    value={value}
                    onChange={(e) => set(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && value.trim() && !bulk)
                        add([value]);
                    }}
                    onPaste={(e) => {
                      const text = e.clipboardData.getData("text");
                      if (
                        text.split(/\r?\n/).filter((v) => v.trim()).length > 1
                      ) {
                        e.preventDefault();
                        paste(text);
                      }
                    }}
                  />
                  {bulk && (
                    <div className="row wrap prompt">
                      {lines.length} lines detected — Add as {lines.length}{" "}
                      subtasks?<button onClick={() => add(lines)}>Split</button>
                      <button onClick={() => add([bulk])}>Keep as 1</button>
                    </div>
                  )}
                </>
              )}
              {!task.depends_on_id && (
                <div className="row wrap">
                  {task.status === "open" &&
                    subs.some((s) => s.status !== "open") && (
                      <button
                        className="badge active"
                        onClick={() => status(task, "in_progress")}
                      >
                        Start task? → In Progress
                      </button>
                    )}
                  {all && task.section === "general" && (
                    <button
                      className="badge active"
                      onClick={() => status(task, "done")}
                    >
                      Mark Done?
                    </button>
                  )}
                  {all &&
                    task.section === "coding" &&
                    task.status === "in_progress" && (
                      <button
                        className="badge active"
                        onClick={() => status(task, "in_pr_review")}
                      >
                        Move to PR Review?
                      </button>
                    )}
                </div>
              )}
            </>
          )}
        </>
      )}
    </section>
  );
}
