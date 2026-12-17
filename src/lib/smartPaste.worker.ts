import { parseHTML } from "linkedom/worker";
import { inspectPaste, jiraFromPaste, type Paste } from "./smartPaste";
import { plainReview } from "./reviewImport";
import type { Thread } from "./prCommentParser";
import type { Story } from "./jira";

export type ParsedPaste = ReturnType<typeof inspectPaste> & {
  story: Story;
  comments: Thread[];
};

self.addEventListener(
  "message",
  ({ data }: MessageEvent<{ paste: Paste; existingUrl?: string }>) => {
    try {
      const { document } = parseHTML(
        "<!doctype html><html><body></body></html>",
      );
      const result = inspectPaste(
        data.paste,
        data.existingUrl,
        document as unknown as Document,
      );
      const story = jiraFromPaste(result);
      const comments = result.rich.length
        ? result.rich
        : plainReview(result.text || result.storyText);
      self.postMessage({ ...result, story, comments } satisfies ParsedPaste);
    } catch (error) {
      self.postMessage({ error: String(error) });
    }
  },
);
