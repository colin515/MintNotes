import { useLayoutEffect } from "react";
import type { Settings } from "../lib/types";

export function useTheme(s?: Settings) {
  const theme = s?.theme,
    accent = s?.accent;
  useLayoutEffect(() => {
    if (!theme || !accent) return;
    const system = matchMedia("(prefers-color-scheme: dark)");
    const apply = () => {
      document.documentElement.dataset.theme =
        theme === "system" ? (system.matches ? "dark" : "light") : theme;
      document.documentElement.dataset.accent = accent;
    };
    apply();
    system.addEventListener("change", apply);
    return () => system.removeEventListener("change", apply);
  }, [theme, accent]);
}
