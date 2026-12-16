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
import { generateChallenge } from "./challengeGen";
import { syncDailyUp } from "./cloudSync";
import { loadJson, saveJson } from "./storage";
import { STORAGE_KEYS } from "./storageKeys";

export const DAILY_ID_PREFIX = "daily:";

/** First day that has a daily. Nothing before it exists. */
export const DAILY_EPOCH = "2026-12-01";

/** Today plus the six days before it are open to everybody — one full
 *  turn of the weekly ramp. Older days need the unlock-all purchase. */
export const DAILY_FREE_WINDOW = 7;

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

const defCache = new Map<string, ChallengeDef>();

/** The challenge for a day. Pure: same day in, same challenge out. */
export function dailyChallenge(day: string): ChallengeDef {
  const hit = defCache.get(day);
  if (hit) return hit;
  if (!isDay(day)) throw new Error(`not a day: ${day}`);
  const difficulty = dailyDifficulty(day);
  // One generator so far; a future rule switches on ruleFor(day).version.
  const { name, waves } = generateChallenge(`${DAILY_ID_PREFIX}${day}:gen1`, difficulty);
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

const thresholdCache = new Map<string, ChallengeStarThresholds>();

/** Finishing is always 1 star, including on days past the end of the
 *  graded table (scripts/star-grades.ts --until). */
export function dailyStarThresholds(day: string): ChallengeStarThresholds {
  let t = thresholdCache.get(day);
  if (!t) thresholdCache.set(day, (t = { ...computeStarThresholds(dailyChallenge(day)), one: 1 }));
  return t;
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

/** The last day the calendar shows: the end of next month. Days past
 *  today are announced, not playable. */
export function lastShownDay(today: string): string {
  const monthStart = `${today.slice(0, 7)}-01`;
  // Day 1 + 62 is always in the month after next.
  return addDays(`${addDays(monthStart, 62).slice(0, 7)}-01`, -1);
}

/** Days shown in the strip: the calendar month `day` is in, from the
 *  first daily there ever was. */
export function stripDays(day: string): string[] {
  const month = day.slice(0, 7);
  const out: string[] = [];
  for (let d = `${month}-01`; d.slice(0, 7) === month; d = addDays(d, 1)) {
    if (d >= DAILY_EPOCH) out.push(d);
  }
  return out.length > 0 ? out : [day];
}

/** "Dec" */
export function monthLabel(day: string): string {
  return MONTHS[Number(day.slice(5, 7)) - 1]!;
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
      const best = Math.round(num(r.best));
      const completed = r.completed === true;
      // As in loadChallengeProgress: a best that earns more under the
      // current marks is credited on read.
      const earned = completed && day >= DAILY_EPOCH ? awardStars(best, dailyStarThresholds(day)) : 0;
      days[day] = {
        best,
        bestPct: Math.min(100, Math.round(num(r.bestPct))),
        stars: Math.max(earned, Math.min(3, Math.round(num(r.stars)))),
        attempts: Math.round(num(r.attempts)),
        completed,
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
  syncDailyUp();
  return next;
}

/** Fold another device's daily results into this one's. Per day, per
 *  field, the better value wins — so unlike a last-write-wins blob, a
 *  merge can never lose a best, a star or a completed day, whichever
 *  device played last. Returns true if anything local changed. */
export function mergeDailyProgress(remoteJson: string): boolean {
  let remote: unknown;
  try { remote = JSON.parse(remoteJson); } catch { return false; }
  const days = (remote as { days?: unknown } | null)?.days;
  if (!days || typeof days !== "object") return false;
  const local = loadDailyProgress();
  const num = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? Math.max(0, v) : 0);
  let changed = false;
  for (const [day, raw] of Object.entries(days as Record<string, Partial<DailyRecord> | null>)) {
    if (!isDay(day) || day < DAILY_EPOCH || !raw || typeof raw !== "object") continue;
    const prev = dailyRecord(local, day);
    const next: DailyRecord = {
      best: Math.max(prev.best, Math.round(num(raw.best))),
      bestPct: Math.max(prev.bestPct, Math.min(100, Math.round(num(raw.bestPct)))),
      stars: Math.max(prev.stars, Math.min(3, Math.round(num(raw.stars)))),
      attempts: Math.max(prev.attempts, Math.round(num(raw.attempts))),
      completed: prev.completed || raw.completed === true,
    };
    if (
      next.best !== prev.best || next.bestPct !== prev.bestPct || next.stars !== prev.stars ||
      next.attempts !== prev.attempts || next.completed !== prev.completed
    ) {
      local.days[day] = next;
      changed = true;
    }
  }
  if (changed) saveJson(STORAGE_KEYS.dailyProgress, local);
  return changed;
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
