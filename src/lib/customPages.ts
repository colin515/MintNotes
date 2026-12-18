export const pageIcons = [
  "layers",
  "clock",
  "bookmark",
  "flame",
  "terminal",
  "book",
  "bar-chart",
  "sparkles",
  "folder",
  "zap",
  "grid",
  "compass",
] as const;
export const pageTokens = [
  "--bg-app",
  "--bg-sidebar",
  "--bg-surface",
  "--bg-elevated",
  "--border-subtle",
  "--text-primary",
  "--text-secondary",
  "--text-muted",
  "--accent",
  "--accent-soft",
  "--warning",
  "--danger",
  "--radius-sm",
  "--radius-md",
  "--radius-lg",
  "--font-sans",
  "--font-mono",
] as const;
export type PageMetadata = {
  version: 1;
  name: string;
  icon: string;
  description: string;
};

export const customPagePrompt = `Ask me exactly one question first: "What custom page do you want to add to MintNotes?" Wait for my answer before outputting any code.

After I answer, output exactly one self-contained fenced HTML code block and nothing else. Include this metadata at the top:
<script type="application/json" id="mintnotes-meta">
{"version":1,"name":"Page Name","icon":"layers","description":"Short one-line description"}
</script>

Use a curated monochrome icon: ${pageIcons.join(", ")}. An inline 24×24 SVG is also allowed. Use viewBox="0 0 24 24", fill="none", stroke="currentColor" and stroke-width="1.75".

Write offline HTML, CSS and JavaScript. Use these live MintNotes CSS tokens: ${pageTokens.join(", ")}. Use native utility classes .mn-page, .mn-header, .mn-card, .mn-row, .mn-btn, .mn-btn-primary, .mn-input, .mn-pill, .mn-empty and .mn-tabs. Keep the workspace calm, compact and Trilium-inspired. Align numeric data using tabular-nums. No neon gradients, marketing hero banners, emoji icons, hardcoded light/dark colors, external URLs, fonts, CDNs or build steps. Use addEventListener, not inline event attributes.

The sandbox supplies window.MintNotes:
- await MintNotes.storage.get(key), set(key,value), remove(key), listKeys(). Values are JSON. State is local to this page and backed up by MintNotes.
- await MintNotes.tasks.list({section?,status?}) returns a read-only {tasks,tips} snapshot after the user explicitly enables read-only access for this page. Handle rejected calls gracefully.
- await MintNotes.toast(message) shows a native notification inside the workspace.
- await MintNotes.copy(text) copies plain text.
- await MintNotes.getTheme() returns "light" or "dark". MintNotes.onThemeChange(callback) returns an unsubscribe function. CSS variables update automatically.

Use the SDK for persistent state. Do not call network APIs, Tauri, or parent-window APIs.`;

export function parsePage(raw: string): {
  html: string;
  meta?: PageMetadata;
  error?: string;
} {
  const html =
    raw.trim().match(/^```html\s*\n([\s\S]*?)\n```$/i)?.[1] ?? raw.trim();
  if (html.length > 500_000)
    return { html: "", error: "Custom Page exceeds the size limit." };
  const match = html.match(
    /<script\b(?=[^>]*\bid\s*=\s*(?:"mintnotes-meta"|'mintnotes-meta'|mintnotes-meta\b))[^>]*>([\s\S]*?)<\/script\s*>/i,
  );
  if (!match) return { html };
  try {
    const value: unknown = JSON.parse(match[1]);
    if (!value || typeof value !== "object") throw new Error();
    const meta = value as Partial<PageMetadata>;
    if (
      meta.version !== 1 ||
      typeof meta.name !== "string" ||
      !meta.name.trim() ||
      meta.name.length > 80 ||
      typeof meta.icon !== "string" ||
      typeof meta.description !== "string"
    )
      throw new Error();
    return {
      html,
      meta: {
        version: 1,
        name: meta.name.trim(),
        icon: meta.icon,
        description: meta.description,
      },
    };
  } catch {
    return {
      html,
      error:
        "Metadata needs version 1, name, icon, and description. You can enter these fields below.",
    };
  }
}

export function cleanPageIcon(raw: string) {
  if ((pageIcons as readonly string[]).includes(raw)) return raw;
  if (
    !raw.trim().startsWith("<svg") ||
    raw.length > 4000 ||
    typeof DOMParser === "undefined"
  )
    return "layers";
  const svg = new DOMParser().parseFromString(
    raw,
    "image/svg+xml",
  ).documentElement;
  if (svg.localName !== "svg" || svg.getAttribute("viewBox") !== "0 0 24 24")
    return "layers";
  const tags = new Set([
    "svg",
    "g",
    "path",
    "rect",
    "circle",
    "line",
    "polyline",
    "polygon",
    "ellipse",
  ]);
  const attrs = new Set([
    "viewBox",
    "d",
    "x",
    "y",
    "width",
    "height",
    "rx",
    "ry",
    "cx",
    "cy",
    "r",
    "x1",
    "x2",
    "y1",
    "y2",
    "points",
    "stroke-linecap",
    "stroke-linejoin",
    "transform",
  ]);
  for (const el of [svg, ...svg.querySelectorAll("*")]) {
    if (!tags.has(el.localName)) return "layers";
    for (const attr of Array.from(el.attributes)) {
      if (!attrs.has(attr.name) || !/^[\s\w.,()+\-]*$/.test(attr.value))
        el.removeAttribute(attr.name);
    }
  }
  svg.setAttribute("xmlns", "http://www.w3.org/2000/svg");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "1.75");
  return new XMLSerializer().serializeToString(svg);
}

