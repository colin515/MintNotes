import { createLowlight } from "lowlight";
import java from "highlight.js/lib/languages/java";
import javascript from "highlight.js/lib/languages/javascript";
import typescript from "highlight.js/lib/languages/typescript";
import xml from "highlight.js/lib/languages/xml";
import css from "highlight.js/lib/languages/css";
import sql from "highlight.js/lib/languages/sql";
import python from "highlight.js/lib/languages/python";
import csharp from "highlight.js/lib/languages/csharp";
import json from "highlight.js/lib/languages/json";
import bash from "highlight.js/lib/languages/bash";
import yaml from "highlight.js/lib/languages/yaml";
import markdown from "highlight.js/lib/languages/markdown";
import { createElement, type ReactNode } from "react";
import type { RootContent } from "hast";
const engine = createLowlight({
  java,
  javascript,
  typescript,
  xml,
  css,
  sql,
  python,
  csharp,
  json,
  bash,
  yaml,
  markdown,
});
const languages: Record<string, string> = {
  js: "javascript",
  jsx: "javascript",
  ts: "typescript",
  tsx: "typescript",
  html: "xml",
  xhtml: "xml",
  py: "python",
  cs: "csharp",
  sh: "bash",
  yml: "yaml",
  md: "markdown",
};
function render(node: RootContent, i: number): ReactNode {
  if (node.type === "text") return node.value;
  if (node.type === "element")
    return createElement(
      "span",
      { key: i, className: [node.properties.className].flat().join(" ") },
      node.children.map(render),
    );
  return null;
}
export function highlight(file: string, text: string) {
  const ext = file.split(".").pop()!.toLowerCase(),
    language = languages[ext] ?? ext;
  return engine.registered(language)
    ? engine.highlight(language, text).children.map(render)
    : text;
}
