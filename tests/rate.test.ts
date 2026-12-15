// The rating tool's promises: the scale is monotone and clamped, a
// rating is reproducible, and it orders challenges the way their
// content obviously should.

import { describe, expect, it } from "vitest";
import { challengeById, type ChallengeDef } from "../src/challenges";
import { generateChallenge } from "../src/challengeGen";
import { runChallenge } from "../src/sim/challenge";
import { rateChallenge, ratingFromClearRate, RATING_ANCHORS } from "../src/sim/rate";
import { SKILLS } from "../src/sim/skills";
import { parseWaveLine } from "../src/waveDsl";

const def = (id: string, waves: string[], difficulty: ChallengeDef["difficulty"] = 3): ChallengeDef =>
  ({ id, name: id, difficulty, block: 1, index: 1, waves });

describe("ratingFromClearRate", () => {
  it("hits each anchor exactly and clamps past the ends", () => {
    for (const [rating, clear] of RATING_ANCHORS) expect(ratingFromClearRate(clear)).toBeCloseTo(rating, 10);
    expect(ratingFromClearRate(1)).toBe(1);
    expect(ratingFromClearRate(0)).toBe(5);
  });

  it("never rates an easier challenge as harder", () => {
    let prev = 0;
    for (let c = 100; c >= 0; c--) {
      const r = ratingFromClearRate(c / 100);
      expect(r).toBeGreaterThanOrEqual(prev);
      prev = r;
    }
  });
});

describe("rateChallenge", () => {
  it("is reproducible", () => {
    const d = challengeById("1-1")!;
    expect(rateChallenge(d, { runs: 40 })).toEqual(rateChallenge(d, { runs: 40 }));
  });

  it("rates a gentle opener 1 and the final gauntlet 5", () => {
    const easy = rateChallenge(def("t:easy", ["size=1-2, rate=1.2, speed=0.9, count=5, pct=normal:60,coin:40"]), { runs: 60 });
    expect(easy.rating).toBe(1);
    expect(easy.delta).toBe(-2);
    expect(easy.killer === null || easy.killer.index === 0).toBe(true);
    const hard = rateChallenge(challengeById("6-5")!, { runs: 60 });
    expect(hard.rating).toBe(5);
    expect(hard.clear).toBeLessThan(easy.clear);
  });

  it("reports sane shares and a killer wave that exists", () => {
    const d = challengeById("3-5")!;
    const r = rateChallenge(d, { runs: 60 });
    expect(r.skills.map((s) => s.skill)).toEqual(SKILLS.map((s) => s.name));
    for (const s of r.skills) {
      expect(s.clear).toBeGreaterThanOrEqual(0);
      expect(s.clear).toBeLessThanOrEqual(1);
      expect(s.scoreP10).toBeLessThanOrEqual(s.scoreP50);
      expect(s.scoreP50).toBeLessThanOrEqual(s.scoreP90);
    }
    // At least N stars is a subset of at least N-1, and stars need a clear.
    expect(r.starShare[0]).toBeLessThanOrEqual(r.clear + 1e-9);
    expect(r.starShare[1]).toBeLessThanOrEqual(r.starShare[0]);
    expect(r.starShare[2]).toBeLessThanOrEqual(r.starShare[1]);
    expect(r.killer).not.toBeNull();
    expect(r.killer!.line).toBe(d.waves[r.killer!.index]);
  });

  it("the sim reports waves cleared: all of them on a clear, fewer on a death", () => {
    const d = challengeById("1-1")!;
    for (let seed = 1; seed <= 40; seed++) {
      const r = runChallenge(d, SKILLS[1]!, seed);
      if (r.death === "wavesExhausted") expect(r.wavesCleared).toBe(d.waves.length);
      else expect(r.wavesCleared).toBeLessThan(d.waves.length);
    }
  });
});

describe("generateChallenge", () => {
  it("is pure, parses, and scales length with difficulty", () => {
    for (let d = 1; d <= 5; d++) {
      const a = generateChallenge(`k${d}`, d);
      expect(a).toEqual(generateChallenge(`k${d}`, d));
      expect(a.waves).toHaveLength(8 + 2 * d);
      for (const line of a.waves) expect(() => parseWaveLine(line)).not.toThrow();
    }
    expect(generateChallenge("a", 3).waves).not.toEqual(generateChallenge("b", 3).waves);
  });

  it("a higher target measures harder, on average", () => {
    const mean = (d: number): number => {
      let sum = 0;
      for (let i = 0; i < 6; i++) {
        const g = generateChallenge(`mono-${d}-${i}`, d);
        sum += rateChallenge(def(`t:mono-${d}-${i}`, g.waves), { runs: 40 }).clear;
      }
      return sum / 6;
    };
    const m1 = mean(1), m3 = mean(3), m5 = mean(5);
    expect(m1).toBeGreaterThan(m3);
    expect(m3).toBeGreaterThan(m5);
  });
});
