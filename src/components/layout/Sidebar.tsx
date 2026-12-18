import {
  Archive,
  CalendarDays,
  Code2,
  Lightbulb,
  ListChecks,
  PanelLeft,
  Settings,
  Trash2,
} from "lucide-react";
import { active, type View } from "../../lib/types";
import { useApp } from "../../lib/context";
import { PageIcon } from "../pages/PageIcon";
import logo from "../../../src-tauri/icons/mintnotes.svg";

export function Sidebar() {
  const { view, go, data, change } = useApp();
  const slim = data.settings.sidebar_collapsed;
  const counts = {
    general: data.tasks.filter(
      (task) => task.section === "general" && active(task),
    ).length,
    coding: data.tasks.filter(
      (task) => task.section === "coding" && active(task),
    ).length,
    upcoming: data.tasks.filter(
      (task) => active(task) && (task.next_due || task.due_date),
    ).length,
    tips: data.tips.filter((tip) => !tip.deleted_at).length,
    archive: data.tasks.filter((task) => task.completed_at && !task.deleted_at)
      .length,
    trash:
      data.tasks.filter((task) => task.deleted_at).length +
      data.tips.filter((tip) => tip.deleted_at).length +
      data.trashed_notes.length,
  };
  return (
    <aside className={`rail ${slim ? "slim" : ""}`}>
      <div className="brand row">
        <img width="23" height="23" alt="" src={logo} />
        <span className="nav-label">MintNotes</span>
        <button
          className="icon end rail-toggle"
          title={slim ? "Expand sidebar" : "Collapse sidebar"}
          onClick={() =>
            change(
              { kind: "setting", key: "sidebar_collapsed", value: !slim },
              "",
            )
          }
        >
          <PanelLeft />
        </button>
      </div>
      <nav aria-label="Workspace">
        {(
          [
            ["general", "General", ListChecks],
            ["coding", "Coding", Code2],
            ["upcoming", "Upcoming", CalendarDays],
            ["tips", "Tips", Lightbulb],
            ["archive", "Archive", Archive],
            ["trash", "Trash", Trash2],
          ] as const
        ).map(([id, label, Icon]) => (
          <button
            key={id}
            title={label}
            aria-label={label}
            aria-current={view === id ? "page" : undefined}
            className={view === id ? "active" : ""}
            onClick={() => go(id)}
          >
            <Icon />
            <span className="nav-label">{label}</span>
            <small className="end nav-count">{counts[id]}</small>
          </button>
        ))}
        {data.custom_pages.some((p) => p.enabled) && <hr />}
        {data.custom_pages
          .filter((p) => p.enabled)
          .sort((a, b) => a.sort_order - b.sort_order)
          .map((page) => {
            const id: View = `page:${page.id}`;
            return (
              <button
                key={page.id}
                title={page.name}
                aria-label={page.name}
                className={view === id ? "active" : ""}
                onClick={() => go(id)}
              >
                <PageIcon icon={page.icon} />
                <span className="nav-label clip">{page.name}</span>
              </button>
            );
          })}
      </nav>
      <button
        title="Settings"
        aria-label="Settings"
        className={`settings ${view === "settings" ? "active" : ""}`}
        onClick={() => go("settings")}
      >
        <Settings />
        <span className="nav-label">Settings</span>
      </button>
    </aside>
  );
}
