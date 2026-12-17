import { createContext, useContext } from "react";
import type { Data, Task, View, Action, Status, Section, Hit } from "./types";
export type Dialog =
  | { type: "create"; section?: Section; task?: Task }
  | { type: "palette" | "jira" }
  | { type: "reason"; task: Task; status: Status }
  | { type: "import" | "manual" | "purge"; task: Task };
export type AppState = {
  data: Data;
  view: View;
  go: (v: View, repo?: string) => void;
  repo: string;
  today: string;
  change: (action: Action, message: string) => Promise<boolean>;
  notify: (message: string) => void;
  open: (task?: Task, hit?: Hit) => void;
  modal: (value: Dialog | null) => void;
  status: (t: Task, s: Status) => void;
  menu: (t: Task, x: number, y: number) => void;
  reload: (d: Data) => void;
  expanded: Set<string>;
  expand: (id: string, force?: boolean) => void;
};
export const Context = createContext<AppState | null>(null);
export const useApp = () => useContext(Context)!;
