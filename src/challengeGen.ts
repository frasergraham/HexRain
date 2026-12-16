// Challenge generator: composes a wave-DSL challenge for a target
// difficulty (1..5) from a seed key.
//
// THIS IS CONTENT, NOT JUST CODE. The daily challenge calls it with a
// key derived from the date (src/daily.ts), so any change to what a
// given (seedKey, difficulty) produces changes days that have already
// been played. The snapshot in tests/daily.test.ts guards that. To
// retune, add a new generator function and switch to it from a dated
// GEN_RULES entry in daily.ts — do not edit this one in place once a
// daily has shipped.
//
// The target difficulty is an INPUT. What a generated challenge
// actually plays like is measured afterwards by src/sim/rate.ts
// (`npm run challenges -- gen …` does both).

import { hashSeed, mulberry32, type Random } from "./rng";

export interface GeneratedChallenge {
  name: string;
  waves: string[];
}

const NAME_A = [
  "Amber", "Silent", "Broken", "Neon", "Hollow", "Rising", "Distant", "Violet",
  "Sudden", "Glass", "Iron", "Midnight", "Static", "Drifting", "Crimson", "Pale",
  "Electric", "Frozen", "Restless", "Golden", "Tilted", "Narrow", "Wild", "Quiet",
];
const NAME_B = [
  "Drizzle", "Downpour", "Cascade", "Squall", "Monsoon", "Shower", "Deluge", "Tempest",
  "Front", "Current", "Drift", "Surge", "Torrent", "Cloudburst", "Flurry", "Barrage",
  "Curtain", "Spiral", "Passage", "Descent", "Crossing", "Gauntlet", "Circuit", "Verse",
];

const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
const pick = <T>(rng: Random, arr: readonly T[]): T => arr[Math.floor(rng() * arr.length)]!;
const f2 = (n: number): string => n.toFixed(2);

function pctToken(mix: Record<string, number>): string {
  const special = Object.entries(mix).filter(([, v]) => v > 0);
  const used = special.reduce((s, [, v]) => s + v, 0);
  const parts = [`normal:${100 - used}`, ...special.map(([k, v]) => `${k}:${v}`)];
  return `pct=${parts.join(",")}`;
}

/** Generate a challenge's name and wave list. Pure: the same
 *  (seedKey, difficulty) always gives the same output. */
export function generateChallenge(seedKey: string, difficulty: number): GeneratedChallenge {
  const d = Math.max(1, Math.min(5, Math.round(difficulty)));
  const rng = mulberry32(hashSeed(seedKey));
  const name = `${pick(rng, NAME_A)} ${pick(rng, NAME_B)}`;

  const n = 8 + 2 * d;
  const s0 = 1.0 + 0.075 * (d - 1);
  const s1 = 1.3 + 0.175 * (d - 1);

  // Feature waves a difficulty may draw from. Each is used at most
  // once before the pool refills, so a day never repeats one back to
  // back.
  const featurePool: string[] = ["heal", "coinRush"];
  if (d >= 2) featurePool.push("pinch", "fastLane");
  if (d >= 3) featurePool.push("zigzag");
  if (d >= 4) featurePool.push("narrow");
  let bag: string[] = [];
  const drawFeature = (): string => {
    if (bag.length === 0) bag = featurePool.slice();
    return bag.splice(Math.floor(rng() * bag.length), 1)[0]!;
  };

  const waves: string[] = [];
  let clusterWaves = 0;
  for (let i = 0; i < n; i++) {
    const t = n > 1 ? i / (n - 1) : 0;
    const speed = lerp(s0, s1, t);
    const slot = i % 4;
    const last = i === n - 1;

    // Rain: every second wave of the cycle, and always the finale.
    if (last || slot === 1) {
      const rate = Math.max(0.12, lerp(0.25, 0.17, t) - 0.01 * (d - 1));
      const count = Math.round(14 + 10 * t + d);
      waves.push(`size=1, rate=${f2(rate)}, speed=${f2(speed)}, count=${count}`);
      continue;
    }

    if (slot === 3) {
      const kind = drawFeature();
      const count = Math.round(8 + 3 * t + d * 0.5);
      if (kind === "heal") {
        waves.push(`size=2-3, rate=0.75, speed=${f2(speed)}, count=${count}, ${pctToken({ sticky: 40, coin: 10 })}`);
      } else if (kind === "coinRush") {
        waves.push(`size=2-3, rate=0.60, speed=${f2(speed)}, count=${count + 2}, ${pctToken({ coin: 50 })}`);
      } else if (kind === "pinch") {
        waves.push(`size=2-3, rate=0.70, speed=${f2(speed)}, count=${count}, walls=pinch, ${pctToken({ coin: 15, sticky: 10 })}`);
      } else if (kind === "fastLane") {
        waves.push(`size=2-3, rate=0.55, speed=${f2(speed)}, count=${count + 1}, ${pctToken({ fast: 20, coin: 15 })}`);
      } else if (kind === "zigzag") {
        const amp = 0.16 + rng() * 0.12;
        waves.push(`size=2-3, rate=0.55, speed=${f2(speed)}, count=${count + 1}, walls=zigzag, wallAmp=${f2(amp)}, ${pctToken({ fast: 15, coin: 15 })}`);
      } else {
        waves.push(`size=2, rate=0.55, speed=${f2(speed)}, count=${count}, walls=narrow, ${pctToken({ sticky: 20, fast: 10, coin: 5 })}`);
      }
      continue;
    }

    // Cluster wave. Sizes and cadence climb through the run; the mix
    // gets leaner on heals and coins as the rating goes up.
    const sizeMax = Math.min(5, 2 + Math.floor(t * 2.2) + (d >= 3 ? 1 : 0));
    const sizeMin = Math.max(1, sizeMax - 1);
    const rate = lerp(0.95 - 0.07 * d, 0.72 - 0.05 * d, t);
    const count = Math.round(6 + 6 * t + d);
    const mix: Record<string, number> = { coin: 30 - 3 * d };
    if (clusterWaves % 2 === 1) mix.sticky = d >= 4 ? 10 : 15;
    if (d >= 2 && rng() < 0.4) mix.slow = 10;
    if (d >= 3 && rng() < 0.3) mix.shield = 8;
    if (d >= 4 && rng() < 0.3) mix.drone = 6;
    clusterWaves++;
    const size = sizeMin === sizeMax ? `${sizeMax}` : `${sizeMin}-${sizeMax}`;
    waves.push(`size=${size}, rate=${f2(rate)}, speed=${f2(speed)}, count=${count}, ${pctToken(mix)}`);
  }
  return { name, waves };
}
