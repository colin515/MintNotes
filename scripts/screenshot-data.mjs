export function fixture() {
  const local = (offset = 0) => {
    const date = new Date();
    date.setDate(date.getDate() + offset);
    return [date.getFullYear(), date.getMonth() + 1, date.getDate()]
      .map((n) => String(n).padStart(2, "0"))
      .join("-");
  };
  const ago = (hours) => new Date(Date.now() - hours * 3_600_000).toISOString();
  const uid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
  function task(n, title, section, fields = {}) {
    return {
      id: uid(n),
      title,
      section,
      description_md: "",
      priority: "normal",
      status: "open",
      status_changed_at: ago(4),
      status_note: null,
      sort_order: n,
      depends_on_id: null,
      repo: null,
      recur_rule_json: null,
      next_due: null,
      due_date: null,
      due_time: null,
      tags: null,
      jira_json: null,
      ticket_key: null,
      pr_url: null,
      jira_url: null,
      late_comments: 0,
      completed_at: null,
      done_date: null,
      is_recurring_snapshot: 0,
      source_task_id: null,
      deleted_at: null,
      created_at: ago(360),
      updated_at: ago(12),
      ...fields,
    };
  }
  const general = [
    task(1, "Review notes from the team sync", "general", {
      priority: "important",
      due_date: local(),
      due_time: "15:30",
      description_md:
        "Capture the two decisions from the meeting and make a short follow-up list.\n\n- Confirm the next pairing slot\n- Share the sprint planning notes",
    }),
    task(2, "Send the weekly progress update", "general", {
      due_date: local(2),
      due_time: "10:00",
    }),
    task(3, "Sort notes from the last sprint", "general", {
      recur_rule_json: JSON.stringify({
        freq: "weekly",
        days: [new Date().getDay()],
      }),
      next_due: local(),
      description_md: "Move durable notes into the project docs.",
    }),
    task(4, "Check backup folder", "general", {
      recur_rule_json: '{"freq":"monthly-day","dayOfMonth":1}',
      next_due: local(12),
    }),
    task(5, "Read the accessibility checklist", "general", {
      status: "in_progress",
      due_date: local(5),
    }),
    task(6, "Prepare pairing notes", "general", {
      due_date: local(1),
      due_time: "09:30",
    }),
    task(7, "Old sprint planning screenshot", "general", {
      deleted_at: ago(72),
      description_md: "Captured while validating the sprint date fields.",
    }),
    task(8, "Quarterly workspace cleanup", "general", {
      status: "done",
      completed_at: ago(120),
      done_date: local(-5),
    }),
    task(9, "Follow up on keyboard navigation", "general", {
      due_date: local(-2),
      due_time: "09:00",
    }),
  ];
  const coding = (n, number, title, status, fields = {}) =>
    task(n, title, "coding", {
      ticket_key: `XIVY-${number}`,
      status,
      repo: "ivy-project",
      pr_url: `https://github.com/colin515/MintNotes/pull/${n}`,
      ...fields,
    });
  const tasks = [
    ...general,
    coding(20, 12345, "Allow to create a new Sprint", "in_progress", {
      priority: "important",
      jira_url: "https://ivy.example.com/browse/XIVY-12345",
      description_md:
        "As ivyTeam member, I want to define sprint capacity and display it in the Sprint Overview.\n\n**Decision:** Keep the fields in local calendar time.",
    }),
    coding(21, 12361, "Restore focus after closing dialogs", "in_progress"),
    coding(22, 12190, "Preserve the issue filter on refresh", "in_progress", {
      due_date: local(3),
    }),
    coding(23, 12372, "Handle the empty task list", "in_progress"),
    coding(24, 12402, "Verify the keyboard path on Linux", "in_progress"),
    coding(25, 12281, "Normalize workspace permissions", "in_pr_review", {
      status_changed_at: ago(53),
    }),
    coding(26, 12340, "Keep sprint history in the export", "in_pr_review", {
      status_changed_at: ago(27),
      due_date: local(5),
    }),
    coding(27, 12309, "Clean up sprint date validation", "ready_for_merge", {
      status_changed_at: ago(68),
      late_comments: 2,
      due_date: local(4),
      due_time: "12:00",
    }),
    coding(28, 12188, "Stabilize issue attachment names", "ready_for_merge", {
      status_changed_at: ago(76),
      due_date: local(8),
    }),
    coding(
      29,
      12263,
      "Improve labels in the Sprint Overview",
      "ready_for_merge",
      { status_changed_at: ago(31) },
    ),
    coding(30, 12217, "Guard the importer from partial data", "merged", {
      completed_at: ago(200),
      done_date: local(-8),
    }),
  ];
  const subtasks = [
    [1, 1, "Send the API decisions to the team", "done"],
    [2, 1, "Book the next pairing session", "open"],
    [3, 1, "File sprint planning notes", "open"],
    [4, 3, "Review new workspace notes", "open"],
    [5, 20, "Implement end-date validation", "open"],
    [6, 20, "Cover leap years in the tests", "done"],
  ].map(([n, t, title, status]) => ({
    id: uid(100 + n),
    task_id: uid(t),
    parent_id: null,
    origin: null,
    title,
    status,
    priority: null,
    sort_order: n,
  }));
  const review_rounds = [
    [101, 20, 1],
    [102, 20, 2],
    [103, 25, 1],
    [104, 27, 1],
    [105, 27, 2],
    [106, 28, 1],
    [107, 29, 1],
  ].map(([n, t, round_number]) => ({
    id: uid(200 + n),
    task_id: uid(t),
    round_number,
    reviewer: "Lukas Giger",
    summary_body: "",
    created_at: ago(42),
  }));
  const note = (n, t, r, file, line, body, status = "open", more = {}) => ({
    id: uid(400 + n),
    task_id: uid(t),
    round_id: uid(200 + r),
    file_path: file,
    file_name: file.split("/").at(-1),
    line_start: line,
    line_end: null,
    reviewer: "Lukas Giger",
    status,
    wont_fix_reason: null,
    body,
    title: body.split("\n")[0].slice(0, 90),
    suggestion_arrow: null,
    diff_context: "",
    suggested_changes_json: "[]",
    is_outdated: 0,
    dedupe_hash: `sample-${n}`,
    comment_date: "2026-11-03",
    created_at: ago(r === 105 ? 4 : 120),
    source_type: "pr",
    ...more,
  });
  const pr = "https://github.com/colin515/MintNotes/pull/20";
  const review_comments = [
    note(
      1,
      20,
      101,
      "src/sprint/SprintDialog.xhtml",
      29,
      "Use the existing dialog message area for validation.",
      "resolved",
    ),
    note(
      2,
      20,
      101,
      "src/sprint/CapacityService.java",
      81,
      "Cover the empty team case in the test.",
      "resolved",
    ),
    note(
      3,
      20,
      101,
      "src/sprint/SprintDialog.xhtml",
      38,
      "Name the field `endDate` to match the form model.",
      "resolved",
    ),
    note(
      4,
      20,
      101,
      "src/sprint/SprintOverview.java",
      19,
      "The summary matches the Sprint Overview.",
      "resolved",
    ),
    note(
      5,
      20,
      102,
      "src/sprint/SprintDialog.xhtml",
      42,
      "Tested on commit `568ec8f`.\n\n**Feedback:**\n\n- Missing validation: I can enter an end date that is earlier than the start date.\n- How are the initial values set?\n  - Looks like the dialog adds three weeks to the previous dates.\n  - Maybe you can introduce more sophisticated logic in the future.",
    ),
    note(
      6,
      20,
      102,
      "src/sprint/CapacityService.java",
      67,
      "Please add acceptance criteria to stories you resolve in the future.",
      "open",
      {
        external_id: pr + "#discussion_r101",
        external_url: pr + "#discussion_r101",
      },
    ),
    note(
      7,
      20,
      102,
      "src/sprint/SprintDialog.xhtml",
      66,
      "Bitte künftig Start- und Enddatum gemeinsam validieren.",
      "open",
      {
        external_id: pr + "#discussion_r102",
        external_url: pr + "#discussion_r102",
      },
    ),
    note(
      8,
      25,
      103,
      "src/workspace/Permissions.java",
      58,
      "Document how a missing group affects access.",
      "resolved",
    ),
    note(
      9,
      27,
      104,
      "src/sprint/Dates.java",
      30,
      "Validation is consistent with the API.",
      "resolved",
    ),
    note(
      10,
      27,
      105,
      "src/sprint/Dates.java",
      74,
      "This still accepts a zero-length sprint. Can we include that edge case?",
    ),
    note(
      11,
      27,
      105,
      "src/sprint/SprintDialog.xhtml",
      42,
      "Hinweis: Die Fehlermeldung sollte den Starttermin nennen.",
    ),
    note(
      12,
      28,
      106,
      "src/files/Attachments.java",
      22,
      "Keep the original filename for export.",
      "resolved",
    ),
    note(
      13,
      28,
      106,
      "src/files/Attachments.java",
      28,
      "Use a fallback when the source name is missing.",
      "resolved",
    ),
    note(
      14,
      29,
      107,
      "src/sprint/SprintOverview.xhtml",
      19,
      "Label contrast matches the rest of the overview.",
      "resolved",
    ),
  ];
  const tips = [
    {
      id: uid(501),
      title: "Add acceptance criteria before review",
      body: "Please add acceptance criteria to stories you resolve in the future.",
      category: "Workflow",
      author: "Lukas Giger",
      tip_date: local(-3),
      imported_at: ago(18),
      source_task_id: uid(20),
      source_comment_id: uid(406),
      source_type: "pr",
      pinned: 1,
      seen_count: 3,
      dedupe_hash: "tip-1",
      deleted_at: null,
    },
    {
      id: uid(502),
      title: "Validate related dates together",
      body: 'Bitte künftig Start- und Enddatum gemeinsam validieren. Compare both values before persisting the sprint.\n\n```java\nif (endDate.isBefore(startDate)) {\n    return validationError("End date must follow start date");\n}\n```',
      category: "Validation",
      author: "Lukas Giger",
      tip_date: local(-6),
      imported_at: ago(22),
      source_task_id: uid(20),
      source_comment_id: uid(407),
      source_type: "pr",
      pinned: 0,
      seen_count: 2,
      dedupe_hash: "tip-2",
      deleted_at: null,
    },
    {
      id: uid(503),
      title: "Keep defaults grounded in prior sprints",
      body: "Consider using the prior sprint’s actual end date instead of a fixed three-week offset.",
      category: "Jira",
      author: "Anna Keller",
      tip_date: local(-7),
      imported_at: ago(24),
      source_task_id: uid(27),
      source_type: "jira",
      pinned: 0,
      seen_count: 1,
      dedupe_hash: "tip-3",
      deleted_at: null,
    },
    {
      id: uid(504),
      title: "Preserve original filenames",
      body: "Use the original name in the exported manifest even when the stored filename is a UUID.",
      category: "Code Style",
      author: "Lukas Giger",
      tip_date: local(-10),
      imported_at: ago(100),
      source_task_id: uid(28),
      source_type: "pr",
      pinned: 0,
      seen_count: 1,
      dedupe_hash: "tip-4",
      deleted_at: null,
    },
    {
      id: uid(505),
      title: "Old placeholder note",
      body: "Superseded by the team convention.",
      category: "Workflow",
      imported_at: ago(72),
      pinned: 0,
      seen_count: 1,
      dedupe_hash: "tip-5",
      deleted_at: ago(69),
    },
  ];
  const html = `<script type="application/json" id="mintnotes-meta">{"version":1,"name":"Focus Scratchpad","icon":"terminal","description":"A small workspace for the next thing you need to finish."}</script>
<main class="mn-page">
  <div class="mn-header"><div><h1>Focus Scratchpad</h1><p>Today’s working notes</p></div><span class="mn-pill" id="saved">Local storage</span></div>
  <section class="mn-card"><h2>Focus now</h2><div class="mn-row"><input class="mn-input" id="focus" aria-label="Current focus" value="XIVY-12345 · Sprint date validation"><button class="mn-btn mn-btn-primary" id="save">Save focus</button></div></section>
  <section class="mn-card"><h2>Before opening GitHub</h2><label><input type="checkbox" checked> Cover the reversed date range</label><label><input type="checkbox"> Verify the empty-team path</label><label><input type="checkbox"> Re-read the most recent review round</label></section>
  <section class="mn-card"><h2>Working notes</h2><textarea class="mn-input" id="note" rows="4">Use the existing field message area. Keep comparison at the calendar-date level.</textarea></section>
</main>
<style>#focus{flex:1}.mn-card{max-width:730px}.mn-header p{color:var(--text-secondary);margin-top:3px}</style>
<script>
const focus = document.getElementById("focus");
const note = document.getElementById("note");
const status = document.getElementById("saved");
MintNotes.storage.get("focus").then(value => { if (value) focus.value = value; });
MintNotes.storage.get("note").then(value => { if (value) note.value = value; });
document.getElementById("save").addEventListener("click", async () => {
  await MintNotes.storage.set("focus",focus.value);
  await MintNotes.storage.set("note",note.value);
  status.textContent = "Saved locally";
});
</script>`;
  const pages = [
    {
      id: uid(550),
      slug: "focus-scratchpad",
      name: "Focus Scratchpad",
      icon: "terminal",
      description: "A small workspace for working notes",
      html_code: html,
      allow_read_tasks: 0,
      enabled: 1,
      sort_order: 1,
      created_at: ago(80),
      updated_at: ago(16),
    },
  ];
  return {
    data: {
      tasks,
      subtasks,
      review_rounds,
      review_comments,
      tips,
      custom_pages: pages,
      trashed_notes: [],
      local_images: [
        {
          id: uid(580),
          task_id: uid(7),
          comment_id: null,
          mime: "image/png",
          created_at: ago(72),
        },
      ],
      settings: {
        theme: "dark",
        accent: "mint",
        stale_days: 3,
        sidebar_collapsed: false,
        last_auto_backup_date: local(),
        lead: 15,
        digest: "09:00",
        tray_on_close: true,
        popup_seconds: 60,
        notifications: true,
        ai_enabled: false,
        quick_actions_shortcut: "Ctrl+Space",
      },
    },
    pageHtml: html,
    reminder: {
      seconds: 60,
      item: {
        id: uid(27),
        title: "Clean up sprint date validation",
        ticket: "XIVY-12309",
        when: "Overdue · Today at 12:00",
        note: "Verify zero-length sprints and update the field message.",
      },
    },
    prHtml: `<nav>Pull requests Files changed Reply subscribe</nav><main><h1>XIVY-12345 Allow to create a new Sprint</h1>
<a href="${pr}">Pull request</a>
<div class="file"><div class="file-info"><a href="${pr}/files">src/sprint/CapacityService.java</a></div><span data-line-number="67"></span>
<div id="discussion_r101"><a class="author">Lukas Giger</a><relative-time datetime="2026-11-03T13:10:00Z">vor 2 Monaten</relative-time><div class="comment-body"><p>Please add acceptance criteria to stories you resolve in the future.</p></div></div></div>
<div class="file"><div class="file-info"><a href="${pr}/files">src/sprint/SprintDialog.xhtml</a></div><span data-line-number="66"></span>
<div id="discussion_r102"><a class="author">Lukas Giger</a><time datetime="2026-11-03">vor 2 Monaten</time><div class="comment-body"><p>Bitte künftig Start- und Enddatum gemeinsam validieren. Zeige die Meldung unter dem Enddatum an.</p></div></div></div>
<div class="file"><div class="file-info"><a href="${pr}/files">src/sprint/Dates.java</a></div><span data-line-number="82"></span>
<div id="discussion_r103"><a class="author">Lukas Giger</a><time datetime="2026-11-04">Nov. 04, 2026</time><div class="comment-body"><p>Consider using the previous sprint’s real end date as a default in the future.</p><button>Reply</button></div></div></div>
</main><footer>© GitHub</footer>`,
    agent:
      "```mintnotes-actions\n" +
      JSON.stringify(
        {
          version: 1,
          actions: [
            {
              kind: "update_task",
              id: uid(20),
              title: "Validate sprint start and end dates",
              priority: "important",
            },
            {
              kind: "add_subtask",
              id: uid(20),
              title: "Check the zero-length sprint case",
            },
          ],
        },
        null,
        2,
      ) +
      "\n```",
  };
}
