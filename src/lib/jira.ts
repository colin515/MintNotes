import { clipboard, feedback, timestamp, type Feedback } from "./clipboard";
import type { Priority, Section, Status } from "./types";

export type Attachment = { name: string; date: string; author: string };
export type Jira = {
  key: string;
  url: string;
  reporter: string;
  fix_version: string;
  priority: string;
  status: string;
  type: string;
  assignee: string;
  sprint: string;
  labels: string;
  criteria: string;
  linked: string;
  completion: string;
  children: string;
  extra: string;
  attachments: Attachment[];
  comments: Feedback[];
};
export type Story = Jira & { title: string; description: string };
const fields = {
  title: ["Title", "Summary", "Titel", "Zusammenfassung"],
  key: ["Issue key", "Key", "Schlüssel"],
  priority: ["Priorität", "Priority"],
  status: ["Status"],
  type: ["Typ", "Type", "Issue type", "Vorgangstyp"],
  assignee: ["Assignee", "Zugewiesene Person", "Bearbeiter"],
  reporter: ["Reporter", "Autor", "Ersteller"],
  fix_version: [
    "Fix Versions",
    "Fix Version",
    "Fix versions",
    "Lösungsversionen",
    "Lösungsversion",
  ],
  url: ["Jira URL", "Issue URL"],
  sprint: ["Sprint"],
  labels: ["Labels", "Stichwörter", "Tags"],
  description: ["Beschreibung", "Description"],
  criteria: ["Acceptance Criteria", "Akzeptanzkriterien"],
  linked: ["Verknüpfte Vorgänge", "Linked Issues", "Linked work items"],
  attachments: ["Anhänge", "Attachments"],
  children: [
    "Sub-Tasks",
    "Subtasks",
    "Unteraufgaben",
    "Child issues",
    "Child work items",
  ],
  comments: ["Aktivität", "Kommentare", "Activity", "Comments"],
  details: ["Wichtige Details", "Details"],
};
type Field = keyof typeof fields;
const headings = Object.entries(fields).flatMap(([key, labels]) =>
  labels.map((label) => ({
    key: key as Field,
    pattern: new RegExp(
      "^" +
        label.replaceAll(" ", "\\s*") +
        "(?:\\s*[:：]\\s*|\\s+|(?=[A-ZÄÖÜ0-9])|$)(.*)$",
      "iu",
    ),
  })),
);
const prompt =
  /^(?:add\s+["“]?(?:acceptance criteria|akzeptanzkriterien|linked (?:work item|issue))["”]?|["„]?(?:acceptance criteria|akzeptanzkriterien|verknüpften vorgang)["“”]?\s+hinzufügen)$/i;
const issue = /^([A-Z][A-Z0-9_]+-\d+)\b/;
const empty = (s: string) => !s.trim() || /^[-•]$/.test(s.trim());
const tableHeader =
  /^(?:Name|Hinzugefügt am|Hinzugefügt von|Added on|Added by|Alle|All)$/i;
