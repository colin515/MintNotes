export type Rule =
  | { freq: "daily" }
  | { freq: "weekly" | "biweekly"; days: number[]; anchor?: string }
  | { freq: "monthly-day"; dayOfMonth: number }
  | { freq: "monthly-weekday"; nth: number; weekday: number };
export const weekdays = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
export const ordinal = ["Last", "First", "Second", "Third", "Fourth"];
export function localDate(date = new Date()) {
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()]
    .map((n) => String(n).padStart(2, "0"))
    .join("-");
}
export const parseDate = (ymd: string) => new Date(ymd + "T12:00:00");
export function shifted(date: string, days: number) {
  const d = parseDate(date);
  d.setDate(d.getDate() + days);
  return localDate(d);
}
export function computeNextDue(
  rule: Rule,
  from = localDate(),
  inclusive = false,
) {
  const base = parseDate(from);
  if (!Number.isFinite(base.getTime())) throw Error("Invalid date");
  const anchor =
    rule.freq === "biweekly" && rule.anchor ? parseDate(rule.anchor) : base;
  const monday = (date: Date) =>
    Date.UTC(
      date.getFullYear(),
      date.getMonth(),
      date.getDate() - ((date.getDay() + 6) % 7),
    );
  for (let i = inclusive ? 0 : 1; i <= 62; i++) {
    const date = shifted(from, i),
      d = parseDate(date),
      n = d.getDate(),
      day = d.getDay(),
      last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
    switch (rule.freq) {
      case "daily":
        return date;
      case "biweekly":
        if (Math.round((monday(d) - monday(anchor)) / 604_800_000) % 2 !== 0)
          break;
        if (rule.days.includes(day)) return date;
        break;
      case "weekly":
        if (rule.days.includes(day)) return date;
        break;
      case "monthly-day":
        if (n === Math.min(last, rule.dayOfMonth)) return date;
        break;
      case "monthly-weekday":
        if (
          day === rule.weekday &&
          (rule.nth === -1 ? n + 7 > last : Math.ceil(n / 7) === rule.nth)
        )
          return date;
    }
  }
  throw Error("Choose a valid schedule");
}
export function ruleText(rule: Rule) {
  switch (rule.freq) {
    case "daily":
      return "Daily";
    case "weekly":
    case "biweekly":
      return (
        (rule.freq === "weekly" ? "Weekly" : "Biweekly") +
        " • " +
        rule.days.map((v) => weekdays[v]).join(", ")
      );
    case "monthly-day":
      return "Monthly • Day " + rule.dayOfMonth;
    case "monthly-weekday":
      return (
        "Monthly • " +
        ordinal[Math.max(rule.nth, 0)] +
        " " +
        weekdays[rule.weekday]
      );
  }
}
