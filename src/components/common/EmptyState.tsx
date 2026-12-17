import { ListChecks, type LucideIcon } from "lucide-react";
export function EmptyState({
  icon: Icon = ListChecks,
  message,
  hint = "Press N to create a task",
}: {
  icon?: LucideIcon;
  message: string;
  hint?: string;
}) {
  return (
    <div className="empty">
      <Icon size={32} strokeWidth={1.5} />
      <strong>{message}</strong>
      <span>{hint}</span>
    </div>
  );
}
