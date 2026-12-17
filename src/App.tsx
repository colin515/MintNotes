import { useReminders } from "./hooks/useReminders";
import { useState, useEffect } from "react";
import { api } from "./lib/api";
import { Context, type Dialog } from "./lib/context";
import {
  type Data,
  type Task,
  type View,
  type Status,
  type Hit,
  stages,
  active,
} from "./lib/types";
import { computeNextDue, localDate } from "./lib/recurrence";
import { useUndo } from "./hooks/useUndo";
import { useTheme } from "./hooks/useTheme";
import { useShortcuts } from "./hooks/useShortcuts";
import { Sidebar } from "./components/layout/Sidebar";
import { TopBar } from "./components/layout/TopBar";
import { UndoToast } from "./components/layout/UndoToast";
import { CommandPalette } from "./components/layout/CommandPalette";
import { SettingsView } from "./components/layout/SettingsView";
import { TaskList } from "./components/tasks/ChainCascade";
import { CreateEditModal } from "./components/tasks/CreateEditModal";
import { ContextMenu } from "./components/tasks/ContextMenu";
import { DetailDrawer } from "./components/tasks/DetailDrawer";
import { UpcomingView } from "./components/upcoming/UpcomingView";
import { ArchiveView } from "./components/archive/ArchiveView";
import { ImportJiraModal } from "./components/jira/ImportJiraModal";
import { ImportPrModal } from "./components/coding/ImportPrModal";
import { Modal } from "./components/common/Modal";
import { ConfirmDialog } from "./components/common/ConfirmDialog";

export default function App() {
  const [data, set] = useState<Data>(),
    [error, fail] = useState(""),
    [view, select] = useState<View>("general"),
    [repo, filter] = useState(""),
    [ladder, toggle] = useState(false);
  const [dialog, modal] = useState<Dialog | null>(null),
    [drawer, show] = useState<{ id: string; hit?: Hit }>(),
    [popup, context] = useState<{ task: Task; x: number; y: number }>();
  const [expanded, update] = useState(new Set<string>()),
    [time, tick] = useState(Date.now());
  const today = localDate(new Date(time)),
    board = view === "coding" && ladder;
  const { change, notify, undo, toast, reload } = useUndo(set);
  const selected = data?.tasks.find((t) => t.id === drawer?.id);
  useEffect(() => {
    api
      .read()
      .then(set)
      .catch((e) => fail(String(e)));
    const timer = setInterval(() => tick(Date.now()), 30000);
    return () => clearInterval(timer);
  }, []);
  useTheme(data?.settings);
  useReminders(notify);
  function open(task?: Task, hit?: Hit) {
    show(task ? { id: task.id, hit } : undefined);
  }
  function go(v: View, r = "") {
    select(v);
    filter(r);
    open();
    modal(null);
    context(undefined);
  }
  function expand(id: string, force = false) {
    update((prev) => {
      const s = new Set(prev);
      if (s.has(id) && !force) s.delete(id);
      else s.add(id);
      return s;
    });
  }
  function close() {
    modal(null);
  }
  async function transition(task: Task, status: Status, note?: string) {
    const archive = status === "done" || status === "merged";
    const next_due =
      status === "done" && task.recur_rule_json
        ? computeNextDue(JSON.parse(task.recur_rule_json), localDate(), false)
        : undefined;
    if (
      await change(
        { kind: "status", id: task.id, status, note, next_due },
        next_due
          ? "Completed · next due " + next_due
          : archive
            ? "Task archived"
            : "Status updated",
      )
    ) {
      if (archive) open();
      close();
    }
  }
  function status(t: Task, s: Status) {
    if (t.status === s) return;
    const order = stages(t.section);
    if (t.section === "coding" && order.indexOf(t.status) > order.indexOf(s))
      modal({ type: "reason", task: t, status: s });
    else transition(t, s);
  }
  useShortcuts((key) => {
    if (key === "escape") {
      if (dialog) close();
      else if (popup) context(undefined);
      else open();
      return;
    }
    if (dialog || popup || document.querySelector(".modal,.popup")) return;
    if (key === "z") undo();
    if (key === "k") modal({ type: "palette" });
    if (key === "n")
      modal({
        type: "create",
        section: view === "general" || view === "coding" ? view : undefined,
      });
    if (key === "i" && selected?.section === "coding" && active(selected))
      modal({ type: "import", task: selected });
  });
  if (!data)
    return (
      <div className="empty">
        {error
          ? "MintNotes needs its desktop database. " + error
          : "Opening MintNotes…"}
      </div>
    );
  return (
    <Context.Provider
      value={{
        data,
        view,
        go,
        repo,
        today,
        change,
        notify,
        open,
        modal,
        status,
        menu: (task, x, y) => context({ task, x, y }),
        reload,
        expanded,
        expand,
      }}
    >
      <Sidebar />
      <main>
        <TopBar ladder={ladder} toggle={toggle} />
        <div className="scroll" key={view + repo + board}>
          <div className={board ? "full" : "content"}>
            {view === "archive" ? (
              <ArchiveView />
            ) : view === "settings" ? (
              <SettingsView />
            ) : view === "upcoming" ? (
              <UpcomingView />
            ) : (
              <TaskList board={board} />
            )}
          </div>
        </div>
      </main>
      {selected && (
        <DetailDrawer key={selected.id} t={selected} hit={drawer?.hit} />
      )}
      {popup && <ContextMenu {...popup} close={() => context(undefined)} />}
      {dialog?.type === "create" && <CreateEditModal {...dialog} />}
      {dialog?.type === "jira" && <ImportJiraModal />}
      {dialog?.type === "palette" && <CommandPalette />}
      {(dialog?.type === "manual" || dialog?.type === "import") && (
        <ImportPrModal task={dialog.task} manual={dialog.type === "manual"} />
      )}
      {dialog?.type === "reason" && (
        <Modal title="Move task back" close={close}>
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault();
              transition(
                dialog.task,
                dialog.status,
                String(new FormData(e.currentTarget).get("note")),
              );
            }}
          >
            <input
              autoFocus
              name="note"
              placeholder="Reason (optional)"
              maxLength={240}
            />
            <footer>
              <button type="button" onClick={close}>
                Cancel
              </button>
              <button className="primary">Move back</button>
            </footer>
          </form>
        </Modal>
      )}
      {dialog?.type === "purge" && (
        <ConfirmDialog
          title="Delete permanently"
          text={
            "Delete “" +
            dialog.task.title +
            "” and its entire history? This cannot be undone."
          }
          close={close}
          confirm={async () => {
            if (
              await change(
                { kind: "purge", id: dialog.task.id },
                "Task permanently deleted",
              )
            ) {
              close();
              open();
            }
          }}
        />
      )}
      <UndoToast toast={toast} undo={undo} />
    </Context.Provider>
  );
}
