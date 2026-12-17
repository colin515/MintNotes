import { api } from "../../lib/api";
import { useState } from "react";
import { Copy } from "lucide-react";
import { useApp } from "../../lib/context";
import { highlight } from "../../lib/highlight";
import type { Suggestion } from "../../lib/prCommentParser";
import type { Review } from "../../lib/types";
export function DiffCodeBlock({ c, show }: { c: Review; show: boolean }) {
  const { notify } = useApp();
  const options: Suggestion[] = JSON.parse(c.suggested_changes_json);
  const [index, select] = useState(0),
    option = options[index];
  if (!option && !c.diff_context) return null;
  function code(text: string, kind: string) {
    return (
      <pre className={kind}>
        <code>
          {kind === "context-code"
            ? highlight(c.file_name, text)
            : text.split("\n").map((s, i) => (
                <span className="line" key={i}>
                  {highlight(c.file_name, s)}
                  {"\n"}
                </span>
              ))}
        </code>
      </pre>
    );
  }
  return (
    <details open={show || undefined}>
      <summary>Code &amp; Diff</summary>
      {c.diff_context && code(c.diff_context, "context-code")}
      {option && (
        <>
          {options.length > 1 && (
            <div className="seg">
              {options.map((v, i) => (
                <button
                  key={i}
                  className={i === index ? "selected" : ""}
                  onClick={() => select(i)}
                >
                  {v.label}
                </button>
              ))}
            </div>
          )}
          {option.before && (
            <>
              <h3>Before</h3>
              {code(option.before, "before")}
            </>
          )}
          <div className="row">
            <h3>After</h3>
            <button
              className="end"
              onClick={async () => {
                try {
                  await api.copy(option.after);
                  notify("Code copied");
                } catch {
                  notify("Could not access clipboard");
                }
              }}
            >
              <Copy />
              Copy code
            </button>
          </div>
          {code(option.after, "after")}
        </>
      )}
    </details>
  );
}
