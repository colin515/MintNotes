// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import html from "./jira-full.html?raw";
import english from "./jira-en.txt?raw";
import mixed from "./jira-mixed.txt?raw";
import partial from "./jira-partial.txt?raw";
import review from "./review.txt?raw";
import { inspectPaste, jiraFromPaste, matchTicket } from "../smartPaste";
import { classifyComments, feedbackThread, plainReview } from "../reviewImport";
import { parsePrComments } from "../prCommentParser";
import { extractTips, normalizeTipDate, repeatedTip } from "../tips";
import type { Review, Task, Tip } from "../types";

function story(text: string, html = "") {
  return jiraFromPaste(inspectPaste({ text, html }));
}
function old(
  thread: ReturnType<typeof feedbackThread>,
  options: Partial<Review> = {},
): Review {
  return {
    id: "saved",
    task_id: "task",
    round_id: "round",
    title: thread.title,
    body: thread.body,
    file_path: thread.filePath,
    file_name: thread.fileName,
    line_start: thread.lineStart,
    line_end: thread.lineEnd,
    reviewer: thread.reviewer,
    status: "open",
    wont_fix_reason: null,
    suggestion_arrow: thread.suggestionArrow,
    diff_context: thread.diffContext,
    suggested_changes_json: "[]",
    is_outdated: 0,
    external_id: thread.externalId,
    dedupe_hash: thread.dedupeHash,
    ...options,
  };
}

