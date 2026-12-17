import { useState, useEffect } from "react";
import { api } from "../lib/api";
import type { Hit } from "../lib/types";
import { useApp } from "../lib/context";
export function useSearch(q: string) {
  const { data, notify } = useApp(),
    [results, set] = useState<Hit[]>([]);
  useEffect(() => {
    let current = true;
    const timer = setTimeout(() => {
      if (q.trim())
        api
          .search(q)
          .then((v) => {
            if (current) set(v);
          })
          .catch((e) => notify(String(e)));
      else set([]);
    }, 120);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [q, data]);
  return q.trim() ? results : [];
}
