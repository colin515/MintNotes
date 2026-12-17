import { useEffect, useEffectEvent } from "react";
import { listen } from "@tauri-apps/api/event";

export function useReminders(notify: (text: string) => void) {
  const show = useEffectEvent(notify);
  useEffect(() => {
    const subscription = listen<string>("reminder", (event) =>
      show(event.payload),
    );
    return () => {
      void subscription.then(
        (stop) => stop(),
        () => {},
      );
    };
  }, []);
}
