import { invoke } from "@tauri-apps/api/core";
import type { Action, Data, Hit } from "./types";
export type Backup = { name: string; size: number; timestamp: string };
export type Preview = {
  tasks: number;
  subtasks: number;
  rounds: number;
  comments: number;
};
export const api = {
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
