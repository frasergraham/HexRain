// App Store screenshots: drives the real game in headless Chrome at the
// store's exact pixel sizes, with sample progress, and saves PNGs to
// store/screenshots/<device>/. Nothing is fetched or counted: every request
// off localhost is blocked.
//
//     npx vite --port 5199 --strictPort        (in another terminal)
//     node scripts/store-screenshots.mjs [iphone|ipad] [shot ...]
//
// Play shots are live runs, so each is taken several times (01-endless-a,
// -b, ...) for picking the best; rename the keeper to drop the letter.
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const URL_ = "http://localhost:5199/";
const DEVICES = {
  iphone: { width: 440, height: 956, scale: 3, top: 62, bottom: 34 }, // 1320x2868
  ipad: { width: 1032, height: 1376, scale: 2, top: 24, bottom: 20 }, // 2064x2752
};
const [only, ...shots] = process.argv.slice(2);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const profile = mkdtempSync(join(tmpdir(), "hexrain-shots-"));
const chrome = spawn("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", [
  "--headless=new", "--remote-debugging-port=9377", `--user-data-dir=${profile}`,
  "--hide-scrollbars", "--mute-audio", "--autoplay-policy=no-user-gesture-required", "about:blank",
], { stdio: "ignore" });

let ws;
let id = 0;
const waiting = new Map();
const send = (method, params = {}) => new Promise((resolve, reject) => {
  ws.send(JSON.stringify({ id: ++id, method, params }));
  waiting.set(id, { resolve, reject, method });
});
async function connect() {
  for (let i = 0; i < 50; i++) {
    try {
      const pages = await (await fetch("http://127.0.0.1:9377/json")).json();
      const page = pages.find((p) => p.type === "page");
      ws = new WebSocket(page.webSocketDebuggerUrl);
      await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
      ws.onmessage = (m) => {
        const d = JSON.parse(m.data);
        const w = waiting.get(d.id);
        if (!w) return;
        waiting.delete(d.id);
        if (d.error) w.reject(new Error(`${w.method}: ${d.error.message}`)); else w.resolve(d.result);
      };
      return;
    } catch { await sleep(200); }
  }
  throw new Error("Chrome did not start");
}
async function run(code) {
  const r = await send("Runtime.evaluate", { expression: `(async()=>{${code}})()`, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
  return r.result.value;
}

// Sample progress, made in the page so it uses the game's own rules.
const SEED = `
  localStorage.clear();
  const daily = await import("/src/daily.ts");
  const roster = await import("/src/challenges.ts");
  const custom = await import("/src/customChallenges.ts");
  const set = (k, v) => localStorage.setItem(k, typeof v === "string" ? v : JSON.stringify(v));
  const today = daily.todayLocal();
  const days = {};
  const stars = [2, 3, 1, 3, 2, 3, 2, 1, 3];
  stars.forEach((s, i) => {
    const day = daily.addDays(today, -(i + 1));
    if (day < daily.DAILY_EPOCH) return;
    const t = daily.dailyStarThresholds(day);
    days[day] = { best: s === 1 ? t.two - 12 : s === 2 ? t.two + 4 : t.three + 4, bestPct: 100, stars: s, attempts: 2, completed: true };
  });
  days[today] = { best: 58, bestPct: 64, stars: 0, attempts: 1, completed: false };
  set("hexrain.daily.v1", { v: 1, days });
  const p = { v: 1, best: {}, bestPct: {}, stars: {}, completed: [], unlockedBlocks: [1, 2, 3, 4, 5, 6], purchasedUnlock: true };
  const done = { "1-1": 3, "1-2": 3, "1-3": 2, "1-4": 3, "1-5": 2, "2-1": 3, "2-2": 2, "2-3": 3, "2-4": 1, "3-1": 3, "3-2": 2, "3-3": 1 };
  for (const [cid, s] of Object.entries(done)) {
    const t = roster.computeStarThresholds(roster.CHALLENGES.find((c) => c.id === cid));
    p.best[cid] = s === 1 ? t.two - 12 : s === 2 ? t.two + 6 : t.three + 6; p.bestPct[cid] = 100; p.stars[cid] = s; p.completed.push(cid);
  }
  for (const [cid, pct] of [["2-5", 72], ["3-4", 45], ["4-1", 88]]) { p.best[cid] = pct; p.bestPct[cid] = pct; }
  set("hexrain.challenges.v1", p);
  set("hexrain.highScore.medium", "742"); set("hexrain.highScore.easy", "518"); set("hexrain.highScore.hard", "391");
  set("hexrain.hardcoreUnlocked", "1"); set("hexrain.sfx", "0"); set("hexrain.music", "0");
  set("hexrain.rotateTutorialShown", "1"); set("hexrain.controlsHintShown", "1");
  set("hexrain.seenHints", ["normal", "sticky", "slow", "fast", "coin", "shield", "drone", "tiny", "big"]);
  for (const [name, from] of [["Pinball Alley", "4-3"], ["Coin Storm", "2-3"], ["Zigzag Dash", "3-1"]]) {
    const c = roster.CHALLENGES.find((x) => x.id === from);
    const made = custom.remixCustomChallenge({ name, difficulty: c.difficulty, effects: c.effects ?? {}, waves: c.waves });
    custom.upsertCustomChallenge({ ...made, name, remixedFrom: undefined });
  }
`;

// Finds the running Game, and a bot that dodges blue and chases the rest.
const HELPERS = `
  const w = window;
  w.q = (s) => document.querySelector(s);
  w.wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const src = performance.getEntriesByType("resource").map((r) => r.name).find((n) => /\\/src\\/game\\.ts/.test(n));
  const { Game } = await import(src);
  const orig = Game.prototype.update;
  await new Promise((r) => { Game.prototype.update = function (dt) { w.g = this; Game.prototype.update = orig; r(); return orig.call(this, dt); }; });
  w.tab = (t) => q('[data-action="home-tab"][data-tab="' + t + '"]').click();
  w.bot = () => {
    clearInterval(w.botId);
    let x = 0;
    w.botId = setInterval(() => {
      if (g.state !== "playing") return;
      g.comboHits = 0;
      const half = g.boardWidth / 2, mid = g.boardOriginX + half;
      const near = g.clusters.filter((c) => c.alive && c.body.position.y > g.boardHeight * 0.25);
      let best = x, bestCost = Infinity;
      for (let v = -0.9; v <= 0.9; v += 0.1) {
        let cost = Math.abs(v - x) * 0.6 + Math.abs(v) * 0.15;
        for (const c of near) {
          const d = Math.abs(c.body.position.x - (mid + v * half)) / half;
          const close = c.body.position.y / g.boardHeight;
          cost += (c.kind === "normal" || c.kind === "sticky" ? 1 : -0.7) * Math.max(0, 0.6 - d) * 3 * close;
        }
        if (cost < bestCost) { bestCost = cost; best = v; }
      }
      x += Math.max(-0.06, Math.min(0.06, best - x));
      g.slideTarget = x;
      g.sliderHandle.refresh(x);
    }, 30);
  };
  // No achievement pop-ups over the play shots.
  g.awardAchievement = () => {};
  w.grow = (cells) => { for (const [cq, r] of cells) g.player.addCell({ q: cq, r }); };
  w.setScore = (n) => { g.score = n; g.scoreEl.textContent = String(n); };
`;

const BLOB = "[[1,0],[0,1],[-1,1],[1,-1]]";
const challenge = (cid, score) => `
  tab("packs"); q('[data-page="official"]').click();
  const card = () => q('[data-challenge-id="${cid}"]');
  if (!card()) [...document.querySelectorAll(".cs-pack")][${Number(cid[0]) - 1}].click();
  await wait(200); card().click(); await wait(200); q('[data-action="challenge-go"]').click(); await wait(200);
  setScore(${score});`;

// Only content open to every new player: pack 1, the daily, the editor.
// Nothing that has to be earned or bought, and no prices.
const SHOTS = {
  "01-endless": { live: 12, code: `tab("endless"); q('[data-action="play"]').click(); await wait(300); grow(${BLOB}); setScore(640); bot(); await wait(5000);` },
  "02-daily": { code: `tab("daily"); await wait(700);` },
  "03-packs": { code: `tab("packs"); q('[data-page="official"]').click(); await wait(200); document.querySelectorAll(".cs-pack")[0].click(); await wait(700);` },
  "04-challenge": { live: 14, code: `tab("daily"); await wait(300); q('[data-action="daily-play"]').click(); await wait(300); q('[data-action="challenge-go"]').click(); await wait(300); setScore(46); grow([[1,0],[0,1]]); bot(); await wait(5000);` },
  "05-complete": { code: `${challenge("1-5", 0)}
      const roster = await import("/src/challenges.ts");
      const t = (await import("/src/officialOverrides.ts")).getOverrideStars?.("1-5") ?? roster.computeStarThresholds(roster.CHALLENGES.find((c) => c.id === "1-5"));
      setScore(t.three + 23); g.completeChallenge(); await wait(2600);` },
  "06-editor": { live: 8, code: `tab("packs"); q('[data-page="community"]').click(); q('[data-action="challenge-editor"]').click(); await wait(200);
      q('[data-action="editor-edit"]').click(); await wait(300); document.querySelectorAll('[data-action="editor-open-wave"]')[4].click(); await wait(2500);` },
};

try {
  await connect();
  await send("Page.enable");
  await send("Network.enable");
  await send("Network.setBlockedURLs", { urls: ["*goatcounter*", "*gc.zgo.at*", "*apple-cloudkit*", "*icloud*"] });
  await send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
  for (const [name, d] of Object.entries(DEVICES)) {
    if (only && only !== name) continue;
    const out = join("store", "screenshots", name);
    mkdirSync(out, { recursive: true });
    await send("Emulation.setDeviceMetricsOverride", { width: d.width, height: d.height, deviceScaleFactor: d.scale, mobile: true });
    await send("Emulation.setSafeAreaInsetsOverride", { insets: { top: d.top, bottom: d.bottom, left: 0, right: 0 } });
    for (const [shot, { code, live = 1 }] of Object.entries(SHOTS)) {
      if (shots.length && !shots.includes(shot)) continue;
      await send("Page.navigate", { url: URL_ });
      await sleep(1200);
      await run(SEED);
      await send("Page.reload");
      await sleep(1500);
      await run(HELPERS + code);
      for (let i = 0; i < live; i++) {
        const { data } = await send("Page.captureScreenshot", { format: "png" });
        writeFileSync(join(out, `${shot}${live > 1 ? `-${String.fromCharCode(97 + i)}` : ""}.png`), Buffer.from(data, "base64"));
        if (live > 1) await sleep(900);
      }
      console.log(name, shot);
    }
  }
} finally {
  ws?.close();
  chrome.kill();
  await sleep(500);
  rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
}
