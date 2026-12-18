import { Bell } from "lucide-react";
import { useEffect, useState } from "react";
import { useApp } from "../../lib/context";
import { api } from "../../lib/api";

export function NotificationSettings() {
  const {
    data: { settings: s },
    change,
    notify,
    reload,
  } = useApp();
  const enabled = s.notifications ?? true;
  const [seconds, setSeconds] = useState(s.popup_seconds ?? 60);
  const [binding, setBinding] = useState(
    s.capture_shortcut ?? "Ctrl+Alt+Space",
  );
  const [quick, setQuick] = useState(s.quick_actions_shortcut ?? "Ctrl+Space");
  const [state, setState] = useState("");
  useEffect(() => {
    api
      .shortcut()
      .then((value) =>
        setState(
          value.error ||
            (value.binding ? `Registered · ${value.binding}` : "Disabled"),
        ),
      )
      .catch((e) => setState(String(e)));
  }, [s.capture_shortcut]);
  return (
    <>
      <h3>Notifications</h3>
      <section className="panel stack settings-panel">
        <label className="row">
          <strong>Desktop reminders</strong>
          <input
            role="switch"
            type="checkbox"
            className="end"
            checked={enabled}
            onChange={(e) =>
              change(
                {
                  kind: "setting",
                  key: "notifications",
                  value: e.target.checked,
                },
                "",
              )
            }
          />
        </label>
        <label className="row">
          Timed tasks{" "}
          <select
            className="end"
            disabled={!enabled}
            value={s.lead ?? 15}
            onChange={(e) =>
              change(
                { kind: "setting", key: "lead", value: Number(e.target.value) },
                "",
              )
            }
          >
            <option value="0">At due time</option>
            <option value="15">15 minutes before</option>
            <option value="60">1 hour before</option>
            <option value="1440">1 day before</option>
          </select>
        </label>
        <label className="row">
          Daily digest for date-only tasks{" "}
          <input
            type="time"
            className="end"
            disabled={!enabled}
            value={s.digest ?? "09:00"}
            onChange={(e) => {
              if (e.target.value)
                void change(
                  { kind: "setting", key: "digest", value: e.target.value },
                  "",
                );
            }}
          />
        </label>
        <label className="row">
          Floating reminder duration{" "}
          <input
            className="number end"
            aria-label="Floating reminder duration"
            type="number"
            min={5}
            max={300}
            value={seconds}
            onChange={(e) => setSeconds(Number(e.target.value))}
            onBlur={() => {
              if (seconds >= 5 && seconds <= 300)
                void change(
                  { kind: "setting", key: "popup_seconds", value: seconds },
                  "",
                );
              else setSeconds(s.popup_seconds ?? 60);
            }}
          />{" "}
          seconds
        </label>
        <label className="row">
          Keep running in system tray when closed{" "}
          <input
            className="end"
            role="switch"
            type="checkbox"
            checked={s.tray_on_close ?? true}
            onChange={(e) =>
              change(
                {
                  kind: "setting",
                  key: "tray_on_close",
                  value: e.target.checked,
                },
                "",
              )
            }
          />
        </label>
        <label className="row">
          Mute reminders{" "}
          <input
            className="end"
            role="switch"
            type="checkbox"
            checked={s.reminders_muted ?? false}
            onChange={(e) =>
              change(
                {
                  kind: "setting",
                  key: "reminders_muted",
                  value: e.target.checked,
                },
                "",
              )
            }
          />
        </label>
        <div className="row">
          <button
            className="end"
            onClick={() =>
              api
                .testReminder()
                .then(() => notify("Test reminder sent"))
                .catch((e) => notify(String(e)))
            }
          >
            <Bell />
            Send Test Notification
          </button>
        </div>
      </section>
      <h3>Shortcuts</h3>
      <section className="panel stack settings-panel">
        <form
          className="row wrap"
          onSubmit={async (e) => {
            e.preventDefault();
            try {
              reload(
                await api.setShortcut(binding),
                "Quick Capture shortcut saved",
              );
              setState(binding ? `Registered · ${binding}` : "Disabled");
            } catch (error) {
              setState(String(error));
            }
          }}
        >
          <label className="row grow">
            Global Quick Capture{" "}
            <input
              aria-label="Global Quick Capture shortcut"
              value={binding}
              onChange={(e) => setBinding(e.target.value)}
              placeholder="Ctrl+Alt+Space"
            />
          </label>
          <button>Save</button>
        </form>
        <small role="status">
          {state}. Leave the binding blank to disable it.
        </small>
        <form
          className="row wrap"
          onSubmit={(e) => {
            e.preventDefault();
            if (
              !/^(?:(?:Ctrl|Control|Alt|Shift|Meta)\+)+(?:[A-Z0-9]|Space|F(?:[1-9]|1[0-2]))$/i.test(
                quick.trim(),
              )
            ) {
              notify("Use a shortcut such as Ctrl+Space or Alt+K");
              return;
            }
            void change(
              {
                kind: "setting",
                key: "quick_actions_shortcut",
                value: quick.trim(),
              },
              "Quick Actions shortcut saved",
            );
          }}
        >
          <label className="row grow">
            Quick Actions{" "}
            <input
              aria-label="Quick Actions shortcut"
              value={quick}
              onChange={(e) => setQuick(e.target.value)}
            />
          </label>
          <button>Save</button>
        </form>
      </section>
    </>
  );
}
