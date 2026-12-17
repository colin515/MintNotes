import { useState } from "react";
import { active, chain, type Section, type Task } from "../../lib/types";
import { useApp } from "../../lib/context";
function fuzzy(text: string, q: string) {
  let at = 0;
  for (const c of q.toLowerCase()) {
    at = text.toLowerCase().indexOf(c, at) + 1;
    if (!at) return false;
  }
  return true;
}
export function LinkPicker({
  section,
  current,
  choose,
}: {
  section: Section;
  current?: Task;
  choose: (t: Task) => void;
}) {
  const { data } = useApp(),
    [q, set] = useState("");
  const omit = current ? chain(data.tasks, current) : [];
  const options = data.tasks.filter(
    (t) =>
      active(t) &&
      t.section === section &&
      !omit.includes(t) &&
      fuzzy(t.title, q),
  );
  return (
    <div className="picker">
      <input
        autoFocus
        placeholder="Find a task…"
        value={q}
        onChange={(e) => set(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            if (options[0]) choose(options[0]);
          }
        }}
      />
      {options.map((t) => (
        <button type="button" key={t.id} onClick={() => choose(t)}>
          {t.title}
        </button>
      ))}
      {!options.length && <p>No matching tasks</p>}
    </div>
  );
}
