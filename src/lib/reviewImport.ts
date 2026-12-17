import { timestamp } from "./clipboard";
import {
  hashThread,
  normalizeComment,
  parsePrComments,
  type Thread,
} from "./prCommentParser";
import type { Review } from "./types";
import { similarity } from "./tips";
import type { Feedback } from "./clipboard";

export function feedbackThread(
  comment: Feedback,
  sourceType: "pr" | "jira" = "jira",
): Thread {
  const thread: Thread = {
    title:
      comment.body
        .trim()
        .split("\n")[0]
        ?.replace(/^[-•]\s*/, "")
        .slice(0, 110) || "Feedback",
    body: comment.body,
    date: comment.date,
    reviewer: comment.author || null,
    sourceType,
    filePath: "",
    fileName: "",
    lineStart: null,
    lineEnd: null,
    suggestionArrow: null,
    diffContext: "",
    suggestedChanges: [],
    isOutdated: false,
    githubStatusHint: null,
    dedupeHash: "",
  };
  thread.dedupeHash = hashThread(thread);
  return thread;
}

type ImportRow = {
  thread: Thread;
  state: "New" | "Already imported" | "Updated / Similar";
  old?: Review;
  reason?: string;
};
const author = (value?: string | null) =>
  (value ?? "").replace(/^@/, "").trim().toLowerCase();
export function classifyComments(
  input: Thread[],
  existing: Review[],
): ImportRow[] {
  const seen = new Set<string>();
  const hashes = new Map(
    existing.map((comment) => [comment.dedupe_hash, comment]),
  );
  const externalIds = new Map(
    existing
      .filter((comment) => comment.external_id)
      .map((comment) => [comment.external_id, comment]),
  );
  const location = (
    reviewer: string | null,
    path: string,
    line: number | null,
  ) => JSON.stringify([author(reviewer), path, line]);
  const locations = new Map<string, Review[]>();
  for (const comment of existing) {
    const key = location(
      comment.reviewer,
      comment.file_path,
      comment.line_start,
    );
    const values = locations.get(key) ?? [];
    values.push(comment);
    locations.set(key, values);
  }
  return input.map((thread) => {
    const identity = thread.externalId ?? thread.dedupeHash;
    if (seen.has(identity))
      return {
        thread,
        state: "Already imported",
        reason: "Repeated in this paste",
      };
    seen.add(identity);
    const context =
      locations.get(
        location(thread.reviewer, thread.filePath, thread.lineStart),
      ) ?? [];
    const body = normalizeComment(
      thread.body || thread.suggestionArrow || thread.diffContext,
    );
    const exact =
      hashes.get(thread.dedupeHash) ??
      context.find(
        (c) =>
          normalizeComment(c.body || c.suggestion_arrow || c.diff_context) ===
          body,
      );
    const external = thread.externalId
      ? externalIds.get(thread.externalId)
      : undefined;
    const old =
      exact ||
      external ||
      context.find((c) => similarity(c.body, thread.body) >= 0.76);
    if (!old) return { thread, state: "New" };
    if (
      exact &&
      !(thread.githubStatusHint === "resolved" && old.status !== "resolved") &&
      !(thread.isOutdated && !old.is_outdated)
    )
      return {
        thread,
        state: "Already imported",
        old,
        reason: old.external_id
          ? "Same source comment"
          : "Same author, location and content",
      };
    return {
      thread: { ...thread, updateId: old.id },
      state: "Updated / Similar",
      old,
      reason: external
        ? "Same source comment, edited"
        : "Matching author and location",
    };
  });
}

export function plainReview(text: string) {
  const parsed = parsePrComments(text, true);
  const threads = parsed.threads.map((thread) => {
    const first = thread.body.split("\n")[0]?.trim();
    if (first && timestamp.test(first))
      return {
        ...thread,
        date: thread.date ?? first,
        body: thread.body.slice(thread.body.indexOf("\n") + 1),
        title: thread.body.split("\n")[1]?.slice(0, 110) || "Review comment",
      };
    return thread;
  });
  if (parsed.summary?.body)
    threads.unshift(
      feedbackThread(
        {
          author: parsed.summary.reviewer ?? "",
          date: "",
          body: parsed.summary.body,
        },
        "pr",
      ),
    );
  return threads;
}
