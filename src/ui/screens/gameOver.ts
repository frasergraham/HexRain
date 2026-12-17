// Game-over screen — two flavours: the endless-mode wreckage screen
// (PLAY AGAIN + difficulty picker + achievements) and the challenge
// gameover (RETRY + the daily's extras + Back). Phase 2.x.

import { renderResultActions } from "../components/resultActions";
import { escapeHtml } from "../escape";
import type { Screen } from "../Screen";

export interface EndlessResult {
  /** The difficulty the run was played on. */
  difficulty: string;
  /** The best on that difficulty before this run. */
  previousBest: number;
  isNewBest: boolean;
  /** False on a re-render: the score has already been counted up. */
  animate: boolean;
  /** Set when the picker is on another difficulty than the run's. */
  nextBest?: { difficulty: string; best: number };
}

export interface GameOverProps {
  /** "challenge" → render the per-challenge gameover with %, name, id.
   *  "endless"   → the run's score against the player's best, then the
   *                difficulty buttons and achievements. */
  mode: "challenge" | "endless";
  score: number;
  /** Challenge mode's best; endless has its own in `endless`. */
  best?: number;
  /** Set when mode === "endless". */
  endless?: EndlessResult;
  /** Called when the count passes the old best. */
  onNewBest?: () => void;
  /** Set when mode === "challenge". */
  challengeName?: string;
  challengeId?: string;
  /** 0–1; rendered as a percentage. */
  challengeProgress?: number;
  /** Daily runs: offer SHARE. */
  canShare?: boolean;
  /** Daily runs, when leaderboards are reachable: offer LEADERBOARD. */
  canShowLeaderboard?: boolean;
}

const DIFFICULTY_BUTTONS_HTML = `
  <div id="difficultyButtons" class="difficulty-buttons" role="group" aria-label="Difficulty">
    <button type="button" data-difficulty="easy">EASY</button>
    <button type="button" data-difficulty="medium">MEDIUM</button>
    <button type="button" data-difficulty="hard">HARD</button>
    <button type="button" data-difficulty="hardcore">PAINFUL</button>
  </div>
`;

export const GameOver: Screen<GameOverProps> = {
  render(props) {
    if (props.mode === "challenge") {
      // Floor (not round) so a death at 99.7% reads as "99%" instead
      // of being rounded up to a misleading "100% completion" on the
      // fail screen. Genuine 100% only when the player actually
      // finished every wave.
      const pct = Math.max(0, Math.min(100, Math.floor((props.challengeProgress ?? 0) * 100)));
      const pctCls = pct >= 100 ? "challenge-pct full" : "challenge-pct partial";
      // Hide the ID for custom + community challenges — those IDs are
      // long opaque tokens (custom:UUID or custom:installed:RECORD)
      // that just clutter the screen. Roster IDs like "1-3" are short
      // and meaningful so they stay.
      const id = props.challengeId ?? "";
      const showId = id.length > 0 && !id.startsWith("custom:");
      const tagline = showId
        ? `${escapeHtml(props.challengeName ?? "")} · ${escapeHtml(id)}`
        : escapeHtml(props.challengeName ?? "");
      return `
        <div class="challenge-gameover">
          <h1>GAME OVER</h1>
          <p class="tagline">${tagline}</p>
          <div class="${pctCls}">${pct}%</div>
          <p class="tagline">Score ${props.score} · Best ${props.best ?? 0}</p>
          ${renderResultActions({ playLabel: "RETRY", canShare: props.canShare, canShowLeaderboard: props.canShowLeaderboard })}
        </div>
      `;
    }
    return props.endless ? renderEndless(props.score, props.endless) : "";
  },
  // Count the score up from 0, with the bar filling beside it. A new best
  // turns gold at the moment the count passes the old one.
  bind(root, { score, endless, onNewBest }) {
    const el = root.querySelector<HTMLElement>(".over-score");
    const fill = root.querySelector<HTMLElement>(".over-fill");
    const panel = root.querySelector<HTMLElement>(".over-result");
    if (!endless?.animate || !el || !fill || !panel || score <= 0) return;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    const { isNewBest, previousBest } = endless;
    const full = parseFloat(fill.style.width);
    const duration = Math.min(1600, 700 + score * 4);
    panel.classList.add("counting");
    let beaten = false;
    let start = 0;
    let frame = 0;
    const step = (now: number) => {
      // Something else took over the overlay (Play again, the menu).
      if (!el.isConnected) return;
      start ||= now;
      const t = Math.min(1, (now - start) / duration);
      const eased = 1 - (1 - t) ** 3;
      const shown = t === 1 ? score : Math.floor(score * eased);
      el.textContent = String(shown);
      fill.style.width = `${full * eased}%`;
      if (isNewBest && !beaten && shown > previousBest) {
        beaten = true;
        panel.classList.remove("counting");
        panel.classList.add("beaten");
        onNewBest?.();
      }
      if (t < 1) frame = requestAnimationFrame(step);
      else panel.classList.remove("counting");
    };
    el.textContent = "0";
    fill.style.width = "0%";
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  },
};

function renderEndless(score: number, run: EndlessResult): string {
  const { difficulty, previousBest, isNewBest, nextBest } = run;
  const note = isNewBest
    ? previousBest > 0 ? `${score - previousBest} more than your old best, ${previousBest}` : "Your first score to beat"
    : score === previousBest && score > 0 ? "Level with your best"
    : previousBest > score ? `${previousBest - score} short of your best, ${previousBest}`
    : "";
  // The bar runs to whichever is higher, with a tick where the old best was.
  const top = Math.max(score, previousBest, 1);
  const tick = isNewBest && previousBest > 0
    ? `<span class="over-tick" style="left:${((previousBest / top) * 100).toFixed(1)}%"></span>`
    : "";
  return `
    <div class="cs home-endless endless-over">
      <section class="over-result${isNewBest ? " best" : ""}">
        <h1>Game over · ${escapeHtml(difficulty)}</h1>
        <div class="over-score" role="img" aria-label="Score ${score}">${score}</div>
        ${isNewBest ? '<div class="over-badge">New best!</div>' : ""}
        <div class="over-bar" aria-hidden="true">
          <span class="over-fill" style="width:${((score / top) * 100).toFixed(1)}%"></span>${tick}
        </div>
        ${note ? `<p class="over-note">${note}</p>` : ""}
      </section>
      ${DIFFICULTY_BUTTONS_HTML}
      ${nextBest ? `<p class="over-note">${nextBest.best > 0
        ? `Best on ${escapeHtml(nextBest.difficulty)}: ${nextBest.best}`
        : `No score on ${escapeHtml(nextBest.difficulty)} yet`}</p>` : ""}
      <button type="button" class="cs-play" data-action="play">Play again</button>
      <button type="button" class="cs-play quiet" data-action="open-endless-leaderboard" hidden>Leaderboard</button>
      <button type="button" class="result-back" data-action="challenge-menu">Main menu</button>
      <section class="achievements">
        <h2>Achievements <span id="achievementCount" class="achievement-count" aria-live="polite"></span></h2>
        <div id="achievementBadges" class="achievement-badges" aria-label="Earned achievements"></div>
      </section>
    </div>
  `;
}
