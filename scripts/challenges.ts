// Challenge workbench: generate challenge waves and rate them.
//
//   npm run challenges -- rate --roster
//   npm run challenges -- rate 1-3 4-5
//   npm run challenges -- rate --daily 2026-12-14 --days 7
//   npm run challenges -- rate --file my-challenge.json
//   npm run challenges -- gen --difficulty 3 --count 5
//   npm run challenges -- gen --difficulty 4 --seed vise --fit --out vise.json
//
// rate  plays each challenge with the four simulated skill profiles
//       (src/sim) and prints a measured 1..5 rating next to the target
//       one, the clear rate per skill, how many runs earn each star,
//       and the wave that ends the most runs.
// gen   runs the generator (src/challengeGen.ts) for a target
//       difficulty and rates what comes out. --fit keeps drawing seeds
//       until the measured rating matches the target.
//
// Common flags:
//   --runs N      simulated runs per skill (default 200)
//   --waves       also print every wave line
//   --json        print the raw report as JSON instead of a table
//
// --file accepts a JSON challenge ({ name?, difficulty?, waves: [...] }),
// an array of them, an editor export with the same fields, or a plain
// text file with one wave line per line.

import { readFileSync, writeFileSync } from "node:fs";
import { basename } from "node:path";
import { CHALLENGES, challengeById, type ChallengeDef } from "../src/challenges";
import { generateChallenge } from "../src/challengeGen";
import { addDays, dailyChallenge, isDay, weekdayLabel } from "../src/daily";
import { rateChallenge, type ChallengeRating } from "../src/sim/rate";
import { checkWaveLine } from "../src/waveDsl";

interface Args {
  cmd: string;
  positional: string[];
  flags: Map<string, string | true>;
}

function parseArgs(argv: string[]): Args {
  const [cmd = "help", ...rest] = argv;
  const positional: string[] = [];
  const flags = new Map<string, string | true>();
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i]!;
    if (!a.startsWith("--")) { positional.push(a); continue; }
    const next = rest[i + 1];
    if (next !== undefined && !next.startsWith("--")) { flags.set(a.slice(2), next); i++; }
    else flags.set(a.slice(2), true);
  }
  return { cmd, positional, flags };
}

function fail(msg: string): never {
  console.error(`error: ${msg}`);
  process.exit(1);
}

function numFlag(args: Args, name: string, fallback: number): number {
  const v = args.flags.get(name);
  if (v === undefined) return fallback;
  const n = Number(v);
  if (v === true || !Number.isFinite(n)) fail(`--${name} needs a number`);
  return n;
}

function strFlag(args: Args, name: string): string | undefined {
  const v = args.flags.get(name);
  if (v === true) fail(`--${name} needs a value`);
  return v;
}

function clampDifficulty(n: number): ChallengeDef["difficulty"] {
  return Math.max(1, Math.min(5, Math.round(n))) as ChallengeDef["difficulty"];
}

function makeDef(id: string, name: string, difficulty: number, waves: string[]): ChallengeDef {
  waves.forEach((line, i) => {
    const res = checkWaveLine(line);
    if (!res.ok) fail(`${id}: wave ${i + 1} does not parse (${res.reason}): ${line}`);
  });
  if (waves.length === 0) fail(`${id}: no waves`);
  return { id, name, difficulty: clampDifficulty(difficulty), block: 1, index: 1, waves };
}

