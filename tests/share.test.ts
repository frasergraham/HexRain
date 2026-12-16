import { describe, expect, it } from "vitest";
import { dailyShareText, dailyShareUrl } from "../src/share";

describe("daily share", () => {
  const base = { day: "2026-12-15", dayLabel: "Tue 15 Dec", name: "Static Tempest", score: 131 };
  it("a completed run shares stars and score", () => {
    expect(dailyShareText({ ...base, stars: 2, completed: true, pct: 100 }))
      .toBe("Hex Rain daily · Tue 15 Dec\nStatic Tempest — ★★☆ · 131 pts");
  });
  it("an unfinished run shares how far it got", () => {
    expect(dailyShareText({ ...base, stars: 0, completed: false, pct: 44 }))
      .toBe("Hex Rain daily · Tue 15 Dec\nStatic Tempest — 44% · 131 pts");
  });
  it("links back to the day", () => {
    expect(dailyShareUrl("2026-12-15")).toBe("https://hexrain.xyz/?daily=2026-12-15");
  });
});
