import { useEffect } from "react";
export function useShortcuts(run: (key: string) => void) {
  useEffect(() => {
    function keydown(e: KeyboardEvent) {
      if (e.defaultPrevented || e.isComposing || e.altKey) return;
      const target = e.target as HTMLElement;
      const typing =
        target.matches("input,textarea,select") || target.isContentEditable;
      const key = e.key.toLowerCase();
      if (key === "escape") {
        if (!document.querySelector(".popup")) run(key);
        return;
      }
      if (e.ctrlKey || e.metaKey) {
        if (key === "k" || (!typing && key === "z" && !e.shiftKey)) {
          e.preventDefault();
          run(key);
        }
      } else if (!typing && !e.repeat && (key === "n" || key === "i")) {
        e.preventDefault();
        run(key);
      }
    }
    window.addEventListener("keydown", keydown);
    return () => window.removeEventListener("keydown", keydown);
  }, [run]);
}
