import { useEffect, useState } from "react";
import { ClipboardPaste, Copy, Sparkles } from "lucide-react";
import { useApp } from "../../lib/context";
import { api } from "../../lib/api";
import { agentExport, parseAgent, planAgent } from "../../lib/agent";
import { readPaste } from "../../lib/smartPaste";
import { Modal } from "../common/Modal";

export function AgentReview({
  initial = "",
  close,
}: {
  initial?: string;
  close: () => void;
}) {
  const { data, change, notify } = useApp();
  const [raw, setRaw] = useState(initial);
  const [plan, setPlan] = useState<ReturnType<typeof planAgent>>([]);
  const [checked, setChecked] = useState<boolean[]>([]);
  const [error, fail] = useState("");
  const [busy, saving] = useState(false);
  function review(value: string) {
    try {
      const next = planAgent(parseAgent(value), data);
      setPlan(next);
      setChecked(next.map(() => true));
      fail("");
    } catch (e) {
      setPlan([]);
      fail(e instanceof Error ? e.message : String(e));
    }
  }
  useEffect(() => {
    if (initial) review(initial);
  }, [initial]);
  if (!data.settings.ai_enabled) return null;
  return (
    <div className="stack">
      <div className="row">
        <button
          onClick={() =>
            readPaste()
              .then((paste) => {
                setRaw(paste.text);
                review(paste.text);
              })
              .catch((e) => fail(String(e)))
          }
        >
          <ClipboardPaste />
          Paste from Clipboard
        </button>
        <button className="end" onClick={() => review(raw)}>
          Review actions
        </button>
      </div>
      <textarea
        rows={plan.length ? 3 : 7}
        aria-label="AI actions JSON"
        placeholder="Paste a mintnotes-actions block"
        value={raw}
        onChange={(e) => {
          setRaw(e.target.value);
          setPlan([]);
        }}
      />
      {error && (
        <p className="error preserve" role="alert">
          {error}
        </p>
      )}
      {plan.length > 0 && (
        <>
          <div className="row">
            <h3>Review &amp; Diff</h3>
            <button
              className="quiet end"
              onClick={() => setChecked(plan.map(() => true))}
            >
              Accept All
            </button>
            <button
              className="quiet"
              onClick={() => setChecked(plan.map(() => false))}
            >
              Decline All
            </button>
          </div>
          {plan.map((row, i) => (
            <div className="panel ai-diff" key={i}>
              <label className="row">
                <input
                  type="checkbox"
                  checked={checked[i]}
                  onChange={(e) =>
                    setChecked((a) =>
                      a.map((v, j) => (j === i ? e.target.checked : v)),
                    )
                  }
                />
                <strong>{row.label}</strong>
                <span>{row.target}</span>
              </label>
              {row.changes.map(({ key, before, after }) => (
                <div className="diff-field" key={key}>
                  <small>{key}</small>
                  {before !== undefined && <del>{String(before ?? "—")}</del>}
                  <ins>
                    {typeof after === "object"
                      ? JSON.stringify(after)
                      : String(after)}
                  </ins>
                </div>
              ))}
            </div>
          ))}
          <footer>
            <button onClick={close}>Cancel</button>
            <button
              className="primary"
              disabled={busy || !checked.some(Boolean)}
              onClick={async () => {
                saving(true);
                const actions = plan.flatMap((row, i) =>
                  checked[i] ? row.actions : [],
                );
                if (
                  await change({ kind: "batch", actions }, "AI actions applied")
                )
                  close();
                else notify("Review the selected actions and try again.");
                saving(false);
              }}
            >
              Apply {checked.filter(Boolean).length} actions
            </button>
          </footer>
        </>
      )}
    </div>
  );
}

export function AgentModal() {
  const { data, modal, notify } = useApp();
  const [tips, setTips] = useState(false);
  if (!data.settings.ai_enabled) return null;
  return (
    <Modal title="AI Agent" close={() => modal(null)} wide>
      <div className="panel row wrap">
        <Sparkles />
        <strong>Workspace context</strong>
        <label className="end">
          <input
            type="checkbox"
            checked={tips}
            onChange={(e) => setTips(e.target.checked)}
          />{" "}
          Include tips
        </label>
        <button
          onClick={() =>
            api
              .copy(agentExport(data, tips))
              .then(() => notify("Workspace copied for agent"))
              .catch((e) => notify(String(e)))
          }
        >
          <Copy />
          Copy for Agent
        </button>
      </div>
      <AgentReview close={() => modal(null)} />
    </Modal>
  );
}
