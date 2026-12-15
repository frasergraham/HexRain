// Daily challenge: one generated challenge per calendar day, the same
// for every player, fed through the regular startChallenge() pipeline
// as a synthetic ChallengeDef.
//
// A day's challenge is a PURE FUNCTION OF ITS DATE. No feed, no
// network: the client derives the wave list from the day string, so
// the daily works offline and never runs out. The cost is that the
// generator itself is now content — changing it would change days
// people have already played and posted scores on. So the generator
// is versioned by effective date (GEN_RULES): retuning means adding an
// entry that takes effect from a future day, never editing an old
// one. tests/daily.test.ts pins shipped days against a snapshot so a
// stray edit fails CI instead of silently moving a board.
//
// Progress lives under its own storage key (hexrain.daily.v1). It
// never touches hexrain.challenges.v1, so roster bests / stars /
// unlocks are unaffected by anything in here.

import type { ChallengeDef, ChallengeStarThresholds } from "./challenges";
import { awardStars, computeStarThresholds } from "./challenges";
import { hashSeed, mulberry32, type Random } from "./rng";
import { loadJson, saveJson } from "./storage";
import { STORAGE_KEYS } from "./storageKeys";

export const DAILY_ID_PREFIX = "daily:";

/** First day that has a daily. Nothing before it exists. */
export const DAILY_EPOCH = "2026-12-01";

/** Today plus the six days before it are open to everybody — one full
 *  turn of the weekly ramp. Older days need the unlock-all purchase. */
export const DAILY_FREE_WINDOW = 7;

/** How far back the day strip reaches. */
export const DAILY_STRIP_DAYS = 28;

// ----- Day arithmetic ----------------------------------------------------
// A day is a NAME for a calendar date ("2026-12-15"), not a moment.
// Arithmetic on names is done in UTC so DST can never skip or repeat
// one; only "which day is it now" reads the player's local clock.

const DAY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function isDay(s: unknown): s is string {
  if (typeof s !== "string") return false;
  const m = DAY_RE.exec(s);
  if (!m) return false;
  const t = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return formatUtc(t) === s;
}

function formatUtc(t: number): string {
  const d = new Date(t);
  const y = d.getUTCFullYear();
  const mo = String(d.getUTCMonth() + 1).padStart(2, "0");
  const da = String(d.getUTCDate()).padStart(2, "0");
  return `${y}-${mo}-${da}`;
}

