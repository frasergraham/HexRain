// Deep-link single-challenge view — what a recipient lands on after
// tapping a shared `https://hexrain.xyz/?challenge=...` URL. One
// big card with full action stack (PLAY, bookmark, REMIX, like, board,
// report, share). Phase 2.
//
// Wraps a leaderboardSheet / reportSheet pair via the shared sheet
// renderers so the modals render on top of this view too.

import { renderDifficulty } from "../components/difficulty";
import { bookmarkGlyph, IOS_SHARE_GLYPH_SVG } from "../components/icons";
import { escapeHtml } from "../escape";
import { LeaderboardSheet, type LeaderboardSheetProps } from "./leaderboardSheet";
import { ReportSheet, type ReportSheetProps } from "./reportSheet";
import type { Screen } from "../Screen";
import type { PublishedChallenge } from "../../cloudSync";

export interface SingleChallengeProps {
  /** Opened from a shared link, not from the Community page. */
  shared: boolean;
  /** Challenge to render, or null while loading. */
  challenge: PublishedChallenge | null;
  /** When set, render an error state instead of the card. */
  error: string | null;
  /** On the player's Bookmarked shelf. */
  bookmarked: boolean;
  /** The player published this one, so there is nothing to bookmark. */
  own: boolean;
  /** True when the player has upvoted this record. */
  upvoted: boolean;
  /** True when CloudKit user-auth is available (gates like + report). */
  showAuthedActions: boolean;
  /** Pass through so the modals render on top of the single view. */
  leaderboardSheet: LeaderboardSheetProps | null;
  reportSheet: ReportSheetProps | null;
}

export const SingleChallenge: Screen<SingleChallengeProps> = {
  render(props) {
    let body: string;
    if (props.error) {
      body = `<div class="challenge-community-status">${escapeHtml(props.error)}</div>`;
    } else if (!props.challenge) {
      body = `<div class="challenge-community-status">Loading challenge…</div>`;
    } else {
      const p = props.challenge;
      const playBtn = `<button type="button" class="community-card-btn community-card-btn-play" data-action="community-play" data-record-name="${escapeHtml(p.recordName)}">PLAY</button>`;
      const bookmarkBtn = props.own
        ? ""
        : `<button type="button" class="community-card-icon-btn${props.bookmarked ? " marked" : ""}" data-action="community-bookmark" data-record-name="${escapeHtml(p.recordName)}" aria-label="Bookmark" aria-pressed="${props.bookmarked}">${bookmarkGlyph(props.bookmarked)}</button>`;
      const likeBtn = props.showAuthedActions
        ? `<button type="button" class="community-card-icon-btn${props.upvoted ? " filled-like" : ""}" data-action="community-upvote" data-record-name="${escapeHtml(p.recordName)}" aria-label="Like">${props.upvoted ? "♥" : "♡"}</button>`
        : "";
      const reportBtn = props.showAuthedActions
        ? `<button type="button" class="community-card-icon-btn" data-action="community-report" data-record-name="${escapeHtml(p.recordName)}" aria-label="Report">⚑</button>`
        : "";
      const shareBtn = `<button type="button" class="community-card-icon-btn" data-action="community-share" data-record-name="${escapeHtml(p.recordName)}" data-share-name="${escapeHtml(p.name)}" aria-label="Share">${IOS_SHARE_GLYPH_SVG}</button>`;
      const waveCount = p.waves.length;
      const waveLabel = `${waveCount} ${waveCount === 1 ? "wave" : "waves"}`;
      body = `
        <div class="single-challenge-card">
          <span class="challenge-card-id">${props.shared ? "SHARED CHALLENGE" : "COMMUNITY CHALLENGE"}</span>
          <h1 class="single-challenge-name">${escapeHtml(p.name)}</h1>
          <span class="single-challenge-author">by ${escapeHtml(p.authorName)}</span>
          <div class="single-challenge-hex-row">
            ${renderDifficulty(p.difficulty)}
            <span class="challenge-card-waves">${waveLabel}</span>
          </div>
          <div class="challenge-card-stats single-challenge-stats">
            <span title="Bookmarks">${bookmarkGlyph(true)} ${p.installCount}</span>
            <span title="Plays">▶ ${p.playCount}</span>
            <span title="Likes">♥ ${p.upvoteCount}</span>
          </div>
          <div class="single-challenge-actions">
            <div class="community-card-top-row">
              ${playBtn}
            </div>
            <div class="community-card-icon-row">
              ${bookmarkBtn}
              ${likeBtn}
              ${reportBtn}
              ${shareBtn}
            </div>
          </div>
        </div>
      `;
    }
    return `
      <div class="single-challenge">
        <div class="challenge-select-top">
          <button type="button" class="challenge-back" data-action="single-back">← Back</button>
          <span class="challenge-select-title">${props.shared ? "Shared" : "Community"}</span>
          <span class="challenge-select-spacer" aria-hidden="true"></span>
        </div>
        ${body}
      </div>
      ${LeaderboardSheet.render(props.leaderboardSheet)}
      ${ReportSheet.render(props.reportSheet)}
    `;
  },
};
