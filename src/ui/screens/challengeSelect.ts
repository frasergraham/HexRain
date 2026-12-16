// Challenge select screen — two tabs behind one switch:
//
//   DAILY  one generated challenge per calendar day (src/daily.ts): a
//          strip of recent days, the selected day's card, PLAY.
//   PACKS  the hand-authored roster, shelved as six packs of five,
//          followed by My / Installed / Community challenges.
//
// A pack is a roster block under a shelf name. Challenge ids, the
// progress key and the 3-of-5 unlock gate are untouched, so every
// existing best / star / unlock renders here exactly as it was saved.
//
// Pure render — Game gathers progress, custom challenges, and the
// pre-rendered community/installed body HTML (those need live caches
// owned by Game). Click handlers remain in Game's central listener.

import { difficultyTint } from "../components/blockIcon";
import { escapeHtml } from "../escape";
import { packName, type ChallengeDef, type ChallengeProgress } from "../../challenges";
import type { CustomChallenge } from "../../customChallenges";
import {
  addDays,
  dailyChallenge,
  dailyLock,
  dailyRecord,
  dailyStarThresholds,
  dailyStreak,
  dayOfMonth,
  daysBetween,
  formatDayShort,
  stripDays,
  weekdayLabel,
  DAILY_EPOCH,
  DAILY_FREE_WINDOW,
  type DailyProgress,
} from "../../daily";

export type CollapsibleKey =
  | "official"
  | "myChallenges"
  | "installedChallenges"
  | "community";

export type ChallengeSelectTab = "daily" | "packs";

export interface ChallengeSelectProps {
  tab: ChallengeSelectTab;
  /** Daily tab: the player's local date, and the day being looked at. */
  today: string;
  selectedDay: string;
  dailyProgress: DailyProgress;
  /** True when days older than the free window are open (purchase / debug). */
  archiveOpen: boolean;
  /** Packs tab: which pack's challenges are shown (1-based block number). */
  selectedPack: number;
  progress: ChallengeProgress;
  challenges: ChallengeDef[];
  /** Roster ids whose card should show the UPDATED pill — i.e. an
   *  override from CloudKit has been applied locally and the player
   *  hasn't started a run on it yet. */
  updatedIds: string[];
  /** Player-authored customs (installedFrom is falsy). */
  authoredCustoms: CustomChallenge[];
  /** Community installs (installedFrom is set). */
  installedCustoms: CustomChallenge[];
  /** Show the My Challenges section (purchasedUnlock || debug || tempUnlock). */
  showMyChallenges: boolean;
  /** IAP price label, or null when not available / already purchased. */
  iapPriceLabel: string | null;
  /** Whether the community corpus is reachable (iOS plugin or web token). */
  communityReadable: boolean;
  collapsed: Record<CollapsibleKey, boolean>;
  /** Pre-rendered installed-body markup — Game owns the data plumbing. */
  installedBodyHtml: string;
  /** Pre-rendered my-challenges body markup — same chrome as installed. */
  myChallengesBodyHtml: string;
  /** Pre-rendered community-body markup — Game owns the data plumbing. */
  communityBodyHtml: string;
  /** Pre-rendered leaderboard sheet markup (empty string when closed). */
  leaderboardSheetHtml: string;
  /** Pre-rendered report sheet markup (empty string when closed). */
  reportSheetHtml: string;
}

export function renderChallengeSelect(props: ChallengeSelectProps): string {
  const solvedRoster = props.challenges.filter((c) => props.progress.completed.includes(c.id)).length;
  const todayDone = dailyRecord(props.dailyProgress, props.today).completed;
  const tabs = `
    <div class="cs-switch" role="tablist" aria-label="Challenge mode">
      ${renderTab("daily", props.tab, "Daily challenge", todayDone ? "Today's is done" : "Today's rain")}
      ${renderTab("packs", props.tab, "Challenge packs", `${solvedRoster}/${props.challenges.length} solved`)}
    </div>
  `;
  const body = props.tab === "daily" ? renderDaily(props) : renderPacks(props);
  return `
    <div class="challenge-select cs" data-tab="${props.tab}">
      <div class="challenge-select-top">
        <button type="button" class="challenge-back" data-action="challenge-back">← Back</button>
        <span class="challenge-select-title">Challenges</span>
        <span class="challenge-select-spacer" aria-hidden="true"></span>
      </div>
      ${tabs}
      ${body}
    </div>
    ${props.leaderboardSheetHtml}
    ${props.reportSheetHtml}
  `;
}

