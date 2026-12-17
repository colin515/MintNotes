import type { Jira, Step } from "./jira";
import type { Thread } from "./prCommentParser";
export const priorities = [
  "blocker",
  "important",
  "normal",
  "unimportant",
] as const;
export const general = ["open", "in_progress", "done"] as const;
export const coding = [
  "open",
  "in_progress",
  "in_pr_review",
  "ready_for_merge",
  "merged",
] as const;
export const stages = (s: Section): readonly Status[] =>
  s === "general" ? general : coding;
export type Section = "general" | "coding";
export type View = Section | "upcoming" | "archive" | "settings";
export type Priority = (typeof priorities)[number];
export type Status = (typeof general)[number] | (typeof coding)[number];
export type Task = {
  id: string;
  title: string;
  description_md: string;
  section: Section;
  priority: Priority;
  status: Status;
  status_changed_at: string;
  status_note: string | null;
  sort_order: number;
  depends_on_id: string | null;
  repo: string | null;
  recur_rule_json: string | null;
  next_due: string | null;
  due_date: string | null;
  due_time: string | null;
  tags: string | null;
  jira_json: string | null;
  completed_at: string | null;
  done_date: string | null;
  is_recurring_snapshot: number;
  source_task_id: string | null;
  deleted_at: string | null;
  created_at: string;
  updated_at: string;
};
export type Subtask = {
  parent_id: string | null;
  origin: string | null;
  id: string;
  task_id: string;
  title: string;
  priority: Priority | null;
  status: (typeof general)[number];
  sort_order: number;
};
export type Round = {
  id: string;
  task_id: string;
  round_number: number;
  reviewer: string | null;
  summary_body: string;
};
export const reviewStates = [
  "open",
  "in_progress",
  "resolved",
  "wont_fix",
] as const;
export type Review = {
  id: string;
  task_id: string;
  round_id: string;
  title: string;
  file_name: string;
  file_path: string;
  line_start: number | null;
  line_end: number | null;
  reviewer: string | null;
  status: (typeof reviewStates)[number];
  wont_fix_reason: string | null;
  body: string;
  suggestion_arrow: string | null;
  diff_context: string;
  suggested_changes_json: string;
  is_outdated: number;
  dedupe_hash: string;
};
export type Settings = {
  theme: "dark" | "light" | "system";
  accent: "mint" | "indigo" | "slate";
  notifications?: boolean;
  lead?: number;
  digest?: string;
  toasts?: boolean;
  stale_days: number;
  sidebar_collapsed: boolean;
  last_auto_backup_date: string | null;
};
export type Data = {
  tasks: Task[];
  subtasks: Subtask[];
  review_rounds: Round[];
  review_comments: Review[];
  settings: Settings;
};
export type Hit = {
  task_id: string;
  entity_type: string;
  entity_id: string;
  label: string;
  snippet: string;
  scope: string;
  reviewer: string | null;
};
export type Action =
  | {
      kind: "create";
      section: Section;
      title: string;
      priority: Priority;
      description_md: string;
      repo?: string;
      rule?: string;
      due?: string;
      due_date?: string;
      due_time?: string;
      tags?: string;
      attach?: string;
      jira?: { metadata: Jira; status: Status; steps: Step[] };
    }
  | {
      kind: "edit";
      id: string;
      title?: string;
      description_md?: string;
      repo?: string;
      schedule?: boolean;
      rule?: string;
      due?: string;
      due_date?: string;
      due_time?: string;
      tags?: string;
    }
  | {
      kind: "status";
      id: string;
      status: Status;
      note?: string;
      next_due?: string;
    }
  | { kind: "priority"; id: string; priority: Priority }
  | { kind: "link"; id: string; target: string }
  | { kind: "move"; id: string; target: string; after: boolean }
  | { kind: "trash" | "restore" | "purge" | "unlink" | "reopen"; id: string }
  | { kind: "add_subs"; id: string; titles: string[] }
  | {
      kind: "sub";
      id: string;
      sub: string;
      title?: string;
      status?: string;
      priority?: Priority | null;
      flag?: boolean;
      target?: string;
      remove?: boolean;
    }
  | {
      kind: "review";
      id: string;
      round: number;
      summary?: string;
      reviewer?: string | null;
      comments: Thread[];
    }
  | {
      kind: "comment";
      id: string;
      comment: string;
      title?: string;
      status?: string;
      reason?: string;
    }
  | { kind: "setting"; key: keyof Settings; value: string | number | boolean };
export const active = (t: Task) => !t.deleted_at && !t.completed_at;
export const rank = (p: Priority | null) => (p ? priorities.indexOf(p) : 4);
export const order = (a: Task | Subtask, b: Task | Subtask) =>
  rank(a.priority) - rank(b.priority) || a.sort_order - b.sort_order;
export function chain(tasks: Task[], task: Task) {
  let head = task;
  while (head.depends_on_id)
    head = tasks.find((t) => t.id === head.depends_on_id)!;
  const group = [head];
  for (
    let child = tasks.find((t) => t.depends_on_id === head.id);
    child;
    child = tasks.find((t) => t.depends_on_id === group.at(-1)!.id)
  )
    group.push(child);
  return group;
}
export const titleCase = (key: string) =>
  key === "in_pr_review"
    ? "In PR Review"
    : key === "ready_for_merge"
      ? "Ready for Merge"
      : key === "wont_fix"
        ? "Won’t fix"
        : key
            .split("_")
            .map((s) => s.charAt(0).toUpperCase() + s.slice(1))
            .join(" ");
export function unique(items: (string | null)[]) {
  return [...new Set(items.filter((v): v is string => !!v))].sort();
}
