import { useState } from "react";
import { CornerDownRight, ChevronDown, ChevronRight } from "lucide-react";
import {
  SortableContext,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  useSensor,
  useSensors,
  pointerWithin,
  type DragMoveEvent,
  type CollisionDetection,
} from "@dnd-kit/core";
import { useApp } from "../../lib/context";
import {
  active,
  chain,
  order,
  type Task,
  titleCase,
  type Status,
} from "../../lib/types";
import { TaskCard } from "./TaskCard";
import { EmptyState } from "../common/EmptyState";
import { LadderBoard } from "../coding/LadderBoard";
type Drop = {
  id: string;
  zone: "above" | "below" | "link" | "unlink" | "status";
  status?: Status;
};
type Drag = Pick<DragMoveEvent, "over" | "active" | "delta" | "activatorEvent">;
const collisions: CollisionDetection = (args) => {
  const hits = pointerWithin(args);
  const cards = hits.filter((h) => !String(h.id).startsWith("column:"));
  return cards.length ? cards : hits;
};
export function TaskList({ board }: { board: boolean }) {
  const { view, data, repo, today, expanded, expand, change, status } =
    useApp();
  const [fold, toggle] = useState<string[]>([]),
    [drag, lift] = useState<Task>(),
    [drop, set] = useState<Drop>();
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
  );
  const heads = data.tasks
    .filter(
      (t) =>
        active(t) &&
        t.section === view &&
        !t.depends_on_id &&
        (!t.next_due || t.next_due <= today) &&
        (!repo || chain(data.tasks, t).some((c) => c.repo === repo)),
    )
    .sort(order);
  const stages: Status[] =
    view === "coding"
      ? ["in_progress", "in_pr_review", "ready_for_merge", "open"]
      : ["in_progress", "open"];
  function destination(e: Drag): Drop | undefined {
    const { over, active: a, activatorEvent, delta } = e;
    const src = a.data.current?.task as Task,
      head = a.data.current?.head;
    const id = String(over?.id),
      target = over?.data.current?.task as Task | undefined;
    const same = head === over?.data.current?.head;
    const isStep = expanded.has(head) && chain(data.tasks, src).length > 1;
    if (isStep && !same && !over) {
      const container = document
        .querySelector('[data-chain="' + CSS.escape(head) + '"]')
        ?.getBoundingClientRect();
      const { clientX, clientY } = activatorEvent as PointerEvent;
      if (
        container &&
        clientX + delta.x >= container.left &&
        clientX + delta.x <= container.right &&
        clientY + delta.y >= container.top &&
        clientY + delta.y <= container.bottom
      )
        return;
    }
    if (isStep && !same) return { id: src.id, zone: "unlink" };
    if (!over || a.id === over.id) return;
    if (id.startsWith("column:"))
      return { id, zone: "status", status: id.slice(7) as Status };
    if (!target) return;
    if (
      board &&
      !same &&
      src.status !==
        data.tasks.find((t) => t.id === over.data.current?.head)?.status
    )
      return {
        id,
        zone: "status",
        status: data.tasks.find((t) => t.id === over.data.current?.head)
          ?.status,
      };
    const fraction =
      ((activatorEvent as PointerEvent).clientY + delta.y - over.rect.top) /
      over.rect.height;
    if (!same && fraction >= 0.25 && fraction <= 0.75)
      return { id, zone: "link" };
    if (
      same ||
      (!target.depends_on_id &&
        src.priority === target.priority &&
        src.status === target.status)
    )
      return { id, zone: fraction >= 0.5 ? "below" : "above" };
  }
  function clear() {
    lift(undefined);
    set(undefined);
  }
  async function finish(e: Drag) {
    clear();
    const result = destination(e);
    if (!drag || !result) return;
    const { id, zone } = result,
      src = drag.id;
    if (zone === "status") {
      if (result.status) status(drag, result.status);
      return;
    }
    if (zone === "unlink") {
      await change({ kind: "unlink", id: src }, "Task unlinked");
      return;
    }
    if (zone === "link") {
      const head = chain(
        data.tasks,
        data.tasks.find((t) => t.id === id)!,
      )[0];
      if (await change({ kind: "link", id: src, target: id }, "Tasks linked"))
        expand(head.id, true);
    } else if (
      await change(
        { kind: "move", id: src, target: id, after: zone === "below" },
        "Order changed",
      )
    ) {
      const group = chain(data.tasks, drag);
      if (group.some((t) => t.id === id))
        expand(
          src === group[0].id
            ? group[1].id
            : id === group[0].id && zone === "above"
              ? src
              : group[0].id,
          true,
        );
    }
  }
  function list(stage: Status) {
    const tasks = heads.filter((t) => t.status === stage);
    return tasks.map((head) => {
      const group = chain(data.tasks, head),
        shown = expanded.has(head.id),
        visible = shown ? group : [head];
      const peers = tasks.filter((t) => t.priority === head.priority),
        idx = peers.indexOf(head);
      return (
        <div className="cascade" data-chain={head.id} key={head.id}>
          <SortableContext
            items={visible}
            strategy={verticalListSortingStrategy}
          >
            {visible.map((t, i) => (
              <TaskCard
                key={t.id}
                t={t}
                group={group}
                step={i}
                previous={peers[idx - 1]}
                next={peers[idx + 1]}
                zone={drop?.id === t.id ? drop.zone : undefined}
                board={board}
              />
            ))}
          </SortableContext>
          {!shown &&
            group.slice(1, 3).map((t, i) => (
              <button
                key={t.id}
                className={"peek peek" + i}
                onClick={() => expand(head.id)}
              >
                <CornerDownRight size={13} />
                <span className="clip">{t.title}</span>
                {i === 1 && group.length > 3 && (
                  <small className="end">+{group.length - 3} more</small>
                )}
              </button>
            ))}
        </div>
      );
    });
  }
  if (!heads.length && !board)
    return (
      <EmptyState
        create={view === "coding" ? "coding" : "general"}
        message={
          repo
            ? "No active tasks in this repo"
            : view === "coding"
              ? "Ready for your next change"
              : "Your list is clear"
        }
      />
    );
  return (
    <DndContext
      sensors={sensors}
      collisionDetection={collisions}
      onDragStart={(e) => lift(e.active.data.current?.task)}
      onDragOver={(e) => set(destination(e))}
      onDragMove={(e) => set(destination(e))}
      onDragEnd={finish}
      onDragCancel={clear}
    >
      {board ? (
        <LadderBoard list={list} dragging={!!drag} />
      ) : (
        stages.map((stage) => {
          const cards = list(stage),
            closed = fold.includes(stage);
          return (
            !!cards.length && (
              <section key={stage}>
                <button
                  className="group"
                  onClick={() =>
                    toggle(
                      closed
                        ? fold.filter((v) => v !== stage)
                        : [...fold, stage],
                    )
                  }
                >
                  {closed ? <ChevronRight /> : <ChevronDown />}
                  {titleCase(stage)}
                  <small>{cards.length}</small>
                </button>
                {!closed && cards}
              </section>
            )
          );
        })
      )}
      <DragOverlay dropAnimation={null}>
        {drag && (
          <div className="lift">
            <span className="clip">{drag.title}</span>
            {drop?.zone === "unlink" && (
              <span className="badge active">Drop to unlink</span>
            )}
          </div>
        )}
      </DragOverlay>
    </DndContext>
  );
}
