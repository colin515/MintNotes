import { z } from "zod";
import { computeNextDue, localDate } from "./recurrence";
import { feedbackThread } from "./reviewImport";
import { active, priorities, type Action, type Data, type Task } from "./types";

const title = z.string().trim().min(1).max(400);
const body = z.string().max(100_000);
const id = z.uuid();
const due = z.iso.date();
const time = z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/);
const ticket = z.string().regex(/^[A-Z][A-Z0-9]+-\d+$/);
const section = z.enum(["general", "coding"]);
const status = z.enum([
  "open",
  "in_progress",
  "done",
  "in_pr_review",
  "ready_for_merge",
  "merged",
]);
const weekday = z.number().int().min(0).max(6);
const recurrence = z.discriminatedUnion("freq", [
  z.strictObject({ freq: z.literal("daily") }),
  z.strictObject({
    freq: z.enum(["weekly", "biweekly"]),
    days: z.array(weekday).min(1).max(7),
    anchor: due.optional(),
  }),
  z.strictObject({
    freq: z.literal("monthly-day"),
    dayOfMonth: z.number().int().min(1).max(31),
  }),
  z.strictObject({
    freq: z.literal("monthly-weekday"),
    nth: z.union([
      z.literal(-1),
      z.literal(1),
      z.literal(2),
      z.literal(3),
      z.literal(4),
    ]),
    weekday,
  }),
]);
const fields = {
  title,
  description_md: body.optional(),
  ticket_key: ticket.optional(),
  due_date: due.nullable().optional(),
  due_time: time.nullable().optional(),
  recurrence: recurrence.nullable().optional(),
  priority: z.enum(priorities).optional(),
};
const protocol = z.strictObject({
  version: z.literal(1),
  actions: z
    .array(
      z.discriminatedUnion("kind", [
        z.strictObject({ kind: z.literal("create_task"), section, ...fields }),
        z.strictObject({
          kind: z.literal("update_task"),
          id,
          ...fields,
          title: title.optional(),
          status: status.optional(),
        }),
        z.strictObject({
          kind: z.enum(["complete_task", "archive_task", "unlink_task"]),
          id,
        }),
        z.strictObject({ kind: z.literal("add_subtask"), id, title }),
        z.strictObject({
          kind: z.literal("toggle_subtask"),
          id,
          subtask_id: id,
          done: z.boolean(),
        }),
        z.strictObject({
          kind: z.literal("add_comment"),
          id,
          body: body.min(1),
          author: title.optional(),
        }),
        z.strictObject({ kind: z.literal("link_tasks"), id, target_id: id }),
        z.strictObject({
          kind: z.literal("create_tip"),
          title,
          body: body.min(1),
          category: title.optional(),
          task_id: id.optional(),
        }),
      ]),
    )
    .min(1)
    .max(150),
});
export function parseAgent(text: string) {
  if (text.length > 1_500_000)
    throw new Error("AI actions exceed the size limit.");
  const block = text
    .trim()
    .match(/^```mintnotes-actions(?:\s+v1)?\s*\n([\s\S]+?)\n```$/);
  if (!block) throw new Error("Paste one mintnotes-actions fenced JSON block.");
  const validated = protocol.safeParse(JSON.parse(block[1]));
  if (!validated.success)
    throw new Error(
      validated.error.issues
        .map((issue) => `${issue.path.join(".")} · ${issue.message}`)
        .slice(0, 12)
        .join("\n"),
    );
  return validated.data;
}

export function agentExport(data: Data, includeTips: boolean) {
  const tasks = data.tasks.filter(active);
  const ids = new Set(tasks.map((t) => t.id));
  return [
    "MintNotes workspace. Return exactly one fenced `mintnotes-actions` JSON block matching protocol version 1. Use the supplied task and subtask IDs for changes.",
    `Local date/time: ${new Date().toLocaleString()} (${Intl.DateTimeFormat().resolvedOptions().timeZone})`,
    "Schema:",
    JSON.stringify(z.toJSONSchema(protocol), null, 2),
    "Workspace:",
    JSON.stringify(
      {
        tasks: tasks.map((task) => ({
          ...task,
          recurrence: task.recur_rule_json
            ? JSON.parse(task.recur_rule_json)
            : null,
        })),
        subtasks: data.subtasks.filter((s) => ids.has(s.task_id)),
        review_rounds: data.review_rounds.filter((r) => ids.has(r.task_id)),
        comments: data.review_comments.filter((c) => ids.has(c.task_id)),
        ...(includeTips
          ? { tips: data.tips.filter((t) => !t.deleted_at) }
          : {}),
      },
      null,
      2,
    ),
  ].join("\n\n");
}

