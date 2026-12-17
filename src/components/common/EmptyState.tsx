import { useApp } from "../../lib/context";
import type { Section } from "../../lib/types";
import { Plus, ListChecks, type LucideIcon } from "lucide-react";
export function EmptyState({
  icon: Icon = ListChecks,
  message,
  create,
  hint = "Press N to create a task",
}: {
  icon?: LucideIcon;
  message: string;
  create?: Section;
  hint?: string;
}) {
  const { modal } = useApp();
  return (
    <div className="empty">
      <div className="empty-icon">
        <Icon size={26} />
      </div>
      <strong>{message}</strong>
      {create ? (
        <>
          <span>
            {create === "general"
              ? "Add a task, plan a routine or import a Jira story."
              : "Track work from the first subtask through code review."}
          </span>
          <button onClick={() => modal({ type: "create", section: create })}>
            <Plus /> New {create === "coding" ? "Coding" : "General"} Task{" "}
            <kbd>N</kbd>
          </button>
        </>
      ) : (
        <span>{hint}</span>
      )}
    </div>
  );
}
