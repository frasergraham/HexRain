// The sheets that open over the three home tabs: Settings, Achievements
// and Learn to play. Same modal chrome as the leaderboard sheet.

import { drawBlockIcon } from "../components/blockIcon";
import { escapeHtml } from "../escape";
import type { Screen } from "../Screen";
import type { ClusterKind } from "../../types";

export type HomeSheet = "settings" | "achievements" | "learn";

function sheet(title: string, body: string): string {
  return `
    <div class="modal-backdrop" data-action="close-home-sheet">
      <div class="modal-sheet home-sheet" role="dialog" aria-modal="true" aria-label="${escapeHtml(title)}">
        <header class="modal-sheet-header">
          <span>${escapeHtml(title)}</span>
          <button type="button" class="modal-close" data-action="close-home-sheet" aria-label="Close">×</button>
        </header>
        ${body}
      </div>
    </div>
  `;
}

// ----- Settings ----------------------------------------------------------

export interface HomeSettingsProps {
  sfxOn: boolean;
  musicOn: boolean;
  earned: number;
  total: number;
}

function toggleRow(label: string, action: string, on: boolean): string {
  return `
    <button type="button" class="set-row" data-action="${action}" aria-pressed="${on}">
      <span>${label}</span><span class="set-switch" aria-hidden="true"></span>
    </button>
  `;
}

export const HomeSettings: Screen<HomeSettingsProps> = {
  render(props) {
    return sheet("Settings", `
      <div class="set-group">
        ${toggleRow("Sound effects", "toggle-sfx", props.sfxOn)}
        ${toggleRow("Music", "toggle-music", props.musicOn)}
      </div>
      <div class="set-group">
        <button type="button" class="set-row" data-action="open-achievements">
          <span>Achievements</span><span class="set-value">${props.earned}/${props.total} ›</span>
        </button>
        <div class="set-row">
          <span>In-game hints</span>
          <button type="button" class="set-btn" data-action="reset-hints">Show again</button>
        </div>
        <a class="set-row" href="./credits/index.html"><span>Credits</span><span class="set-value">›</span></a>
      </div>
    `);
  },
};

// ----- Achievements ------------------------------------------------------

export interface AchievementRow {
  name: string;
  description: string;
  badge: string;
  tint: string;
  earned: boolean;
}

export const Achievements: Screen<{ rows: AchievementRow[] }> = {
  render({ rows }) {
    const earned = rows.filter((r) => r.earned).length;
    const list = [...rows].sort((a, b) => Number(b.earned) - Number(a.earned)).map((r) => `
      <li class="ach-row${r.earned ? " earned" : ""}">
        <span class="ach-hex" style="--badge-tint:${escapeHtml(r.tint)}" aria-hidden="true">${escapeHtml(r.badge)}</span>
        <span class="ach-text">
          <span class="ach-name">${escapeHtml(r.name)}</span>
          <span class="ach-desc">${escapeHtml(r.description)}</span>
        </span>
        ${r.earned ? '<span class="ach-done" aria-label="Earned">✓</span>' : ""}
      </li>
    `).join("");
    return sheet(`Achievements ${earned}/${rows.length}`, `
      <ul class="ach-list">${list}</ul>
      <button type="button" class="set-btn" data-action="open-settings">‹ Settings</button>
    `);
  },
};

// ----- Learn to play -----------------------------------------------------

interface LearnCard {
  title: string;
  text: string;
  /** What a keyboard player reads instead. */
  keys?: string;
  figure: string;
}

const icon = (kind: ClusterKind) =>
  `<canvas data-block-icon="${kind}" width="72" height="72"></canvas>`;
const HEX = "24,0 45,12 45,36 24,48 3,36 3,12";

const CARDS: ReadonlyArray<LearnCard> = [
  {
    title: "Slide",
    text: "Drag along the bottom of the screen. The blue handle and your green hex follow your thumb.",
    keys: "Press A and D, or the arrow keys, to slide your green hex left and right.",
    figure: `<svg viewBox="0 0 200 100" aria-hidden="true">
      <polygon points="${HEX}" transform="translate(76 0)" fill="#4fd38a"/>
      <line x1="20" y1="78" x2="180" y2="78" stroke="#4a5480" stroke-width="2"/>
      <polygon points="${HEX}" transform="translate(84 62) scale(.67)" fill="#5b8bff"/>
      <path d="M50 78l12-8v16zM150 78l-12-8v16z" fill="#aac4ff"/>
    </svg>`,
  },
  {
    title: "Rotate",
    text: "Drag sideways anywhere on the sky to spin your blob, so it fits through the gaps.",
    keys: "Press Q and E to spin your blob, so it fits through the gaps.",
    figure: `<svg viewBox="0 0 200 100" aria-hidden="true">
      <g transform="rotate(20 100 50) translate(79 8) scale(.85)" fill="#4fd38a">
        <polygon points="${HEX}" transform="translate(-21 0)"/><polygon points="${HEX}" transform="translate(23 0)"/>
        <polygon points="${HEX}" transform="translate(1 38)"/>
      </g>
      <path d="M40 66A48 48 0 0 1 52 16M160 34a48 48 0 0 1-12 50" fill="none" stroke="#aac4ff" stroke-width="3"/>
      <path d="M58 8l-2 16-12-9zM142 92l2-16 12 9z" fill="#aac4ff"/>
    </svg>`,
  },
  {
    title: "Dodge the blue",
    text: "Every blue block that hits you sticks, and makes you bigger. Grow too big and you turn red: two more blue hits in a row end the run.",
    figure: icon("normal"),
  },
  {
    title: "Catch the rest",
    text: "Heals pull hexes off you and coins score. Slow, shield, drone and tiny help you survive. Fast and big are a gamble for bonus points.",
    figure: `${icon("sticky")}${icon("coin")}${icon("shield")}${icon("fast")}`,
  },
  {
    title: "Three ways to play",
    text: "Endless rains until you lose. The daily challenge is one new level a day, the same for everyone. Challenge packs climb from easy to very hard.",
    figure: `${icon("normal")}${icon("slow")}${icon("big")}`,
  },
];

export const LEARN_PAGES = CARDS.length;

export const Learn: Screen<{ page: number; touch: boolean }> = {
  render({ page, touch }) {
    const i = Math.max(0, Math.min(CARDS.length - 1, page));
    const card = CARDS[i]!;
    const last = i === CARDS.length - 1;
    const dots = CARDS.map((_, n) => `<span class="${n === i ? "on" : ""}"></span>`).join("");
    return sheet("Learn to play", `
      <div class="learn-figure">${card.figure}</div>
      <h2 class="learn-title">${card.title}</h2>
      <p class="learn-text">${!touch && card.keys ? card.keys : card.text}</p>
      <button type="button" class="set-btn" data-action="open-blocks">See every block</button>
      <div class="learn-dots" role="img" aria-label="Page ${i + 1} of ${CARDS.length}">${dots}</div>
      <div class="learn-nav">
        <button type="button" class="set-btn" data-action="learn-page" data-page="${i - 1}" ${i === 0 ? "disabled" : ""}>Back</button>
        ${last
          ? '<button type="button" class="set-btn strong" data-action="close-home-sheet">Done</button>'
          : `<button type="button" class="set-btn strong" data-action="learn-page" data-page="${i + 1}">Next</button>`}
      </div>
    `);
  },
  bind(root) {
    root.querySelectorAll<HTMLCanvasElement>("canvas[data-block-icon]").forEach((c) => {
      drawBlockIcon(c, c.dataset.blockIcon as ClusterKind);
    });
  },
};
