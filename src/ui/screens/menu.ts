// The Endless tab: title, best score, difficulty, PLAY. Game fills in the
// best score, the picked difficulty and the leaderboard button's
// visibility after rendering (the game-over screen shares those helpers).

import { renderHome, type HomeChromeProps } from "../components/homeChrome";
import type { Screen } from "../Screen";

export type MenuProps = Omit<HomeChromeProps, "tab">;

export const Menu: Screen<MenuProps> = {
  render(props) {
    return renderHome({ ...props, tab: "endless" }, `
      <div class="home-endless">
        <h1>HEX RAIN</h1>
        <p class="tagline">Move. Rotate. Survive.</p>
        <section class="menu-best" aria-live="polite">
          <h2>Best · <span id="menuBestDifficulty">MEDIUM</span></h2>
          <div id="menuBestValue" class="menu-best-value">0</div>
        </section>
        <div id="difficultyButtons" class="difficulty-buttons" role="group" aria-label="Difficulty">
          <button type="button" data-difficulty="easy">EASY</button>
          <button type="button" data-difficulty="medium">MEDIUM</button>
          <button type="button" data-difficulty="hard">HARD</button>
          <button type="button" data-difficulty="hardcore">PAINFUL</button>
        </div>
        <button type="button" class="cs-play" data-action="play">Play</button>
        <button type="button" class="cs-play quiet" data-action="open-endless-leaderboard" hidden>Leaderboard</button>
      </div>
    `);
  },
};
