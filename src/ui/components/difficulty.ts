// How hard a challenge is, 1–5, drawn the same way on every screen: five
// blue bars, filled from the left. It is the only thing drawn as bars, and
// it uses one colour on purpose: hexes mean progress (green cleared, amber
// tried) and gold stars mean score.

const MAX = 5;

export function renderDifficulty(n: number): string {
  let bars = "";
  for (let i = 0; i < MAX; i++) bars += `<span class="diff-bar${i < n ? " on" : ""}"></span>`;
  return `<span class="diff-bars" role="img" aria-label="Difficulty ${n} of ${MAX}">${bars}</span>`;
}
