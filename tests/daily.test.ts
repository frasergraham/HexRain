// The daily is a pure function of its date, and its results live in
// their own store. These tests hold both promises:
//
//   - a day never changes (snapshot of shipped days), and every day
//     the generator can produce is a valid, parseable challenge;
//   - banking a daily run never touches roster progress, so existing
//     bests / stars / unlocks survive the move to Daily + Packs.

import { beforeEach, describe, expect, it } from "vitest";
import {
  CHALLENGES,
  PACK_NAMES,
  loadChallengeProgress,
  saveChallengeCompletion,
} from "../src/challenges";
import {
  addDays,
  dailyChallenge,
  dailyDifficulty,
  dailyId,
  dailyLock,
  lastShownDay,
  dailyRecord,
  dailyStarThresholds,
  dailyStreak,
  daysBetween,
  isDailyId,
  isDay,
  loadDailyProgress,
  mergeDailyProgress,
  saveDailyRun,
  stripDays,
  todayLocal,
  weekdayOf,
  DAILY_EPOCH,
} from "../src/daily";
import { STORAGE_KEYS } from "../src/storageKeys";
import { parseWaveLine, validateChallenge } from "../src/waveDsl";

beforeEach(() => localStorage.clear());

describe("day arithmetic", () => {
  it("validates day strings", () => {
    expect(isDay("2026-12-15")).toBe(true);
    expect(isDay("2026-02-30")).toBe(false);
    expect(isDay("2026-1-5")).toBe(false);
    expect(isDay(null)).toBe(false);
  });

  it("adds across month, year and DST boundaries", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2027-03-01", -1)).toBe("2027-02-28");
    expect(addDays("2028-02-28", 1)).toBe("2028-02-29");
    // A full year of single steps never skips or repeats a name.
    let d = "2026-01-01";
    const seen = new Set<string>();
    for (let i = 0; i < 366; i++) { seen.add(d); d = addDays(d, 1); }
    expect(seen.size).toBe(366);
    expect(daysBetween("2027-01-02", "2026-01-01")).toBe(366);
  });

  it("numbers weekdays from Monday", () => {
    expect(weekdayOf("2026-12-14")).toBe(0); // a Monday
    expect(weekdayOf("2026-12-20")).toBe(6); // a Sunday
  });

  it("reads today from the local clock", () => {
    expect(todayLocal(new Date(2026, 11, 15, 23, 59))).toBe("2026-12-15");
    expect(todayLocal(new Date(2026, 11, 16, 0, 0))).toBe("2026-12-16");
  });
});

describe("daily generator", () => {
  it("is deterministic per day and different between days", () => {
    const a = dailyChallenge("2026-12-15");
    const b = dailyChallenge("2026-12-15");
    const c = dailyChallenge("2026-12-16");
    expect(a).toEqual(b);
    expect(a.waves).not.toEqual(c.waves);
    expect(a.id).toBe("daily:2026-12-15");
    expect(isDailyId(a.id)).toBe(true);
    expect(isDailyId("1-3")).toBe(false);
    expect(isDailyId("custom:abc")).toBe(false);
  });

  it("climbs through the week, Monday 1 to Sunday 5", () => {
    const week = [0, 1, 2, 3, 4, 5, 6].map((i) => dailyDifficulty(addDays("2026-12-14", i)));
    expect(week).toEqual([1, 2, 2, 3, 3, 4, 5]);
  });

  it("every day for two years is a valid challenge with rising star thresholds", () => {
    let day = DAILY_EPOCH;
    for (let i = 0; i < 730; i++) {
      const def = dailyChallenge(day);
      // validateChallenge checks roster id shape too; a daily has its
      // own id space, so only wave-level errors count here.
      const errs = validateChallenge(def).filter((e) => !/^id (must match|block|index) /.test(e));
      expect(errs, day).toEqual([]);
      for (const line of def.waves) expect(() => parseWaveLine(line), `${day}: ${line}`).not.toThrow();
      expect(def.waves.length, day).toBe(8 + 2 * def.difficulty);
      const t = dailyStarThresholds(day);
      expect(t.one, day).toBeGreaterThan(0);
      expect(t.two, day).toBeGreaterThanOrEqual(t.one);
      expect(t.three, day).toBeGreaterThanOrEqual(t.two);
      day = addDays(day, 1);
    }
  });

  // A day that has shipped must never change: people have scores on
  // it. If this snapshot fails, do NOT update it — add a new GEN_RULES
  // entry that takes effect from a future day instead.
  it("shipped days are frozen", () => {
    const days = ["2026-12-01", "2026-12-14", "2026-12-15", "2026-12-20", "2027-02-28"];
    expect(days.map((d) => dailyChallenge(d))).toMatchSnapshot();
  });
});

