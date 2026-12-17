import { it, expect } from "vitest";
import { feedback, authorLine } from "../clipboard";
import { parsePrComments } from "../prCommentParser";

it.each([
  "vor 2 Monaten",
  "vor 3 Tagen",
  "Gestern",
  "Heute",
  "2 months ago",
  "yesterday",
  "today",
  "Nov. 03, 2026",
  "Okt. 28, 2026",
  "Dez. 01, 2025",
  "Mär. 02, 2026",
  "2026-06-07",
  "2025-03-01T10:11:12Z",
])("recognizes glued localized date %s", (date) => {
  expect(authorLine("Lukas Giger" + date)).toEqual({
    author: "Lukas Giger",
    date,
  });
});
it("preserves multi-author feedback and code", () => {
  const paste =
    "Aktivität\nKommentare\nAlle\n- \n- Lukas Gigervor 2 Monaten\n- Tested on commit 568ec8f\n- Feedback:\n  - @dev keep `a()`\n    - child\n- \n- Anna Gestern\n- ok";
  const { threads } = parsePrComments(paste);
  expect(threads.map((t) => t.reviewer)).toEqual(["Lukas Giger", "Anna"]);
  expect(threads[0].body).toContain(
    "568ec8f\n- Feedback:\n  - @dev keep `a()`\n    - child",
  );
});
it("keeps unmatched text verbatim, including unknown chunks", () => {
  const text = "  Notes\r\n  - odd spacing\n-> foo \n```js\nfoo.ts:2\n```\n";
  expect(parsePrComments(text).summary?.body).toBe(text);
});
it("recognizes Slack and email pastes", () => {
  expect(
    feedback(
      "Jane 10:15 AM\nHello\nFrom: John <dev@example.org>\nSent: yesterday\nFix this",
    ),
  ).toEqual([
    { author: "Jane", date: "10:15 AM", body: "Hello" },
    { author: "John <dev@example.org>", date: "yesterday", body: "Fix this" },
  ]);
});
it.each([
  "src/a.ts:42",
  "src/a.ts#L42",
  "File: src/a.ts, line 42",
  "src/a.ts\nComment on lines +42 to +46",
])("handles inline and review anchors %s", (anchor) => {
  const { threads } = parsePrComments(
    anchor +
      "\nJane Doe commented yesterday\nPlease fix\n@alex\nAlex replied today\n👍 2\n```suggestion\nreturn 1\n```",
  );
  expect(threads[0]).toMatchObject({
    filePath: "src/a.ts",
    lineStart: 42,
    reviewer: "Jane Doe",
  });
  expect(threads[0].body).toContain("@alex\nAlex replied today\n👍 2");
  expect(threads[0].suggestedChanges[0].after).toBe("return 1");
});
it("retains unified diff hunks across files", () => {
  const { threads } = parsePrComments(
    "diff --git a/a.ts b/a.ts\n--- a/a.ts\n+++ b/a.ts\n@@ -1,1 +2,2 @@\n-old\n+new\nJane Doe commented yesterday\nCheck\ndiff --git a/b.ts b/b.ts\n@@ -3 +4 @@\n+more",
  );
  expect(threads.map((t) => [t.filePath, t.lineStart])).toEqual([
    ["a.ts", 2],
    ["b.ts", 4],
  ]);
  expect(threads[0].diffContext).toContain("+new");
  expect(threads[1].body + threads[1].diffContext).toContain("+more");
});
it.each([
  ["Alex started a thread on ui/Button.ts:13 yesterday", "GitLab"],
  ["Alex commented on ui/Button.ts:13", "Bitbucket"],
  ["ui/Button.ts\nLine 13\nAlex left a comment yesterday", "Azure DevOps"],
  ["Patch Set 4:\nFile ui/Button.ts:13:\nAlex commented yesterday", "Gerrit"],
])("extracts file and reviewer from %s (%s)", (header) => {
  const { threads } = parsePrComments(header + "\nUse a label");
  expect(threads[0]).toMatchObject({
    filePath: "ui/Button.ts",
    lineStart: 13,
    reviewer: "@Alex",
  });
  expect(threads[0].body).toContain("Use a label");
});

it("keeps code and ordinary sentences out of header detection", () => {
  const code = "```ts\n@other\nResolved\nSuggested change\n-> keep this\n```";
  const { threads } = parsePrComments(
    "app.ts:8\n@dev\nPlease fix this today\n" + code,
  );
  expect(threads[0].body).toBe("Please fix this today\n" + code);
  expect(threads[0].githubStatusHint).toBeNull();
  expect(threads[0].reviewer).toBe("@dev");
  expect(threads[0].suggestedChanges).toHaveLength(0);
});
