import { useEffect } from "react";
export function shortcutMatches(e: KeyboardEvent, shortcut: string) {
  const keys = shortcut
    .toLowerCase()
    .replace(/control/g, "ctrl")
    .split("+")
    .map((key) => key.trim());
  const key = e.code === "Space" ? "space" : e.key.toLowerCase();
  return (
    key === keys.at(-1) &&
    e.ctrlKey === keys.includes("ctrl") &&
    e.metaKey === keys.includes("meta") &&
    e.altKey === keys.includes("alt") &&
    e.shiftKey === keys.includes("shift")
  );
}
export function useShortcuts(run: (key: string) => void, quick = "Ctrl+Space") {
  useEffect(() => {
    function keydown(e: KeyboardEvent) {
      if (e.defaultPrevented || e.isComposing || e.repeat) return;
      if (shortcutMatches(e, quick)) {
        e.preventDefault();
        run("quick");
        return;
      }
      if (e.ctrlKey && e.shiftKey && !e.altKey && e.code === "KeyV") {
        e.preventDefault();
        run("smart");
        return;
      }
      if (e.altKey) return;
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
  }, [run, quick]);
}