function attachmentRows(lines: string[]) {
  const cells = lines
    .flatMap((l) => l.split(/\t+|\s*\|\s*| {3,}/))
    .map((s) => s.trim().replace(/^[-•]\s+/, ""))
    .filter((s) => s && !tableHeader.test(s));
  const rows: Attachment[] = [];
  for (let i = 0; i < cells.length; i++) {
    let name = cells[i],
      date = "",
      author = "";
    if (timestamp.test(name)) {
      date = name;
      name = "";
    } else if (timestamp.test(cells[i + 1] ?? "")) date = cells[++i];
    if (
      date &&
      cells[i + 1] &&
      !timestamp.test(cells[i + 2] ?? "") &&
      !timestamp.test(cells[i + 1]) &&
      !/\.\w{2,6}$/.test(cells[i + 1])
    )
      author = cells[++i];
    rows.push({ name, date, author });
  }
  return rows;
}
export function parseJira(input: string): Story {
  input = clipboard(input).replace(
    /\[([^\]\n]+)\]\((https?:\/\/[^)]+)\)/g,
    "$1",
  );
  const story: Story = {
    key: "",
    url: "",
    reporter: "",
    fix_version: "",
    title: "",
    priority: "",
    status: "",
    type: "",
    assignee: "",
    sprint: "",
    labels: "",
    description: "",
    criteria: "",
    linked: "",
    children: "",
    completion: "",
    extra: "",
    attachments: [],
    comments: [],
  };
  const address = input.match(
    /https?:\/\/[^\s<>"')]+\/browse\/[A-Z][A-Z0-9]+-\d+/i,
  )?.[0];
  if (address) {
    story.url = address;
    story.key = address.split("/").at(-1)!.toUpperCase();
  }
  const blocks = {
    description: [] as string[],
    criteria: [] as string[],
    linked: [] as string[],
    children: [] as string[],
    comments: [] as string[],
    attachments: [] as string[],
    extra: [] as string[],
  };
  let field: Field | "extra" = "extra",
    preamble = true,
    fenced = false;
  for (const raw of clipboard(input).split("\n")) {
    let line = raw.trim();
    if (/^(?:```|~~~)/.test(line)) fenced = !fenced;
    if (fenced) {
      if (field in blocks) blocks[field as keyof typeof blocks].push(raw);
      else blocks.extra.push(raw);
      continue;
    }
    if (!line) {
      if (field in blocks) blocks[field as keyof typeof blocks].push("");
      continue;
    }
    if (empty(line)) continue;
    if (
      field !== "details" &&
      !(field in blocks) &&
      !preamble &&
      !story[field as Exclude<Field, keyof typeof blocks | "details">] &&
      !headings.some(
        ({ pattern }) => pattern.test(line) && pattern.exec(line)?.[1] === "",
      )
    ) {
      story[field as Exclude<Field, keyof typeof blocks | "details">] = line;
      field = "details";
      continue;
    }
    if (
      /^(?:skip to (?:main )?content|breadcrumbs?|jira|atlassian|projects|projekte|your work|ihre arbeit|search|suchen|create|erstellen|back to board|copy link|more actions)$/i.test(
        line,
      )
    )
      continue;
    if (line === address) continue;
    if (
      field === "children" &&
      /^(?:Vorgang|Issue|Work item|Summary|Key|Status|Priority|Priorität|Typ|Type|Assignee|Zugewiesene Person)$/i.test(
        line,
      )
    )
      continue;
    if (
      (field === "description" || field === "criteria") &&
      /^\s*[-*•]\s+/.test(raw) &&
      !prompt.test(line.replace(/^[-*•]\s+/, ""))
    ) {
      blocks[field].push(raw);
      continue;
    }
    if (prompt.test(line)) {
      field = "details";
      preamble = false;
      continue;
    }
    if (
      /^(?:General|More|Allgemein|Mehr|Alle|All)$/i.test(line) &&
      field !== "description" &&
      field !== "criteria"
    )
      continue;
    // Match exact headings, colon pairs and glued clipboard labels. Don't
    // interpret "Sprint 2: Quality Gate" in an attachment table as metadata.
    let value = raw;
    const label = line.replace(/^[-•]\s+/, "").replace(/\s+\(\d+\)$/, "");
    for (const { key, pattern } of headings) {
      const m = label.match(pattern);
      if (!m) continue;
      if (
        preamble &&
        !story.title &&
        key === "sprint" &&
        /^sprint\s+[^:]/i.test(label) &&
        !/^sprint\s+\d+$/i.test(label)
      )
        continue;
      const rest = m[1];
      const prefix = label.slice(0, label.length - rest.length);
      if (rest && !/[:：]\s*$/.test(prefix)) {
        if (
          [
            "attachments",
            "children",
            "comments",
            "criteria",
            "linked",
            "description",
          ].includes(field) &&
          (/\s$/.test(prefix) || /^[-•]/.test(line))
        )
          continue;
        if (!/\s$/.test(prefix) && !/^[A-ZÄÖÜ0-9]/.test(rest)) continue;
        if (
          key === "details" ||
          (key === "comments" && /^(?:alle|all)$/i.test(rest))
        )
          continue;
      }
      if (field === "comments" && key !== "comments" && /^[-•]/.test(line))
        continue;
      field = key;
      preamble = false;
      value = rest;
      line = rest.trim();
      break;
    }
    if (!line) continue;
    if (field === "children") {
      if (/^\d+\s*%\s*(?:erledigt|done|complete)$/i.test(line)) {
        story.completion = line;
        continue;
      }
    }
    if (preamble) {
      const key = line.match(issue)?.[1];
      if (key) {
        story.key ||= key;
        line = line.slice(key.length).replace(/^[\s:–-]+/, "");
        if (!line) continue;
      }
      if (!story.title && !/^[-•*]\s/.test(line)) {
        story.title = line;
        continue;
      }
    }
    if (field in blocks) blocks[field as keyof typeof blocks].push(value);
    else if (field !== "details") {
      story[field as Exclude<Field, keyof typeof blocks | "details">] = line;
      field = "details";
    } else blocks.extra.push(value);
  }
  for (const k of [
    "description",
    "criteria",
    "linked",
    "children",
    "extra",
  ] as const)
    story[k] = blocks[k].join("\n").replace(/^\n+|\s+$/g, "");
  story.attachments = attachmentRows(blocks.attachments);
  story.comments = feedback(blocks.comments.join("\n"));
  return story;
}

export function priorityOf(raw: string): Priority {
  if (/\b(blocker|highest|critical|höchste|kritisch)\b/i.test(raw))
    return "blocker";
  if (/\b(high|important|hoch|wichtig)\b/i.test(raw)) return "important";
  if (/\b(low|lowest|unimportant|niedrig|niedrigste)\b/i.test(raw))
    return "unimportant";
  return "normal";
}
export function statusOf(raw: string, section: Section): Status {
  if (/\b(done|closed|merged|erledigt|abgeschlossen)\b/i.test(raw))
    return section === "coding" ? "merged" : "done";
  if (/ready for merge|bereit zum mergen/i.test(raw) && section === "coding")
    return "ready_for_merge";
  if (/review/i.test(raw) && section === "coding") return "in_pr_review";
  return /\b(in progress|in arbeit|in bearbeitung|started|review)\b/i.test(raw)
    ? "in_progress"
    : "open";
}

export const groups = [
  "Jira sub-tasks",
  "Description",
  "Acceptance criteria",
  "Feedback",
] as const;
export type Group = (typeof groups)[number];
export type Step = {
  title: string;
  origin: Group;
  parent: number | null;
  priority: Priority;
  status: Status;
};
export function suggest(story: Story, enabled: readonly Group[] = groups) {
  const steps: Step[] = [];
  function add(origin: Group, text: string) {
    if (!enabled.includes(origin)) return;
    const stack: { indent: number; index: number }[] = [];
    let feedback = false,
      fenced = false;
    const lines = text.split("\n").filter((l) => !empty(l));
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i].replace(/\t/g, "  ");
      if (/^\s*(?:```|~~~)/.test(line)) fenced = !fenced;
      if (fenced) continue;
      const marker = line.match(/^\s*(?:[-*•☐]|\d+[.)])\s+/);
      let title = line.replace(/^\s*(?:[-*•☐]|\d+[.)])\s+/, "").trim();
      if (!title || /^(?:```|~~~)/.test(title)) continue;
      const indent = line.length - line.trimStart().length;
      if (
        origin === "Description" &&
        !marker &&
        !(title.endsWith(":") && /^\s*[-•*]/.test(lines[i + 1] ?? ""))
      )
        continue;
      if (origin === "Feedback") {
        if (/^(?:feedback|rückmeldung):?$/i.test(title)) {
          feedback = true;
          continue;
        }
        if (
          !/^(?:please|bitte|missing|fehlt|fix|add|remove|change|validate|todo|prüfen|korrigieren)\b/i.test(
            title,
          ) &&
          !(feedback && marker)
        )
          continue;
      }
      if (
        origin === "Jira sub-tasks" &&
        issue.test(title) &&
        title.match(issue)?.[1] === title &&
        lines[i + 1] &&
        !issue.test(lines[i + 1].trim())
      )
        title += " " + lines[++i].trim();
      if (origin === "Jira sub-tasks" && issue.test(title)) {
        while (
          i + 1 < lines.length &&
          /^(?:Done|Erledigt|Open|Offen|To Do|In Progress|In Arbeit|High|Medium|Low|Highest|Lowest|Hoch|Niedrig|Normal|Blocker)$/i.test(
            lines[i + 1].trim(),
          )
        )
          title += " · " + lines[++i].trim();
      }
      while (stack.length && stack.at(-1)!.indent >= indent) stack.pop();
      const parent = stack.at(-1)?.index ?? null;
      stack.push({ indent, index: steps.length });
      const row = origin === "Jira sub-tasks";
      const done =
        /^\[[xX]\]/.test(title) || (row && /^100\s*%/.test(story.completion));
      steps.push({
        origin,
        title,
        parent,
        priority: priorityOf(
          row &&
            /\b(high|low|highest|lowest|critical|blocker|hoch|niedrig|kritisch|medium)\b/i.test(
              title,
            )
            ? title
            : story.priority,
        ),
        status: done ? "done" : row ? statusOf(title, "general") : "open",
      });
    }
  }
  add(groups[0], story.children);
  add(groups[1], story.description);
  add(groups[2], story.criteria);
  for (const comment of story.comments) add(groups[3], comment.body);
  return steps;
}
