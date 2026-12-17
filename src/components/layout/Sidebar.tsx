import {
  PanelLeft,
  ListChecks,
  Code2,
  CalendarDays,
  Archive,
  Settings,
  ChevronDown,
  ChevronRight,
  GitFork,
  Layers,
} from "lucide-react";
import { useState } from "react";
import { active, titleCase, unique } from "../../lib/types";
import { useApp } from "../../lib/context";
import logo from "../../../src-tauri/icons/mintnotes.svg";
export function Sidebar() {
  const { view, repo, go, data, today, change } = useApp(),
    [show, set] = useState(true);
  const slim = data.settings.sidebar_collapsed;
  const counts = { general: 0, coding: 0, upcoming: 0, archive: 0 };
  for (const t of data.tasks) {
    if (active(t) && t.due_date && t.due_date > today) counts.upcoming++;
    counts[
      !active(t)
        ? "archive"
        : t.next_due && t.next_due > today
          ? "upcoming"
          : t.section
    ]++;
  }
  const coding = data.tasks.filter((t) => active(t) && t.section === "coding");
  const repos = unique(coding.map((t) => t.repo));
  return (
    <aside className={slim ? "slim" : ""}>
      <div className="brand row">
        {!slim && (
          <>
            <img width="27" height="27" alt="" src={logo} />
            MintNotes
          </>
        )}
        <button
          className="icon end"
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
      <nav>
        {!slim && <h3>Workspace</h3>}
        {(
          [
            ["general", ListChecks],
            ["coding", Code2],
            ["upcoming", CalendarDays],
            ["archive", Archive],
          ] as const
        ).map(([v, Icon]) => (
          <div key={v}>
            <button
              title={titleCase(v)}
              className={view === v && !repo ? "active" : ""}
              onClick={() => go(v)}
            >
              <Icon />
              {!slim && (
                <>
                  {titleCase(v)}
                  <small className="end">{counts[v]}</small>
                </>
              )}
            </button>
            {v === "coding" && !slim && repos.length > 0 && (
              <div className="repos">
                <button onClick={() => set(!show)}>
                  {show ? <ChevronDown /> : <ChevronRight />}Repos
                </button>
                {show && (
                  <>
                    <button onClick={() => go("coding")}>
                      <Layers />
                      All Repos<small className="end">{counts.coding}</small>
                    </button>
                    {repos.map((r) => (
                      <button
                        title={r}
                        className={repo === r ? "active" : ""}
                        key={r}
                        onClick={() => go("coding", r)}
                      >
                        <GitFork />
                        <span className="clip">{r}</span>
                        <small className="end">
                          {coding.filter((t) => t.repo === r).length}
                        </small>
                      </button>
                    ))}
                  </>
                )}
              </div>
            )}
          </div>
        ))}
      </nav>
      <button
        className={"settings " + (view === "settings" ? "active" : "")}
        title="Settings"
        onClick={() => go("settings")}
      >
        <Settings />
        {!slim && "Settings"}
      </button>
    </aside>
  );
}
