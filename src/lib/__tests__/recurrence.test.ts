import { describe, it, expect } from "vitest";
import { computeNextDue as next } from "../recurrence";
describe("local recurrence dates", () => {
  it("supports inclusive start, year boundaries and daylight saving", () => {
    expect(next({ freq: "daily" }, "2026-12-31", true)).toBe("2026-12-31");
    expect(next({ freq: "daily" }, "2026-12-31")).toBe("2027-01-01");
    expect(next({ freq: "daily" }, "2026-03-29")).toBe("2026-03-30");
  });
  it("uses the next selected day", () =>
    expect(next({ freq: "weekly", days: [0, 3] }, "2026-03-04")).toBe(
      "2026-03-08",
    ));
  it("anchors biweekly schedules to Monday", () => {
    const rule = { freq: "biweekly", days: [1, 5] } as const;
    expect(next({ ...rule, days: [...rule.days] }, "2026-03-02")).toBe(
      "2026-03-06",
    );
    expect(next({ ...rule, days: [...rule.days] }, "2026-03-06")).toBe(
      "2026-03-16",
    );
    expect(next({ freq: "biweekly", days: [0] }, "2026-03-08")).toBe(
      "2026-03-22",
    );
  });
  it("clamps month end and leap years", () => {
    expect(next({ freq: "monthly-day", dayOfMonth: 31 }, "2024-01-31")).toBe(
      "2024-02-29",
    );
    expect(next({ freq: "monthly-day", dayOfMonth: 31 }, "2026-01-31")).toBe(
      "2026-02-28",
    );
  });
  it("finds first and last Friday", () => {
    expect(
      next({ freq: "monthly-weekday", nth: 1, weekday: 5 }, "2026-02-28"),
    ).toBe("2026-03-06");
    expect(
      next({ freq: "monthly-weekday", nth: -1, weekday: 5 }, "2026-03-06"),
    ).toBe("2026-03-27");
  });
  it("rejects an empty weekday set", () =>
    expect(() => next({ freq: "weekly", days: [] })).toThrow());
});
