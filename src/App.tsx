import { useReminders } from "./hooks/useReminders";
import { listen } from "@tauri-apps/api/event";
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
  codingStage,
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
import { SmartPasteModal } from "./components/coding/SmartPasteModal";
import { CodingList } from "./components/coding/CodingList";
import { LadderBoard } from "./components/coding/LadderBoard";
import { TipsView, TipEditor } from "./components/tips/TipsView";
import { TrashView } from "./components/trash/TrashView";
import { QuickActions } from "./components/layout/QuickActions";
import { AgentModal } from "./components/layout/AgentModal";
import { CustomFrame } from "./components/pages/CustomFrame";
import { ImportPrModal } from "./components/coding/ImportPrModal";
import { Modal } from "./components/common/Modal";
import { ConfirmDialog } from "./components/common/ConfirmDialog";

export default function App() {
  const [data, set] = useState<Data>(),
    [error, fail] = useState(""),
    [view, select] = useState<View>("general"),
    [repo, filter] = useState(""),
    [ladder, toggle] = useState(false),
    [calendar, showCalendar] = useState(false),
    [tip, selectTip] = useState<string>();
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
      .then((next) => {
        set(next);
        const first = next.tasks.find(
          (t) =>
            t.section === "general" &&
            active(t) &&
            (!t.next_due || t.next_due <= localDate()),
        );
        if (first) show({ id: first.id });
      })
      .catch((e) => fail(String(e)));
    const timer = setInterval(() => tick(Date.now()), 30000);
    return () => clearInterval(timer);
  }, []);
  useTheme(data?.settings);
  useReminders(notify);
  useEffect(() => {
    const listeners = [
      listen("smart-paste", () => modal({ type: "smart" })),
      listen("workspace-refresh", () => {
        void api
          .read()
          .then(set)
          .catch((e) => fail(String(e)));
      }),
      listen<string>("open-task", ({ payload }) => {
        void api
          .read()
          .then((next) => {
            set(next);
            const task = next.tasks.find((t) => t.id === payload);
            if (task) {
              select(
                task.deleted_at
                  ? "trash"
                  : task.completed_at
                    ? "archive"
                    : task.section,
              );
              show({ id: task.id });
              modal(null);
            }
          })
          .catch((e) => fail(String(e)));
      }),
    ];
    for (const listener of listeners) void listener.catch(() => {});
    return () => {
      for (const listener of listeners)
        void listener.then((unlisten) => unlisten()).catch(() => {});
    };
  }, []);
  function open(task?: Pick<Task, "id">, hit?: Hit) {
    show(task ? { id: task.id, hit } : undefined);
  }
  function go(v: View, r = "") {
    select(v);
    filter(r);
    const first = data?.tasks.find(
      (t) =>
        t.section === v &&
        active(t) &&
        (!r || t.repo === r) &&
        (!t.next_due || t.next_due <= today),
    );
    open(first);
    selectTip(undefined);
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
    if (
      t.section === "coding" &&
      order.indexOf(codingStage(t.status)) > order.indexOf(codingStage(s))
    )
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
    if (key === "quick") modal({ type: "quick" });
    if (key === "smart") modal({ type: "smart", task: selected });
    if (key === "k") modal({ type: "palette" });
    if (key === "n")
      modal({
        type: "create",
        section: view === "general" || view === "coding" ? view : undefined,
      });
    if (key === "i" && selected?.section === "coding" && active(selected))
      modal({ type: "smart", task: selected });
  }, data?.settings.quick_actions_shortcut);
  if (!data)
    return (
      <div className="empty">
        {error
          ? "MintNotes needs its desktop database. " + error
          : "Opening MintNotes…"}
      </div>
    );
  const showDetail =
    !!selected &&
    ["general", "coding", "upcoming", "archive", "trash"].includes(view);
  const page = data.custom_pages.find(
    (p) => p.enabled && `page:${p.id}` === view,
  );
  const split = view === "general" || view === "coding" || showDetail;
  return (
    <Context.Provider
      value={{
        data,
        view,
        calendar,
        showCalendar,
        selected,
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
      <main className="workspace">
        <TopBar ladder={ladder} toggle={toggle} />
        <div
          className={`workspace-body ${split ? "split" : ""} ${board ? "board-mode" : ""}`}
        >
          <div
            className="workspace-list"
            key={view + repo}
            aria-label={`${view} workspace`}
          >
            {view === "archive" ? (
              <div className="workspace-page">
                <ArchiveView />
              </div>
            ) : view === "settings" ? (
              <div className="workspace-page">
                <SettingsView />
              </div>
            ) : view === "upcoming" ? (
              <UpcomingView />
            ) : view === "tips" ? (
              <TipsView selected={tip} />
            ) : view === "trash" ? (
              <TrashView highlighted={tip} />
            ) : view === "coding" ? (
              board ? (
                <LadderBoard />
              ) : (
                <CodingList />
              )
            ) : page ? (
              <CustomFrame
                key={page.id}
                id={page.id}
                html={page.html_code}
                name={page.name}
                allow={!!page.allow_read_tasks}
              />
            ) : (
              <div className="general-pane">
                <TaskList board={false} />
              </div>
            )}
          </div>
          {split && (
            <div className="workspace-detail">
              {showDetail ? (
                <DetailDrawer
                  key={selected.id}
                  t={selected}
                  hit={drawer?.hit}
                />
              ) : (
                <p className="pane-placeholder">
                  Select an item to see its details.
                </p>
              )}
            </div>
          )}
        </div>
      </main>
      {popup && <ContextMenu {...popup} close={() => context(undefined)} />}
      {dialog?.type === "create" && <CreateEditModal {...dialog} />}
      {dialog?.type === "smart" && <SmartPasteModal task={dialog.task} />}
      {dialog?.type === "quick" && <QuickActions />}
      {dialog?.type === "ai" && <AgentModal />}
      {dialog?.type === "new-tip" && <TipEditor close={close} />}
      {dialog?.type === "palette" && <CommandPalette selectTip={selectTip} />}
      {dialog?.type === "manual" && <ImportPrModal task={dialog.task} />}
      {dialog?.type === "reason" && (
        <Modal title="Move task back" close={close}>
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault();
              transition(
                dialog.task,
                dialog.status,
                String(
                  new FormData(e.currentTarget).get("note") ?? "",
                ).trim() || undefined,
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
