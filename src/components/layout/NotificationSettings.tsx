import { Bell } from "lucide-react";
import {
  isPermissionGranted,
  requestPermission,
  sendNotification,
} from "@tauri-apps/plugin-notification";
import { useApp } from "../../lib/context";
import { PillDropdown } from "../common/PillDropdown";

const leads = {
  "0": "At due time",
  "15": "15 minutes before",
  "60": "1 hour before",
  "1440": "1 day before",
};
export function NotificationSettings() {
  const {
    data: { settings: s },
    change,
    notify,
  } = useApp();
  const enabled = s.notifications ?? true;
  async function test() {
    try {
      if (
        !(await isPermissionGranted()) &&
        (await requestPermission()) !== "granted"
      ) {
        notify("Enable notifications for MintNotes in your desktop settings.");
        return;
      }
      sendNotification({
        title: "MintNotes",
        body: "This is a test reminder.",
      });
      if (s.toasts ?? true) notify("Test notification requested");
    } catch (e) {
      notify(String(e));
    }
  }
  return (
    <>
      <h3>Notifications</h3>
      <section className="panel stack">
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
        <div className="row">
          Timed tasks{" "}
          <div className="end">
            <PillDropdown
              kind="control"
              disabled={!enabled}
              options={Object.keys(leads) as (keyof typeof leads)[]}
              value={String(s.lead ?? 15) as keyof typeof leads}
              label={(v) => leads[v]}
              onChange={(v) =>
                change({ kind: "setting", key: "lead", value: +v }, "")
              }
            />
          </div>
        </div>
        <label className="row">
          Daily digest for tasks without a time{" "}
          <input
            type="time"
            className="end"
            disabled={!enabled}
            value={s.digest ?? "09:00"}
            onChange={(e) =>
              e.target.value &&
              change(
                { kind: "setting", key: "digest", value: e.target.value },
                "",
              )
            }
          />
        </label>
        <label className="row">
          Also show reminders in MintNotes
          <input
            role="switch"
            type="checkbox"
            className="end"
            disabled={!enabled}
            checked={s.toasts ?? true}
            onChange={(e) =>
              change(
                { kind: "setting", key: "toasts", value: e.target.checked },
                "",
              )
            }
          />
        </label>
        <div className="row wrap">
          <small className="grow">
            Reminders run while MintNotes is open. Missed items appear together
            on startup.
          </small>
          <button onClick={test}>
            <Bell />
            Send Test Notification
          </button>
        </div>
      </section>
    </>
  );
}