export function planAgent(payload: ReturnType<typeof parseAgent>, data: Data) {
  const find = (id: string) => {
    const task = data.tasks.find((t) => t.id === id && active(t));
    if (!task) throw new Error(`Active task ${id} was not found.`);
    return task;
  };
  const round = (id: string) =>
    Math.max(
      0,
      ...data.review_rounds
        .filter((r) => r.task_id === id)
        .map((r) => r.round_number),
    ) + 1;
  return payload.actions.map((item) => {
    const actions: Action[] = [];
    const task = "id" in item ? find(item.id) : undefined;
    const schedule = (
      change: {
        recurrence?: unknown;
        due_date?: string | null;
        due_time?: string | null;
      },
      old?: Task,
    ) => {
      const rule =
        change.recurrence === undefined
          ? (old?.recur_rule_json ?? undefined)
          : change.recurrence
            ? JSON.stringify(change.recurrence)
            : undefined;
      return {
        rule,
        due: rule
          ? change.recurrence === undefined && old?.next_due
            ? old.next_due
            : computeNextDue(JSON.parse(rule), localDate(), true)
          : undefined,
        due_date: rule
          ? undefined
          : change.due_date === undefined
            ? (old?.due_date ?? undefined)
            : (change.due_date ?? undefined),
        due_time:
          change.due_time === undefined
            ? (old?.due_time ?? undefined)
            : (change.due_time ?? undefined),
      };
    };
    switch (item.kind) {
      case "create_task":
        if (item.section === "coding" && item.recurrence)
          throw new Error("Coding tickets cannot repeat.");
        actions.push({
          kind: "create",
          section: item.section,
          title: item.title,
          description_md: item.description_md ?? "",
          priority: item.priority ?? "normal",
          ticket_key: item.ticket_key,
          ...schedule(item),
        });
        break;
      case "update_task": {
        if (task!.section === "coding" && item.recurrence)
          throw new Error("Coding tickets cannot repeat.");
        actions.push({
          kind: "edit",
          id: item.id,
          title: item.title,
          description_md: item.description_md,
          ticket_key: item.ticket_key,
          schedule: true,
          ...schedule(item, task),
        });
        if (item.priority)
          actions.push({
            kind: "priority",
            id: item.id,
            priority: item.priority,
          });
        if (item.status)
          actions.push({
            kind: "status",
            id: item.id,
            status: item.status,
            next_due:
              item.status === "done" && task!.recur_rule_json
                ? computeNextDue(
                    JSON.parse(task!.recur_rule_json),
                    localDate(),
                    false,
                  )
                : undefined,
          });
        break;
      }
      case "archive_task":
      case "complete_task":
        actions.push({
          kind: "status",
          id: item.id,
          status: task!.section === "coding" ? "merged" : "done",
          next_due: task!.recur_rule_json
            ? computeNextDue(
                JSON.parse(task!.recur_rule_json),
                localDate(),
                false,
              )
            : undefined,
        });
        break;
      case "add_subtask":
        actions.push({ kind: "add_subs", id: item.id, titles: [item.title] });
        break;
      case "toggle_subtask":
        if (
          !data.subtasks.some(
            (s) => s.task_id === item.id && s.id === item.subtask_id,
          )
        )
          throw new Error("Subtask does not belong to this task.");
        actions.push({
          kind: "sub",
          id: item.id,
          sub: item.subtask_id,
          status: item.done ? "done" : "open",
        });
        break;
      case "add_comment":
        if (task!.section !== "coding")
          throw new Error("PR comments require a Coding ticket.");
        actions.push({
          kind: "review",
          id: item.id,
          round: round(item.id),
          comments: [
            feedbackThread(
              { body: item.body, author: item.author ?? "", date: "" },
              "pr",
            ),
          ],
        });
        break;
      case "link_tasks":
        find(item.target_id);
        actions.push({ kind: "link", id: item.id, target: item.target_id });
        break;
      case "unlink_task":
        actions.push({ kind: "unlink", id: item.id });
        break;
      case "create_tip":
        if (item.task_id) find(item.task_id);
        actions.push({
          kind: "tip_save",
          tip: {
            title: item.title,
            body: item.body,
            category: item.category ?? "Workflow",
            source_task_id: item.task_id,
          },
        });
        break;
    }
    const changes = Object.entries(item)
      .filter(([key]) => !["kind", "id"].includes(key))
      .map(([key, value]) => {
        const before =
          task && key in task ? task[key as keyof Task] : undefined;
        return { key: key.replaceAll("_", " "), before, after: value };
      });
    return {
      label: item.kind.replaceAll("_", " "),
      target: task?.title ?? ("title" in item ? item.title : ""),
      changes,
      actions,
    };
  });
}
