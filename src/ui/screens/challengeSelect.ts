// The Daily and Packs tabs of the home screen (the switch and the frame
// around them are components/homeChrome.ts; Endless is screens/menu.ts):
//
//   DAILY  one generated challenge per calendar day (src/daily.ts): a
//          strip of recent days, the selected day's card, PLAY.
//   PACKS  two pages behind a second switch: Official, the hand-authored
//          roster shelved as six packs of five, and Community, everything
//          players make (communityPacks.ts).
//
// A pack is a roster block under a shelf name. Challenge ids, the
// progress key and the 3-of-5 unlock gate are untouched, so every
// existing best / star / unlock renders here exactly as it was saved.
//
// Pure render — Game gathers the props; click handlers remain in Game's
// central listener.

import { renderDifficulty } from "../components/difficulty";
import { renderHome } from "../components/homeChrome";
import { pieStyle, renderCardScore, renderDot, renderMark, type CardProgress } from "../components/packParts";
import { escapeHtml } from "../escape";
import { renderCommunityPacks, type CommunityPacksProps } from "./communityPacks";
import { packName, type ChallengeDef, type ChallengeProgress } from "../../challenges";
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
  lastShownDay,
  monthLabel,
  stripDays,
  weekdayLabel,
  DAILY_EPOCH,
  DAILY_FREE_WINDOW,
  type DailyProgress,
} from "../../daily";

export type ChallengeSelectTab = "daily" | "packs";
export type PacksPage = "official" | "community";

export interface ChallengeSelectProps {
  tab: ChallengeSelectTab;
  /** Notes under the switch's Daily and Packs halves. */
  dailyNote: string;
  packsNote: string;
  /** Daily tab: the player's local date, and the day being looked at. */
  today: string;
  selectedDay: string;
  dailyProgress: DailyProgress;
  /** True when days older than the free window are open (purchase / debug). */
  archiveOpen: boolean;
  packsPage: PacksPage;
  community: CommunityPacksProps;
  /** Official page: which pack's challenges are shown (1-based block number). */
  selectedPack: number;
  progress: ChallengeProgress;
  challenges: ChallengeDef[];
  /** Roster ids whose card should show the UPDATED pill — i.e. an
   *  override from CloudKit has been applied locally and the player
   *  hasn't started a run on it yet. */
  updatedIds: string[];
  /** IAP price label, or null when not available / already purchased. */
  iapPriceLabel: string | null;
  /** Pre-rendered leaderboard sheet markup (empty string when closed). */
  leaderboardSheetHtml: string;
  /** Pre-rendered report sheet markup (empty string when closed). */
  reportSheetHtml: string;
}

export function renderChallengeSelect(props: ChallengeSelectProps): string {
  return `
    ${renderHome(props, props.tab === "daily" ? renderDaily(props) : renderPacks(props))}
    ${props.leaderboardSheetHtml}
    ${props.reportSheetHtml}
  `;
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
  if (back === -1) return "Tomorrow";
  return formatDayShort(day);
}

