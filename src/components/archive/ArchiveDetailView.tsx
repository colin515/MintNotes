import { useApp } from "../../lib/context";
import type { Task } from "../../lib/types";
export function ArchiveDetailView({ task }: { task: Task }) {
  const { change, go, open, modal } = useApp();
  return (
    <footer>
      {task.deleted_at ? (
        <>
          <button onClick={() => modal({ type: "purge", task })}>
            Delete permanently
          </button>
          <button
            className="primary"
            onClick={async () => {
              if (
                await change({ kind: "restore", id: task.id }, "Task restored")
              )
                open();
            }}
          >
            Restore
          </button>
        </>
      ) : (
        <button
          className="primary"
          onClick={async () => {
            if (
              await change({ kind: "reopen", id: task.id }, "Task reopened")
            ) {
              go(task.section);
              open(task);
            }
          }}
        >
          Reopen
        </button>
      )}
    </footer>
  );
}
