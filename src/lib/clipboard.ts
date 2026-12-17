// Keep the displayed timestamp. Relative dates refer to when the page was copied.
const month =
  /(?:Jan|Feb|Mar|Mär|Mrz|Apr|Mai|May|Jun|Jul|Aug|Sep|Oct|Okt|Nov|Dec|Dez)\p{L}*\.?/u
    .source;
const stamp = [
  /vor\s*\d+\s*(?:Sekunden?|Minuten?|Stunden?|Tagen?|Wochen?|Monaten?|Jahren?)/
    .source,
  /\d+\s*(?:seconds?|minutes?|hours?|days?|weeks?|months?|years?|[smhdw])\s+ago/
    .source,
  /today|yesterday|heute|gestern/.source,
  /\d{4}-\d\d-\d\d(?:T[\d:.Z+-]+)?|\d{1,2}[./]\d{1,2}[./]\d{2,4}/.source,
  month + /\s+\d{1,2},?\s+\d{4}/.source,
  /\d{1,2}\.?\s+/.source + month + /,?\s+\d{4}/.source,
].join("|");
const time = /(?:[,\s]+(?:at\s+|um\s+)?\d{1,2}:\d\d(?:\s*[ap]m|\s*Uhr)?)?/
  .source;
export const timestamp = new RegExp("^(" + stamp + ")" + time + "$", "iu");
const byline = new RegExp(
  "^(.{1,96}?)\\s*(?:[•·|—–-]\\s*)?(" + stamp + ")(" + time + ")$",
  "iu",
);
export type Feedback = { author: string; date: string; body: string };
export function clipboard(text: string) {
  return text
    .replace(/\r\n?/g, "\n")
    .replace(/&nbsp;|&#160;|[\u00a0\u202f]/gi, " ")
    .replace(/[\u200b\u200e\u200f\ufeff]/g, "");
}
export function authorLine(text: string) {
  const line = text.trim().replace(/^[-•]\s+/, "");
  const mail = line.match(/^(?:From|Von):\s*(.+)$/i);
  if (mail) return { author: mail[1], date: "" };
  const slack = line.match(
    /^(@?[\p{L}\w.'-]+(?: +[\p{L}\w.'-]+){0,4})\s+(\d{1,2}:\d\d(?:\s*[ap]m)?)$/iu,
  );
  if (slack) return { author: slack[1], date: slack[2] };
  if (
    timestamp.test(line) ||
    /^(?:please|bitte|fix|add|remove|check|tested|test|works|we|i|ich|wir)\b/i.test(
      line,
    )
  )
    return;
  const m = line.match(byline);
  if (!m) return;
  const author = m[1]
    .replace(
      /\s+(?:(?:commented|replied|wrote|left a comment|added a comment|started a thread|kommentierte)(?: on)?|on)$/i,
      "",
    )
    .trim();
  if (
    !/^@?[\p{L}\d][\p{L}\p{M}\d._'@ -]{0,75}$/u.test(author) ||
    /^(?:commented|replied|edited|updated|posted)$/i.test(author)
  )
    return;
  return { author, date: m[2] + m[3] };
}
export function feedback(text: string): Feedback[] {
  const lines = clipboard(text).split("\n");
  const result: Feedback[] = [];
  let current: Feedback = { author: "", date: "", body: "" },
    fenced = false;
  function flush() {
    current.body = current.body.replace(/^\n+|\s+$/g, "");
    if (current.body || current.author) result.push(current);
  }
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i],
      line = raw.trim().replace(/^[-•]\s+/, "");
    if (/^(?:```|~~~)/.test(line)) fenced = !fenced;
    if (!fenced) {
      if (
        /^(?:-|•)$/.test(line) ||
        (!current.author &&
          /^(?:activity|aktivität|comments|kommentare|alle|all)$/i.test(line))
      )
        continue;
      let header = authorLine(line);
      const next = lines[i + 1]?.trim().replace(/^[-•]\s+/, "");
      if (
        !header &&
        next &&
        timestamp.test(next) &&
        /^@?[\p{L}][\p{L}\d ._'-]{0,60}$/u.test(line)
      ) {
        header = { author: line, date: next };
        i++;
      }
      if (header) {
        flush();
        current = { ...header, body: "" };
        continue;
      }
      if (current.author && /^(?:Date|Sent|Gesendet|Datum):/i.test(line)) {
        current.date = line.slice(line.indexOf(":") + 1).trim();
        continue;
      }
    }
    current.body += raw + "\n";
  }
  flush();
  return result;
}