describe("daily availability", () => {
  const today = "2026-12-20";
  it("opens the last week to everyone and the rest to the archive", () => {
    expect(dailyLock(today, today, false, false)).toBe("open");
    expect(dailyLock("2026-12-14", today, false, false)).toBe("open");
    expect(dailyLock("2026-12-13", today, false, false)).toBe("archive");
    expect(dailyLock("2026-12-13", today, true, false)).toBe("open");
    // A day already played stays open.
    expect(dailyLock("2026-12-13", today, false, true)).toBe("open");
    expect(dailyLock("2026-12-21", today, true, true)).toBe("future");
    expect(dailyLock("2026-11-30", today, true, true)).toBe("none");
  });

  it("the strip is one calendar month and never reaches before the epoch", () => {
    const strip = stripDays("2026-12-03");
    expect([strip[0], strip.at(-1), strip.length]).toEqual(["2026-12-01", "2026-12-31", 31]);
    expect(stripDays("2027-02-14")).toHaveLength(28);
  });

  it("shows days to the end of next month, whatever the month lengths", () => {
    expect(lastShownDay("2026-12-16")).toBe("2027-01-31");
    expect(lastShownDay("2027-01-31")).toBe("2027-02-28");
    expect(lastShownDay("2027-07-01")).toBe("2027-08-31");
    expect(lastShownDay("2028-01-01")).toBe("2028-02-29");
  });
});

