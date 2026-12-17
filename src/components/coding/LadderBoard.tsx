import { useDroppable } from "@dnd-kit/core";
import type { ReactNode } from "react";
import { coding, titleCase, type Status } from "../../lib/types";
function Column({
  status,
  children,
  count,
}: {
  status: Status;
  children?: ReactNode;
  count?: number;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: "column:" + status });
  return (
    <div
      ref={setNodeRef}
      className={
        (status === "merged" ? "merge" : "column") + (isOver ? " over" : "")
      }
    >
      {status === "merged" ? (
        "Drop here to mark Merged & Archive"
      ) : (
        <>
          <h3 className="row">
            {titleCase(status)}
            <small>{count}</small>
          </h3>
          {children}
        </>
      )}
    </div>
  );
}
export function LadderBoard({
  list,
  dragging,
}: {
  list: (s: Status) => ReactNode[];
  dragging: boolean;
}) {
  return (
    <div className="board">
      {dragging && <Column status="merged" />}
      {coding.slice(0, 4).map((s) => {
        const cards = list(s);
        return (
          <Column key={s} status={s} count={cards.length}>
            {cards}
          </Column>
        );
      })}
    </div>
  );
}
