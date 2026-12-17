import { useRef, useState } from "react";
import { api } from "../lib/api";
import type { Action, Data } from "../lib/types";
export function useUndo(set: (d: Data) => void) {
  const [toast, show] = useState<{ message: string; undo: boolean }>();
  const timer = useRef<number>(0),
    queue = useRef(Promise.resolve()),
    depth = useRef(0);
  function notify(message: string, undo = false) {
    clearTimeout(timer.current);
    show({ message, undo });
    timer.current = window.setTimeout(() => show(undefined), 5000);
  }
  function schedule(f: () => Promise<void>) {
    const p = queue.current.then(f);
    queue.current = p.catch(() => {});
    return p.then(
      () => true,
      (e) => {
        notify(String(e));
        return false;
      },
    );
  }
  function change(a: Action, message: string) {
    return schedule(async () => {
      const d = await api.change(a);
      set(d);
      if (a.kind === "purge") depth.current = 0;
      else if (a.kind !== "setting")
        depth.current = Math.min(depth.current + 1, 30);
      if (message) notify(message, a.kind !== "setting" && a.kind !== "purge");
    });
  }
  function undo() {
    return schedule(async () => {
      if (!depth.current) return;
      set(await api.undo());
      depth.current--;
      notify("Change undone", depth.current > 0);
    });
  }
  return {
    toast,
    notify,
    change,
    undo,
    reload: (d: Data) => {
      depth.current = 0;
      set(d);
      notify("Backup imported");
    },
  };
}
