import { CustomPagesSettings } from "../pages/CustomPagesSettings";
import { NotificationSettings } from "./NotificationSettings";
import { useState, useEffect } from "react";
import {
  Download,
  Upload,
  FolderOpen,
  RotateCcw,
  FileText,
  Check,
} from "lucide-react";
import { useApp } from "../../lib/context";
import { api, type Backup, type Preview } from "../../lib/api";
import { titleCase } from "../../lib/types";
import { Modal } from "../common/Modal";
export function SettingsView() {
  const { data, change, notify, reload } = useApp(),
    s = data.settings;
  const [list, set] = useState<Backup[]>([]),
    [preview, show] = useState<Preview | null>(null),
    [days, update] = useState(String(s.stale_days));
  const load = () =>
    api
      .backups()
      .then(set)
      .catch((e) => notify(String(e)));
  useEffect(() => {
    load();
    update(String(s.stale_days));
  }, [s]);
  useEffect(() => {
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape") show(null);
    };
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, []);
  const select = (name?: string) =>
    api
      .preview(name)
      .then(show)
      .catch((e) => notify(String(e)));
  const download = (md: boolean) =>
    api
      .export(md)
      .then((saved) => {
        if (saved) notify("Export saved");
      })
      .catch((e) => notify(String(e)));
  async function restore(merge: boolean) {
    try {
      reload(await api.import(merge));
      show(null);
      load();
    } catch (e) {
      notify(String(e));
    }
  }
  return (
    <div className="stack settings-view">
      <div className="settings-columns">
        <div className="settings-column stack">
          <h3>Appearance</h3>
          <section className="panel stack">
            <div className="row wrap">
              <strong>Theme</strong>
              <div className="seg end">
                {["system", "light", "dark"].map((value) => (
                  <button
                    aria-pressed={s.theme === value}
                    className={s.theme === value ? "selected" : ""}
                    key={value}
                    onClick={() =>
                      change({ kind: "setting", key: "theme", value }, "")
                    }
                  >
                    {titleCase(value)}
                  </button>
                ))}
              </div>
            </div>
            <div className="row wrap">
              <strong>Accent</strong>
              <div className="row end">
                {["mint", "slate", "indigo"].map((value) => (
                  <button
                    className="swatch"
                    key={value}
                    onClick={() =>
                      change({ kind: "setting", key: "accent", value }, "")
                    }
                  >
                    <i className={value}>
                      {s.accent === value && <Check size={12} />}
                    </i>
                    {titleCase(value)}
                  </button>
                ))}
              </div>
            </div>
          </section>
          <h3>Task details</h3>
          <section className="panel stack settings-panel">
            <label className="row">
              <strong>Show advanced task details</strong>
              <input
                className="end"
                role="switch"
                type="checkbox"
                checked={s.advanced_details ?? false}
                onChange={(e) =>
                  change(
                    {
                      kind: "setting",
                      key: "advanced_details",
                      value: e.target.checked,
                    },
                    "",
                  )
                }
              />
            </label>
            <small>
              Show priorities, repository fields, Jira metadata, and dependency
              controls.
            </small>
            {!!s.advanced_details && (
              <label className="row">
                Highlight stale reviews after
                <input
                  className="number end"
                  type="number"
                  min={1}
                  value={days}
                  onChange={(e) => update(e.target.value)}
                  onBlur={() => {
                    if (Number.isInteger(+days) && +days > 0)
                      void change(
                        { kind: "setting", key: "stale_days", value: +days },
                        "",
                      );
                    else update(String(s.stale_days));
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") e.currentTarget.blur();
                  }}
                />{" "}
                days
              </label>
            )}
          </section>
          <h3>AI Agent Integration</h3>
          <section className="panel settings-panel">
            <label className="row">
              Enable AI Agent Integration
              <input
                className="end"
                role="switch"
                type="checkbox"
                checked={s.ai_enabled ?? false}
                onChange={(e) =>
                  change(
                    {
                      kind: "setting",
                      key: "ai_enabled",
                      value: e.target.checked,
                    },
                    "",
                  )
                }
              />
            </label>
          </section>
          <h3>Data &amp; Backups</h3>
          <section className="panel stack">
            <div className="row wrap">
              <button onClick={() => download(false)}>
                <Download />
                Export JSON Backup
              </button>
              <button onClick={() => download(true)}>
                <FileText />
                Export Markdown Summary
              </button>
              <button onClick={() => select()}>
                <Upload />
                Import JSON Backup
              </button>
            </div>
            <div className="row">
              <strong>Local backups</strong>
              <button
                className="end quiet"
                onClick={() => api.folder().catch((e) => notify(String(e)))}
              >
                <FolderOpen />
                Open backup folder
              </button>
            </div>
            <small>
              MintNotes keeps the 10 newest daily backups and a safety copy
              before each import. JSON backups include local images, tips, and
              Custom Page storage.
            </small>
            {list.map((b) => (
              <div key={b.name} className="row backup">
                <div className="grow">
                  {b.name}
                  <small>
                    {new Date(b.timestamp).toLocaleString("en-US")} ·{" "}
                    {(b.size / 1024).toFixed(1)} KB
                  </small>
                </div>
                <button onClick={() => select(b.name)}>
                  <RotateCcw />
                  Restore
                </button>
              </div>
            ))}
          </section>
        </div>
        <div className="settings-column stack">
          <NotificationSettings />
        </div>
      </div>
      <CustomPagesSettings />
      {preview && (
        <Modal title="Import JSON Backup" close={() => show(null)}>
          <strong>Valid MintNotes backup · Version 1</strong>
          <p>
            {preview.tasks} tasks · {preview.subtasks} subtasks ·{" "}
            {preview.rounds} rounds · {preview.comments} comments
          </p>
          <p>
            Merge keeps local records and updates matching IDs from the backup.
            Replace overwrites all records. Both restore settings and save a
            safety copy first.
          </p>
          <footer>
            <button onClick={() => show(null)}>Cancel</button>
            <button onClick={() => restore(false)}>Replace</button>
            <button className="primary" onClick={() => restore(true)}>
              Merge
            </button>
          </footer>
        </Modal>
      )}
    </div>
  );
}