function renderTab(tab: ChallengeSelectTab, current: ChallengeSelectTab, title: string, sub: string): string {
  const on = tab === current;
  return `
    <button type="button" class="cs-tab${on ? " on" : ""}" role="tab" aria-selected="${on}"
      data-action="cs-tab" data-tab="${tab}">
      <span class="cs-tab-title">${escapeHtml(title)}</span>
      <span class="cs-tab-sub">${escapeHtml(sub)}</span>
    </button>
  `;
}

function pips(n: number, of: number): string {
  const out: string[] = [];
  for (let i = 0; i < of; i++) out.push(`<span class="cs-pip${i < n ? " on" : ""}"></span>`);
  return `<span class="cs-pips" role="img" aria-label="Difficulty ${n} of ${of}">${out.join("")}</span>`;
}

function stars(n: number): string {
  return [0, 1, 2]
    .map((i) => `<span class="cs-star${i < n ? " on" : ""}">★</span>`)
    .join("");
}

// ----- Daily -------------------------------------------------------------

function dayTitle(day: string, today: string): string {
  const back = daysBetween(today, day);
  if (back === 0) return "Today";
  if (back === 1) return "Yesterday";
  return formatDayShort(day);
}

function renderDaily(props: ChallengeSelectProps): string {
  const { today, selectedDay: day, dailyProgress: dp, archiveOpen } = props;
  const lockOf = (d: string) => dailyLock(d, today, archiveOpen, dailyRecord(dp, d).attempts > 0);

  const tiles = stripDays(today).map((d) => {
    const rec = dailyRecord(dp, d);
    const lock = lockOf(d);
    const state = rec.completed ? "done" : rec.attempts > 0 ? "tried" : lock === "open" ? "open" : "locked";
    const cls = ["cs-tile", state];
    if (d === day) cls.push("selected");
    if (d === today) cls.push("today");
    const mark = rec.completed ? String(rec.stars) : "";
    return `
      <button type="button" class="${cls.join(" ")}" data-action="daily-select" data-day="${d}"
        aria-label="${escapeHtml(formatDayShort(d))}${rec.completed ? `, ${rec.stars} stars` : ""}${lock === "archive" ? ", locked" : ""}"
        ${d === day ? 'aria-current="date"' : ""}>
        <span class="cs-tile-wd">${weekdayLabel(d).charAt(0)}</span>
        <span class="cs-tile-hex"><span>${mark}</span></span>
        <span class="cs-tile-dom">${dayOfMonth(d)}</span>
      </button>
    `;
  }).join("");

  const def = dailyChallenge(day);
  const rec = dailyRecord(dp, day);
  const lock = lockOf(day);
  const thresholds = dailyStarThresholds(day);
  const streak = dailyStreak(dp, today);
  const prev = addDays(day, -1);
  const next = addDays(day, 1);
  const canPrev = prev >= DAILY_EPOCH;
  const canNext = next <= today;

  const statRow = rec.attempts > 0
    ? `
      <div class="cs-stats">
        <div class="cs-stat"><span class="cs-label">Best</span><span class="cs-stat-v">${rec.best}</span></div>
        <div class="cs-stat"><span class="cs-label">${rec.completed ? "Stars" : "Reached"}</span><span class="cs-stat-v">${
          rec.completed ? stars(rec.stars) : `${rec.bestPct}%`
        }</span></div>
        <div class="cs-stat"><span class="cs-label">Attempts</span><span class="cs-stat-v">${rec.attempts}</span></div>
      </div>`
    : "";

  const action = lock === "open"
    ? `<button type="button" class="cs-play" data-action="daily-play" data-day="${day}">${
        rec.completed ? "Play again" : rec.attempts > 0 ? "Retry" : "Play"
      }</button>`
    : lock !== "archive"
    ? `<div class="cs-locked"><p>The daily challenge starts ${escapeHtml(formatDayShort(DAILY_EPOCH))}.</p></div>`
    : `
      <div class="cs-locked">
        <p>Days more than ${DAILY_FREE_WINDOW - 1} back open with Unlock All.</p>
        <button type="button" class="cs-play quiet" data-action="open-unlock-shop">Unlock all</button>
      </div>`;

  const streakHtml = streak > 0
    ? `<span class="cs-streak" title="Consecutive days completed">${streak}-day streak</span>`
    : "";

  return `
    <div class="cs-strip"><div class="cs-strip-rail" data-cs-rail>${tiles}</div></div>
    <section class="cs-day" aria-label="${escapeHtml(formatDayShort(day))}">
      <div class="cs-daybar">
        <button type="button" class="cs-nav" data-action="daily-select" data-day="${prev}" aria-label="Previous day" ${canPrev ? "" : "disabled"}>‹</button>
        <div class="cs-daybar-mid">
          <span class="cs-day-title">${escapeHtml(dayTitle(day, today))}</span>
          ${daysBetween(today, day) <= 1 ? `<span class="cs-day-date">${escapeHtml(formatDayShort(day))}</span>` : ""}
        </div>
        <button type="button" class="cs-nav" data-action="daily-select" data-day="${next}" aria-label="Next day" ${canNext ? "" : "disabled"}>›</button>
      </div>
      <h2 class="cs-day-name">${escapeHtml(def.name)}</h2>
      <div class="cs-rating"><span class="cs-label">Difficulty</span>${pips(def.difficulty, 5)}</div>
      <p class="cs-meta">${def.waves.length} waves · ★ ${thresholds.one} · ★★ ${thresholds.two} · ★★★ ${thresholds.three}</p>
      ${statRow}
      ${action}
      ${props.communityReadable
        ? `<button type="button" class="cs-play quiet" data-action="daily-leaderboard" data-day="${day}">Leaderboard</button>`
        : ""}
      ${streakHtml}
    </section>
    <p class="cs-foot">A new challenge every day at midnight, the same for everyone. The week climbs from Monday to Sunday.</p>
  `;
}

