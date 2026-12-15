// Rate a challenge: play it many times with each simulated skill
// profile and turn the results into a measured difficulty.
//
// Two numbers, kept apart on purpose:
//
//   target   what the author (or the generator) was aiming for — the
//            `difficulty` field on the def. An input.
//   measured what the simulator says it actually plays like. A reading.
//
// The measured rating is derived from the CLEAR RATE averaged across
// the four skill profiles, mapped through RATING_ANCHORS. It is an
// encounter-level model, not physics (see sim/encounter.ts), so read
// it the way the balance simulator is read: trust the ordering and the
// gaps between challenges more than any absolute percentage.

import { awardStars, computeStarThresholds, type ChallengeDef, type ChallengeStarThresholds } from "../challenges";
import { runChallenge } from "./challenge";
import { SKILLS } from "./skills";

/** Mean clear rate (across skills) at which a challenge reads as
 *  exactly rating N. Between anchors the rating is interpolated; past
 *  either end it clamps. Hand-set so the roster's block-1 openers land
 *  on 1 and its final ladder on 5 — retune here, in one place. */
export const RATING_ANCHORS: ReadonlyArray<readonly [rating: number, clear: number]> = [
  [1, 0.70],
  [2, 0.50],
  [3, 0.32],
  [4, 0.17],
  [5, 0.05],
];

/** Clear rate → continuous rating in [1, 5]. */
export function ratingFromClearRate(clear: number): number {
  const a = RATING_ANCHORS;
  if (clear >= a[0]![1]) return a[0]![0];
  for (let i = 1; i < a.length; i++) {
    const [r1, c1] = a[i - 1]!;
    const [r2, c2] = a[i]!;
    if (clear >= c2) return r1 + ((c1 - clear) / (c1 - c2)) * (r2 - r1);
  }
  return a[a.length - 1]![0];
}

export interface SkillRating {
  skill: string;
  /** Share of runs that cleared every wave, 0..1. */
  clear: number;
  scoreP10: number;
  scoreP50: number;
  scoreP90: number;
  /** Median waves cleared (== wave count when most runs clear). */
  wavesP50: number;
}

export interface ChallengeRating {
  id: string;
  name: string;
  waveCount: number;
  target: number;
  /** Continuous measured rating, 1.0 .. 5.0. */
  measured: number;
  /** `measured` rounded to the 1..5 scale players see. */
  rating: number;
  /** rating - target. Negative = plays easier than labelled. */
  delta: number;
  /** Mean clear rate across skills, 0..1. */
  clear: number;
  skills: SkillRating[];
  thresholds: ChallengeStarThresholds;
  /** Share of ALL runs (every skill) earning at least 1 / 2 / 3 stars. */
  starShare: [number, number, number];
  /** The wave that ends the most runs, or null if nothing ever dies. */
  killer: { index: number; share: number; line: string } | null;
  runsPerSkill: number;
}

export interface RateOptions {
  /** Runs per skill profile. 200 gives roughly ±2 points on `clear`. */
  runs?: number;
  /** Base seed for the simulated players (not the challenge's spawns). */
  seed?: number;
  /** Star thresholds to grade against; defaults to computeStarThresholds. */
  thresholds?: ChallengeStarThresholds;
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.round(p * (sorted.length - 1))));
  return sorted[idx]!;
}

export function rateChallenge(def: ChallengeDef, opts: RateOptions = {}): ChallengeRating {
  const runs = Math.max(1, Math.round(opts.runs ?? 200));
  const seed0 = (opts.seed ?? 0x9e3779b9) >>> 0;
  const thresholds = opts.thresholds ?? computeStarThresholds(def);

  const skills: SkillRating[] = [];
  const deathsAt = new Array<number>(def.waves.length).fill(0);
  const starCount = [0, 0, 0];
  let deaths = 0;
  let total = 0;

  SKILLS.forEach((skill, si) => {
    const scores: number[] = [];
    const waves: number[] = [];
    let clears = 0;
    for (let i = 0; i < runs; i++) {
      const seed = (seed0 + Math.imul(si + 1, 0x85ebca6b) + Math.imul(i + 1, 0xc2b2ae35)) >>> 0;
      const r = runChallenge(def, skill, seed);
      const cleared = r.death === "wavesExhausted";
      const wc = r.wavesCleared ?? 0;
      scores.push(r.score);
      waves.push(wc);
      total++;
      if (cleared) {
        clears++;
        // Stars are only awarded on a clear, and the live game adds a
        // +20 completion bonus before grading.
        const stars = awardStars(r.score + 20, thresholds);
        for (let s = 0; s < stars; s++) starCount[s]!++;
      } else {
        deaths++;
        if (wc < deathsAt.length) deathsAt[wc]!++;
      }
    }
    scores.sort((a, b) => a - b);
    waves.sort((a, b) => a - b);
    skills.push({
      skill: skill.name,
      clear: clears / runs,
      scoreP10: percentile(scores, 0.1),
      scoreP50: percentile(scores, 0.5),
      scoreP90: percentile(scores, 0.9),
      wavesP50: percentile(waves, 0.5),
    });
  });

  const clear = skills.reduce((s, r) => s + r.clear, 0) / skills.length;
  const measured = ratingFromClearRate(clear);
  const rating = Math.round(measured);

  let killer: ChallengeRating["killer"] = null;
  if (deaths > 0) {
    let idx = 0;
    for (let i = 1; i < deathsAt.length; i++) if (deathsAt[i]! > deathsAt[idx]!) idx = i;
    killer = { index: idx, share: deathsAt[idx]! / deaths, line: def.waves[idx] ?? "" };
  }

  return {
    id: def.id,
    name: def.name,
    waveCount: def.waves.length,
    target: def.difficulty,
    measured,
    rating,
    delta: rating - def.difficulty,
    clear,
    skills,
    thresholds,
    starShare: [starCount[0]! / total, starCount[1]! / total, starCount[2]! / total],
    killer,
    runsPerSkill: runs,
  };
}
