import { Columns3, List, Plus, Search } from "lucide-react";
import { useApp } from "../../lib/context";
import { titleCase } from "../../lib/types";
export function TopBar({
  ladder,
  toggle,
}: {
  ladder: boolean;
  toggle: (v: boolean) => void;
}) {
  const { view, modal, repo } = useApp();
  return (
    <header>
      <h1>{titleCase(view)}</h1>
      {repo && <span className="tag clip">#{repo}</span>}
      {view === "coding" && (
        <div className="seg">
          <button
            className={!ladder ? "selected" : ""}
            onClick={() => toggle(false)}
          >
            <List />
            List
          </button>
          <button
            className={ladder ? "selected" : ""}
            onClick={() => toggle(true)}
          >
            <Columns3 />
            Ladder
          </button>
        </div>
      )}
      <button className="search end" onClick={() => modal({ type: "palette" })}>
        <Search />
        Search… <kbd>Ctrl+K</kbd>
      </button>
      <button
        className="primary new-task"
        onClick={() =>
          modal({
            type: "create",
            section: view === "general" || view === "coding" ? view : undefined,
          })
        }
      >
        <Plus />
        New Task<kbd>N</kbd>
      </button>
    </header>
  );
}
