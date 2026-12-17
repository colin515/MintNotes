import { useState } from "react";
import { useApp } from "../../lib/context";
import {
  parsePrComments,
  hashThread,
  importState,
  type Thread,
} from "../../lib/prCommentParser";
import type { Task } from "../../lib/types";
import { Modal } from "../common/Modal";
import { PillDropdown } from "../common/PillDropdown";
type Choice = { item: Thread; state: string; checked: boolean };
export function ImportPrModal({
  task,
  manual,
}: {
  task: Task;
  manual: boolean;
}) {
  const { data, change, modal, notify } = useApp(),
    close = () => modal(null);
  const rounds = data.review_rounds.filter((r) => r.task_id === task.id),
    existing = data.review_comments.filter((c) => c.task_id === task.id);
  const last = Math.max(0, ...rounds.map((r) => r.round_number));
  const [round, target] = useState(String(last || 1)),
    [raw, set] = useState(""),
    [choices, update] = useState<Choice[]>();
  const [summary, setSummary] = useState<{
      body: string;
      reviewer: string | null;
    } | null>(null),
    [include, check] = useState(false);
  const [title, name] = useState(""),
    [file, path] = useState(""),
    [line, number] = useState(""),
    [reviewer, author] = useState("");
  function preview() {
    const result = parsePrComments(raw);
    if (!result.summary && !result.threads.length) {
      notify("No review text found");
      return;
    }
    setSummary(result.summary);
    check(
      !!result.summary &&
        !rounds.some((r) => r.summary_body === result.summary?.body),
    );
    const seen = new Set<string>();
    update(
      result.threads.map((item) => {
        const state = seen.has(item.dedupeHash)
          ? "Already imported"
          : importState(item, existing);
        seen.add(item.dedupeHash);
        return { item, checked: state !== "Already imported", state };
      }),
    );
  }
  async function submit() {
    const comments = choices?.filter((c) => c.checked).map((c) => c.item) ?? [];
    if (manual) {
      const t: Thread = {
        filePath: file,
        fileName: file.split("/").at(-1)!,
        lineStart: line ? +line : null,
        lineEnd: null,
        reviewer: reviewer ? "@" + reviewer.replace(/^@/, "") : null,
        title: title.trim(),
        body: raw,
        suggestionArrow: null,
        diffContext: "",
        suggestedChanges: [],
        isOutdated: false,
        githubStatusHint: null,
        dedupeHash: "",
      };
      t.dedupeHash = hashThread({ ...t, body: t.body || t.title });
      if (existing.some((c) => c.dedupe_hash === t.dedupeHash)) {
        notify("Already imported");
        return;
      }
      comments.push(t);
    }
    if (
      await change(
        {
          kind: "review",
          id: task.id,
          round: +round,
          reviewer: summary?.reviewer,
          summary: include ? summary?.body : undefined,
          comments,
        },
        manual ? "Comment added" : "Review imported",
      )
    )
      close();
  }
  return (
    <Modal
      title={
        manual
          ? "Add Comment"
          : choices
            ? "Import Preview"
            : "Import PR Comments"
      }
      close={close}
      wide={!manual}
    >
      {manual && (
        <>
          <input
            autoFocus
            placeholder="Comment title"
            value={title}
            onChange={(e) => name(e.target.value)}
          />
          <input
            placeholder="File path"
            value={file}
            onChange={(e) => path(e.target.value)}
          />
          <div className="row">
            <input
              placeholder="Line"
              min="1"
              type="number"
              value={line}
              onChange={(e) => number(e.target.value)}
            />
            <input
              placeholder="@reviewer"
              value={reviewer}
              onChange={(e) => author(e.target.value)}
            />
          </div>
        </>
      )}
      {!choices ? (
        <textarea
          autoFocus={!manual}
          rows={manual ? 5 : 14}
          value={raw}
          placeholder={
            manual
              ? "Comment body"
              : "Paste a GitHub review page or a single comment…"
          }
          onChange={(e) => set(e.target.value)}
        />
      ) : (
        <>
          {summary && (
            <label className="banner">
              <input
                type="checkbox"
                checked={include}
                onChange={(e) => check(e.target.checked)}
              />{" "}
              Reviewer Summary {summary.reviewer}
              <p className="preserve">{summary.body}</p>
            </label>
          )}
          {choices.map(({ item, state, checked }, i) => (
            <div key={i} className="stack tight">
              <label>
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={(e) =>
                    update(
                      choices.map((c, j) =>
                        i === j ? { ...c, checked: e.target.checked } : c,
                      ),
                    )
                  }
                />{" "}
                {state} · {item.reviewer} {item.isOutdated && " · Outdated"}
              </label>
              <input
                value={item.title}
                onChange={(e) =>
                  update(
                    choices.map((c, j) =>
                      i === j
                        ? { ...c, item: { ...item, title: e.target.value } }
                        : c,
                    ),
                  )
                }
              />
            </div>
          ))}
        </>
      )}
      <footer>
        {(choices || manual) && (
          <PillDropdown
            kind="control"
            value={round}
            options={[
              ...rounds.map((r) => String(r.round_number)),
              String(last + 1),
            ]}
            label={(v) => (+v > last ? "New Round " : "Add to Round ") + v}
            onChange={target}
          />
        )}
        <button
          className="end"
          onClick={choices ? () => update(undefined) : close}
        >
          {choices ? "Back" : "Cancel"}
        </button>
        {choices || manual ? (
          <button
            className="primary"
            disabled={
              manual
                ? !title.trim()
                : (!include && !choices?.some((c) => c.checked)) ||
                  choices?.some((c) => c.checked && !c.item.title.trim())
            }
            onClick={submit}
          >
            {manual ? "Add Comment" : "Import selected"}
          </button>
        ) : (
          <button className="primary" disabled={!raw.trim()} onClick={preview}>
            Preview
          </button>
        )}
      </footer>
    </Modal>
  );
}
