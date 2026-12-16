// The frame shared by the three top-level screens — Endless, Daily
// challenge and Challenge packs: one switch at the very top, the screen's
// own content, and Learn to play / Settings at the bottom.
//
// The switch is the Hex Walls / Hex Maze one (PuzzleKitUI's ModeSwitch):
// it says where you are and where else there is, all the time, so none of
// the three needs a Back button.

import { escapeHtml } from "../escape";

export type HomeTab = "endless" | "daily" | "packs";

export interface HomeChromeProps {
  tab: HomeTab;
  /** The line under "Daily challenge": stars, %, or New. */
  dailyNote: string;
  /** The line under "Challenge packs": how many are solved. */
  packsNote: string;
}

export function renderHome(props: HomeChromeProps, body: string): string {
  return `
    <div class="challenge-select cs home" data-tab="${props.tab}">
      <nav class="cs-switch" aria-label="Play">
        ${renderTab("endless", props.tab, "Endless", "Beat your best")}
        ${renderTab("daily", props.tab, "Daily challenge", props.dailyNote)}
        ${renderTab("packs", props.tab, "Challenge packs", props.packsNote)}
      </nav>
      <div class="home-body" data-home-body>${body}</div>
      <div class="home-dock">
        <button type="button" class="home-dock-btn" data-action="open-learn">Learn to play</button>
        <button type="button" class="home-dock-btn" data-action="open-settings">Settings</button>
      </div>
    </div>
  `;
}

function renderTab(tab: HomeTab, current: HomeTab, title: string, note: string): string {
  const on = tab === current;
  return `
    <button type="button" class="cs-tab${on ? " on" : ""}" aria-pressed="${on}"
      data-action="home-tab" data-tab="${tab}">
      <span class="cs-tab-title">${escapeHtml(title)}</span>
      <span class="cs-tab-sub">${escapeHtml(note)}</span>
    </button>
  `;
}
