import { useState } from "react";
import {
  ArrowUpRight,
  Lightbulb,
  Pencil,
  Pin,
  Plus,
  Trash2,
} from "lucide-react";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { useApp } from "../../lib/context";
import { tipCategories, tipHash } from "../../lib/tips";
import { taskTicket, type Tip } from "../../lib/types";
import { Modal } from "../common/Modal";

function dateLabel(raw: string) {
  const date = new Date(raw.length === 10 ? raw + "T12:00:00" : raw);
  if (Number.isNaN(date.valueOf())) return raw;
  const days = Math.round((date.valueOf() - Date.now()) / 86_400_000);
  const relative = new Intl.RelativeTimeFormat("en", {
    numeric: "auto",
  }).format(days, "day");
  return `${date.toLocaleDateString("en", { month: "short", day: "numeric", year: "numeric" })} · ${relative}`;
}

export function TipEditor({ tip, close }: { tip?: Tip; close: () => void }) {
  const { change } = useApp();
  const [title, setTitle] = useState(tip?.title ?? "");
  const [body, setBody] = useState(tip?.body ?? "");
  const [category, setCategory] = useState(tip?.category ?? "Workflow");
  const [author, setAuthor] = useState(tip?.author ?? "");
  const [date, setDate] = useState(tip?.tip_date ?? "");
  return (
    <Modal title={tip ? "Edit Tip" : "New Tip"} close={close}>
      <form
        className="stack"
        onSubmit={async (e) => {
          e.preventDefault();
          if (
            await change(
              {
                kind: "tip_save",
                id: tip?.id,
                tip: {
                  title,
                  body,
                  category,
                  author,
                  tip_date: date,
                  dedupe_hash: tip?.dedupe_hash ?? tipHash(body),
                },
              },
              tip ? "Tip saved" : "Tip added",
            )
          )
            close();
        }}
      >
        <label className="field">
          Title
          <input
            required
            autoFocus
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
        </label>
        <label className="field">
          Tip
          <textarea
            required
            rows={6}
            value={body}
            onChange={(e) => setBody(e.target.value)}
          />
        </label>
        <div className="row wrap">
          <label className="field">
            Category
            <input
              required
              list="tip-categories"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
            />
          </label>
          <datalist id="tip-categories">
            {tipCategories.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </datalist>
          <label className="field">
            Author
            <input value={author} onChange={(e) => setAuthor(e.target.value)} />
          </label>
          <label className="field">
            Tip date
            <input
              placeholder="YYYY-MM-DD"
              value={date}
              onChange={(e) => setDate(e.target.value)}
            />
          </label>
        </div>
        <footer>
          <button type="button" onClick={close}>
            Cancel
          </button>
          <button className="primary">Save Tip</button>
        </footer>
      </form>
    </Modal>
  );
}

export function TipsView({ selected }: { selected?: string }) {
  const { data, go, open, change, modal } = useApp();
  const [edit, setEdit] = useState<Tip>();
  const [category, setCategory] = useState("");
  const [source, setSource] = useState("");
  const [pinned, setPinned] = useState(false);
  const [sort, setSort] = useState("date");
  const live = data.tips.filter((t) => !t.deleted_at);
  const categories = [...new Set(live.map((t) => t.category))].sort();
  const tips = live
    .filter(
      (t) =>
        (!category || t.category === category) &&
        (!source || t.source_type === source) &&
        (!pinned || t.pinned),
    )
    .sort(
      (a, b) =>
        b.pinned - a.pinned ||
        (sort === "repeated"
          ? b.seen_count - a.seen_count
          : sort === "added"
            ? b.imported_at.localeCompare(a.imported_at)
            : (b.tip_date || b.imported_at).localeCompare(
                a.tip_date || a.imported_at,
              )),
    );
  return (
    <section className="tips-view stack">
      <div className="row wrap view-toolbar">
        <label>
          Category{" "}
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value)}
          >
            <option value="">All categories</option>
            {categories.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </label>
        <label>
          Source{" "}
          <select value={source} onChange={(e) => setSource(e.target.value)}>
            <option value="">All sources</option>
            <option value="pr">PR Review</option>
            <option value="jira">Jira</option>
            <option value="manual">Manual</option>
          </select>
        </label>
        <label>
          <input
            type="checkbox"
            checked={pinned}
            onChange={(e) => setPinned(e.target.checked)}
          />
          Pinned
        </label>
        <select
          aria-label="Sort tips"
          value={sort}
          onChange={(e) => setSort(e.target.value)}
        >
          <option value="date">Tip date</option>
          <option value="added">Recently added</option>
          <option value="repeated">Most repeated</option>
        </select>
        <button className="end" onClick={() => modal({ type: "new-tip" })}>
          <Plus />
          New Tip
        </button>
      </div>
      {!tips.length && (
        <p className="pane-placeholder">
          <Lightbulb /> No tips match this view.
        </p>
      )}
      {tips.map((t) => {
        const task = data.tasks.find((item) => item.id === t.source_task_id);
        return (
          <article
            className={`tip-card ${selected === t.id ? "match" : ""}`}
            key={t.id}
            id={`tip-${t.id}`}
            ref={(el) => {
              if (el && selected === t.id)
                el.scrollIntoView({ block: "nearest" });
            }}
          >
            <div className="row wrap">
              <h2>{t.title}</h2>
              <span className="pill">{t.category}</span>
              {t.seen_count > 1 && (
                <span className="pill">×{t.seen_count}</span>
              )}
              <button
                className={`icon quiet end ${t.pinned ? "active" : ""}`}
                title={t.pinned ? "Unpin" : "Pin"}
                onClick={() =>
                  change(
                    { kind: "tip_state", id: t.id, operation: "pin" },
                    t.pinned ? "Tip unpinned" : "Tip pinned",
                  )
                }
              >
                <Pin />
              </button>
              <button
                className="icon quiet"
                title="Edit tip"
                onClick={() => setEdit(t)}
              >
                <Pencil />
              </button>
              <button
                className="icon quiet"
                title="Move tip to Trash"
                onClick={() =>
                  change(
                    { kind: "tip_state", id: t.id, operation: "trash" },
                    "Tip moved to Trash",
                  )
                }
              >
                <Trash2 />
              </button>
            </div>
            <div className="markdown">
              <Markdown
                skipHtml
                remarkPlugins={[remarkGfm]}
                components={{
                  img: ({ alt }) => <span>{alt}</span>,
                  a: ({ children }) => <span>{children}</span>,
                }}
              >
                {t.body}
              </Markdown>
            </div>
            <div className="row wrap tip-meta">
              <small title={`Imported ${dateLabel(t.imported_at)}`}>
                {dateLabel(t.tip_date || t.imported_at)}
              </small>
              {t.author && <small>{t.author}</small>}
              {task && (
                <button
                  className="quiet"
                  onClick={() => {
                    go(
                      task.deleted_at
                        ? "trash"
                        : task.completed_at
                          ? "archive"
                          : task.section,
                    );
                    open(
                      task,
                      t.source_comment_id
                        ? ({
                            entity_type: "review_comment",
                            entity_id: t.source_comment_id,
                          } as import("../../lib/types").Hit)
                        : undefined,
                    );
                  }}
                >
                  {taskTicket(task) || task.title}
                  <ArrowUpRight />
                </button>
              )}
            </div>
          </article>
        );
      })}
      {edit && <TipEditor tip={edit} close={() => setEdit(undefined)} />}
    </section>
  );
}
