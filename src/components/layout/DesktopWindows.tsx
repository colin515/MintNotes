import { useEffect, useRef, useState } from "react";
import { emitTo } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { Bell, Check, Clock3, ExternalLink, X } from "lucide-react";
import { api, type ReminderPopup } from "../../lib/api";
import { computeNextDue, localDate } from "../../lib/recurrence";
import { useTheme } from "../../hooks/useTheme";
import { tipHash } from "../../lib/tips";
import type { Data, Action } from "../../lib/types";

export function QuickCaptureWindow() {
  const [data, setData] = useState<Data>();
  const [section, setSection] = useState<"general" | "coding" | "tip">(
    "general",
  );
  const [title, setTitle] = useState("");
  const [detail, setDetail] = useState("");
  const [error, fail] = useState("");
  const [busy, saving] = useState(false);
  useEffect(() => {
    api
      .read()
      .then(setData)
      .catch((e) => fail(String(e)));
  }, []);
  useTheme(data?.settings);
  const close = () =>
    getCurrentWindow()
      .hide()
      .catch((e) => fail(String(e)));
  return (
    <form
      className="capture-window stack"
      onKeyDown={(e) => {
        if (e.key === "Escape") void close();
      }}
      onSubmit={async (e) => {
        e.preventDefault();
        if (busy) return;
        const key = detail.trim();
        const action: Action =
          section === "tip"
            ? {
                kind: "tip_save",
                tip: {
                  title,
                  body: detail,
                  category: "Workflow",
                  dedupe_hash: tipHash(detail),
                },
              }
            : {
                kind: "create",
                section,
                priority: "normal",
                title,
                description_md: section === "general" ? detail : "",
                ticket_key:
                  section === "coding" && key
                    ? /^\d+$/.test(key)
                      ? "XIVY-" + key
                      : key.toUpperCase()
                    : undefined,
              };
        saving(true);
        try {
          await api.change(action);
          void emitTo("main", "workspace-refresh");
          setTitle("");
          setDetail("");
          fail("");
          await close();
        } catch (error) {
          fail(String(error));
        } finally {
          saving(false);
        }
      }}
    >
      <div className="row">
        <h1>Quick Capture</h1>
        <button
          type="button"
          className="icon quiet end"
          title="Close Quick Capture"
          onClick={close}
        >
          <X />
        </button>
      </div>
      <div className="seg">
        {(["general", "coding", "tip"] as const).map((item) => (
          <button
            type="button"
            key={item}
            className={section === item ? "selected" : ""}
            onClick={() => {
              setSection(item);
              setDetail("");
            }}
          >
            {item === "general"
              ? "General"
              : item === "coding"
                ? "Coding"
                : "Tip"}
          </button>
        ))}
      </div>
      <input
        autoFocus
        required
        aria-label="Capture title"
        placeholder="Title"
        value={title}
        onChange={(e) => setTitle(e.target.value)}
      />
      {section === "coding" ? (
        <input
          placeholder="XIVY-12345"
          aria-label="Ticket key"
          value={detail}
          onChange={(e) => setDetail(e.target.value)}
        />
      ) : (
        <textarea
          rows={3}
          required={section === "tip"}
          placeholder={section === "tip" ? "Tip" : "Notes"}
          value={detail}
          onChange={(e) => setDetail(e.target.value)}
        />
      )}
      {error && <small className="error">{error}</small>}
      <footer>
        <button className="primary" disabled={busy}>
          Capture
        </button>
      </footer>
    </form>
  );
}

export function ReminderCard({
  popup,
  action,
  elapsed,
  onHover,
  error,
}: {
  popup: ReminderPopup;
  action: (value: string) => void;
  elapsed: number;
  onHover: (value: boolean) => void;
  error?: string;
}) {
  const { item, seconds } = popup;
  return (
    <section
      className="reminder-card"
      onMouseEnter={() => onHover(true)}
      onMouseLeave={() => onHover(false)}
    >
      <div className="row reminder-heading">
        <Bell />
        <small>MintNotes Reminder</small>
        <button
          className="icon quiet end"
          aria-label="Dismiss reminder"
          onClick={() => action("dismiss")}
        >
          <X />
        </button>
      </div>
      <div className="row wrap">
        <h1>{item.title}</h1>
        {item.ticket && <code className="ticket-key">{item.ticket}</code>}
      </div>
      <div className="reminder-when">{item.when}</div>
      <p className="clip">{item.note}</p>
      {error && (
        <small role="alert" className="error">
          {error}
        </small>
      )}
      <div className="row reminder-buttons">
        <button onClick={() => action("done")}>
          <Check />
          Done
        </button>
        <button onClick={() => action("snooze")}>
          <Clock3 />
          Snooze 10m
        </button>
        <button onClick={() => action("open")}>
          <ExternalLink />
          Open
        </button>
        <button className="quiet" onClick={() => action("dismiss")}>
          Dismiss
        </button>
      </div>
      <div
        className="reminder-progress"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={seconds}
        aria-valuenow={Math.max(0, Math.ceil(seconds - elapsed / 1000))}
      >
        <div
          style={{
            width: `${Math.max(0, 100 * (1 - elapsed / (seconds * 1000)))}%`,
          }}
        />
      </div>
    </section>
  );
}

export function ReminderWindow() {
  const [popup, setPopup] = useState<ReminderPopup | null>(null);
  const [data, setData] = useState<Data>();
  const [elapsed, setElapsed] = useState(0);
  const [error, setError] = useState("");
  const hovered = useRef(false);
  const actionInFlight = useRef(false);
  useEffect(() => {
    api
      .read()
      .then(setData)
      .catch((e) => setError(String(e)));
    api
      .popup()
      .then(setPopup)
      .catch((e) => setError(String(e)));
  }, []);
  useTheme(data?.settings);
  async function act(value: string) {
    if (!popup || actionInFlight.current) return;
    actionInFlight.current = true;
    try {
      const task = data?.tasks.find((t) => t.id === popup.item.id);
      const next = task?.recur_rule_json
        ? computeNextDue(JSON.parse(task.recur_rule_json), localDate(), false)
        : undefined;
      setPopup(await api.popupAction(popup.item.id, value, next));
      setElapsed(0);
      setError("");
    } catch (e) {
      setError(String(e));
      setElapsed(0);
    } finally {
      actionInFlight.current = false;
    }
  }
  useEffect(() => {
    if (!popup) return;
    let last = performance.now();
    const timer = window.setInterval(() => {
      const now = performance.now(),
        delta = now - last;
      if (!hovered.current && !actionInFlight.current)
        setElapsed((value) => value + delta);
      last = now;
    }, 100);
    return () => clearInterval(timer);
  }, [popup]);
  useEffect(() => {
    if (popup && elapsed >= popup.seconds * 1000) void act("dismiss");
  }, [elapsed, popup]);
  return popup ? (
    <ReminderCard
      popup={popup}
      action={act}
      elapsed={elapsed}
      onHover={(value) => {
        hovered.current = value;
      }}
      error={error}
    />
  ) : (
    <p>{error || "Opening reminder…"}</p>
  );
}
