import { createContext, useContext } from "react";
import type { Data, Task, View, Action, Status, Section, Hit } from "./types";
export type Dialog =
  | { type: "create"; section?: Section; task?: Task; date?: string }
  | { type: "palette" | "quick" | "ai" | "new-tip" }
  | { type: "smart"; task?: Task }
  | { type: "reason"; task: Task; status: Status }
  | { type: "manual" | "purge"; task: Task };
export type AppState = {
  data: Data;
  view: View;
  selected?: Task;
  calendar: boolean;
  showCalendar: (value: boolean) => void;
  go: (v: View, repo?: string) => void;
  repo: string;
  today: string;
  change: (action: Action, message: string) => Promise<boolean>;
  notify: (message: string) => void;
  open: (task?: Pick<Task, "id">, hit?: Hit) => void;
  modal: (value: Dialog | null) => void;
  status: (t: Task, s: Status) => void;
  menu: (t: Task, x: number, y: number) => void;
  reload: (d: Data, message?: string) => void;
  expanded: Set<string>;
  expand: (id: string, force?: boolean) => void;
};
export const Context = createContext<AppState | null>(null);
export const useApp = () => useContext(Context)!;
