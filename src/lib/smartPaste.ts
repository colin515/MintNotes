import { api } from "./api";
import { clipboard } from "./clipboard";
import { parseJira } from "./jira";
import { hashThread, parsePrComments, type Thread } from "./prCommentParser";
import { active, type Task } from "./types";

export type Paste = { html: string; text: string };
export type PasteKind = "PR Comments" | "Jira Story" | "AI Actions";
export const ticketPattern = /\b[A-Z][A-Z0-9]+-\d+\b/g;
const issue = /\/browse\/([A-Z][A-Z0-9]+-\d+)/i;
const pr = /^https?:\/\/(?:github\.com|[^/]+)\/[^/]+\/[^/]+\/pull\/\d+/i;
const noise =
  /^(?:[-•]|all|alle|reply|antworten|edit|bearbeiten|quote|zitieren|resolve conversation|unresolve conversation|add a comment|subscribe|unsubscribe|copy link|load more|show more|jump to bottom|skip to content|pull requests|issues|actions|security|insights|files changed|checks|reactions?|add reaction|add your reaction|conversation\s*\d*|(?:code|commits)\s*\d*)$/i;
const excluded =
  "script,style,template,nav,header[role=banner],footer,aside,button,svg,iframe,form,[role=navigation],[role=button],[hidden],[aria-hidden=true],.reaction-bar,.reactions,.avatar,.gh-header-actions,.comment-reactions-options,.timeline-comment-actions";
const commentSelector =
  "[id^=issuecomment-], [id^=discussion_r], [id^=pullrequestreview-], [data-comment-id], .timeline-comment, .discussion-timeline .review-comment, .js-comment, [data-testid*=comment-thread] [data-testid*=comment], .note[id], .comment-thread .comment";

export async function readPaste(): Promise<Paste> {
  try {
    return await api.clipboard();
  } catch {
    if (!navigator.clipboard?.read)
      return { text: await navigator.clipboard.readText(), html: "" };
    const items = await navigator.clipboard.read();
    const read = async (type: string) => {
      const item = items.find((candidate) => candidate.types.includes(type));
      return item ? (await item.getType(type)).text() : "";
    };
    return { html: await read("text/html"), text: await read("text/plain") };
  }
}

function safeUrl(value: string, base?: string) {
  try {
    const url = new URL(value, base);
    return ["https:", "http:"].includes(url.protocol) &&
      !url.username &&
      !url.password
      ? url.href
      : "";
  } catch {
    return "";
  }
}

function toText(node: Node, depth = 0): string {
  if (node.nodeType === 3) return node.textContent ?? "";
  if (node.nodeType !== 1 && node.nodeType !== 11) return "";
  if (depth > 100) return node.textContent ?? "";
  const el = node.nodeType === 1 ? (node as Element) : null;
  const tag = el?.localName;
  if (tag === "br") return "\n";
  if (tag === "img") return "";
  if (tag === "pre") {
    const code = el?.querySelector("code");
    const lang = code?.className.match(/\blanguage-([\w-]+)/)?.[1] ?? "";
    return (
      "\n```" + lang + "\n" + (el?.textContent ?? "").trimEnd() + "\n```\n"
    );
  }
  if (tag === "code") return "`" + (el?.textContent ?? "") + "`";
  if (tag === "li") {
    const level = Number(el?.getAttribute("data-mn-indent")) || 0;
    return (
      "\n" +
      "  ".repeat(Math.min(24, level)) +
      "- " +
      Array.from(node.childNodes)
        .map((n) => toText(n, depth + 1))
        .join("")
        .trimStart() +
      "\n"
    );
  }
  if (tag === "tr")
    return (
      "\n" +
      Array.from(el?.children ?? [])
        .map((cell) => toText(cell, depth + 1).trim())
        .join("\t") +
      "\n"
    );
  if (tag === "time" || tag === "relative-time")
    return el?.getAttribute("datetime") || el?.textContent || "";
  const value = Array.from(node.childNodes)
    .map((child) => toText(child, depth + 1))
    .join("");
  if (tag === "a" && el) {
    const url = safeUrl(el.getAttribute("href") ?? "");
    return url && value.trim() && value.trim() !== url
      ? `[${value.trim()}](${url})`
      : value;
  }
  return tag &&
    /^(?:div|p|section|article|h[1-6]|dt|dd|ul|ol|blockquote|table|main)$/.test(
      tag,
    )
    ? "\n" + value + "\n"
    : value;
}

