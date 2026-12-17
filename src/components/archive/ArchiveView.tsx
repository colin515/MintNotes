import { useState, Fragment } from "react";
import { Archive, Search } from "lucide-react";
import { useApp } from "../../lib/context";
import {
  active,
  titleCase,
  unique,
  priorities,
  type Task,
  type Hit,
} from "../../lib/types";
import { parseDate, shifted } from "../../lib/recurrence";
import { useSearch } from "../../hooks/useSearch";
import { PillDropdown } from "../common/PillDropdown";
import { EmptyState } from "../common/EmptyState";
export function Snippet({ hit }: { hit: Hit }) {
  return (
    <span className="snippet">
      {hit.snippet
        .split(/([\u0001][^\u0002]*[\u0002])/g)
        .map((s, i) =>
          s.startsWith("\u0001") ? <mark key={i}>{s.slice(1, -1)}</mark> : s,
        )}
    </span>
  );
}
const tabs = ["All", "General (Done)", "Coding (Merged)", "Recurring Log"];
const types: Record<string, string> = {
  task: "Tasks",
  jira: "Jira",
  jira_comment: "Jira",
  attachment: "Jira",
  note: "Notes",
  subtask: "Subtasks",
  review_summary: "PR Comments",
  review_comment: "PR Comments",
  review_code: "Code",
};
const date = (t: Task) => t.deleted_at?.slice(0, 10) ?? t.done_date ?? "";
const scope = (t: Task) =>
  t.deleted_at
    ? 4
    : t.is_recurring_snapshot
      ? 3
      : t.section === "coding"
        ? 2
        : 1;
export function ArchiveView() {
  const { data, today, open } = useApp(),
    [tab, select] = useState(0),
    [q, query] = useState(""),
    hits = useSearch(q);
  const [priority, setP] = useState("Priority"),
    [repo, setRepo] = useState("Repo"),
    [reviewer, setReviewer] = useState("Reviewer"),
    [range, setRange] = useState("Any"),
    [from, start] = useState(""),
    [to, end] = useState(""),
    [type, setType] = useState("All content");
  const reviewers = [...data.review_comments, ...data.review_rounds];
  const since =
    range === "Custom"
      ? from
      : range === "Last 7 days"
        ? shifted(today, -6)
        : range === "Last 30 days"
          ? shifted(today, -29)
          : range === "This year"
            ? today.slice(0, 4) + "-01-01"
            : "";
  const tasks = data.tasks
    .filter(
      (t) =>
        !active(t) &&
        !t.deleted_at &&
        (!tab || scope(t) === tab) &&
        (priority === "Priority" || t.priority === priority) &&
        (repo === "Repo" || t.repo === repo) &&
        (reviewer === "Reviewer" ||
          reviewers.some(
            (r) => r.task_id === t.id && r.reviewer === reviewer,
          )) &&
        date(t) >= since &&
        (range !== "Custom" || !to || date(t) <= to),
    )
    .sort((a, b) => date(b).localeCompare(date(a)));
  const results: { t: Task; hit?: Hit }[] = tasks.flatMap<{
    t: Task;
    hit?: Hit;
  }>((t) => {
    if (q.trim())
      return hits
        .filter(
          (h) =>
            h.task_id === t.id &&
            (type === "All content" || types[h.entity_type] === type) &&
            (reviewer === "Reviewer" || !h.reviewer || h.reviewer === reviewer),
        )
        .map((hit) => ({ t, hit }));
    if (
      (type === "Jira" && !t.jira_json) ||
      (type === "Notes" && !t.description_md) ||
      (type === "Subtasks" && !data.subtasks.some((s) => s.task_id === t.id)) ||
      (type === "PR Comments" && !reviewers.some((r) => r.task_id === t.id)) ||
      (type === "Code" &&
        !data.review_comments.some(
          (c) =>
            c.task_id === t.id &&
            (c.diff_context || c.suggested_changes_json !== "[]"),
        ))
    )
      return [];
    return [{ t, hit: undefined }];
  });
  return (
    <div className="stack">
      <div className="row wrap tabs seg">
        {tabs.map((v, i) => (
          <button
            key={v}
            className={tab === i ? "selected" : ""}
            onClick={() => select(i)}
          >
            {v}
          </button>
        ))}
      </div>
      <label className="search-field">
        <Search />
        <input
          value={q}
          onChange={(e) => query(e.target.value)}
          placeholder="Search tasks, notes, reviews and code…"
        />
      </label>
      <div className="row wrap filters">
        <PillDropdown
          kind="control"
          value={priority}
          options={["Priority", ...priorities]}
          onChange={setP}
        />
        <PillDropdown
          kind="control"
          value={repo}
          options={["Repo", ...unique(data.tasks.map((t) => t.repo))]}
          label={(v) => v}
          onChange={setRepo}
        />
        <PillDropdown
          kind="control"
          value={reviewer}
          options={["Reviewer", ...unique(reviewers.map((t) => t.reviewer))]}
          label={(v) => v}
          onChange={setReviewer}
        />
        <PillDropdown
          title="Date range"
          kind="control"
          value={range}
          options={[
            "Any",
            "Last 7 days",
            "Last 30 days",
            "This year",
            "Custom",
          ]}
          label={(v) => (v === "Any" ? "Any date" : v)}
          onChange={setRange}
        />
        {range === "Custom" && (
          <>
            <input
              type="date"
              aria-label="From"
              value={from}
              onChange={(e) => start(e.target.value)}
            />
            <input
              type="date"
              aria-label="To"
              value={to}
              onChange={(e) => end(e.target.value)}
            />
          </>
        )}
        <PillDropdown
          title="Match in"
          kind="control"
          value={type}
          options={["All content", ...unique(Object.values(types))]}
          label={(v) => "Match in · " + v}
          onChange={setType}
        />
      </div>
      {!results.length && (
        <EmptyState
          icon={Archive}
          message="No archived tasks here"
          hint={
            q
              ? "Try another search or filter"
              : "Completed tasks and deleted items appear here"
          }
        />
      )}
      {results.map(({ t, hit }, i) => {
        const subs = data.subtasks.filter((s) => s.task_id === t.id),
          reviews = data.review_comments.filter((c) => c.task_id === t.id);
        return (
          <Fragment key={i}>
            {(!i ||
              date(results[i - 1].t).slice(0, 7) !== date(t).slice(0, 7)) && (
              <h3>
                {parseDate(date(t)).toLocaleDateString("en-US", {
                  month: "long",
                  year: "numeric",
                })}
              </h3>
            )}
            <button
              className="archive-row stack tight"
              onClick={() => open(t, hit)}
            >
              <span className="row wrap">
                <span className={"pill " + t.priority}>
                  <i />
                  {titleCase(t.priority)}
                </span>
                <span className="title">{t.title}</span>
                <small className="end">{date(t)}</small>
              </span>
              <span className="row wrap">
                <span className="badge">{titleCase(t.section)}</span>
                <span className="badge">{hit?.label ?? tabs[scope(t)]}</span>
                {t.repo && <span className="tag">#{t.repo}</span>}
                {hit?.reviewer && <span className="badge">{hit.reviewer}</span>}
                <small>
                  {subs.length} subtasks · {reviews.length} comments
                </small>
              </span>
              {hit && <Snippet hit={hit} />}
            </button>
          </Fragment>
        );
      })}
    </div>
  );
}