describe("daily progress", () => {
  it("banks bests that only rise, and counts attempts", () => {
    const day = "2026-12-15";
    saveDailyRun(day, 40, 0.5, false);
    let r = dailyRecord(loadDailyProgress(), day);
    expect(r).toEqual({ best: 40, bestPct: 50, stars: 0, attempts: 1, completed: false });
    saveDailyRun(day, 10, 0.2, false);
    r = dailyRecord(loadDailyProgress(), day);
    expect(r.best).toBe(40);
    expect(r.bestPct).toBe(50);
    expect(r.attempts).toBe(2);
    const three = dailyStarThresholds(day).three;
    saveDailyRun(day, three, 1, true);
    r = dailyRecord(loadDailyProgress(), day);
    expect(r).toEqual({ best: three, bestPct: 100, stars: 3, attempts: 3, completed: true });
    // A later, worse completion doesn't take stars away.
    saveDailyRun(day, 1, 1, true);
    expect(dailyRecord(loadDailyProgress(), day).stars).toBe(3);
  });

  it("a death at 99.9% is not a completion", () => {
    saveDailyRun("2026-12-15", 50, 0.999, false);
    const r = dailyRecord(loadDailyProgress(), "2026-12-15");
    expect(r.bestPct).toBe(99);
    expect(r.completed).toBe(false);
  });

  it("counts a streak through today or up to yesterday", () => {
    for (const d of ["2026-12-12", "2026-12-13", "2026-12-14"]) saveDailyRun(d, 100, 1, true);
    expect(dailyStreak(loadDailyProgress(), "2026-12-15")).toBe(3);
    saveDailyRun("2026-12-15", 100, 1, true);
    expect(dailyStreak(loadDailyProgress(), "2026-12-15")).toBe(4);
    expect(dailyStreak(loadDailyProgress(), "2026-12-17")).toBe(0);
  });

  it("merging another device keeps the better of every field", () => {
    saveDailyRun("2026-12-14", 120, 1, true);          // this device: done, high score
    saveDailyRun("2026-12-15", 30, 0.4, false);        // this device: a failed try
    const before14 = dailyRecord(loadDailyProgress(), "2026-12-14");
    const remote = JSON.stringify({ v: 1, days: {
      "2026-12-14": { best: 90, bestPct: 100, stars: 3, attempts: 5, completed: true },
      "2026-12-15": { best: 200, bestPct: 100, stars: 2, attempts: 1, completed: true },
      "2026-12-16": { best: 10, bestPct: 12, stars: 0, attempts: 1, completed: false },
      "2020-01-01": { best: 999, bestPct: 100, stars: 3, attempts: 1, completed: true },
      "garbage": { best: 1 },
    } });
    expect(mergeDailyProgress(remote)).toBe(true);
    const p = loadDailyProgress();
    expect(p.days["2026-12-14"]).toEqual({ best: before14.best, bestPct: 100, stars: 3, attempts: 5, completed: true });
    expect(p.days["2026-12-15"]).toEqual({ best: 200, bestPct: 100, stars: 2, attempts: 1, completed: true });
    expect(p.days["2026-12-16"]!.best).toBe(10);
    expect(Object.keys(p.days).sort()).toEqual(["2026-12-14", "2026-12-15", "2026-12-16"]);
    // Idempotent, and junk changes nothing.
    expect(mergeDailyProgress(remote)).toBe(false);
    expect(mergeDailyProgress("{not json")).toBe(false);
    expect(mergeDailyProgress("null")).toBe(false);
  });

  it("survives a corrupt store", () => {
    localStorage.setItem(STORAGE_KEYS.dailyProgress, '{"v":1,"days":{"nope":{},"2026-12-15":{"best":"x","stars":9}}}');
    const p = loadDailyProgress();
    expect(Object.keys(p.days)).toEqual(["2026-12-15"]);
    expect(p.days["2026-12-15"]).toEqual({ best: 0, bestPct: 0, stars: 3, attempts: 0, completed: false });
  });
});

describe("existing records survive the move to Daily + Packs", () => {
  it("packs are the roster blocks under the same ids", () => {
    const blocks = new Set(CHALLENGES.map((c) => c.block));
    expect(PACK_NAMES).toHaveLength(blocks.size);
    for (const c of CHALLENGES) expect(c.id).toBe(`${c.block}-${c.index}`);
  });

  it("a save written by the previous build loads unchanged", () => {
    const old = {
      v: 1,
      best: { "1-1": 87, "1-2": 140, "1-4": 91, "2-3": 55 },
      bestPct: { "1-1": 100, "1-2": 100, "1-4": 100, "2-3": 62 },
      stars: { "1-1": 3, "1-2": 2, "1-4": 1 },
      completed: ["1-1", "1-2", "1-4"],
      // 3 of 5 in pack 1 → pack 2 open. Recomputed on load, so the
      // gate is the same rule it always was.
      unlockedBlocks: [1, 2],
      purchasedUnlock: false,
    };
    localStorage.setItem(STORAGE_KEYS.challengeProgress, JSON.stringify(old));
    expect(loadChallengeProgress()).toEqual(old);
  });

  it("playing dailies never writes roster progress, and vice versa", () => {
    saveChallengeCompletion("1-1", 87, 3);
    const before = localStorage.getItem(STORAGE_KEYS.challengeProgress);
    saveDailyRun("2026-12-15", 500, 1, true);
    saveDailyRun("2026-12-16", 20, 0.3, false);
    expect(localStorage.getItem(STORAGE_KEYS.challengeProgress)).toBe(before);
    expect(loadChallengeProgress().completed).toEqual(["1-1"]);
    const daily = localStorage.getItem(STORAGE_KEYS.dailyProgress);
    saveChallengeCompletion("1-2", 99, 2);
    expect(localStorage.getItem(STORAGE_KEYS.dailyProgress)).toBe(daily);
    expect(dailyId("2026-12-15")).toBe("daily:2026-12-15");
  });
});
