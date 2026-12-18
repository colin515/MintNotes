import { feedback, authorLine, timestamp } from "./clipboard";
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
  date?: string;
  externalId?: string;
  externalUrl?: string;
  sourceType?: "jira" | "pr";
  updateId?: string;
  requestId?: string;
};
const normalize = (s: string) =>
  s
    .replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff]/gi, "")
    .replace(/\r\n?/g, "\n");
export const hashText = (value: string) =>
  bytesToHex(sha256(new TextEncoder().encode(value)));
export function normalizeComment(text: string) {
  return normalize(text)
    .normalize("NFKC")
    .replace(/[\u200b-\u200d\u2060]/g, "")
    .replace(/&nbsp;|&#160;|[\u00a0\u202f]/gi, " ")
    .split("\n")
    .filter((line, i) => i !== 0 || !timestamp.test(line.trim()))
    .map((line) => line.trim().replace(/^(?:[-•*]|\d+[.)])\s+/, ""))
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
}
export function hashThread(
  t: Pick<
    Thread,
    | "filePath"
    | "lineStart"
    | "lineEnd"
    | "body"
    | "suggestedChanges"
    | "suggestionArrow"
  > &
    Partial<Pick<Thread, "reviewer">>,
) {
  const text = t.body || t.suggestedChanges[0]?.raw || t.suggestionArrow || "";
  return hashText(
    [
      t.filePath.trim(),
      t.lineStart,
      t.lineEnd,
      t.reviewer?.replace(/^@/, "").toLowerCase() ?? "",
      normalizeComment(text),
    ].join("|"),
  );
}
const role =
  /^(?:Member|Owner|Author|Collaborator|Contributor|Write a reply.*|Diff line number\s+Diff line change|(?:commented\s+)?\d+\s*\w+\s+ago)$/i;
const handle = /^@([\w-]+)$/;
const commented =
  /^@?([\p{L}\d_.-]+(?: [\p{L}\d_.-]+){0,5})\s+(?:commented|replied|left a comment)(?:\s+.*)?$/iu;
const resolved =
  /^(?:Resolved|@?[\w-]+ marked this conversation as resolved\.?)$/i;
const cleanBlock = (lines: string[]) =>
  lines
    .join("\n")
    .replace(/^(?:[ \t]*\n)+/, "")
    .trimEnd();
