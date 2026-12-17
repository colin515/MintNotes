import { useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  ClipboardPaste,
  Code2,
  Copy,
  Plus,
  Trash2,
} from "lucide-react";
import { useApp } from "../../lib/context";
import { api } from "../../lib/api";
import {
  cleanPageIcon,
  customPagePrompt,
  pageIcons,
  parsePage,
} from "../../lib/customPages";
import { readPaste } from "../../lib/smartPaste";
import type { CustomPage } from "../../lib/types";
import { ConfirmDialog } from "../common/ConfirmDialog";
import { Modal } from "../common/Modal";
import { CustomFrame } from "./CustomFrame";
import { PageIcon } from "./PageIcon";

function Builder({ page, close }: { page?: CustomPage; close: () => void }) {
  const { change, notify } = useApp();
  const [raw, setRaw] = useState(page?.html_code ?? "");
  const [preview, setPreview] = useState(page?.html_code ?? "");
  const [name, setName] = useState(page?.name ?? "");
  const [icon, setIcon] = useState(page?.icon ?? "layers");
  const [desc, setDesc] = useState(page?.description ?? "");
  const [theme, setTheme] = useState<"light" | "dark">("dark");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const copyPrompt = () =>
    api
      .copy(customPagePrompt)
      .then(() => notify("AI prompt copied — paste it into any AI"))
      .catch((e) => notify(String(e)));
  function load(input: string) {
    setRaw(input);
    const parsed = parsePage(input);
    setPreview(parsed.html);
    setError(parsed.error ?? "");
    if (parsed.meta) {
      setName(parsed.meta.name);
      setIcon(parsed.meta.icon);
      setDesc(parsed.meta.description);
    }
  }
  return (
    <Modal
      title={page ? "Edit Custom Page" : "Add Custom Page"}
      wide
      close={close}
    >
      <div className="row wrap">
        <button onClick={copyPrompt}>
          <Copy />
          Copy Prompt Again
        </button>
        <button
          onClick={() =>
            readPaste()
              .then((v) => load(v.text))
              .catch((e) => notify(String(e)))
          }
        >
          <ClipboardPaste />
          Paste from Clipboard
        </button>
        <button className="end" onClick={() => load(raw)}>
          Update preview
        </button>
      </div>
      <div className="row builder-fields">
        <label className="field grow">
          Name
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={80}
          />
        </label>
        <label className="field">
          Icon
          <input
            list="page-icons"
            value={icon}
            onChange={(e) => setIcon(e.target.value)}
          />
        </label>
        <datalist id="page-icons">
          {pageIcons.map((value) => (
            <option key={value}>{value}</option>
          ))}
        </datalist>
        <label className="field grow">
          Description
          <input
            value={desc}
            onChange={(e) => setDesc(e.target.value)}
            maxLength={240}
          />
        </label>
      </div>
      <textarea
        aria-label="Custom Page HTML"
        rows={4}
        value={raw}
        onChange={(e) => setRaw(e.target.value)}
        onPaste={(e) => {
          const pasted = e.clipboardData.getData("text/plain");
          if (!pasted) return;
          e.preventDefault();
          load(pasted);
        }}
        placeholder="Paste one fenced HTML block"
      />
      {error && <p className="banner">{error}</p>}
      <div className="row">
        <h3>Live preview</h3>
        <div className="seg end">
          {(["dark", "light"] as const).map((value) => (
            <button
              key={value}
              className={theme === value ? "selected" : ""}
              onClick={() => setTheme(value)}
            >
              {value === "dark" ? "Dark" : "Light"}
            </button>
          ))}
        </div>
      </div>
      <div className="page-builder-preview">
        {preview ? (
          <CustomFrame
            html={preview}
            name="Custom Page preview"
            forceTheme={theme}
          />
        ) : (
          <p className="pane-placeholder">Paste HTML to preview the page.</p>
        )}
      </div>
      <footer>
        <button onClick={close}>Cancel</button>
        <button
          className="primary"
          disabled={!name.trim() || !raw.trim() || saving}
          onClick={async () => {
            const parsed = parsePage(raw);
            if (!parsed.html) {
              setError(parsed.error ?? "Paste page HTML");
              return;
            }
            setSaving(true);
            if (
              await change(
                {
                  kind: "page_save",
                  id: page?.id,
                  page: {
                    name,
                    icon: cleanPageIcon(icon),
                    description: desc,
                    html_code: parsed.html,
                  },
                },
                page ? "Custom Page updated" : "Custom Page installed",
              )
            )
              close();
            setSaving(false);
          }}
        >
          {page ? "Save Page" : "Install Page"}
        </button>
      </footer>
    </Modal>
  );
}

