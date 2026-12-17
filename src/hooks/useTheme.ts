import { useLayoutEffect } from "react";
import type { Settings } from "../lib/types";
export function useTheme(s?: Settings) {
  useLayoutEffect(() => {
    if (s) {
      document.documentElement.dataset.theme = s.theme;
      document.documentElement.dataset.accent = s.accent;
    }
  }, [s]);
}
