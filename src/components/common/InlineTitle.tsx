import { useState } from "react";
export function InlineTitle({
  value,
  save,
  readOnly = false,
}: {
  value: string;
  save: (value: string) => void;
  readOnly?: boolean;
}) {
  const [edit, set] = useState(false);
  return edit ? (
    <input
      autoFocus
      defaultValue={value}
      onFocus={(e) => e.target.select()}
      onClick={(e) => e.stopPropagation()}
      onBlur={(e) => {
        const v = e.currentTarget.value.trim();
        if (v && v !== value) save(v);
        set(false);
      }}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Enter") e.currentTarget.blur();
        if (e.key === "Escape") {
          e.currentTarget.value = value;
          e.currentTarget.blur();
        }
      }}
    />
  ) : (
    <span
      className="title"
      title={readOnly ? value : "Double-click to edit"}
      onDoubleClick={(e) => {
        e.stopPropagation();
        if (!readOnly) set(true);
      }}
    >
      {value}
    </span>
  );
}
