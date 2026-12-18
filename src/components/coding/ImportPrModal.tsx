import { useState } from "react";
import { useApp } from "../../lib/context";
import { hashThread, type Thread } from "../../lib/prCommentParser";
import { classifyComments } from "../../lib/reviewImport";
import type { Action, Task } from "../../lib/types";
import { clipboardImage } from "../common/LocalImages";
import { Modal } from "../common/Modal";

export function ImportPrModal({ task }: { task: Task }) {
  const { data, change, modal, notify } = useApp();
  const [body, setBody] = useState("");
  const [filePath, setFile] = useState("");
  const [reviewer, setReviewer] = useState("");
  const [line, setLine] = useState("");
  const [advanced, setAdvanced] = useState(false);
  const [images, setImages] = useState<{ mime: string; data_base64: string }[]>(
    [],
  );
  const [busy, setBusy] = useState(false);
  const close = () => modal(null);
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (busy || (!body.trim() && !images.length)) return;
    const id = crypto.randomUUID();
    const text = body.trim();
    const comment: Thread = {
      requestId: id,
      filePath: filePath.trim(),
      fileName: filePath.split("/").at(-1)?.trim() ?? "",
      lineStart: line ? Number(line) : null,
      lineEnd: null,
      reviewer: reviewer.trim() || null,
      title: text.split("\n")[0]?.slice(0, 100) || "Pasted screenshot",
      body: text,
      suggestionArrow: null,
      diffContext: "",
      suggestedChanges: [],
      isOutdated: false,
      githubStatusHint: null,
      dedupeHash: "",
    };
    comment.dedupeHash = hashThread({ ...comment, body: text || id });
    if (
      classifyComments(
        [comment],
        data.review_comments.filter((c) => c.task_id === task.id),
      )[0].state === "Already imported"
    ) {
      notify("This comment is already on the ticket.");
      return;
    }
    const round = Math.max(
      1,
      ...data.review_rounds
        .filter((r) => r.task_id === task.id)
        .map((r) => r.round_number),
    );
    const actions: Action[] = [
      { kind: "review", id: task.id, round, comments: [comment] },
      ...images.map((image): Action => ({
        kind: "image_add",
        id: task.id,
        comment: id,
        ...image,
      })),
    ];
    setBusy(true);
    if (await change({ kind: "batch", actions }, "Comment added")) close();
    setBusy(false);
  }
  return (
    <Modal title="Add Comment" close={close}>
      <form className="stack" onSubmit={submit}>
        <label className="field">
          Comment
          <textarea
            autoFocus
            rows={5}
            placeholder="Write a comment or paste a screenshot"
            value={body}
            onChange={(e) => setBody(e.target.value)}
            onPaste={(e) =>
              clipboardImage(
                e,
                (mime, data_base64) =>
                  setImages([...images, { mime, data_base64 }]),
                notify,
              )
            }
          />
        </label>
        {images.map((_, i) => (
          <div className="row" key={i}>
            <small>Pasted screenshot {i + 1}</small>
            <button
              type="button"
              className="quiet end"
              onClick={() => setImages(images.filter((_, j) => j !== i))}
            >
              Remove
            </button>
          </div>
        ))}
        {data.settings.advanced_details && (
          <details
            open={advanced}
            onToggle={(e) => setAdvanced(e.currentTarget.open)}
          >
            <summary>Location and author</summary>
            <div className="row">
              <input
                aria-label="File path"
                placeholder="File path"
                value={filePath}
                onChange={(e) => setFile(e.target.value)}
              />
              <input
                className="number"
                type="number"
                aria-label="Line"
                placeholder="Line"
                min={1}
                value={line}
                onChange={(e) => setLine(e.target.value)}
              />
              <input
                aria-label="Author"
                placeholder="Author"
                value={reviewer}
                onChange={(e) => setReviewer(e.target.value)}
              />
            </div>
          </details>
        )}
        <footer>
          <button type="button" onClick={close}>
            Cancel
          </button>
          <button className="primary" disabled={busy}>
            Add Comment
          </button>
        </footer>
      </form>
    </Modal>
  );
}