// ----- Packs -------------------------------------------------------------

function renderPacks(props: ChallengeSelectProps): string {
  const blockCount = Math.max(...props.challenges.map((c) => c.block));
  const blocks: ChallengeDef[][] = Array.from({ length: blockCount }, () => []);
  for (const c of props.challenges) blocks[c.block - 1]!.push(c);
  for (const arr of blocks) arr.sort((a, b) => a.index - b.index);

  const { progress } = props;
  const selected = Math.min(blockCount, Math.max(1, props.selectedPack));

  const shelf = blocks.map((arr, idx) => {
    const n = idx + 1;
    const unlocked = progress.unlockedBlocks.includes(n);
    const done = arr.filter((c) => progress.completed.includes(c.id)).length;
    const lo = Math.min(...arr.map((c) => c.difficulty));
    const hi = Math.max(...arr.map((c) => c.difficulty));
    const dots = arr.map((c) => {
      const isDone = progress.completed.includes(c.id);
      const tried = (progress.best[c.id] ?? 0) > 0 || (progress.bestPct[c.id] ?? 0) > 0;
      return `<span class="cs-dot${isDone ? " done" : tried ? " tried" : ""}"></span>`;
    }).join("");
    const cls = ["cs-pack"];
    if (n === selected) cls.push("selected");
    if (!unlocked) cls.push("locked");
    if (done === arr.length) cls.push("complete");
    return `
      <button type="button" class="${cls.join(" ")}" data-action="pack-select" data-pack="${n}"
        aria-pressed="${n === selected}">
        <span class="cs-pack-head">
          <span class="cs-pack-name">${escapeHtml(packName(n))}</span>
          <span class="cs-pack-band">${unlocked ? `Difficulty ${lo === hi ? lo : `${lo}–${hi}`}` : "Locked"}</span>
        </span>
        <span class="cs-dots">${dots}</span>
        <span class="cs-pack-count">${done}/${arr.length}</span>
      </button>
    `;
  }).join("");

  const allUnlocked = progress.unlockedBlocks.length >= blockCount;
  const iapHtml = !progress.purchasedUnlock && !allUnlocked
    ? `
      <div class="iap-banner">
        <button type="button" class="iap-buy" data-action="open-unlock-shop">
          <span class="iap-title">Unlock All Challenges</span>
          ${props.iapPriceLabel ? `<span class="iap-price">${escapeHtml(props.iapPriceLabel)}</span>` : ""}
        </button>
      </div>
    `
    : "";

  const packHtml = renderPack(blocks[selected - 1]!, selected, blockCount, progress, new Set(props.updatedIds));

  const sections: string[] = [];
  if (props.showMyChallenges && props.authoredCustoms.length > 0) {
    sections.push(renderCollapsibleSection({
      key: "myChallenges",
      title: "My Challenges",
      progress: String(props.authoredCustoms.length),
      collapsed: props.collapsed.myChallenges,
      body: props.myChallengesBodyHtml,
    }));
  }
  if (props.installedCustoms.length > 0) {
    sections.push(renderCollapsibleSection({
      key: "installedChallenges",
      title: "Installed Challenges",
      progress: String(props.installedCustoms.length),
      collapsed: props.collapsed.installedChallenges,
      body: props.installedBodyHtml,
    }));
  }
  const communityBody = props.communityReadable
    ? props.communityBodyHtml
    : `<div class="challenge-community-placeholder">
        <span class="challenge-community-tag">UNAVAILABLE</span>
        <p>Community challenges aren't reachable from this build. iOS users browse via iCloud; web visitors need a CloudKit API token configured at build time.</p>
      </div>`;
  sections.push(renderCollapsibleSection({
    key: "community",
    title: "Community Challenges",
    collapsed: props.collapsed.community,
    body: communityBody,
  }));

  return `
    <div class="cs-shelf" data-cs-shelf>${shelf}</div>
    ${packHtml}
    ${iapHtml}
    ${sections.join("")}
  `;
}