function cleanText(text: string) {
  let fence = false;
  return clipboard(text)
    .split("\n")
    .filter((line) => {
      if (/^\s*(?:```|~~~)/.test(line)) {
        fence = !fence;
        return true;
      }
      return fence || !noise.test(line.trim());
    })
    .join("\n")
    .replace(/\n{4,}/g, "\n\n\n")
    .trim();
}

export function inspectPaste(
  paste: Paste,
  existingUrl?: string | null,
  dom = document,
) {
  const template = dom.createElement("template");
  // The template is inert. Nothing from the clipboard is attached to the live DOM.
  if (paste.html.length <= 8_000_000) {
    // Clipboard producers may include either an HTML document or a fragment.
    const start = /<body\b[^>]*>/i.exec(paste.html);
    const end = start ? paste.html.toLowerCase().lastIndexOf("</body>") : -1;
    const headLinks = start
      ? (paste.html
          .slice(0, start.index)
          .match(/<(?:base|link)\b[^>]*>/gi)
          ?.join("") ?? "")
      : "";
    const content = start
      ? paste.html.slice(
          start.index + start[0].length,
          end < 0 ? undefined : end,
        )
      : paste.html.replace(/<!doctype[^>]*>/gi, "");
    template.innerHTML = headLinks + content;
  }
  const root = template.content;
  root.querySelectorAll(excluded).forEach((element) => element.remove());
  const text = cleanText(paste.text);
  const links = Array.from(
    root.querySelectorAll("a[href],link[rel=canonical],base[href]"),
  ).map((node) => node.getAttribute("href") ?? "");
  const rawUrls = [
    ...links,
    ...(text.match(/https?:\/\/[^\s<>()"\]]+/g) ?? []),
  ];
  const absolute = rawUrls.map((url) => safeUrl(url)).filter(Boolean);
  const sourceUrl = safeUrl(
    paste.html.match(/^SourceURL:\s*(https?:\/\/[^\s]+)$/im)?.[1] ?? "",
  );
  const base =
    absolute.find((url) => pr.test(url) || issue.test(url)) ??
    (sourceUrl || undefined) ??
    existingUrl ??
    absolute.find((url) =>
      /^(?:https?:\/\/)(?:github\.com|gitlab\.com|bitbucket\.org|dev\.azure\.com)(?:\/|$)/i.test(
        url,
      ),
    );
  const urls = [
    ...absolute,
    ...links.map((url) => safeUrl(url, base)).filter(Boolean),
  ];
  const prUrl =
    urls.find((url) => pr.test(url))?.match(pr)?.[0] ??
    urls
      .find((url) =>
        /\/(?:merge_requests|pull-requests|pullrequest|review)\/\d+/i.test(url),
      )
      ?.split(/[?#]/)[0] ??
    "";
  const jiraUrl =
    urls.find((url) => new URL(url).pathname.match(issue))?.split(/[?#]/)[0] ??
    "";
  const main = root.querySelector("main,[role=main],#jira-frontend") ?? root;
  const titleNode = main.querySelector(
    "[data-testid*='summary.heading'],#summary-val,[data-testid*='issue-title'],h1",
  );
  const visibleTitle = titleNode?.textContent?.trim() ?? "";
  for (const li of root.querySelectorAll("li")) {
    let indent = 0;
    for (let parent = li.parentElement; parent; parent = parent.parentElement) {
      if (parent.localName === "li") indent++;
    }
    li.setAttribute("data-mn-indent", String(indent));
  }
  const htmlText = cleanText(toText(main));
  const storyText = htmlText || text;
  const ticketKeys = [
    ...new Set(
      [
        ...(jiraUrl.match(issue)?.slice(1) ?? []),
        ...visibleTitle.matchAll(ticketPattern),
        ...storyText.matchAll(ticketPattern),
      ].map(String),
    ),
  ].slice(0, 100);
  const candidates = Array.from(main.querySelectorAll(commentSelector));
  const commentNodes = candidates.filter((el) => {
    if (
      el.matches("[id^=pullrequestreview-]") &&
      !el.querySelector(
        ":scope > .timeline-comment .comment-body, :scope > .comment-body",
      )
    )
      return false;
    if (
      el.matches(".timeline-comment") &&
      el.closest("[id^=issuecomment-],[id^=discussion_r]") !== el &&
      el.closest("[id^=issuecomment-],[id^=discussion_r]")
    )
      return false;
    return !!el.querySelector(
      ".comment-body,.markdown-body,[data-testid*=comment-body],.note-text,.comment-content,[data-qa*=comment-content]",
    );
  });
  const rich: Thread[] = [];
  const seen = new Set<Element>();
  for (const node of commentNodes) {
    const bodyNode = node.querySelector(
      ".comment-body,.markdown-body,[data-testid*=comment-body],.note-text,.comment-content,[data-qa*=comment-content]",
    )!;
    if (seen.has(bodyNode)) continue;
    seen.add(bodyNode);
    const body = toText(bodyNode).trim();
    if (!body) continue;
    const reviewer =
      node
        .querySelector(".author,[data-testid*=author],[data-qa*=author]")
        ?.textContent?.trim() || null;
    const time = node.querySelector("relative-time,time,[datetime]");
    const date =
      time?.getAttribute("datetime") ||
      time?.getAttribute("title") ||
      time?.textContent?.trim();
    const domId = node.getAttribute("data-comment-id") || node.id;
    const link = Array.from(node.querySelectorAll("a[href]"))
      .map((a) => a.getAttribute("href") ?? "")
      .find((href) =>
        /#(?:issuecomment-|discussion_r|pullrequestreview-)/.test(href),
      );
    const externalUrl = safeUrl(
      link || (domId ? "#" + domId : ""),
      prUrl || base,
    );
    const externalId =
      externalUrl && (link || domId) ? externalUrl : domId || undefined;
    const parent = node.closest(
      ".review-thread,.js-resolvable-timeline-thread,.file,.diff-view,.discussion",
    );
    const path =
      parent
        ?.querySelector(
          ".file-info a,.file-header [title],.file-path,[data-path]",
        )
        ?.textContent?.trim() || "";
    const location = parent
      ?.querySelector("[data-line-number]")
      ?.getAttribute("data-line-number");
    const lineStart =
      location && /^\d+$/.test(location) ? Number(location) : null;
    const details = parsePrComments(body).threads[0];
    const item: Thread = {
      filePath: path || details?.filePath || "",
      fileName: path.split("/").at(-1) ?? "",
      lineStart,
      lineEnd: null,
      reviewer,
      body,
      date,
      externalId,
      externalUrl: externalId ? externalUrl || undefined : undefined,
      title: body.split("\n").find(Boolean)?.slice(0, 110) || "Review comment",
      suggestionArrow: details?.suggestionArrow ?? null,
      diffContext:
        parent?.querySelector(".diff-table,.diff-view")?.textContent?.trim() ??
        "",
      suggestedChanges: details?.suggestedChanges ?? [],
      isOutdated: /\boutdated\b/i.test(node.getAttribute("class") ?? ""),
      githubStatusHint: null,
      dedupeHash: "",
    };
    const suggestions = Array.from(
      body.matchAll(/^```suggestion[^\n]*\n([\s\S]*?)\n```/gm),
    );
    if (suggestions.length)
      item.suggestedChanges = suggestions.map((m, i) => ({
        label: `Suggestion ${i + 1}`,
        before: "",
        after: m[1],
        raw: m[1],
      }));
    item.dedupeHash = hashThread(item);
    rich.push(item);
  }
  const fallback = text || htmlText;
  const kind: PasteKind = /(?:^|\n)\s*```mintnotes-actions\b/.test(fallback)
    ? "AI Actions"
    : (jiraUrl && !prUrl) ||
        (!rich.length &&
          !prUrl &&
          /^\s*(?:Beschreibung|Description|Akzeptanzkriterien|Acceptance Criteria|Wichtige Details|Linked work items)(?:\s*[:：]|\s*$)/im.test(
            storyText,
          ))
      ? "Jira Story"
      : "PR Comments";
  return {
    kind,
    text: fallback,
    storyText,
    visibleTitle,
    prUrl,
    jiraUrl,
    ticketKeys,
    rich,
  };
}

export function jiraFromPaste(paste: ReturnType<typeof inspectPaste>) {
  const story = parseJira(paste.storyText);
  if (
    paste.visibleTitle &&
    !/^(?:Jira|Atlassian|Dashboard|Projects)$/i.test(paste.visibleTitle)
  )
    story.title =
      paste.visibleTitle.replace(/^\[?[A-Z][A-Z0-9]+-\d+\]?\s*[:–-]?\s*/, "") ||
      story.title;
  story.url ||= paste.jiraUrl;
  story.key ||=
    story.url.match(issue)?.[1]?.toUpperCase() ??
    paste.ticketKeys.find((k) => k.startsWith("XIVY-")) ??
    "";
  return story;
}

export function matchTicket(
  tasks: Task[],
  keys: string[],
  title = "",
  prUrl = "",
) {
  const coding = tasks.filter((t) => active(t) && t.section === "coding");
  return (
    coding.find(
      (t) =>
        (t.ticket_key && keys.includes(t.ticket_key)) ||
        (prUrl && prUrl === t.pr_url),
    ) ??
    coding.find(
      (t) =>
        title && t.title.trim().toLowerCase() === title.trim().toLowerCase(),
    )
  );
}
