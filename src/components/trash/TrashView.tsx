import { useState } from "react";
import { RotateCcw, Trash2 } from "lucide-react";
import { useApp } from "../../lib/context";
import { taskTicket, type Action } from "../../lib/types";
import { LocalImages } from "../common/LocalImages";
import { ConfirmDialog } from "../common/ConfirmDialog";
const days = (value: string) =>
  Math.max(0, Math.ceil(30 - (Date.now() - Date.parse(value)) / 86_400_000));

export function TrashView({ highlighted }: { highlighted?: string }) {
  const { data, open, selected, change } = useApp();
  const [confirm, setConfirm] = useState<{ title: string; action: Action }>();
  const tasks = data.tasks.filter((t) => t.deleted_at);
  const tips = data.tips.filter((t) => t.deleted_at);
  const notes = data.trashed_notes;
  const count = tasks.length + tips.length + notes.length;
  return (
    <div className="trash-view stack">
      <div className="row wrap">
        <span>{count} items</span>
        <button
          className="quiet end"
          disabled={!count}
          onClick={() =>
            setConfirm({
              title: "Empty Trash",
              action: { kind: "empty_trash" },
            })
          }
        >
          <Trash2 />
          Empty Trash
        </button>
      </div>
      {tasks.map((task) => (
        <div
          key={task.id}
          className={`trash-row ${selected?.id === task.id ? "current" : ""}`}
        >
          <button className="quiet grow" onClick={() => open(task)}>
            {taskTicket(task) && <code>{taskTicket(task)}</code>}
            {task.title}
          </button>
          <small>Deletes in {days(task.deleted_at!)} days</small>
          <button
            title="Restore"
            className="icon quiet"
            onClick={() =>
              change({ kind: "restore", id: task.id }, "Task restored")
            }
          >
            <RotateCcw />
          </button>
          <button
            title="Delete permanently"
            className="icon quiet"
            onClick={() =>
              setConfirm({
                title: task.title,
                action: { kind: "purge", id: task.id },
              })
            }
          >
            <Trash2 />
          </button>
        </div>
      ))}
      {tips.map((tip) => (
        <div
          key={tip.id}
          className={`trash-row ${highlighted === tip.id ? "match" : ""}`}
        >
          <span className="grow">Tip · {tip.title}</span>
          <small>Deletes in {days(tip.deleted_at!)} days</small>
          <button
            title="Restore tip"
            className="icon quiet"
            onClick={() =>
              change(
                { kind: "tip_state", id: tip.id, operation: "restore" },
                "Tip restored",
              )
            }
          >
            <RotateCcw />
          </button>
          <button
            title="Delete tip permanently"
            className="icon quiet"
            onClick={() =>
              setConfirm({
                title: tip.title,
                action: { kind: "tip_state", id: tip.id, operation: "purge" },
              })
            }
          >
            <Trash2 />
          </button>
        </div>
      ))}
      {notes.map((note) => {
        const task = data.tasks.find((t) => t.id === note.task_id);
        return (
          <details
            key={note.id}
            className={`panel ${highlighted === note.id ? "match" : ""}`}
            open={highlighted === note.id || undefined}
          >
            <summary>Notes · {task?.title}</summary>
            <p className="preserve">{note.body}</p>
            <LocalImages id={note.task_id} note={note.id} editable={false} />
            <div className="row">
              <small>Deletes in {days(note.deleted_at)} days</small>
              <button
                title="Restore note"
                className="quiet end"
                disabled={!task || !!task.deleted_at || !!task.completed_at}
                onClick={() =>
                  change(
                    { kind: "note_restore", id: note.id },
                    "Notes restored",
                  )
                }
              >
                <RotateCcw />
                Restore
              </button>
              <button
                title="Delete note permanently"
                className="icon quiet"
                onClick={() =>
                  setConfirm({
                    title: "Delete note",
                    action: { kind: "note_purge", id: note.id },
                  })
                }
              >
                <Trash2 />
              </button>
            </div>
          </details>
        );
      })}
      {confirm && (
        <ConfirmDialog
          title={confirm.title}
          text="Permanently delete the selected items and their attachments?"
          close={() => setConfirm(undefined)}
          confirm={async () => {
            if (await change(confirm.action, "Permanently deleted")) {
              setConfirm(undefined);
              open();
            }
          }}
        />
      )}
    </div>
  );
}
