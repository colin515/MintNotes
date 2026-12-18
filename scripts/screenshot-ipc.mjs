// Installed by Playwright before loading the real frontend. Vite never imports this file.
export function mockTauri({ data, reminder, image }) {
  if (window.top !== window) return;
  const saved = structuredClone(data);
  const pages = new Map();
  const settings = saved.settings;
  const id = () => crypto.randomUUID();
  const callbacks = new Map();
  const history = [];
  const now = () => new Date().toISOString();
  let count = 0;
  window.fixtureClipboard = { html: "", text: "" };
  window.fixtureCopied = "";
  function change(action) {
    const task = saved.tasks.find((t) => t.id === action.id);
    if (action.kind === "setting") settings[action.key] = action.value;
    if (action.kind === "batch") action.actions.forEach(change);
    if (action.kind === "create") {
      const template = saved.tasks[0];
      saved.tasks.push({
        ...template,
        id: action.request_id ?? id(),
        title: action.title,
        section: action.section,
        status: "open",
        ticket_key: action.ticket_key,
        description_md: action.description_md,
        priority: action.priority,
        due_date: action.due_date ?? null,
        due_time: action.due_time ?? null,
        deleted_at: null,
        completed_at: null,
        recur_rule_json: action.rule ?? null,
        next_due: action.due ?? null,
        pr_url: action.pr_url,
        jira_url: action.jira_url,
        jira_json: action.jira ? JSON.stringify(action.jira.metadata) : null,
        created_at: now(),
        updated_at: now(),
        sort_order: saved.tasks.length,
      });
    }
    if (action.kind === "edit" && task) Object.assign(task, action);
    if (action.kind === "status" && task) {
      task.status = action.status;
      task.status_note = action.note ?? null;
      task.late_comments = 0;
    }
    if (action.kind === "comment") {
      const comment = saved.review_comments.find(
        (c) => c.id === action.comment,
      );
      if (comment)
        Object.assign(comment, {
          status: action.status ?? comment.status,
          body: action.body ?? comment.body,
        });
    }
    if (action.kind === "review" && task) {
      if (action.pr_url) task.pr_url = action.pr_url;
      const entries = action.comments.filter(
        (comment) =>
          !saved.review_comments.some(
            (c) =>
              c.task_id === task.id && c.dedupe_hash === comment.dedupeHash,
          ),
      );
      if (!entries.length) return;
      const round = {
        id: id(),
        task_id: task.id,
        round_number: action.round,
        summary_body: "",
        reviewer: null,
      };
      saved.review_rounds.push(round);
      for (const entry of entries) {
        saved.review_comments.push({
          id: id(),
          task_id: task.id,
          round_id: round.id,
          file_path: entry.filePath,
          file_name: entry.fileName,
          line_start: entry.lineStart,
          status: "open",
          body: entry.body,
          title: entry.title,
          reviewer: entry.reviewer,
          diff_context: entry.diffContext,
          suggested_changes_json: JSON.stringify(entry.suggestedChanges),
          is_outdated: 0,
          dedupe_hash: entry.dedupeHash,
          external_id: entry.externalId,
          created_at: now(),
        });
      }
      if (["in_pr_review", "ready_for_merge"].includes(task.status))
        task.late_comments += entries.length;
    }
    if (
      action.kind === "tip_save" &&
      !saved.tips.some((t) => t.dedupe_hash === action.tip.dedupe_hash)
    ) {
      saved.tips.push({
        ...action.tip,
        id: id(),
        imported_at: now(),
        seen_count: 1,
        pinned: 0,
        deleted_at: null,
      });
    }
    if (action.kind === "page_save") {
      const page = saved.custom_pages.find((p) => p.id === action.id);
      if (page) Object.assign(page, action.page);
      else
        saved.custom_pages.push({
          ...action.page,
          id: id(),
          enabled: 1,
          allow_read_tasks: 0,
          sort_order: saved.custom_pages.length,
        });
    }
  }
  function search(query) {
    const terms = query
      .toLowerCase()
      .split(/\s+/)
      .filter((v) => v && !v.includes(":"));
    const match = (value) =>
      terms.every((term) => value.toLowerCase().includes(term));
    const scope = (task) =>
      task.deleted_at ? "trash" : task.completed_at ? "archive" : "active";
    const highlight = (value) =>
      terms.reduce((text, term) => {
        const start = text.toLowerCase().indexOf(term);
        return start < 0
          ? text
          : text.slice(0, start) +
              "\x01" +
              text.slice(start, start + term.length) +
              "\x02" +
              text.slice(start + term.length);
      }, value);
    const filterScope = (v) =>
      query.includes("in:trash")
        ? v === "trash"
        : query.includes("in:archive")
          ? v === "archive"
          : v !== "trash";
    const hit = (
      task_id,
      entity_type,
      entity_id,
      label,
      value,
      scope,
      reviewer = null,
    ) => ({
      task_id,
      entity_type,
      entity_id,
      label,
      snippet: highlight(value),
      scope,
      reviewer,
    });
    const hits = [];
    for (const task of saved.tasks) {
      if (!filterScope(scope(task))) continue;
      if (
        query.includes("in:tips") ||
        (query.includes("in:coding") && task.section !== "coding") ||
        (query.includes("in:general") && task.section !== "general")
      )
        continue;
      const value = `${task.ticket_key ?? ""} ${task.title}`.trim();
      if (match(value))
        hits.push(hit(task.id, "task", task.id, "Task", value, scope(task)));
      if (task.description_md && match(task.description_md))
        hits.push(
          hit(
            task.id,
            "note",
            task.id,
            "Note",
            task.description_md,
            scope(task),
          ),
        );
      for (const comment of saved.review_comments.filter(
        (c) => c.task_id === task.id,
      )) {
        const text = comment.file_path + " · " + comment.body;
        if (match(text))
          hits.push(
            hit(
              task.id,
              "review_comment",
              comment.id,
              "PR Comment",
              text.slice(0, 240),
              scope(task),
              comment.reviewer,
            ),
          );
      }
    }
    for (const tip of saved.tips) {
      if (
        filterScope(tip.deleted_at ? "trash" : "tips") &&
        !query.includes("in:coding") &&
        match(tip.title + " " + tip.body)
      )
        hits.push(
          hit(
            tip.id,
            "tip",
            tip.id,
            "Tip",
            tip.title + " · " + tip.body,
            tip.deleted_at ? "trash" : "tips",
            tip.author,
          ),
        );
    }
    for (const page of saved.custom_pages)
      if (page.enabled && match(page.name) && !query.includes("in:"))
        hits.push(
          hit(page.id, "page", page.id, "Custom Page", page.name, "pages"),
        );
    return hits.slice(0, 24);
  }
  window.__TAURI_INTERNALS__ = {
    metadata: {
      currentWindow: { label: "main" },
      currentWebview: { label: "main" },
    },
    transformCallback(callback) {
      callbacks.set(++count, callback);
      return count;
    },
    unregisterCallback(id) {
      callbacks.delete(id);
    },
    invoke: async (command, args = {}) => {
      switch (command) {
        case "read":
          return structuredClone(saved);
        case "change":
          history.push(structuredClone(saved));
          change(args.action);
          return structuredClone(saved);
        case "undo":
          return history.pop() ?? structuredClone(saved);
        case "search":
          return search(args.query);
        case "read_clipboard":
          return window.fixtureClipboard;
        case "copy_code":
          window.fixtureCopied = args.text;
          return;
        case "image_data":
          return image;
        case "shortcut_status":
          return { binding: "Ctrl+Alt+Space" };
        case "set_shortcut":
          settings.capture_shortcut = args.binding;
          return structuredClone(saved);
        case "backups":
          return [
            {
              name: "mintnotes-pre-upgrade-v4-20261103-151500.json",
              size: 139264,
              timestamp: "2026-11-03T15:15:00Z",
            },
          ];
        case "popup_read":
          return reminder;
        case "popup_action":
          return null;
        case "plugin:event|listen":
          return ++count;
        case "plugin:event|unlisten":
          return;
        case "page_request": {
          if (!pages.has(args.id)) pages.set(args.id, new Map());
          const store = pages.get(args.id);
          if (args.method === "storage.get") return store.get(args.key) ?? null;
          if (args.method === "storage.set") {
            store.set(args.key, args.value);
            return null;
          }
          if (args.method === "storage.remove") {
            store.delete(args.key);
            return null;
          }
          if (args.method === "storage.listKeys") return [...store.keys()];
          if (args.method === "tasks.list") {
            if (
              !saved.custom_pages.find((p) => p.id === args.id)
                ?.allow_read_tasks
            )
              throw Error("Read-only access disabled");
            return { tasks: saved.tasks, tips: saved.tips };
          }
          return null;
        }
        default:
          return null;
      }
    },
  };
  window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener() {} };
}