function toUtc(day: string): number {
  const m = DAY_RE.exec(day);
  if (!m) throw new Error(`not a day: ${day}`);
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

/** The player's own calendar date. The daily turns over at local midnight. */
export function todayLocal(now: Date = new Date()): string {
  const y = now.getFullYear();
  const mo = String(now.getMonth() + 1).padStart(2, "0");
  const da = String(now.getDate()).padStart(2, "0");
  return `${y}-${mo}-${da}`;
}

export function addDays(day: string, n: number): string {
  return formatUtc(toUtc(day) + n * 86_400_000);
}

/** a - b in whole days. */
export function daysBetween(a: string, b: string): number {
  return Math.round((toUtc(a) - toUtc(b)) / 86_400_000);
}

/** 0 = Monday … 6 = Sunday. */
export function weekdayOf(day: string): number {
  return (new Date(toUtc(day)).getUTCDay() + 6) % 7;
}

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function weekdayLabel(day: string): string {
  return WEEKDAYS[weekdayOf(day)]!;
}

/** "Tue 15 Dec" */
export function formatDayShort(day: string): string {
  const d = new Date(toUtc(day));
  return `${weekdayLabel(day)} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]!}`;
}

export function dayOfMonth(day: string): number {
  return new Date(toUtc(day)).getUTCDate();
}

// ----- Ids ---------------------------------------------------------------

export function dailyId(day: string): string {
  return `${DAILY_ID_PREFIX}${day}`;
}

export function isDailyId(id: unknown): id is string {
  return typeof id === "string" && id.startsWith(DAILY_ID_PREFIX) && isDay(id.slice(DAILY_ID_PREFIX.length));
}

export function isDailyChallenge(def: { id: string } | null | undefined): boolean {
  return !!def && isDailyId(def.id);
}

export function dayOfDailyId(id: string): string {
  return id.slice(DAILY_ID_PREFIX.length);
}

// ----- Generator ---------------------------------------------------------

type Difficulty = ChallengeDef["difficulty"];
type Ramp = readonly [Difficulty, Difficulty, Difficulty, Difficulty, Difficulty, Difficulty, Difficulty];

interface GenRule {
  /** First day this rule applies to. */
  from: string;
  /** Leaderboard version: a new generator is a new board. */
  version: number;
  /** Difficulty (1..5) per weekday, Monday first. The week climbs. */
  ramp: Ramp;
}

// A HISTORY, oldest first. Append; never edit an entry whose `from`
// is in the past.
const GEN_RULES: readonly GenRule[] = [
  { from: DAILY_EPOCH, version: 1, ramp: [1, 2, 2, 3, 3, 4, 5] },
];

function ruleFor(day: string): GenRule {
  let rule = GEN_RULES[0]!;
  for (const r of GEN_RULES) if (r.from <= day) rule = r;
  return rule;
}

export function dailyVersion(day: string): number {
  return ruleFor(day).version;
}

export function dailyDifficulty(day: string): Difficulty {
  return ruleFor(day).ramp[weekdayOf(day)]!;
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

function genV1(day: string, difficulty: number): { name: string; waves: string[] } {
  const d = difficulty;
  const rng = mulberry32(hashSeed(`${DAILY_ID_PREFIX}${day}:gen1`));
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

const defCache = new Map<string, ChallengeDef>();

/** The challenge for a day. Pure: same day in, same challenge out. */
export function dailyChallenge(day: string): ChallengeDef {
  const hit = defCache.get(day);
  if (hit) return hit;
  if (!isDay(day)) throw new Error(`not a day: ${day}`);
  const difficulty = dailyDifficulty(day);
  // One generator so far; a future rule switches on ruleFor(day).version.
  const { name, waves } = genV1(day, difficulty);
  const def: ChallengeDef = {
    id: dailyId(day),
    name,
    difficulty,
    // A daily belongs to no pack. block/index are the same placeholder
    // custom challenges use; nothing reads them for a daily, because
    // every roster-only path checks isDailyChallenge first.
    block: 1,
    index: 1,
    waves,
  };
  defCache.set(day, def);
  return def;
}

export function dailyStarThresholds(day: string): ChallengeStarThresholds {
  return computeStarThresholds(dailyChallenge(day));
}

// ----- Availability ------------------------------------------------------

export type DailyLock = "open" | "future" | "archive" | "none";

/** Why a day can or cannot be played. `archiveOpen` is the unlock-all
 *  purchase (or debug). A day the player has already started stays
 *  open: a board should not become a price once you have played it. */
export function dailyLock(day: string, today: string, archiveOpen: boolean, played: boolean): DailyLock {
  if (day < DAILY_EPOCH) return "none";
  if (day > today) return "future";
  if (daysBetween(today, day) < DAILY_FREE_WINDOW) return "open";
  return archiveOpen || played ? "open" : "archive";
}

/** Days shown in the strip, oldest first, ending today. */
export function stripDays(today: string): string[] {
  const out: string[] = [];
  for (let i = DAILY_STRIP_DAYS - 1; i >= 0; i--) {
    const day = addDays(today, -i);
    if (day >= DAILY_EPOCH) out.push(day);
  }
  if (out.length === 0) out.push(today);
  return out;
}

// ----- Progress ----------------------------------------------------------

export interface DailyRecord {
  best: number;
  /** Best completion, 0-100. */
  bestPct: number;
  stars: number;
  attempts: number;
  completed: boolean;
}

export interface DailyProgress {
  v: 1;
  days: Record<string, DailyRecord>;
}

const EMPTY_RECORD: DailyRecord = { best: 0, bestPct: 0, stars: 0, attempts: 0, completed: false };

export function loadDailyProgress(): DailyProgress {
  const raw = loadJson<Partial<DailyProgress> | null>(STORAGE_KEYS.dailyProgress, null);
  const days: Record<string, DailyRecord> = {};
  if (raw && typeof raw === "object" && raw.days && typeof raw.days === "object") {
    for (const [day, r] of Object.entries(raw.days)) {
      if (!isDay(day) || !r || typeof r !== "object") continue;
      const num = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? Math.max(0, v) : 0);
      days[day] = {
        best: Math.round(num(r.best)),
        bestPct: Math.min(100, Math.round(num(r.bestPct))),
        stars: Math.min(3, Math.round(num(r.stars))),
        attempts: Math.round(num(r.attempts)),
        completed: r.completed === true,
      };
    }
  }
  return { v: 1, days };
}

export function dailyRecord(p: DailyProgress, day: string): DailyRecord {
  return p.days[day] ?? EMPTY_RECORD;
}

/** Bank one finished run (death or completion). Bests only ever rise. */
export function saveDailyRun(day: string, score: number, pct01: number, completed: boolean): DailyRecord {
  const p = loadDailyProgress();
  const prev = dailyRecord(p, day);
  const stars = completed ? awardStars(score, dailyStarThresholds(day)) : 0;
  const pct = completed ? 100 : Math.max(0, Math.min(99, Math.floor(pct01 * 100)));
  const next: DailyRecord = {
    best: Math.max(prev.best, Math.max(0, Math.round(score))),
    bestPct: Math.max(prev.bestPct, pct),
    stars: Math.max(prev.stars, stars),
    attempts: prev.attempts + 1,
    completed: prev.completed || completed,
  };
  p.days[day] = next;
  saveJson(STORAGE_KEYS.dailyProgress, p);
  return next;
}

/** Consecutive completed days ending today — or yesterday, so a streak
 *  is not shown as broken before the player has had today's go. */
export function dailyStreak(p: DailyProgress, today: string): number {
  let day = dailyRecord(p, today).completed ? today : addDays(today, -1);
  let n = 0;
  while (dailyRecord(p, day).completed) {
    n++;
    day = addDays(day, -1);
  }
  return n;
}
