// Pieces the official packs and the community page draw the same way:
// the progress hexes on a shelf tile, and a card's corner mark and stars.

/** How far somebody has got with one challenge. */
export interface CardProgress {
  best: number;
  bestPct: number;
  stars: number;
  done: boolean;
}

/** Inline style for a "tried" hex: it fills clockwise to the best %. An
 *  attempt that scored nothing still shows a sliver, so it doesn't read
 *  as unplayed. */
export function pieStyle(pct: number): string {
  return `style="--pct:${Math.min(100, Math.max(6, Math.round(pct)))}%"`;
}

export function renderDot(p: CardProgress): string {
  const tried = !p.done && (p.best > 0 || p.bestPct > 0);
  return `<span class="cs-dot${p.done ? " done" : tried ? " tried" : ""}" ${
    tried ? pieStyle(p.bestPct) : ""
  }>${p.done ? "✓" : ""}</span>`;
}

/** One mark per card, top right: a tick once cleared, the best
 *  percentage while it has only been tried, an empty hex until then. */
export function renderMark(p: CardProgress): string {
  if (p.done) return '<span class="cs-mark done" aria-label="Completed">✓</span>';
  return p.best > 0 || p.bestPct > 0 || p.stars > 0
    ? `<span class="cs-mark tried" aria-label="Best ${p.bestPct}%">${p.bestPct}%</span>`
    : '<span class="cs-mark" aria-label="Not played"></span>';
}

/** Stars (once tried) and the best score. */
export function renderCardScore(p: CardProgress): string {
  const attempted = p.best > 0 || p.bestPct > 0 || p.stars > 0;
  const stars = attempted
    ? `<div class="challenge-card-stars">${
        [0, 1, 2].map((i) =>
          `<span class="challenge-card-star${i < p.stars ? " earned" : ""}">★</span>`,
        ).join("")
      }</div>`
    : "";
  return `${stars}<span class="challenge-card-best">Best: ${p.best > 0 ? p.best : "—"}</span>`;
}
