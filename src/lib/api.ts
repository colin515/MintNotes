import { invoke } from "@tauri-apps/api/core";
import type { Action, Data, Hit } from "./types";
export type Backup = { name: string; size: number; timestamp: string };
export type Preview = {
  tasks: number;
  subtasks: number;
  rounds: number;
  comments: number;
};
export type ReminderPopup = {
  item: {
    id: string;
    title: string;
    ticket?: string;
    when: string;
    note: string;
  };
  seconds: number;
};
export const api = {
  clipboard: () => invoke<{ html: string; text: string }>("read_clipboard"),
  link: (url: string) => invoke<void>("open_link", { url }),
  image: (id: string) => invoke<string>("image_data", { id }),
  capture: () => invoke<void>("open_capture"),
  testReminder: () => invoke<void>("test_notification"),
  shortcut: () =>
    invoke<{ binding: string; error?: string }>("shortcut_status"),
  setShortcut: (binding: string) => invoke<Data>("set_shortcut", { binding }),
  popup: () => invoke<ReminderPopup | null>("popup_read"),
  popupAction: (id: string, action: string, nextDue?: string) =>
    invoke<ReminderPopup | null>("popup_action", { id, action, nextDue }),
  page: (id: string, method: string, key?: string, value?: unknown) =>
    invoke<unknown>("page_request", { id, method, key, value }),
  copy: (text: string) => invoke<void>("copy_code", { text }),
  read: () => invoke<Data>("read"),
  change: (action: Action) => invoke<Data>("change", { action }),
  undo: () => invoke<Data>("undo"),
  search: (query: string) => invoke<Hit[]>("search", { query }),
  backups: () => invoke<Backup[]>("backups"),
  preview: (name?: string) =>
    invoke<Preview | null>("preview", { name: name ?? null }),
  import: (merge: boolean) => invoke<Data>("import_backup", { merge }),
  export: (markdown = false) => invoke<boolean>("export", { markdown }),
  folder: () => invoke<void>("open_folder"),
};
