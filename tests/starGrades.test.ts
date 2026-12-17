// Star marks: the generated table matches the waves it was graded on, and
// a regrade only ever gives.

import { beforeEach, describe, expect, it } from "vitest";
import {
  awardStars, CHALLENGES, computeStarThresholds, formulaStarThresholds, loadChallengeProgress, starFingerprint,
} from "../src/challenges";
import { addDays, DAILY_EPOCH, dailyChallenge, dailyStarThresholds, loadDailyProgress } from "../src/daily";
import { STAR_GRADES } from "../src/starGrades";
import { STORAGE_KEYS } from "../src/storageKeys";

beforeEach(() => localStorage.clear());

describe("star grades", () => {
  // If this fails, waves or the daily generator changed:
  // npm run grade-stars
  it("every roster challenge and a year of dailies is graded on its current waves", () => {
    const defs = [...CHALLENGES];
    for (let i = 0, day = DAILY_EPOCH; i < 365; i++, day = addDays(day, 1)) defs.push(dailyChallenge(day));
    for (const def of defs) {
      expect(STAR_GRADES[def.id]?.[0], def.id).toBe(starFingerprint(def));
      const t = computeStarThresholds(def);
      expect(t.one, def.id).toBe(1);
      expect(t.two, def.id).toBeGreaterThan(1);
      expect(t.three, def.id).toBeGreaterThan(t.two);
    }
  });

  it("a changed challenge falls back to the formula", () => {
    const def = { ...CHALLENGES[0]!, waves: CHALLENGES[0]!.waves.slice(1) };
    expect(computeStarThresholds(def)).toEqual(formulaStarThresholds(def));
  });

  it("finishing a daily is a star, even past the graded days", () => {
    expect(awardStars(21, dailyStarThresholds("2031-03-01"))).toBe(1);
  });

  it("saved bests are credited on read, without saving, and never lose a star", () => {
    const t = computeStarThresholds(CHALLENGES.find((c) => c.id === "1-2")!);
    const day = "2026-12-15";
    const roster = JSON.stringify({
      v: 1, best: { "1-1": 1, "1-2": t.three, "1-3": 9999 }, bestPct: {}, stars: { "1-1": 3, "1-2": 1 },
      completed: ["1-1", "1-2"], unlockedBlocks: [1], purchasedUnlock: false,
    });
    const daily = JSON.stringify({ v: 1, days: {
      [day]: { best: dailyStarThresholds(day).three, bestPct: 100, stars: 1, attempts: 1, completed: true },
      "2026-12-14": { best: 9999, bestPct: 90, stars: 0, attempts: 1, completed: false },
    } });
    localStorage.setItem(STORAGE_KEYS.challengeProgress, roster);
    localStorage.setItem(STORAGE_KEYS.dailyProgress, daily);
    const p = loadChallengeProgress();
    expect(p.stars["1-1"]).toBe(3);
    expect(p.stars["1-2"]).toBe(3);
    expect(p.stars["1-3"] ?? 0).toBe(0);
    const d = loadDailyProgress();
    expect(d.days[day]!.stars).toBe(3);
    expect(d.days["2026-12-14"]!.stars).toBe(0);
    expect(localStorage.getItem(STORAGE_KEYS.challengeProgress)).toBe(roster);
    expect(localStorage.getItem(STORAGE_KEYS.dailyProgress)).toBe(daily);
  });
});