function parseBlock(lines: string[]) {
  let inCode = false;
  const plain = lines.map((l) => {
    const text = l.trim();
    if (/^(?:```|~~~)/.test(text)) inCode = !inCode;
    return inCode ? "" : text;
  });
  const commentLine = plain.findIndex(
    (l) => commented.test(l) || authorLine(l),
  );
  const byline = commentLine >= 0 ? authorLine(plain[commentLine]) : undefined;
  const reviewerName =
    commentLine >= 0
      ? (plain[commentLine].match(commented)?.[1] ?? byline?.author)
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
  if (
    boundary === 0 &&
    /^(?:diff --git |@@ |\+\+\+ )/.test(plain[0]) &&
    commentLine < 0 &&
    !plain.some((l) => handle.test(l))
  )
    boundary = lines.length;
  const diffContext = cleanBlock(
    lines
      .slice(0, boundary)
      .filter(
        (l) =>
          clean(l) ||
          (handle.test(l.trim()) && l.trim() !== "@" + reviewerName),
      ),
  );
  // Remove only the first header. Later replies, standalone mentions and
  // fenced code must remain part of the conversation.
  let header = true,
    fence = false;
  const rest = lines.slice(boundary).filter((line, i) => {
    const t = line.trim();
    if (/^(?:```|~~~)/.test(t)) fence = !fence;
    if (fence) return true;
    if (
      header &&
      ((!clean(line) && (!handle.test(t) || t === "@" + reviewerName)) ||
        (byline && i + boundary === commentLine))
    )
      return false;
    if (t) header = false;
    return (
      !/^(?:Write a reply(?:…|\.\.\.)?|Outdated|Resolved)$/i.test(t) &&
      !resolved.test(t)
    );
  });
  if (byline && !commented.test(plain[commentLine]) && byline.date)
    rest.unshift(byline.date);

  let arrow: string | undefined;
  const sections: string[][] = [[]];
  let code = false;
  for (const line of rest) {
    if (/^\s*(?:```|~~~)/.test(line)) code = !code;
    if (!code && !arrow && /^\s*(?:->|→)\s+/.test(line)) arrow = line;
    else if (!code && /^Suggested change$/i.test(line.trim()))
      sections.push([]);
    else sections.at(-1)!.push(line);
  }
  const suggestionArrow = arrow?.trim().replace(/^(?:->|→)\s+/, "") ?? null;
  const [body, ...options] = sections.map((s) => s.join("\n"));
  const suggestedChanges = options
    .flatMap((v, i) =>
      v
        .split(/^[ \t]*or even[ \t]*$/gim)
        .filter((s) => s.trim())
        .map((s) => splitSuggestion(s, diffContext, i)),
    )
    .map((s, i) => ({ ...s, label: "Option " + String.fromCharCode(65 + i) }));
  for (const match of body.matchAll(
    /^```suggestion[^\n]*\n([\s\S]*?)\n```[ \t]*$/gm,
  )) {
    suggestedChanges.push({
      label: "Option " + String.fromCharCode(65 + suggestedChanges.length),
      raw: match[1],
      before: "",
      after: match[1],
    });
  }
  const isOutdated = plain.some((l) => /^Outdated$/i.test(l));
  const githubStatusHint = plain.some((l) => resolved.test(l))
    ? ("resolved" as const)
    : isOutdated
      ? ("outdated" as const)
      : null;
  return {
    body: body.trim(),
    ...(byline?.date ? { date: byline.date } : {}),
    reviewer: reviewerName
      ? /\s/.test(reviewerName) ||
        (byline && !commented.test(plain[commentLine]))
        ? reviewerName
        : "@" + reviewerName
      : null,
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
type Anchor = {
  i: number;
  offset: number;
  path: string;
  start: number | null;
  end: number | null;
};
function findAnchors(lines: string[]) {
  const found: Anchor[] = [];
  let fenced = false;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (/^(?:```|~~~)/.test(line)) fenced = !fenced;
    if (fenced) continue;
    const path = line.replace(/^File\s*:?\s+/i, "");
    const ranges = lines[i + 1]
      ?.trim()
      .match(
        /^(?:Comment on )?Lines?\s+\+?(\d+)(?:\s*(?:to|[-–—])\s*\+?(\d+))?$/i,
      );
    const inline = path.match(
      /^(.+?\.[\w+-]+)(?::|#L|,\s*line\s+|\s+Line\s+)(\d+)(?:[-–]L?(\d+))?:?$/i,
    );
    const diff = line.match(/^(?:diff --git a\/.* b\/|\+\+\+ b\/)(.+)$/);
    const hunk = line.match(/^@@ -[\d,]+ \+(\d+)(?:,(\d+))? @@/);
    const prev = found.at(-1);
    const vendor = line.match(
      /^(.{1,70}?)\s+(?:started a thread on|commented on|left a comment on|reviewed)\s+([^\s]+\.[\w+-]+)(?::(\d+))?(?:\s+(.+))?$/i,
    );
    if (vendor) {
      found.push({
        i,
        path: vendor[2],
        start: +vendor[3] || null,
        end: null,
        offset: 0,
      });
      lines[i] = vendor[1] + " commented" + (vendor[4] ? " " + vendor[4] : "");
      continue;
    }
    if (inline)
      found.push({
        i,
        path: inline[1],
        offset: 1,
        start: +inline[2],
        end: +inline[3] || null,
      });
    else if (ranges && (/\//.test(path) || /\.[\w+-]+$/.test(path))) {
      found.push({
        i,
        path,
        offset: 2,
        start: +ranges[1],
        end: +ranges[2] || null,
      });
      i++;
    } else if (diff) {
      if (!line.startsWith("+++") || prev?.path !== diff[1])
        found.push({ i, path: diff[1], offset: 0, start: null, end: null });
    } else if (hunk) {
      const start = +hunk[1],
        end = +hunk[2] > 1 ? start + Number(hunk[2]) - 1 : null;
      if (prev && prev.start === null) Object.assign(prev, { start, end });
      else found.push({ i, path: prev?.path ?? "", offset: 0, start, end });
    } else if (
      /^[^\s]+\.[\w+-]+$/.test(path) &&
      lines[i + 1]?.startsWith("@@ ")
    ) {
      found.push({ i, path, offset: 1, start: null, end: null });
    }
  }
  return found;
}

function thread(
  info: ReturnType<typeof parseBlock>,
  path = "",
  start: number | null = null,
  end: number | null = null,
) {
  const fileName = path.split("/").at(-1)!;
  const short =
    info.body.split("\n")[0] ||
    info.suggestionArrow ||
    (info.suggestedChanges.length
      ? "Suggested change (" + info.suggestedChanges.length + " options)"
      : "Review comment");
  const title =
    (fileName || start
      ? (fileName || "Diff") +
        (start ? ":L" + start + (end ? "–" + end : "") : "") +
        " — "
      : "") + (short.length > 86 ? short.slice(0, 83) + "…" : short);
  const item = {
    ...info,
    filePath: path,
    fileName,
    lineStart: start,
    lineEnd: end,
    title,
  };
  return {
    ...item,
    dedupeHash: hashThread({
      ...item,
      body:
        item.body ||
        item.suggestedChanges[0]?.raw ||
        item.suggestionArrow ||
        item.diffContext,
    }),
  };
}

function plainThreads(raw: string) {
  const notes = feedback(raw);
  if (!notes.some((n) => n.author)) return [];
  return notes.map((n) =>
    thread({
      reviewer: n.author || null,
      date: n.date,
      body: [n.date, n.body].filter(Boolean).join("\n"),
      diffContext: "",
      suggestedChanges: [],
      suggestionArrow: null,
      isOutdated: false,
      githubStatusHint: null,
    }),
  );
}

function reviewBlocks(lines: string[], enabled: boolean) {
  if (!enabled) return [lines];
  let fence = false;
  let sawAuthor = false;
  let start = 0;
  const blocks: string[][] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (/^(?:```|~~~)/.test(line)) {
      fence = !fence;
      continue;
    }
    if (fence || (!commented.test(line) && !authorLine(line))) continue;
    if (sawAuthor) {
      const boundary =
        i > start && /^@[\w-]+$/.test(lines[i - 1].trim()) ? i - 1 : i;
      if (boundary > start) blocks.push(lines.slice(start, boundary));
      start = boundary;
    }
    sawAuthor = true;
  }
  blocks.push(lines.slice(start));
  return blocks;
}

export function parsePrComments(input: string, splitReplies = false) {
  const lines = normalize(input).split("\n");
  const anchors = findAnchors(lines);
  const intro = lines.slice(0, anchors[0]?.i ?? lines.length);
  const raw = anchors.length ? cleanBlock(intro) : input;
  const github =
    intro.some((l) => handle.test(l.trim())) &&
    (intro.some((l) => role.test(l.trim())) ||
      handle.test(intro[0]?.trim() ?? ""));
  const introBlocks = reviewBlocks(intro, splitReplies);
  const threads: Thread[] = github ? [] : plainThreads(raw);
  if (github && splitReplies)
    for (const block of introBlocks) {
      const info = parseBlock(block);
      if (
        info.reviewer &&
        (info.body || info.suggestionArrow || info.suggestedChanges.length)
      )
        threads.push(thread(info));
    }
  const top = github ? parseBlock(intro) : null;
  const summary =
    threads.length || !raw.trim()
      ? null
      : {
          reviewer: top?.reviewer ?? null,
          body:
            top?.body &&
            !top.diffContext &&
            !top.suggestedChanges.length &&
            !top.suggestionArrow
              ? top.body
              : raw,
        };
  anchors.forEach(({ i, offset, path, start, end }, j) => {
    const block = lines.slice(i + offset, anchors[j + 1]?.i ?? lines.length);
    for (const [index, part] of reviewBlocks(block, splitReplies).entries()) {
      const info = parseBlock(part);
      if (
        !info.body &&
        !info.suggestedChanges.length &&
        !info.suggestionArrow &&
        !info.diffContext
      )
        info.body = cleanBlock(part);
      if (
        index &&
        !info.body &&
        !info.suggestedChanges.length &&
        !info.suggestionArrow
      )
        continue;
      threads.push(thread(info, path, start, end));
    }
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