describe("Smart Paste", () => {
  it("extracts all populated EN/DE Jira fields from full-page HTML", () => {
    const inspected = inspectPaste({ html, text: "Jira Projects" });
    expect(inspected.kind).toBe("Jira Story");
    const result = jiraFromPaste(inspected);
    expect(result).toMatchObject({
      title: "Allow to create a new Sprint",
      key: "XIVY-12345",
      url: "https://ivy.example.com/browse/XIVY-12345",
      priority: "Hoch",
      status: "In Arbeit",
      type: "Story",
      assignee: "Anna Keller",
      reporter: "Lukas Giger",
      sprint: "Sprint 32",
      labels: "capacity, sprint",
      fix_version: "12.0",
      completion: "100 % erledigt",
    });
    expect(result.description).toContain("    - Version code name");
    expect(result.criteria).toContain(
      "Reject an end date before the start date",
    );
    expect(result.linked).toContain("XIVY-12001");
    expect(result.children).toContain("XIVY-12347");
    expect(result.attachments).toEqual([
      {
        name: "Sprint 2: Quality Gate - Titlis 16",
        date: "Nov. 03, 2026",
        author: "",
      },
      {
        name: "Ivy Project World",
        date: "Okt. 28, 2026",
        author: "Anna Keller",
      },
    ]);
    expect(result.comments[0]).toMatchObject({
      author: "Lukas Giger",
      date: "vor 2 Monaten",
    });
    expect(result.comments[0].body).toContain("Tested on commit 568ec8f");
  });

  it("preserves exact mixed, English and partial Jira copies", () => {
    expect(story(mixed).attachments).toHaveLength(3);
    expect(story(mixed).criteria).toBe("");
    expect(story(english)).toMatchObject({
      key: "MINT-82",
      title: "Add an offline export",
    });
    expect(story(partial)).toMatchObject({ priority: "Hoch", assignee: "Ada" });
    expect(
      story(
        "https://jira.example.com/browse/XIVY-9999\nFix notes\nBeschreibung\nKeep notes",
      ),
    ).toMatchObject({
      key: "XIVY-9999",
      url: "https://jira.example.com/browse/XIVY-9999",
      title: "Fix notes",
    });
  });

  it("uses the HTML hierarchy, ignores chrome, and saves PR URLs and source IDs", () => {
    const pr = "https://github.com/owner/repo/pull/38";
    const rich = inspectPaste({
      text: "Junk copied from the whole page",
      html: `<nav>Files changed</nav><main><h1>XIVY-88332 Fix Sprint</h1>
      <a href="${pr}/files">Files</a><div class="review-thread"><div class="file-info"><a>SprintDialog.xhtml</a></div>
      <span data-line-number="42"></span><article id="discussion_r28"><span class="author">Lukas Giger</span>
      <time datetime="2026-11-03">vor 2 Monaten</time><div class="comment-body"><p>Tested on commit <code>568ec8f</code></p>
      <ul><li>Feedback:<ul><li>Missing validation</li></ul></li></ul>
      <pre><code class="language-suggestion">return false;</code></pre><button>Reply</button></div></article></div></main>`,
    });
    expect(rich.prUrl).toBe(pr);
    expect(rich.kind).toBe("PR Comments");
    expect(rich.rich[0]).toMatchObject({
      reviewer: "Lukas Giger",
      date: "2026-11-03",
      externalId: pr + "#discussion_r28",
      filePath: "SprintDialog.xhtml",
      lineStart: 42,
    });
    expect(rich.rich[0].body).toContain("  - Missing validation");
    expect(rich.rich[0].body).toContain("Tested on commit `568ec8f`");
    expect(rich.rich[0].body).not.toMatch(/Files changed|Reply|Junk/);
    expect(extractTips(rich.rich[0])[0].body).toContain("return false;");
    const task = {
      id: "match",
      section: "coding",
      ticket_key: "XIVY-88332",
      title: "Fix Sprint",
    } as Task;
    expect(matchTicket([task], rich.ticketKeys)).toBe(task);
    expect(parsePrComments(review).threads.length).toBeGreaterThan(3);
  });

  it("matches the same message after relative dates drift and shows edited comments as updates", () => {
    const source =
      "Navigation\nAlle\n- Lukas Gigervor 2 Monaten\n- Tested on commit 568ec8f\n- Feedback:\n  - Missing validation for the start date\nReply\n- ";
    const first = plainReview(
      inspectPaste({ text: source, html: "" }).text,
    ).find((thread) => thread.reviewer)!;
    const again = plainReview(
      inspectPaste({ text: source.replace("2 Monaten", "3 Monaten"), html: "" })
        .text,
    ).find((thread) => thread.reviewer)!;
    expect(first.dedupeHash).toBe(again.dedupeHash);
    expect(first.body).toContain("  - Missing validation");
    const same = classifyComments([again, again], [old(first)]);
    expect(same.map((row) => row.state)).toEqual([
      "Already imported",
      "Already imported",
    ]);
    const update = {
      ...again,
      externalId: "github:38:2",
      body: "Please also reject equal dates.",
      dedupeHash: "edited",
    };
    expect(
      classifyComments(
        [update],
        [old(first, { external_id: "github:38:2" })],
      )[0],
    ).toMatchObject({
      state: "Updated / Similar",
      thread: { updateId: "saved" },
    });
    expect(classifyComments([update], [])[0].state).toBe("New");
  });

  it("extracts reusable English and German advice without editing the source", () => {
    const body = [
      "Tested and works.",
      "- Please add acceptance criteria to stories you resolve in the future.",
      "  - Maybe you can introduce more sophisticated logic in the future.",
      "- Hinweis: bitte künftig auch den leeren Zustand prüfen.",
      "```suggestion",
      "validateDates();",
      "```",
    ].join("\n");
    const thread = feedbackThread({
      author: "Lukas Giger",
      date: "Okt. 28, 2026",
      body,
    });
    const tips = extractTips(thread);
    expect(tips).toHaveLength(4);
    expect(tips[0].tip_date).toBe("2026-10-28");
    expect(tips[1].body).toContain("more sophisticated logic");
    expect(tips[3].body).toContain("validateDates()");
    expect(thread.body).toBe(body);
    const saved = {
      ...tips[0],
      id: "old",
      imported_at: "2026-11-04",
      seen_count: 2,
      pinned: 0,
      deleted_at: null,
    } as Tip;
    expect(repeatedTip(tips[0], [saved])).toBe(saved);
    expect(
      normalizeTipDate("vor 2 Monaten", new Date("2026-11-03T12:00")),
    ).toBe("2026-09-03");
  });
});
