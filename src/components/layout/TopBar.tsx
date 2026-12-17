import {
  ClipboardPaste,
  Columns3,
  List,
  Plus,
  Search,
  Sparkles,
  Zap,
} from "lucide-react";
import { useApp } from "../../lib/context";
import { titleCase } from "../../lib/types";

export function TopBar({
  ladder,
  toggle,
}: {
  ladder: boolean;
  toggle: (v: boolean) => void;
}) {
  const { view, modal, data } = useApp();
  const name = view.startsWith("page:")
    ? data.custom_pages.find((p) => `page:${p.id}` === view)?.name
    : titleCase(view);
  return (
    <header className="topbar">
      <h1>{name}</h1>
      {view === "coding" && (
        <div className="seg" aria-label="Coding layout">
          <button
            className={!ladder ? "selected" : ""}
            onClick={() => toggle(false)}
          >
            <List />
            List
          </button>
          <button
            className={ladder ? "selected" : ""}
            onClick={() => toggle(true)}
          >
            <Columns3 />
            Board
          </button>
        </div>
      )}
      <button
        className="search end"
        aria-label="Search"
        onClick={() => modal({ type: "palette" })}
      >
        <Search />
        <span>Search</span>
        <kbd>Ctrl+K</kbd>
      </button>
      <button
        className="quiet"
        aria-label="Quick Actions"
        title="Quick Actions"
        onClick={() => modal({ type: "quick" })}
      >
        <Zap />
      </button>
      <button className="quiet" onClick={() => modal({ type: "smart" })}>
        <ClipboardPaste />
        <span>Smart Paste</span>
      </button>
      {data.settings.ai_enabled && (
        <button
          className="quiet"
          aria-label="AI Agent"
          onClick={() => modal({ type: "ai" })}
        >
          <Sparkles />
        </button>
      )}
      <button
        className="new-task"
        onClick={() =>
          modal({
            type: "create",
            section: view === "general" || view === "coding" ? view : undefined,
          })
        }
      >
        <Plus />
        <span>New Task</span>
        <kbd>N</kbd>
      </button>
    </header>
  );
}