export function CustomPagesSettings() {
  const { data, change, notify } = useApp();
  const [edit, setEdit] = useState<CustomPage | "new">();
  const [remove, setRemove] = useState<CustomPage>();
  const pages = [...data.custom_pages].sort(
    (a, b) => a.sort_order - b.sort_order,
  );
  function move(page: CustomPage, index: number, step: number) {
    const other = pages[index + step];
    if (!other) return;
    void change(
      {
        kind: "batch",
        actions: [
          {
            kind: "page_save",
            id: page.id,
            page: { sort_order: other.sort_order },
          },
          {
            kind: "page_save",
            id: other.id,
            page: { sort_order: page.sort_order },
          },
        ],
      },
      "Page order updated",
    );
  }
  return (
    <details className="settings-panel custom-settings">
      <summary>Custom Pages</summary>
      <div className="stack">
        <div className="row">
          <small>{pages.length} installed</small>
          <button
            className="quiet end"
            aria-label="Add Custom Page"
            onClick={() => {
              setEdit("new");
              api
                .copy(customPagePrompt)
                .then(() => notify("AI prompt copied — paste it into any AI"))
                .catch((e) => notify(String(e)));
            }}
          >
            <Plus />
            Add Page
          </button>
        </div>
        {pages.map((page, i) => (
          <div className="custom-settings-row stack tight" key={page.id}>
            <div className="row">
              <PageIcon icon={page.icon} />
              <strong>{page.name}</strong>
              <small className="grow">{page.description}</small>
              <button
                className="icon quiet"
                title="Move earlier"
                disabled={i === 0}
                onClick={() => move(page, i, -1)}
              >
                <ArrowUp />
              </button>
              <button
                className="icon quiet"
                title="Move later"
                disabled={i === pages.length - 1}
                onClick={() => move(page, i, 1)}
              >
                <ArrowDown />
              </button>
              <button
                className="icon quiet"
                title="Delete page"
                onClick={() => setRemove(page)}
              >
                <Trash2 />
              </button>
            </div>
            <div className="row wrap">
              <label>
                <input
                  type="checkbox"
                  checked={!!page.enabled}
                  onChange={(e) =>
                    change(
                      {
                        kind: "page_save",
                        id: page.id,
                        page: { enabled: e.target.checked },
                      },
                      "Visibility updated",
                    )
                  }
                />
                Show in sidebar
              </label>
              <label>
                <input
                  type="checkbox"
                  checked={!!page.allow_read_tasks}
                  onChange={(e) =>
                    change(
                      {
                        kind: "page_save",
                        id: page.id,
                        page: { allow_read_tasks: e.target.checked },
                      },
                      "Page permission updated",
                    )
                  }
                />
                Allow read-only access to tasks/tips
              </label>
              <button className="quiet end" onClick={() => setEdit(page)}>
                <Code2 />
                Edit code
              </button>
              <button
                className="quiet"
                onClick={() =>
                  api
                    .copy(
                      customPagePrompt +
                        "\n\nCurrent page HTML:\n```html\n" +
                        page.html_code +
                        "\n```",
                    )
                    .then(() => notify("Update prompt copied"))
                    .catch((e) => notify(String(e)))
                }
              >
                <Copy />
                Copy Update Prompt
              </button>
            </div>
          </div>
        ))}
      </div>
      {edit && (
        <Builder
          key={edit === "new" ? "new" : edit.id}
          page={edit === "new" ? undefined : edit}
          close={() => setEdit(undefined)}
        />
      )}
      {remove && (
        <ConfirmDialog
          title="Delete Custom Page"
          text={`Delete “${remove.name}” and its local storage?`}
          close={() => setRemove(undefined)}
          confirm={async () => {
            if (
              await change(
                { kind: "page_delete", id: remove.id },
                "Custom Page deleted",
              )
            )
              setRemove(undefined);
          }}
        />
      )}
    </details>
  );
}