function renderPack(
  arr: ChallengeDef[],
  blockNum: number,
  blockCount: number,
  progress: ChallengeProgress,
  updatedSet: Set<string>,
): string {
  const unlocked = progress.unlockedBlocks.includes(blockNum);
  const completedInBlock = arr.filter((c) => progress.completed.includes(c.id)).length;
  const blockHasAttempt = arr.some(
    (cc) =>
      (progress.bestPct[cc.id] ?? 0) > 0 ||
      (progress.best[cc.id] ?? 0) > 0 ||
      progress.completed.includes(cc.id),
  );
  const blockIsFresh = unlocked && !blockHasAttempt;
  const cards = arr.map((c) => {
    const best = progress.best[c.id] ?? 0;
    const bestPct = progress.bestPct[c.id] ?? 0;
    const earnedStars = progress.stars[c.id] ?? 0;
    const attempted = best > 0 || bestPct > 0 || earnedStars > 0;
    const done = progress.completed.includes(c.id);
    const cardCls = done ? "challenge-card completed" : "challenge-card";
    const bestScoreText = best > 0 ? `Best: ${best}` : "Best: —";
    const pctText = bestPct > 0
      ? `<span class="challenge-card-pct${bestPct >= 100 ? " full" : ""}">${bestPct}%</span>`
      : `<span class="challenge-card-pct">—</span>`;
    const tint = difficultyTint(c.difficulty);
    const hexes: string[] = [];
    for (let i = 0; i < c.difficulty; i++) {
      hexes.push(`<span class="challenge-card-hex" style="background:${tint};"></span>`);
    }
    const check = done ? '<span class="check">✓</span>' : "";
    // UPDATED beats NEW — a freshly-overridden card is more interesting
    // than a freshly-unlocked one, and they share the same corner slot.
    const newBadge = updatedSet.has(c.id)
      ? '<span class="challenge-card-new updated">UPDATED</span>'
      : blockIsFresh ? '<span class="challenge-card-new">NEW</span>' : "";
    const starsHtml = attempted
      ? `<div class="challenge-card-stars">${
          [0, 1, 2].map((i) =>
            `<span class="challenge-card-star${i < earnedStars ? " earned" : ""}">★</span>`,
          ).join("")
        }</div>`
      : "";
    return `
      <button type="button" class="${cardCls}" data-challenge-id="${c.id}">
        <span class="challenge-card-id">${c.id}</span>
        <span class="challenge-card-name">${escapeHtml(c.name)}</span>
        <div class="challenge-card-hexes">${hexes.join("")}</div>
        ${starsHtml}
        <span class="challenge-card-best">${bestScoreText} ${pctText}</span>
        ${check}
        ${newBadge}
      </button>
    `;
  }).join("");
  const body = unlocked
    ? `<div class="challenge-cards">${cards}</div>`
    : `
      <div class="challenge-block-lock">
        <div class="cs-lock-hex" aria-hidden="true"></div>
        <p>Complete 3 challenges in ${escapeHtml(packName(blockNum - 1))} to unlock</p>
      </div>
    `;
  return `
    <section class="challenge-block cs-pack-body${unlocked ? "" : " locked"}">
      <header class="challenge-block-header">
        <span class="cs-pack-title">${escapeHtml(packName(blockNum))}</span>
        <span class="cs-pack-sub">Pack ${blockNum} of ${blockCount}${unlocked ? ` · <span class="progress">${completedInBlock}/${arr.length}</span>` : ""}</span>
      </header>
      ${body}
    </section>
  `;
}

function renderCollapsibleSection(opts: {
  key: CollapsibleKey;
  title: string;
  progress?: string;
  collapsed: boolean;
  body: string;
}): string {
  const progressHtml = opts.progress
    ? `<span class="progress">${escapeHtml(opts.progress)}</span>`
    : "";
  return `
    <section class="challenge-official${opts.collapsed ? " collapsed" : ""}">
      <button type="button" class="challenge-official-header"
        data-action="toggle-collapse" data-section="${opts.key}"
        aria-expanded="${opts.collapsed ? "false" : "true"}">
        <span class="challenge-official-chevron" aria-hidden="true">${opts.collapsed ? "▶" : "▼"}</span>
        <span class="challenge-official-title">${escapeHtml(opts.title)}</span>
        ${progressHtml}
      </button>
      <div class="challenge-official-body">${opts.body}</div>
    </section>
  `;
}
