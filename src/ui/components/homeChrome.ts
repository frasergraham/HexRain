// The frame shared by the three top-level screens — Endless, Daily
// challenge and Challenge packs: one switch at the very top, the screen's
// own content, and Learn to play (?) / Settings (cog) floating over the
// bottom corners.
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

const TAB_ORDER: HomeTab[] = ["endless", "daily", "packs"];

// Every tab change re-renders the whole overlay, so the thumb cannot
// transition between two states of one element. It is drawn with where it
// came from and where it is going, and a CSS animation slides it across.
let lastTab: HomeTab | null = null;

const COG = `<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none"
  stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
  <circle cx="12" cy="12" r="3.2"/>
  <path d="M19.4 15a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.7 1.7 0 0 0-1.87-.34 1.7 1.7 0 0 0-1.03 1.56V21a2 2 0 1 1-4 0v-.09a1.7 1.7 0 0 0-1.11-1.56 1.7 1.7 0 0 0-1.87.34l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.7 1.7 0 0 0 .34-1.87 1.7 1.7 0 0 0-1.56-1.03H3a2 2 0 1 1 0-4h.09a1.7 1.7 0 0 0 1.56-1.11 1.7 1.7 0 0 0-.34-1.87l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.7 1.7 0 0 0 1.87.34h.01a1.7 1.7 0 0 0 1.03-1.56V3a2 2 0 1 1 4 0v.09a1.7 1.7 0 0 0 1.03 1.56 1.7 1.7 0 0 0 1.87-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.7 1.7 0 0 0-.34 1.87v.01a1.7 1.7 0 0 0 1.56 1.03H21a2 2 0 1 1 0 4h-.09a1.7 1.7 0 0 0-1.51 1.03z"/>
</svg>`;

export function renderHome(props: HomeChromeProps, body: string): string {
  const to = TAB_ORDER.indexOf(props.tab);
  const from = lastTab === null ? to : TAB_ORDER.indexOf(lastTab);
  lastTab = props.tab;
  return `
    <div class="challenge-select cs home" data-tab="${props.tab}">
      <nav class="cs-switch" aria-label="Play" style="--from:${from};--to:${to}">
        <span class="cs-switch-thumb" aria-hidden="true"></span>
        ${renderTab("endless", props.tab, "Endless", "Beat your best")}
        ${renderTab("daily", props.tab, "Daily", props.dailyNote)}
        ${renderTab("packs", props.tab, "Packs", props.packsNote)}
      </nav>
      <div class="home-body" data-home-body>${body}</div>
      <div class="home-dock">
        <button type="button" class="home-dock-btn" data-action="open-learn"
          aria-label="Learn to play" title="Learn to play">?</button>
        <button type="button" class="home-dock-btn" data-action="open-settings"
          aria-label="Settings" title="Settings">${COG}</button>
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
