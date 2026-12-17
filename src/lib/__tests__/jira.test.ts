import { it, expect } from "vitest";
import mixed from "./jira-mixed.txt?raw";
import english from "./jira-en.txt?raw";
import partial from "./jira-partial.txt?raw";
import { parseJira, suggest, priorityOf, statusOf } from "../jira";

it("keeps the mixed Sprint story, hierarchy and attachment dates", () => {
  const story = parseJira(mixed);
  expect(story).toMatchObject({
    title: "Allow to create a new Sprint",
    criteria: "",
    linked: "",
    children: "",
    completion: "100 % erledigt",
  });
  expect(story.description).toContain(
    "  - Allows to define the following values\n    - Version code name",
  );
  expect(story.attachments).toEqual([
    {
      name: "Sprint 2: Quality Gate - Titlis 16",
      date: "Nov. 03, 2026",
      author: "",
    },
    { name: "Ivy Project World", date: "Okt. 28, 2026", author: "" },
    {
      name: "Sprint 32: Quality Gate - Diavolezza 14",
      date: "Sep. 23, 2026",
      author: "",
    },
  ]);
  expect(story.comments).toHaveLength(1);
  expect(story.comments[0]).toMatchObject({
    author: "Lukas Giger",
    date: "vor 2 Monaten",
  });
  expect(story.comments[0].body).toContain("Tested on commit 568ec8f");
  expect(story.comments[0].body).toContain(
    "Feedback:\n  - Missing validation:",
  );
  const steps = suggest(story, ["Description"]);
  expect(steps).toHaveLength(12);
  expect(steps.map((s) => s.parent)).toEqual([
    null,
    0,
    1,
    1,
    1,
    1,
    1,
    1,
    0,
    null,
    9,
    9,
  ]);
  expect(suggest(story, ["Feedback"])).toHaveLength(3);
});
it("parses English metadata, row tables, progress, links and multiple commenters", () => {
  const story = parseJira(english);
  expect(story).toMatchObject({
    key: "MINT-82",
    title: "Add an offline export",
    assignee: "Jane Adams",
    type: "Story",
    priority: "High",
    sprint: "Winter 4",
    status: "In progress",
    labels: "export, offline",
    completion: "50% done",
    linked: "is blocked by MINT-41",
  });
  expect(story.attachments.map((r) => r.author)).toEqual([
    "Jane Adams",
    "Sam Lee",
  ]);
  expect(story.comments.map((r) => r.author)).toEqual([
    "Jane Adams",
    "John Doe",
  ]);
  expect(suggest(story, ["Jira sub-tasks"])[0]).toMatchObject({
    priority: "unimportant",
    status: "done",
  });
  expect(suggest(story, ["Acceptance criteria"])).toHaveLength(2);
  expect(suggest(story, [])).toEqual([]);
  expect(statusOf(story.status, "coding")).toBe("in_progress");
});
it("accepts partial pastes with no title, glued fields, stray bullets and placeholders", () => {
  const story = parseJira(partial);
  expect(story).toMatchObject({
    title: "",
    priority: "Hoch",
    assignee: "Ada",
    linked: "",
    criteria: "",
  });
  expect(priorityOf(story.priority)).toBe("important");
  expect(story.comments[0].author).toBe("Ada");
  expect(suggest(story)).toHaveLength(3);
  expect(
    parseJira('Add "Acceptance Criteria"\nVerknüpften Vorgang hinzufügen')
      .criteria,
  ).toBe("");
  expect(parseJira("").title).toBe("");
});
it("distinguishes headings from spec bullets and column labels", () => {
  const story = parseJira(
    "Sprint planning\nDescription\n- Status\n  - Type\nSub-Tasks\nIssue\nSummary\nPriority\nStatus\nMINT-11\nValidate input\nHigh\nDone\nMINT-12 Update form\nIn Progress",
  );
  expect(story.title).toBe("Sprint planning");
  expect(story.description).toBe("- Status\n  - Type");
  expect(
    suggest(story, ["Jira sub-tasks"]).map((s) => [s.status, s.priority]),
  ).toEqual([
    ["done", "important"],
    ["in_progress", "normal"],
  ]);
});
