// @vitest-environment jsdom
import { expect, it } from "vitest";
import { parseAgent, planAgent } from "../agent";
import {
  acceptPageRequest,
  cleanPageIcon,
  customPagePrompt,
  pageDocument,
  parsePage,
} from "../customPages";
import type { Data } from "../types";

const fence = (value: unknown) =>
  "```mintnotes-actions\n" + JSON.stringify(value) + "\n```";

it("validates the exact versioned AI protocol and rejects extra actions and keys", () => {
  const ok = parseAgent(
    fence({
      version: 1,
      actions: [
        {
          kind: "create_task",
          section: "general",
          title: "Review notes",
          recurrence: { freq: "weekly", days: [1, 5] },
        },
      ],
    }),
  );
  expect(
    planAgent(ok, { tasks: [], review_rounds: [] } as unknown as Data)[0]
      .actions[0],
  ).toMatchObject({
    kind: "create",
    section: "general",
    title: "Review notes",
  });
  expect(() => parseAgent(fence({ version: 2, actions: [] }))).toThrow();
  expect(() =>
    parseAgent(fence({ version: 1, actions: [{ kind: "purge", id: "foo" }] })),
  ).toThrow();
  expect(() =>
    parseAgent(
      fence({
        version: 1,
        actions: [
          {
            kind: "create_task",
            section: "general",
            title: "Hi",
            command: "anything",
          },
        ],
      }),
    ),
  ).toThrow();
  expect(() =>
    parseAgent("prefix\n" + fence({ version: 1, actions: [] })),
  ).toThrow();
  expect(() => parseAgent("```mintnotes-actions\n{invalid\n```")).toThrow();
});

it("parses optional Custom Page metadata and strips external embeds from the sandbox document", () => {
  const html =
    '<script type="application/json" id="mintnotes-meta">{"version":1,"name":"Focus","icon":"clock","description":"Daily"}</script><p>Ideas</p>';
  expect(parsePage("```html\n" + html + "\n```").meta).toEqual({
    version: 1,
    name: "Focus",
    icon: "clock",
    description: "Daily",
  });
  expect(parsePage("<h1>Focus</h1>")).toEqual({ html: "<h1>Focus</h1>" });
  expect(parsePage(html.replace('"version":1', '"version":2')).error).toMatch(
    /Metadata/,
  );
  expect(
    cleanPageIcon('<svg viewBox="0 0 24 24"><script>alert(1)</script></svg>'),
  ).toBe("layers");
  expect(
    cleanPageIcon(
      '<svg viewBox="0 0 24 24" onload="alert(1)"><path d="M 1 2 L 3 4"/></svg>',
    ),
  ).not.toContain("onload");
  expect(customPagePrompt).toContain(
    "What custom page do you want to add to MintNotes?",
  );
  const doc = pageDocument(
    html +
      '<iframe src="https://example.com"></iframe><img src="https://example.com/pixel"><button onclick="alert(1)">Touch</button>',
    "channel",
    "light",
    "",
  );
  expect(doc).toContain("connect-src 'none'");
  expect(doc).not.toContain("mintnotes-meta");
  expect(doc).not.toContain("https://example.com");
  expect(doc).not.toContain("onclick");
});

it("only accepts SDK requests from the expected opaque-origin frame and known methods", () => {
  const frame = document.createElement("iframe");
  document.body.append(frame);
  const source = frame.contentWindow!;
  const event = {
    source,
    origin: "null",
    data: {
      channel: "channel",
      id: 1,
      method: "storage.set",
      key: "note",
      value: { a: 1 },
    },
  };
  expect(acceptPageRequest(event, source, "channel")).toMatchObject({
    method: "storage.set",
    key: "note",
  });
  expect(
    acceptPageRequest(
      { ...event, origin: "http://localhost" },
      source,
      "channel",
    ),
  ).toBeNull();
  expect(
    acceptPageRequest({ ...event, source: window }, source, "channel"),
  ).toBeNull();
  expect(acceptPageRequest(event, source, "different")).toBeNull();
  expect(
    acceptPageRequest(
      { ...event, data: { ...event.data, method: "invoke" } },
      source,
      "channel",
    ),
  ).toBeNull();
  expect(
    acceptPageRequest(
      { ...event, data: { ...event.data, key: "x".repeat(129) } },
      source,
      "channel",
    ),
  ).toBeNull();
});
