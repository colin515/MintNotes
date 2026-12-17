import { useState } from "react";
import { Link2, Plus } from "lucide-react";
import { Modal } from "../common/Modal";
import { PillDropdown } from "../common/PillDropdown";
import { useApp } from "../../lib/context";
import {
  type Priority,
  priorities,
  type Section,
  type Task,
  unique,
  chain,
} from "../../lib/types";
import {
  computeNextDue,
  ordinal,
  weekdays,
  type Rule,
} from "../../lib/recurrence";
import { LinkPicker } from "./LinkPicker";
const labels = {
  none: "Does not repeat",
  daily: "Daily",
  weekly: "Weekly",
  biweekly: "Biweekly",
  "monthly-day": "Monthly by date",
  "monthly-weekday": "Monthly by weekday",
};
function Schedule({ rule, set }: { rule?: Rule; set: (r?: Rule) => void }) {
  return (
    <div className="stack">
      <div className="row wrap">
        <span>Repeat</span>
        <PillDropdown
          kind="control"
          value={rule?.freq ?? "none"}
          options={Object.keys(labels) as (keyof typeof labels)[]}
          label={(v) => labels[v]}
          onChange={(freq) =>
            set(
              freq === "none"
                ? undefined
                : freq === "daily"
                  ? { freq }
                  : freq === "monthly-day"
                    ? { freq, dayOfMonth: 1 }
                    : freq === "monthly-weekday"
                      ? { freq, nth: 1, weekday: 5 }
                      : { freq, days: [new Date().getDay()] },
            )
          }
        />
        {rule?.freq === "monthly-day" && (
          <input
            className="number"
            type="number"
            required
            min={1}
            max={31}
            value={rule.dayOfMonth || ""}
            onChange={(e) =>
              set({ ...rule, dayOfMonth: Number(e.target.value) })
            }
          />
        )}
        {rule?.freq === "monthly-weekday" && (
          <>
            <PillDropdown
              kind="control"
              options={["1", "2", "3", "4", "-1"]}
              value={String(rule.nth)}
              label={(s) => ordinal[Math.max(0, +s)]}
              onChange={(s) => set({ ...rule, nth: +s })}
            />
            <PillDropdown
              kind="control"
              options={weekdays}
              value={weekdays[rule.weekday]}
              onChange={(v) => set({ ...rule, weekday: weekdays.indexOf(v) })}
            />
          </>
        )}
      </div>
      {(rule?.freq === "weekly" || rule?.freq === "biweekly") && (
        <div className="row wrap">
          {weekdays.map((day, i) => (
            <button
              type="button"
              key={day}
              className={rule.days.includes(i) ? "active" : ""}
              onClick={() => {
                const days = rule.days.includes(i)
                  ? rule.days.filter((n) => n !== i)
                  : [...rule.days, i].sort();
                if (days.length) set({ ...rule, days });
              }}
            >
              {day}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
export function CreateEditModal({
  section: initial,
  task,
  date: preset,
}: {
  section?: Section;
  task?: Task;
  date?: string;
}) {
  const { data, modal, repo: filter, today, change, expand, open } = useApp();
  const [section, select] = useState<Section>(initial ?? "general"),
    [title, set] = useState(task?.title ?? ""),
    [ticket, setTicket] = useState(task?.ticket_key ?? ""),
    [p, priority] = useState<Priority>(task?.priority ?? "normal"),
    [note, notes] = useState(task?.description_md ?? ""),
    [repo, tag] = useState(task?.repo ?? filter);
  const [date, setDate] = useState(task?.due_date ?? preset ?? ""),
    [time, setTime] = useState(task?.due_time ?? ""),
    [tags, setTags] = useState(task?.tags ?? "");
  const [rule, schedule] = useState<Rule | undefined>(
    task?.recur_rule_json ? JSON.parse(task.recur_rule_json) : undefined,
  );
  const [attach, link] = useState<Task | null>(),
    [busy, saving] = useState(false);
  const advanced = !!data.settings.advanced_details;
  const close = () => modal(null);
  return (
    <Modal
      title={
        task
          ? "Edit Task"
          : !initial
            ? "New Task"
            : initial === "coding"
              ? "New Coding Task"
              : "New General Task"
      }
      close={close}
    >
      <form
        className="stack"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!title.trim() || busy) return;
          const r = section === "general" ? rule : undefined;
          const id = task?.id ?? crypto.randomUUID();
          const key = ticket.trim();
          const fields = {
            ticket_key:
              section === "coding"
                ? /^\d+$/.test(key)
                  ? "XIVY-" + key
                  : key
                : undefined,
            title,
            description_md: note,
            repo: section === "coding" ? repo : undefined,
            tags,
            due_date: (!r && date) || undefined,
            due_time: ((r || date) && time) || undefined,
            rule: r && JSON.stringify(r),
            due: r
              ? (JSON.stringify(r) === task?.recur_rule_json &&
                  task.next_due) ||
                computeNextDue(r, today, true)
              : undefined,
          };
          saving(true);
          const ok = await change(
            task
              ? { kind: "edit", id: task.id, schedule: true, ...fields }
              : {
                  kind: "create",
                  request_id: id,
                  section,
                  priority: p,
                  attach: attach?.id,
                  ...fields,
                },
            task ? "Task updated" : "Task created",
          );
          saving(false);
          if (ok) {
            if (attach) expand(chain(data.tasks, attach)[0].id, true);
            open({ id });
            close();
          }
        }}
      >
        <input
          autoFocus
          required
          placeholder="Task title"
          aria-label="Task title"
          value={title}
          onChange={(e) => set(e.target.value)}
        />
        {section === "coding" && (
          <input
            className="key-input"
            aria-label="Ticket key"
            placeholder="XIVY-12345"
            value={ticket}
            onChange={(e) => setTicket(e.target.value)}
          />
        )}
        {!initial && !task && (
          <label className="row">
            Section
            <PillDropdown
              kind="control"
              options={["general", "coding"] as const}
              value={section}
              onChange={(s) => {
                select(s);
                link(undefined);
              }}
            />
          </label>
        )}
        <details className="task-options" open={!!preset || undefined}>
          <summary>
            {section === "general"
              ? "Schedule & notes"
              : advanced
                ? "Task details"
                : "Due date & notes"}
          </summary>
          <div className="stack">
            {advanced && !task && (
              <div className="row">
                <PillDropdown
                  options={priorities}
                  value={p}
                  onChange={priority}
                />
              </div>
            )}
            {section === "general" ? (
              <Schedule rule={rule} set={schedule} />
            ) : advanced ? (
              <>
                <input
                  list="repos"
                  placeholder="Repository (optional)"
                  value={repo}
                  onChange={(e) => tag(e.target.value)}
                />
                <datalist id="repos">
                  {unique(data.tasks.map((t) => t.repo)).map((v) => (
                    <option key={v}>{v}</option>
                  ))}
                </datalist>
              </>
            ) : null}
            <div className="row wrap schedule">
              {section === "general" && rule ? (
                <small>
                  Next due{" "}
                  {JSON.stringify(rule) === task?.recur_rule_json
                    ? task.next_due
                    : rule.freq === "monthly-day" &&
                        !(rule.dayOfMonth >= 1 && rule.dayOfMonth <= 31)
                      ? "—"
                      : computeNextDue(rule, today, true)}
                </small>
              ) : (
                <label>
                  Due date{" "}
                  <input
                    type="date"
                    value={date}
                    onChange={(e) => setDate(e.target.value)}
                  />
                </label>
              )}
              <label className="end">
                Time{" "}
                <input
                  type="time"
                  value={time}
                  disabled={!date && !(rule && section === "general")}
                  onChange={(e) => setTime(e.target.value)}
                />
              </label>
            </div>
            {advanced && (
              <input
                aria-label="Tags"
                placeholder="Tags, separated by commas"
                value={tags}
                onChange={(e) => setTags(e.target.value)}
              />
            )}
            <textarea
              rows={4}
              placeholder="Notes in Markdown"
              value={note}
              onChange={(e) => notes(e.target.value)}
            />
            {advanced && !task && (
              <>
                <button
                  className="quiet"
                  type="button"
                  onClick={() => link(attach === undefined ? null : undefined)}
                >
                  {attach ? (
                    <>
                      <Link2 />
                      {attach.title}
                    </>
                  ) : (
                    <>
                      <Plus />
                      Attach to task
                    </>
                  )}
                </button>
                {attach === null && (
                  <LinkPicker section={section} choose={link} />
                )}
              </>
            )}
          </div>
        </details>
        <footer>
          <button onClick={close} type="button">
            Cancel
          </button>
          <button className="primary" disabled={!title.trim() || busy}>
            {task ? "Save changes" : "Create Task"}
          </button>
        </footer>
      </form>
    </Modal>
  );
}
