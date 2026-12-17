import { expect, it } from "vitest";
import raw from "./review.txt?raw";
import { parsePrComments, importState } from "../prCommentParser";
const { summary, threads } = parsePrComments(raw);
const path =
  "scrum-management-test/src_test/ch/ivyteam/ivy/scrum/management/dialog/newSprint/TestCalculateMaxWorkingDays.java";
it("extracts exactly one page summary and six anchored threads", () => {
  expect(summary?.reviewer).toBe("@ivy-lgi");
  expect(summary?.body).toContain("Nice 👍");
  expect(summary?.body).toContain("Improve the namings.");
  expect(threads).toHaveLength(6);
  for (const t of threads) {
    expect(t.filePath).toBe(path);
    expect(t.fileName).toBe("TestCalculateMaxWorkingDays.java");
    expect(t.reviewer).toBe("@ivy-lgi");
    expect(t.dedupeHash).toMatch(/^[a-f0-9]{64}$/);
  }
  expect(
    threads.map((t) => [
      t.lineStart,
      t.lineEnd,
      t.githubStatusHint,
      t.suggestionArrow,
    ]),
  ).toEqual([
    [14, null, "resolved", "TestMaxWorkingDays"],
    [19, 20, "resolved", "LocalDate.of(2026, Calendar.MARCH, 5)"],
    [21, 24, "outdated", null],
    [24, null, "resolved", "assertThat(12).isEqualTo(maxWorkingDays)"],
    [21, null, "resolved", "maxWorkingDays"],
    [28, null, "resolved", "calculate_sprintOnWeekend"],
  ]);
  expect(threads[5].body).toContain("😉");
  expect(threads[5].body).toContain("\n\nSome sources");
});
it("matches both suggestions to the original three lines", () => {
  const t = threads[2];
  expect(t.isOutdated).toBe(true);
  expect(
    t.suggestedChanges.map((s) => [
      s.label,
      s.before.split("\n").length,
      s.after.split("\n").length,
    ]),
  ).toEqual([
    ["Option A", 3, 2],
    ["Option B", 3, 1],
  ]);
});
it("parses the same single thread with Windows line breaks", () => {
  const single = raw.slice(
    raw.lastIndexOf("\n", raw.indexOf("Lines 21") - 2) + 1,
    raw.indexOf("Write a reply", raw.indexOf("Lines 21")),
  );
  expect(parsePrComments(single.replaceAll("\n", "\r\n"))).toEqual({
    summary: null,
    threads: [threads[2]],
  });
});
it("distinguishes duplicate, resolved and outdated re-imports", () => {
  const saved = threads.map((t) => ({
    dedupe_hash: t.dedupeHash,
    status: t.githubStatusHint === "resolved" ? "resolved" : "open",
    is_outdated: +t.isOutdated,
  }));
  for (const t of parsePrComments(raw).threads)
    expect(importState(t, saved)).toBe("Already imported");
  expect(importState(threads[0], [])).toBe("New");
  expect(importState(threads[0], [{ ...saved[0], status: "open" }])).toBe(
    "Update: Resolved",
  );
  expect(importState(threads[2], [{ ...saved[2], is_outdated: 0 }])).toBe(
    "Update: Outdated",
  );
});
it("uses declaration and safe raw fallbacks", () => {
  const t = parsePrComments(
    "foo.ts\nLines 1—2\n@dev\nSuggested change\nconst a = 1\nconst a = 2\nor even\nSuggested change\nrun()",
  ).threads[0];
  expect(t.suggestedChanges.map((s) => [s.before, s.after])).toEqual([
    ["const a = 1", "const a = 2"],
    ["", "run()"],
  ]);
});
it("preserves Java annotations before the reviewer header", () => {
  const result = parsePrComments(
    "Calc.java\nLine 2\n@Test\nvoid run() {}\nalex commented 2 weeks ago\n@alex\nCheck the name",
  );
  expect(result.threads[0].reviewer).toBe("@alex");
  expect(result.threads[0].diffContext).toBe("@Test\nvoid run() {}");
});