function renderDaily(props: ChallengeSelectProps): string {
  const { today, selectedDay: day, dailyProgress: dp, archiveOpen } = props;
  const lockOf = (d: string) => dailyLock(d, today, archiveOpen, dailyRecord(dp, d).attempts > 0);

  const last = lastShownDay(today);
  const days = stripDays(day);
  // At each end of the strip, the way into the month beyond it. Pulling
  // past the end does the same (stripPull.ts), dragging its name out.
  const turn = (dir: -1 | 1): { more: string; label: string } => {
    const to = addDays(dir < 0 ? days[0]! : days[days.length - 1]!, dir);
    if (to < DAILY_EPOCH || to > last) return { more: "", label: "" };
    const name = monthLabel(to);
    const more = `
      <button type="button" class="cs-strip-more" data-action="daily-select" data-day="${to}" data-dir="${dir}"
        aria-label="Go to ${name}">${dir < 0 ? "‹" : "›"}</button>`;
    const label = `<span class="cs-strip-month${dir < 0 ? " back" : ""}" aria-hidden="true">${name}</span>`;
    return { more, label };
  };
  const back = turn(-1);
  const forward = turn(1);

  const tiles = days.map((d) => {
    const rec = dailyRecord(dp, d);
    const lock = lockOf(d);
    const state = rec.completed ? "done" : rec.attempts > 0 ? "tried" : lock === "open" ? "open" : lock === "future" ? "soon" : "locked";
    const cls = ["cs-tile", state];
    if (d === day) cls.push("selected");
    if (d === today) cls.push("today");
    const mark = rec.completed ? "✓" : state === "soon" ? "···" : "";
    const note = rec.completed ? ", completed" : rec.attempts > 0 ? `, best ${rec.bestPct}%` : "";
    return `
      <button type="button" class="${cls.join(" ")}" data-action="daily-select" data-day="${d}"
        aria-label="${escapeHtml(formatDayShort(d))}${note}${lock === "archive" ? ", locked" : lock === "future" ? ", coming soon" : ""}"
        ${d === day ? 'aria-current="date"' : ""}>
        <span class="cs-tile-wd">${weekdayLabel(d).charAt(0)}</span>
        <span class="cs-tile-hex"><span ${state === "tried" ? pieStyle(rec.bestPct) : ""}>${mark}</span></span>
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
  const canNext = next <= last;

  const soon = lock === "future";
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
    : soon
    ? `<div class="cs-locked"><p>Will release on ${escapeHtml(formatDayShort(day))}. Every daily is free on its day.</p></div>`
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
    <div class="cs-strip">
      <div class="cs-strip-shift">
        ${back.label}${forward.label}
        <div class="cs-strip-rail" data-cs-rail>${back.more}${tiles}${forward.more}</div>
      </div>
    </div>
    <section class="cs-day" aria-label="${escapeHtml(formatDayShort(day))}">
      <div class="cs-daybar">
        <button type="button" class="cs-nav" data-action="daily-select" data-day="${prev}" aria-label="Previous day" ${canPrev ? "" : "disabled"}>‹</button>
        <div class="cs-daybar-mid">
          <span class="cs-day-title">${escapeHtml(dayTitle(day, today))}</span>
          ${Math.abs(daysBetween(today, day)) <= 1 ? `<span class="cs-day-date">${escapeHtml(formatDayShort(day))}</span>` : ""}
        </div>
        <button type="button" class="cs-nav" data-action="daily-select" data-day="${next}" aria-label="Next day" ${canNext ? "" : "disabled"}>›</button>
      </div>
      <h2 class="cs-day-name">${soon ? "Coming soon" : escapeHtml(def.name)}</h2>
      <div class="cs-rating"><span class="cs-label">Difficulty</span>${renderDifficulty(def.difficulty)}</div>
      ${soon ? "" : `<p class="cs-meta">${def.waves.length} waves · ★ finish · ★★ ${thresholds.two} · ★★★ ${thresholds.three}</p>`}
      ${statRow}
      ${action}
      ${props.community.readable && !soon
        ? `<button type="button" class="cs-play quiet" data-action="daily-leaderboard" data-day="${day}">Leaderboard</button>`
        : ""}
      ${streakHtml}
    </section>
    <p class="cs-foot">A new challenge every day at midnight, the same for everyone. The week climbs from Monday to Sunday.</p>
  `;
}

// ----- Packs -------------------------------------------------------------

function renderPacks(props: ChallengeSelectProps): string {
  const pages: ReadonlyArray<[PacksPage, string]> = [["official", "Official"], ["community", "Community"]];
  return `
    <div class="cs-pages" role="tablist" aria-label="Packs">
      ${pages.map(([id, title]) => `
        <button type="button" role="tab" class="cs-page${id === props.packsPage ? " on" : ""}"
          data-action="packs-page" data-page="${id}" aria-selected="${id === props.packsPage}">${title}</button>
      `).join("")}
    </div>
    ${props.packsPage === "community" ? renderCommunityPacks(props.community) : renderOfficial(props)}
  `;
}

function cardProgress(progress: ChallengeProgress, id: string): CardProgress {
  return {
    best: progress.best[id] ?? 0,
    bestPct: progress.bestPct[id] ?? 0,
    stars: progress.stars[id] ?? 0,
    done: progress.completed.includes(id),
  };
}

function renderOfficial(props: ChallengeSelectProps): string {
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
    const dots = arr.map((c) => renderDot(cardProgress(progress, c.id))).join("");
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

  return `
    <div class="cs-shelf" data-cs-shelf>${shelf}</div>
    ${packHtml}
    ${iapHtml}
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
  const cards = arr.map((c) => {
    const p = cardProgress(progress, c.id);
    // UPDATED beats NEW — a freshly-overridden card is more interesting
    // than a freshly-unlocked one, and they share the same corner slot.
    const newBadge = updatedSet.has(c.id)
      ? '<span class="challenge-card-new updated">UPDATED</span>'
      : "";
    return `
      <button type="button" class="challenge-card${p.done ? " completed" : ""}" data-challenge-id="${c.id}">
        <span class="challenge-card-id">${c.id}</span>
        <span class="challenge-card-name">${escapeHtml(c.name)}</span>
        ${renderDifficulty(c.difficulty)}
        ${renderCardScore(p)}
        ${renderMark(p)}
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
