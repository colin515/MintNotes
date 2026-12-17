import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/hashes/utils.js";
export type Suggestion = {
  label: string;
  before: string;
  after: string;
  raw: string;
};
export type Thread = {
  filePath: string;
  fileName: string;
  lineStart: number | null;
  lineEnd: number | null;
  reviewer: string | null;
  title: string;
  body: string;
  suggestionArrow: string | null;
  diffContext: string;
  suggestedChanges: Suggestion[];
  isOutdated: boolean;
  githubStatusHint: "resolved" | "outdated" | null;
  dedupeHash: string;
};
const normalize = (s: string) =>
  s
    .replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff]/gi, "")
    .replace(/\r\n?/g, "\n");
export function hashThread(
  t: Pick<
    Thread,
    | "filePath"
    | "lineStart"
    | "lineEnd"
    | "body"
    | "suggestedChanges"
    | "suggestionArrow"
  >,
) {
  const text = t.body || t.suggestedChanges[0]?.raw || t.suggestionArrow || "";
  const key = [
    t.filePath.trim(),
    t.lineStart,
    t.lineEnd,
    normalize(text).trim().replace(/\s+/g, " ").slice(0, 120),
  ].join("|");
  return bytesToHex(sha256(new TextEncoder().encode(key)));
}
const role =
  /^(?:Member|Owner|Author|Collaborator|Contributor|Write a reply.*|Diff line number\s+Diff line change|(?:commented\s+)?\d+\s*\w+\s+ago)$/i;
const handle = /^@([\w-]+)$/;
const commented = /^@?([\w-]+)\s+commented(?:\s+.*)?$/i;
const resolved =
  /^(?:Resolved|@?[\w-]+ marked this conversation as resolved\.?)$/i;
const anchor = /^Lines?\s+(\d+)(?:\s*[-–—]\s*(\d+))?$/i;
const cleanBlock = (lines: string[]) =>
  lines
    .join("\n")
    .replace(/^(?:[ \t]*\n)+/, "")
    .trimEnd();
function parseBlock(lines: string[]) {
  const plain = lines.map((l) => l.trim());
  const commentLine = plain.findIndex((l) => commented.test(l));
  const reviewerName =
    commentLine >= 0
      ? plain[commentLine].match(commented)![1]
      : plain.map((l) => l.match(handle)?.[1]).find(Boolean);
  let boundary =
    commentLine >= 0 ? commentLine : plain.findIndex((l) => handle.test(l));
  if (boundary < 0) boundary = 0;
  if (boundary && plain[boundary - 1] === reviewerName) boundary--;
  const clean = (l: string) =>
    !role.test(l.trim()) &&
    !handle.test(l.trim()) &&
    !commented.test(l.trim()) &&
    l.trim() !== reviewerName &&
    !resolved.test(l.trim()) &&
    !/^Outdated$/i.test(l.trim());
  const diffContext = cleanBlock(
    lines
      .slice(0, boundary)
      .filter(
        (l) =>
          clean(l) ||
          (handle.test(l.trim()) && l.trim() !== "@" + reviewerName),
      ),
  );
  const rest = lines.slice(boundary).filter(clean);
  const arrow = rest.find((l) => /^\s*(?:->|→)\s+/.test(l));
  const suggestionArrow = arrow?.trim().replace(/^(?:->|→)\s+/, "") ?? null;
  const [body, ...options] = rest
    .filter((l) => l !== arrow)
    .join("\n")
    .split(/^[ \t]*Suggested change[ \t]*$/gim);
  const suggestedChanges = options
    .flatMap((v, i) =>
      v
        .split(/^[ \t]*or even[ \t]*$/gim)
        .filter((s) => s.trim())
        .map((s) => splitSuggestion(s, diffContext, i)),
    )
    .map((s, i) => ({ ...s, label: "Option " + String.fromCharCode(65 + i) }));
  const isOutdated = plain.some((l) => /^Outdated$/i.test(l));
  const githubStatusHint = plain.some((l) => resolved.test(l))
    ? ("resolved" as const)
    : isOutdated
      ? ("outdated" as const)
      : null;
  return {
    body: body.trim(),
    reviewer: reviewerName ? "@" + reviewerName : null,
    diffContext,
    suggestionArrow,
    suggestedChanges,
    isOutdated,
    githubStatusHint,
  };
}
function splitSuggestion(
  value: string,
  context: string,
  index: number,
): Suggestion {
  const raw = cleanBlock(value.split("\n")),
    lines = raw.split("\n");
  const source = context
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
  let n = 0;
  for (const line of lines) {
    if (!line.trim()) continue;
    if (line.trim() !== source[n]) break;
    n++;
  }
  let split = 0;
  if (n) {
    let matched = 0;
    while (matched < n) {
      if (lines[split++].trim()) matched++;
    }
  }
  if (!split || split >= lines.length) {
    const first = lines[0].trim();
    const declaration = first
      .match(
        /^(?:(?:const|let|var|final|public|private|static)\s+)*(?:[\w<>[\].]+\s+)?[\w.]+\s*(?==|\()/,
      )?.[0]
      .trim();
    split = lines.findIndex(
      (line, i) =>
        i > 0 &&
        (line.trim() === first ||
          (!!declaration && line.trim().startsWith(declaration))),
    );
    if (split < 0) split = 0;
  }
  return {
    label: "Option " + String.fromCharCode(65 + index),
    before: lines.slice(0, split).join("\n"),
    after: cleanBlock(lines.slice(split)),
    raw,
  };
}
export function parsePrComments(input: string) {
  const lines = normalize(input).split("\n");
  const anchors = lines.flatMap((s, i) => {
    const path = s.trim(),
      m = lines[i + 1]?.trim().match(anchor);
    return m && (/\//.test(path) || /\.[\w+-]+$/.test(path))
      ? [{ i, path, start: Number(m[1]), end: m[2] ? Number(m[2]) : null }]
      : [];
  });
  const top = parseBlock(lines.slice(0, anchors[0]?.i ?? lines.length));
  const summary = top.body ? { reviewer: top.reviewer, body: top.body } : null;
  const threads: Thread[] = anchors.map(({ i, path, start, end }, j) => {
    const info = parseBlock(
      lines.slice(i + 2, anchors[j + 1]?.i ?? lines.length),
    );
    const fileName = path.split("/").at(-1)!;
    const short =
      info.body.split("\n")[0] ||
      info.suggestionArrow ||
      (info.suggestedChanges.length
        ? "Suggested change (" + info.suggestedChanges.length + " options)"
        : "Review comment");
    const title =
      fileName +
      ":L" +
      start +
      (end ? "–" + end : "") +
      " — " +
      (short.length > 86 ? short.slice(0, 83) + "…" : short);
    const thread = {
      ...info,
      filePath: path,
      fileName,
      lineStart: start,
      lineEnd: end,
      title,
    };
    return { ...thread, dedupeHash: hashThread(thread) };
  });
  return { summary, threads };
}
export function importState(
  t: Thread,
  existing: { dedupe_hash: string; status: string; is_outdated: number }[],
) {
  const old = existing.find((c) => c.dedupe_hash === t.dedupeHash);
  if (!old) return "New";
  if (t.githubStatusHint === "resolved" && old.status !== "resolved")
    return "Update: Resolved";
  if (t.isOutdated && !old.is_outdated) return "Update: Outdated";
  return "Already imported";
}
