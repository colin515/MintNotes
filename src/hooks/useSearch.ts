import { useState, useEffect, useEffectEvent } from "react";
import { api } from "../lib/api";
import type { Hit } from "../lib/types";
import { useApp } from "../lib/context";

export function useSearch(input: string) {
  const { data, notify } = useApp();
  const query = input.trim();
  const error = useEffectEvent(notify);
  const [result, set] = useState<{ query: string; hits: Hit[] }>();
  useEffect(() => {
    if (!query) return;
    let current = true;
    const timer = setTimeout(async () => {
      try {
        const hits = await api.search(query);
        if (current) set({ query, hits });
      } catch (e) {
        if (current) error(String(e));
      }
    }, 90);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [query, data]);
  return result?.query === query ? result.hits : [];
}
