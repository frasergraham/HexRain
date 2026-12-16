// The buttons under a finished challenge run, cleared or not: play again,
// then the daily's extras side by side, then Back. Back returns to wherever
// the run was started (Game's challenge-back handler), and the home switch
// is there, so there is no separate Main menu.

export interface ResultActionsProps {
  playLabel: string;
  /** Daily runs: offer SHARE. */
  canShare?: boolean;
  /** Daily runs, when leaderboards are reachable: offer LEADERBOARD. */
  canShowLeaderboard?: boolean;
}

export function renderResultActions({ playLabel, canShare, canShowLeaderboard }: ResultActionsProps): string {
  const extras = [
    canShowLeaderboard ? '<button type="button" class="challenge-back" data-action="daily-leaderboard">Leaderboard</button>' : "",
    canShare ? '<button type="button" class="challenge-back" data-action="daily-share">Share</button>' : "",
  ].join("");
  return `
    <div class="result-actions">
      <button type="button" class="play-btn" data-action="play">${playLabel}</button>
      ${extras ? `<div class="result-extras">${extras}</div>` : ""}
      <button type="button" class="result-back" data-action="challenge-back">Back</button>
    </div>
  `;
}