function scriptUrl(code: string) {
  const bytes = new TextEncoder().encode(code);
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += 8_192)
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 8_192));
  return "data:text/javascript;base64," + btoa(binary);
}

function sdk(channel: string, initial: string) {
  return `
(() => {
  const channel = ${JSON.stringify(channel)};
  let theme = ${JSON.stringify(initial)}, sequence = 0;
  const pending = new Map(), listeners = new Set();
  function request(method, key, value) {
    const id = ++sequence;
    return new Promise((resolve,reject) => {
      const timer = setTimeout(() => { pending.delete(id); reject(new Error("MintNotes request timed out")); }, 8000);
      pending.set(id,{resolve,reject,timer});
      parent.postMessage({channel,id,method,key,value}, "*");
    });
  }
  addEventListener("message", ({data,source}) => {
    if (source !== parent || !data || data.channel !== channel) return;
    if (data.theme === "dark" || data.theme === "light") {
      theme = data.theme;
      document.documentElement.dataset.theme = theme;
      if (typeof data.css === "string") document.getElementById("mn-theme").textContent = data.css;
      listeners.forEach(fn => fn(theme));
    }
    const item = pending.get(data.id);
    if (!item) return;
    pending.delete(data.id); clearTimeout(item.timer);
    if (data.error) item.reject(new Error(data.error)); else item.resolve(data.value);
  });
  Object.defineProperty(window,"MintNotes",{value:Object.freeze({
    storage: Object.freeze({
      get: key => request("storage.get",key),
      set: (key,value) => request("storage.set",key,value),
      remove: key => request("storage.remove",key),
      listKeys: () => request("storage.listKeys")
    }),
    tasks: Object.freeze({list: filter => request("tasks.list",undefined,filter)}),
    toast: message => request("toast",undefined,message),
    copy: text => request("copy",undefined,text),
    getTheme: async () => theme,
    onThemeChange: cb => { listeners.add(cb); return () => listeners.delete(cb); }
  })});
})();
`;
}

export function pageDocument(
  html: string,
  channel: string,
  theme: string,
  css: string,
) {
  const template = document.createElement("template");
  template.innerHTML = html;
  template.content
    .querySelectorAll(
      "meta,base,link,iframe,object,embed,portal,form[action],svg foreignObject",
    )
    .forEach((el) => el.remove());
  for (const el of template.content.querySelectorAll("*")) {
    for (const attr of Array.from(el.attributes)) {
      if (
        attr.name.startsWith("on") ||
        ["srcdoc", "formaction", "ping", "target", "srcset"].includes(
          attr.name,
        ) ||
        (["src", "href", "xlink:href", "poster"].includes(attr.name) &&
          !/^#|^data:image\/(?:png|jpeg|gif|webp);base64,/i.test(attr.value))
      )
        el.removeAttribute(attr.name);
    }
  }
  const scripts = Array.from(template.content.querySelectorAll("script"));
  for (const script of scripts) {
    if (script.id === "mintnotes-meta") {
      script.remove();
      continue;
    }
    const type = script.getAttribute("type") ?? "";
    if (
      type &&
      !["module", "text/javascript", "application/javascript"].includes(type)
    )
      continue;
    script.src = scriptUrl(script.textContent ?? "");
    script.textContent = "";
  }
  return `<!doctype html><html data-theme="${theme}"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src data:; style-src 'unsafe-inline'; img-src data: blob:; connect-src 'none'; form-action 'none'; base-uri 'none'; frame-src 'none'; object-src 'none'; font-src 'none'">
<style id="mn-theme">${css}</style><script src="${scriptUrl(sdk(channel, theme))}"></script></head><body>${template.innerHTML}</body></html>`;
}

export type PageRequest = {
  channel: string;
  id: number;
  method: string;
  key?: string;
  value?: unknown;
};
const methods = new Set([
  "storage.get",
  "storage.set",
  "storage.remove",
  "storage.listKeys",
  "tasks.list",
  "toast",
  "copy",
]);
export function acceptPageRequest(
  event: Pick<MessageEvent, "origin" | "source" | "data">,
  source: Window | null | undefined,
  channel: string,
): PageRequest | null {
  if (!source || event.source !== source || event.origin !== "null")
    return null;
  const value = event.data as Partial<PageRequest> | null;
  if (
    !value ||
    typeof value !== "object" ||
    value.channel !== channel ||
    !Number.isSafeInteger(value.id) ||
    typeof value.method !== "string" ||
    !methods.has(value.method)
  )
    return null;
  if (
    ["storage.get", "storage.set", "storage.remove"].includes(value.method) &&
    (typeof value.key !== "string" ||
      !value.key.length ||
      value.key.length > 128)
  )
    return null;
  return value as PageRequest;
}
