import { useEffect, useEffectEvent } from "react";
import { listen } from "@tauri-apps/api/event";
import { invoke } from "@tauri-apps/api/core";

export function useReminders(notify: (text: string) => void) {
  const show = useEffectEvent(notify);
  useEffect(() => {
    const subscription = listen<string>("reminder", (event) =>
      show(event.payload),
    );
    subscription
      .then(() => invoke("start_reminders"))
      .catch((e) => show(String(e)));
    return () => {
      void subscription.then(
        (stop) => stop(),
        () => {},
      );
    };
  }, []);
}
