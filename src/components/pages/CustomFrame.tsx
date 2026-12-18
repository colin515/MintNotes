import { useEffect, useRef, useState } from "react";
import { api } from "../../lib/api";
import { useApp } from "../../lib/context";
import {
  acceptPageRequest,
  pageDocument,
  pageTokens,
} from "../../lib/customPages";
import tokens from "../../styles/tokens.css?raw";
import sdkStyle from "../../styles/mintnotes-sdk.css?raw";

function themeCss(theme: string) {
  const probe = document.createElement("div");
  probe.dataset.theme = theme;
  probe.hidden = true;
  document.body.append(probe);
  const styles = getComputedStyle(probe);
  const variables = pageTokens
    .map((name) => `${name}:${styles.getPropertyValue(name).trim()}`)
    .join(";");
  probe.remove();
  return tokens + "\n:root{" + variables + "}" + sdkStyle;
}

export function CustomFrame({
  html,
  name,
  id,
  enabled = true,
  allow = false,
  forceTheme,
}: {
  html: string;
  name: string;
  id?: string;
  enabled?: boolean;
  allow?: boolean;
  forceTheme?: "dark" | "light";
}) {
  const { data, notify } = useApp();
  const frame = useRef<HTMLIFrameElement>(null);
  const [channel] = useState(() => crypto.randomUUID());
  const [doc, setDoc] = useState("");
  const [theme, setTheme] = useState<"dark" | "light">("dark");
  const scratch = useRef(new Map<string, unknown>());
  const rate = useRef({ start: Date.now(), count: 0 });
  const currentTheme = forceTheme ?? theme;
  const current = useRef(currentTheme);
  current.current = currentTheme;
  useEffect(() => {
    const root = document.documentElement;
    const update = () =>
      setTheme(root.dataset.theme === "light" ? "light" : "dark");
    const observer = new MutationObserver(update);
    update();
    observer.observe(root, {
      attributes: true,
      attributeFilter: ["data-theme"],
    });
    return () => observer.disconnect();
  }, [data.settings.theme]);
  useEffect(() => {
    if (!enabled) return;
    scratch.current.clear();
    setDoc(
      pageDocument(html, channel, current.current, themeCss(current.current)),
    );
  }, [html, channel, enabled]);
  function sendTheme() {
    frame.current?.contentWindow?.postMessage(
      { channel, theme: currentTheme, css: themeCss(currentTheme) },
      "*",
    );
  }
  useEffect(sendTheme, [currentTheme]);
  useEffect(() => {
    const receive = async (event: MessageEvent) => {
      const source = frame.current?.contentWindow;
      const request = acceptPageRequest(event, source, channel);
      if (!request || !enabled) return;
      const { method, key, value, id: reply } = request;
      const respond = (message: object) => {
        if (source === frame.current?.contentWindow)
          source?.postMessage({ channel, id: reply, ...message }, "*");
      };
      try {
        if (Date.now() - rate.current.start > 1000)
          rate.current = { start: Date.now(), count: 0 };
        if (++rate.current.count > 60) return;
        if (method === "tasks.list" && (!allow || !id))
          throw new Error("This page has no read-only workspace permission.");
        if (method === "toast" || method === "copy") {
          if (!id) throw new Error("Install the page to use this action.");
          if (
            typeof value !== "string" ||
            value.length > (method === "copy" ? 100_000 : 180)
          )
            throw new Error("Invalid text.");
          if (method === "toast") notify(value);
          else await api.copy(value);
          respond({ value: null });
        } else if (id)
          respond({ value: await api.page(id, method, key, value) });
        else {
          if (method === "storage.listKeys")
            respond({ value: [...scratch.current.keys()].sort() });
          else if (method === "storage.get")
            respond({ value: scratch.current.get(key!) ?? null });
          else {
            if (method === "storage.set") {
              const json = JSON.stringify(value);
              if (!json || json.length > 262_144 || scratch.current.size > 128)
                throw new Error("Preview storage limit reached.");
              scratch.current.set(key!, JSON.parse(json));
            } else scratch.current.delete(key!);
            respond({ value: null });
          }
        }
      } catch (error) {
        respond({ error: String(error) });
      }
    };
    window.addEventListener("message", receive);
    return () => window.removeEventListener("message", receive);
  }, [allow, channel, enabled, id, notify]);
  if (!doc) return null;
  return (
    <iframe
      className="custom-frame"
      title={name}
      sandbox="allow-scripts"
      referrerPolicy="no-referrer"
      srcDoc={doc}
      ref={frame}
      onLoad={sendTheme}
    />
  );
}