function loadFile(path: string): ChallengeDef[] {
  let text: string;
  try { text = readFileSync(path, "utf8"); } catch { fail(`cannot read ${path}`); }
  const trimmed = text.trim();
  if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
    let parsed: unknown;
    try { parsed = JSON.parse(trimmed); } catch (e) { fail(`${path} is not valid JSON: ${(e as Error).message}`); }
    const list = Array.isArray(parsed) ? parsed : [parsed];
    return list.map((raw, i) => {
      const o = raw as { id?: unknown; name?: unknown; difficulty?: unknown; waves?: unknown };
      if (!Array.isArray(o.waves) || o.waves.some((w) => typeof w !== "string")) {
        fail(`${path}: entry ${i + 1} has no "waves" array of strings`);
      }
      // The id seeds the spawn order, so keep the file's own if it has one.
      const id = typeof o.id === "string" ? o.id : `file:${basename(path)}#${i + 1}`;
      return makeDef(id, typeof o.name === "string" ? o.name : `${basename(path)}#${i + 1}`, Number(o.difficulty) || 3, o.waves as string[]);
    });
  }
  const waves = trimmed.split("\n").map((l) => l.replace(/\s*(\/\/|#).*$/, "").trim()).filter(Boolean);
  return [makeDef(`file:${basename(path)}`, basename(path), 3, waves)];
}

// ----- Output ------------------------------------------------------------

const pct = (x: number): string => `${Math.round(x * 100)}%`.padStart(4);

function printTable(rows: ChallengeRating[], labels: Map<string, string>): void {
  const idW = Math.max(4, ...rows.map((r) => (labels.get(r.id) ?? r.id).length));
  const nameW = Math.min(22, Math.max(4, ...rows.map((r) => r.name.length)));
  const head =
    `${"id".padEnd(idW)}  ${"name".padEnd(nameW)}  tgt  rated        ` +
    `clear  nov  cas  ski  exp   ★    ★★   ★★★   score  hardest wave`;
  console.log(head);
  console.log("-".repeat(head.length));
  for (const r of rows) {
    const flag = r.delta === 0 ? "   " : r.delta > 0 ? ` +${r.delta}` : ` ${r.delta}`;
    const skilled = r.skills.find((s) => s.skill === "skilled") ?? r.skills[0]!;
    const killer = r.killer ? `#${r.killer.index + 1} (${Math.round(r.killer.share * 100)}% of deaths)` : "—";
    console.log(
      `${(labels.get(r.id) ?? r.id).padEnd(idW)}  ${r.name.slice(0, nameW).padEnd(nameW)}  ` +
      `${String(r.target).padStart(3)}  ${String(r.rating).padStart(2)} (${r.measured.toFixed(1)})${flag}  ` +
      `${pct(r.clear)}  ${r.skills.map((s) => pct(s.clear)).join(" ")}  ` +
      `${r.starShare.map(pct).join(" ")}   ${String(skilled.scoreP50).padStart(5)}  ${killer}`,
    );
  }
  const off = rows.filter((r) => r.delta !== 0);
  console.log(
    `\n${rows.length} rated · ${rows[0]?.runsPerSkill ?? 0} runs per skill · ` +
    `${off.length} off target (${off.filter((r) => r.delta > 0).length} harder, ${off.filter((r) => r.delta < 0).length} easier)`,
  );
  console.log(
    "clear = mean share of runs that finish · nov/cas/ski/exp = per skill profile · " +
    "★ = share of all runs earning at least that many stars · score = skilled median.",
  );
}

function printWaves(def: ChallengeDef, rating?: ChallengeRating): void {
  console.log(`\n${def.id} — ${def.name} (target ${def.difficulty}${rating ? `, rated ${rating.rating}` : ""})`);
  def.waves.forEach((line, i) => {
    const mark = rating?.killer?.index === i ? "  ← ends the most runs" : "";
    console.log(`  ${String(i + 1).padStart(2)}. ${line}${mark}`);
  });
}

function report(args: Args, defs: ChallengeDef[], labels = new Map<string, string>()): ChallengeRating[] {
  const runs = numFlag(args, "runs", 200);
  const ratings = defs.map((d) => rateChallenge(d, { runs }));
  if (args.flags.has("json")) {
    console.log(JSON.stringify(ratings.map((r, i) => ({ ...r, waves: defs[i]!.waves })), null, 2));
  } else {
    printTable(ratings, labels);
    if (args.flags.has("waves")) defs.forEach((d, i) => printWaves(d, ratings[i]));
  }
  return ratings;
}

// ----- Commands ----------------------------------------------------------

function cmdRate(args: Args): void {
  const defs: ChallengeDef[] = [];
  const labels = new Map<string, string>();
  if (args.flags.has("roster")) defs.push(...CHALLENGES);
  for (const id of args.positional) {
    const def = challengeById(id);
    if (!def) fail(`no roster challenge "${id}" (ids look like 1-3)`);
    defs.push(def);
  }
  const day0 = strFlag(args, "daily");
  if (day0 !== undefined) {
    if (!isDay(day0)) fail(`--daily needs a date like 2026-12-14`);
    const n = Math.max(1, Math.round(numFlag(args, "days", 7)));
    for (let i = 0; i < n; i++) {
      const day = addDays(day0, i);
      const def = dailyChallenge(day);
      defs.push(def);
      labels.set(def.id, `${weekdayLabel(day)} ${day}`);
    }
  }
  const file = strFlag(args, "file");
  if (file !== undefined) defs.push(...loadFile(file));
  if (defs.length === 0) fail("nothing to rate — give roster ids, --roster, --daily <date> or --file <path>");
  report(args, defs, labels);
}

function cmdGen(args: Args): void {
  const difficulty = clampDifficulty(numFlag(args, "difficulty", 3));
  const count = Math.max(1, Math.round(numFlag(args, "count", 1)));
  const seedBase = strFlag(args, "seed") ?? `gen-${Date.now().toString(36)}`;
  const fit = args.flags.has("fit");
  const runs = numFlag(args, "runs", 200);
  const maxTries = Math.max(1, Math.round(numFlag(args, "tries", 60)));

  const defs: ChallengeDef[] = [];
  let tries = 0;
  for (let n = 0; defs.length < count; n++) {
    if (tries >= maxTries * count) {
      console.error(
        `gave up after ${tries} draws: only ${defs.length}/${count} measured as a ${difficulty}. ` +
        `The generator's difficulty ${difficulty} may not land on rating ${difficulty} — check with: gen --difficulty ${difficulty} --count 20`,
      );
      break;
    }
    tries++;
    const key = count === 1 && !fit ? seedBase : `${seedBase}-${n}`;
    const g = generateChallenge(key, difficulty);
    const def = makeDef(`gen:${key}`, g.name, difficulty, g.waves);
    if (fit && rateChallenge(def, { runs }).rating !== difficulty) continue;
    defs.push(def);
  }
  if (defs.length === 0) process.exit(1);

  const ratings = report(args, defs);
  // A generated challenge is only useful with its waves, so show them
  // unless the caller asked for JSON (which already carries them).
  if (!args.flags.has("json") && !args.flags.has("waves")) defs.forEach((d, i) => printWaves(d, ratings[i]));
  if (fit && !args.flags.has("json")) console.log(`\n--fit: kept ${defs.length} of ${tries} draws.`);

  const out = strFlag(args, "out");
  if (out !== undefined) {
    const payload = defs.map((d, i) => ({
      id: d.id,
      name: d.name,
      difficulty: ratings[i]!.rating,
      targetDifficulty: d.difficulty,
      measured: Number(ratings[i]!.measured.toFixed(2)),
      stars: ratings[i]!.thresholds,
      waves: d.waves,
    }));
    writeFileSync(out, JSON.stringify(payload.length === 1 ? payload[0] : payload, null, 2) + "\n");
    console.log(`\nwrote ${out}`);
  }
}

const HELP = `Challenge workbench — generate challenge waves and rate them.

  rate [ids…] [--roster] [--daily <date> [--days N]] [--file <path>]
  gen  [--difficulty 1-5] [--count N] [--seed <key>] [--fit [--tries N]] [--out <file.json>]

  common: --runs N (default 200) · --waves · --json

examples:
  npm run challenges -- rate --roster
  npm run challenges -- rate 4-5 --waves
  npm run challenges -- rate --daily 2026-12-14 --days 7
  npm run challenges -- gen --difficulty 3 --count 5
  npm run challenges -- gen --difficulty 4 --seed vise --fit --out vise.json`;

// `… | head` closes the pipe early; that is not an error worth a stack trace.
process.stdout.on("error", (e: NodeJS.ErrnoException) => {
  if (e.code === "EPIPE") process.exit(0);
  throw e;
});

const args = parseArgs(process.argv.slice(2));
if (args.cmd === "rate") cmdRate(args);
else if (args.cmd === "gen") cmdGen(args);
else { console.log(HELP); if (args.cmd !== "help" && args.cmd !== "--help") process.exit(1); }
