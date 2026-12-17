import { hashText, normalizeComment, type Thread } from "./prCommentParser";
import type { Tip, TipInput } from "./types";

export const tipCategories = [
  "PR Review",
  "Jira",
  "Code Style",
  "Validation",
  "Workflow",
];
const signal =
  /(?:\b(?:pro tip|tip|nit|optional|fyi|tipp|hinweis|vorschlag)\s*:|\b(?:consider|best practices?|convention|rule of thumb|note for next time|in the future|next time|good to know|für die zukunft|zukünftig|nächstes mal|bitte künftig|empfohlen)\b)/iu;

export function tipHash(body: string) {
  return hashText(normalizeComment(body).toLowerCase());
}

export function tipTitle(body: string) {
  const first = body
    .trim()
    .split("\n")[0]
    .replace(/^```(?:suggestion)?$|^[-*•]\s+/g, "")
    .trim();
  return first
    ? first.length > 72
      ? first.slice(0, 69).trimEnd() + "…"
      : first
    : "Suggested code change";
}

export function normalizeTipDate(date?: string | null, now = new Date()) {
  if (!date) return "";
  if (/^\d{4}-\d\d-\d\d/.test(date)) return date.slice(0, 10);
  const relative = date.match(
    /(?:vor\s+)?(\d+)\s*(seconds?|minutes?|hours?|days?|weeks?|months?|years?|Sekunden?|Minuten?|Stunden?|Tagen?|Wochen?|Monaten?|Jahren?|[smhdw])(?:\s+ago)?$/i,
  );
  const d = new Date(now);
  if (/^(?:yesterday|gestern)$/i.test(date)) d.setDate(d.getDate() - 1);
  else if (relative) {
    const n = Number(relative[1]);
    const unit = relative[2].toLowerCase();
    if (/^(year|jahr)/.test(unit)) d.setFullYear(d.getFullYear() - n);
    else if (/^(month|monat)/.test(unit)) d.setMonth(d.getMonth() - n);
    else if (/^(day|tag|d$)/.test(unit)) d.setDate(d.getDate() - n);
    else if (/^(week|woch|w$)/.test(unit)) d.setDate(d.getDate() - n * 7);
    else if (/^(hour|stund|h$)/.test(unit)) d.setHours(d.getHours() - n);
    else if (/^(min|m$)/.test(unit)) d.setMinutes(d.getMinutes() - n);
    else d.setSeconds(d.getSeconds() - n);
  } else if (!/^(?:today|heute)$/i.test(date)) {
    const localized = date
      .replace(/\bOkt\.?/i, "Oct")
      .replace(/\bDez\.?/i, "Dec")
      .replace(/\bM(?:är|rz)\.?/i, "Mar")
      .replace(/\bMai\b/i, "May");
    const numeric = date.match(/^(\d{1,2})[.](\d{1,2})[.](\d{4})$/);
    const parsed = numeric
      ? new Date(+numeric[3], +numeric[2] - 1, +numeric[1]).getTime()
      : Date.parse(localized);
    if (Number.isNaN(parsed)) return date;
    d.setTime(parsed);
  }
  return [d.getFullYear(), d.getMonth() + 1, d.getDate()]
    .map((v) => String(v).padStart(2, "0"))
    .join("-");
}

export function tipFor(
  body: string,
  info: {
    reviewer?: string | null;
    date?: string | null;
    type?: "pr" | "jira";
    task?: string;
    comment?: string;
    hash?: string;
  },
): TipInput {
  return {
    title: tipTitle(body),
    body,
    category: info.type === "jira" ? "Jira" : "PR Review",
    author: info.reviewer,
    tip_date: normalizeTipDate(info.date),
    source_type: info.type ?? "pr",
    source_task_id: info.task,
    source_comment_id: info.comment,
    source_comment_hash: info.hash,
    source_key:
      info.task && info.hash ? `${info.task}:${info.hash}` : info.comment,
    dedupe_hash: tipHash(body),
  };
}

export function extractTips(comment: Thread) {
  const found: string[] = [];
  const body = comment.body;
  let fence = "";
  let suggestion: string[] = [];
  for (const line of body.split("\n")) {
    const marker = line.match(/^\s*(```|~~~)(.*)$/);
    if (marker) {
      if (fence === marker[1]) {
        if (suggestion.length) found.push([...suggestion, line].join("\n"));
        suggestion = [];
        fence = "";
      } else if (!fence) {
        fence = marker[1];
        if (/^suggestion\b/i.test(marker[2].trim())) suggestion = [line];
      }
      continue;
    }
    if (suggestion.length) suggestion.push(line);
    if (!fence && signal.test(line))
      found.push(line.trim().replace(/^[-•*]\s+/, ""));
  }
  return [...new Set(found)].map((value) =>
    tipFor(value, {
      reviewer: comment.reviewer,
      date: comment.date,
      type: comment.sourceType,
      hash: comment.dedupeHash,
    }),
  );
}

export function similarity(a: string, b: string) {
  const tokens = (value: string) =>
    new Set(
      normalizeComment(value)
        .toLowerCase()
        .match(/[\p{L}\d]+/gu),
    );
  const left = tokens(a),
    right = tokens(b);
  if (!left.size || !right.size) return 0;
  let common = 0;
  for (const token of left) if (right.has(token)) common++;
  return (2 * common) / (left.size + right.size);
}

export function repeatedTip(tip: TipInput, tips: Tip[]) {
  return tips.find(
    (old) =>
      !old.deleted_at &&
      (old.dedupe_hash === tip.dedupe_hash ||
        similarity(old.body, tip.body) >= 0.88),
  );
}
