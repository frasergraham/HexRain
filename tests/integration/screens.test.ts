// DOM smoke per screen. For every overlay surface Game can render,
// boot Game, navigate to that screen, assert that the rendered HTML
// contains the key elements that distinguish that screen and that
// every `data-action` button on it routes without throwing.
//
// Phase 0.5 follow-up: this test catches the class of bugs the
// integration smoke can't see — typo'd handler selectors, deleted
// data-action attributes, screens that throw during render, broken
// `back` paths that orphan the player on the wrong state.

import { renderCommunityPacks } from "../../src/ui/screens/communityPacks";
import { describe, expect, it, beforeEach, vi } from "vitest";
import { addDays, formatDayShort, todayLocal } from "../../src/daily";
import { STORAGE_KEYS } from "../../src/storageKeys";

// A reachable leaderboard backend without the network.
const cloud = vi.hoisted(() => ({ readable: false, topScores: vi.fn() }));
vi.mock("../../src/cloudSync", async (original) => {
  const real = await original<typeof import("../../src/cloudSync")>();
  return {
    ...real,
    isCommunityReadable: () => cloud.readable,
    topScoresByKey: cloud.topScores,
  };
});
beforeEach(() => {
  cloud.readable = false;
  cloud.topScores.mockReset().mockResolvedValue([]);
});

function buildDom(): {
  canvas: HTMLCanvasElement;
  overlay: HTMLElement;
  touchbar: HTMLElement;
  scoreEl: HTMLElement;
  bestEl: HTMLElement;
} {
  document.body.innerHTML = `
    <div id="app">
      <header class="hud">
        <button id="pauseBtn" hidden></button>
        <span id="score">0</span>
        <span id="best">0</span>
      </header>
      <main class="stage">
        <canvas id="game"></canvas>
        <div id="controlsHint" hidden></div>
        <div id="canvasWheel"><div id="canvasKnob"></div></div>
        <div id="overlay" class="overlay"></div>
        <div id="touchbar"></div>
      </main>
    </div>
  `;
  return {
    canvas: document.getElementById("game") as HTMLCanvasElement,
    overlay: document.getElementById("overlay") as HTMLElement,
    touchbar: document.getElementById("touchbar") as HTMLElement,
    scoreEl: document.getElementById("score") as HTMLElement,
    bestEl: document.getElementById("best") as HTMLElement,
  };
}

async function bootGame(opts: { unlocked?: boolean } = {}): Promise<{
  game: any;
  overlay: HTMLElement;
  internals: any;
}> {
  if (opts.unlocked) {
    // Fake "all unlocked" so the editor + my-challenges sections
    // render without IAP gating.
    localStorage.setItem("hexrain.challenges.v1", JSON.stringify({
      v: 1,
      best: {},
      bestPct: {},
      stars: {},
      completed: [],
      unlockedBlocks: [1, 2, 3, 4, 5, 6],
      purchasedUnlock: true,
    }));
  }
  const dom = buildDom();
  Object.defineProperty(dom.canvas, "getBoundingClientRect", {
    value: () => ({ width: 360, height: 640, top: 0, left: 0, right: 360, bottom: 640, x: 0, y: 0, toJSON: () => "" }),
  });
  const { Game } = await import("../../src/game");
  const game = new Game(dom);
  game.start();
  return {
    game,
    overlay: dom.overlay,
    internals: game as unknown as Record<string, unknown>,
  };
}

// The switch at the top of the three home screens.
function openTab(overlay: HTMLElement, tab: "endless" | "daily" | "packs"): void {
  overlay.querySelector<HTMLElement>(`[data-action="home-tab"][data-tab="${tab}"]`)!
    .dispatchEvent(new Event("click", { bubbles: true }));
}

function currentTab(overlay: HTMLElement): string | undefined {
  return overlay.querySelector<HTMLElement>(".cs-tab.on")?.dataset.tab;
}

function openPacks(overlay: HTMLElement): void {
  openTab(overlay, "packs");
}

function openCommunity(overlay: HTMLElement): void {
  openTab(overlay, "packs");
  clickAction(overlay, "packs-page\"][data-page=\"community");
}

function clickAction(overlay: HTMLElement, action: string): boolean {
  const btn = overlay.querySelector<HTMLElement>(`[data-action="${action}"]`);
  if (!btn) return false;
  btn.dispatchEvent(new Event("click", { bubbles: true }));
  return true;
}

describe("DOM smoke per screen", () => {
  beforeEach(() => {
    document.body.innerHTML = "";
    localStorage.clear();
  });

  it("renders the menu on boot", async () => {
    const { overlay } = await bootGame();
    expect(overlay.innerHTML).toContain("HEX RAIN");
    expect(overlay.querySelector('[data-action="play"]')).toBeTruthy();
    expect([...overlay.querySelectorAll<HTMLElement>(".cs-tab")].map((t) => t.dataset.tab))
      .toEqual(["endless", "daily", "packs"]);
    expect(currentTab(overlay)).toBe("endless");
    // These live behind Settings and Learn to play now.
    for (const a of ["toggle-sfx", "toggle-music", "reset-hints", "open-blocks"]) {
      expect(overlay.querySelector(`[data-action="${a}"]`)).toBeNull();
    }
    expect(overlay.querySelector("#achievementBadges")).toBeNull();
    expect(overlay.querySelector('[data-difficulty="medium"]')).toBeTruthy();
  });

  it("DAILY CHALLENGE menu button opens today's daily", async () => {
    const { overlay, internals } = await bootGame();
    expect(overlay.querySelector('.cs-tab[data-tab="daily"] .cs-tab-sub')!.textContent).toBe("New today");
    openTab(overlay, "daily");
    expect(internals.state).toBe("challengeSelect");
    expect(overlay.querySelector('[data-action="home-tab"][data-tab="daily"]')!.classList.contains("on")).toBe(true);
    expect(overlay.querySelector('[data-action="daily-play"]')).toBeTruthy();
  });

  it("CHALLENGE PACKS menu button opens the pack shelf", async () => {
    const { overlay, internals } = await bootGame();
    openTab(overlay, "packs");
    expect(internals.state).toBe("challengeSelect");
    expect(overlay.querySelector('[data-action="home-tab"][data-tab="packs"]')!.classList.contains("on")).toBe(true);
    expect(overlay.querySelectorAll('[data-action="pack-select"]')).toHaveLength(6);
  });

  it("a ?daily= deep link opens that day, and a bad one falls back to today", async () => {
    const { overlay, internals } = await bootGame();
    const g = internals as unknown as { openDaily(day: string): void };
    const yesterday = addDays(todayLocal(), -1);
    g.openDaily(yesterday);
    expect(internals.state).toBe("challengeSelect");
    const picked = overlay.querySelector<HTMLElement>(".cs-tile.selected")!;
    expect(picked.dataset.day).toBe(yesterday);
    expect(picked.classList.contains("today")).toBe(false);
    g.openDaily("not-a-day");
    expect(overlay.querySelector(".cs-tile.selected")!.classList.contains("today")).toBe(true);
    g.openDaily("2999-01-01");
    expect(overlay.querySelector(".cs-tile.selected")!.classList.contains("today")).toBe(true);
  });

  it("daily complete and game over offer SHARE; roster ones don't", async () => {
    const { overlay, internals } = await bootGame();
    openTab(overlay, "daily");
    clickAction(overlay, "daily-play");
    clickAction(overlay, "challenge-go");
    (internals as unknown as { completeChallenge(): void }).completeChallenge();
    expect(overlay.querySelector('[data-action="daily-share"]')).toBeTruthy();
    clickAction(overlay, "challenge-back");
    // A daily run that dies offers it too.
    clickAction(overlay, "daily-play");
    clickAction(overlay, "challenge-go");
    (internals as unknown as { endGame(): void }).endGame();
    expect(internals.state).toBe("gameover");
    expect(overlay.querySelector('[data-action="daily-share"]')).toBeTruthy();
    (internals as unknown as { openDaily(day: string): void }).openDaily(todayLocal());
    openPacks(overlay);
    overlay.querySelector<HTMLElement>('[data-challenge-id="1-1"]')!
      .dispatchEvent(new Event("click", { bubbles: true }));
    clickAction(overlay, "challenge-go");
    (internals as unknown as { completeChallenge(): void }).completeChallenge();
    expect(overlay.querySelector('[data-action="daily-share"]')).toBeNull();
  });

  it("endless game over says whether the run beat the best, whatever is picked next", async () => {
    const { overlay, internals } = await bootGame();
    const g = internals as unknown as { endGame(): void; score: number; best: number };
    const endRun = (score: number) => {
      clickAction(overlay, "play");
      g.score = score;
      g.endGame();
      return overlay.querySelector(".over-result")!;
    };
    expect(endRun(50).textContent).toContain("New best!");
    expect(endRun(30).textContent).not.toContain("New best!");
    expect(overlay.textContent).toContain("20 short of your best, 50");
    expect(endRun(62).textContent).toContain("12 more than your old best, 50");
    overlay.querySelector<HTMLElement>('[data-difficulty="easy"]')!.click();
    const panel = overlay.querySelector(".over-result")!;
    expect(panel.querySelector(".over-score")!.textContent).toBe("62");
    expect(panel.textContent).toContain("12 more than your old best, 50");
    expect(overlay.textContent).toContain("No score on Easy yet");
  });

  it("after a challenge there is one way back, and it goes where the run started", async () => {
    const { overlay, internals } = await bootGame();
    for (const finish of ["completeChallenge", "endGame"]) {
      openPacks(overlay);
      overlay.querySelector<HTMLElement>('[data-challenge-id="1-1"]')!
        .dispatchEvent(new Event("click", { bubbles: true }));
      clickAction(overlay, "challenge-go");
      (internals as unknown as Record<string, () => void>)[finish]!();
      expect([...overlay.querySelectorAll("button")].map((b) => b.dataset.action))
        .toEqual(["play", "challenge-back"]);
      clickAction(overlay, "challenge-back");
      expect(currentTab(overlay)).toBe("packs");
    }
  });

  it("difficulty is five bars on the daily, the pack cards and the intro", async () => {
    const { overlay } = await bootGame();
    const bars = (root: string) => [
      overlay.querySelectorAll(`${root} .diff-bar`).length,
      overlay.querySelectorAll(`${root} .diff-bar.on`).length,
    ];
    openTab(overlay, "daily");
    expect(bars(".cs-day")[0]).toBe(5);
    openPacks(overlay);
    expect(bars('[data-challenge-id="1-4"]')).toEqual([5, 3]);
    overlay.querySelector<HTMLElement>('[data-challenge-id="1-4"]')!
      .dispatchEvent(new Event("click", { bubbles: true }));
    expect(bars(".challenge-intro")).toEqual([5, 3]);
  });

  it("daily LEADERBOARD opens from the card and after a run", async () => {
    cloud.readable = true;
    cloud.topScores.mockResolvedValue([
      { playerId: "p1", playerName: "Ada <b>", score: 142, pct: 63, attempts: 2 },
    ]);
    const { overlay, internals } = await bootGame();
    const g = internals as unknown as { openDaily(day: string): void; completeChallenge(): void; endGame(): void };
    const yesterday = addDays(todayLocal(), -1);
    const sheet = () => overlay.querySelector(".leaderboard-sheet");
    g.openDaily(yesterday);
    clickAction(overlay, "daily-leaderboard");
    expect(sheet()!.textContent).toContain("Loading");
    await vi.waitFor(() => expect(sheet()!.textContent).toContain("Ada <b>"));
    expect(cloud.topScores.mock.calls[0]![0]).toBe(`daily:${yesterday}`);
    sheet()!.querySelector(".modal-close")!.dispatchEvent(new Event("click", { bubbles: true }));
    expect(sheet()).toBeNull();
    expect(internals.state).toBe("challengeSelect");

    for (const finish of ["completeChallenge", "endGame"] as const) {
      g.openDaily(yesterday);
      clickAction(overlay, "daily-play");
      clickAction(overlay, "challenge-go");
      g[finish]();
      cloud.topScores.mockClear();
      expect(clickAction(overlay, "daily-leaderboard")).toBe(true);
      await vi.waitFor(() => expect(sheet()!.textContent).toContain("142"));
      expect(cloud.topScores.mock.calls[0]![0]).toBe(`daily:${yesterday}`);
    }
  });

  it("a daily leaderboard that loads after the player left stays closed", async () => {
    cloud.readable = true;
    let resolve!: (rows: unknown[]) => void;
    cloud.topScores.mockReturnValue(new Promise((r) => { resolve = r; }));
    const { overlay } = await bootGame();
    openTab(overlay, "daily");
    clickAction(overlay, "daily-leaderboard");
    await vi.waitFor(() => expect(cloud.topScores).toHaveBeenCalled());
    openTab(overlay, "endless");
    resolve([]);
    await new Promise((r) => setTimeout(r, 0));
    expect(overlay.querySelector(".leaderboard-sheet")).toBeNull();
  });

  it("no LEADERBOARD button where leaderboards can't be read", async () => {
    const { overlay } = await bootGame();
    openTab(overlay, "daily");
    expect(overlay.querySelector('[data-action="daily-leaderboard"]')).toBeNull();
  });

  it("a pack card is marked: tick when cleared, best % when tried, empty hex when not", async () => {
    localStorage.setItem("hexrain.challenges.v1", JSON.stringify({
      v: 1,
      best: { "1-1": 88, "1-3": 40 },
      bestPct: { "1-1": 100, "1-3": 62 },
      stars: { "1-1": 3 },
      completed: ["1-1"],
      unlockedBlocks: [1],
      purchasedUnlock: false,
    }));
    const { overlay } = await bootGame();
    openPacks(overlay);
    const mark = (id: string) =>
      overlay.querySelector<HTMLElement>(`[data-challenge-id="${id}"] .cs-mark`)!;
    expect(mark("1-1").classList.contains("done")).toBe(true);
    expect(mark("1-1").textContent).toBe("✓");
    expect(mark("1-3").classList.contains("tried")).toBe(true);
    expect(mark("1-3").textContent).toBe("62%");
    expect(mark("1-2").className).toBe("cs-mark");
    expect(mark("1-2").textContent).toBe("");
  });

  it("shelf and day hexes fill to the best %, and tick once cleared", async () => {
    const yesterday = addDays(todayLocal(), -1);
    localStorage.setItem("hexrain.challenges.v1", JSON.stringify({
      v: 1,
      best: { "1-1": 88, "1-3": 40 },
      bestPct: { "1-1": 100, "1-3": 62 },
      stars: { "1-1": 2 },
      completed: ["1-1"],
      unlockedBlocks: [1],
      purchasedUnlock: false,
    }));
    localStorage.setItem(STORAGE_KEYS.dailyProgress, JSON.stringify({
      days: {
        [todayLocal()]: { best: 30, bestPct: 45, stars: 0, attempts: 2, completed: false },
        [yesterday]: { best: 90, bestPct: 100, stars: 2, attempts: 1, completed: true },
      },
    }));
    const { overlay } = await bootGame();
    openPacks(overlay);
    const dots = overlay.querySelectorAll<HTMLElement>(".cs-pack.selected .cs-dot");
    expect(dots[0]!.textContent).toBe("✓");
    expect(dots[1]!.className).toBe("cs-dot");
    expect(dots[2]!.style.getPropertyValue("--pct")).toBe("62%");
    openTab(overlay, "daily");
    const hex = (day: string) =>
      overlay.querySelector<HTMLElement>(`.cs-tile[data-day="${day}"] .cs-tile-hex > span`)!;
    expect(hex(todayLocal()).style.getPropertyValue("--pct")).toBe("45%");
    expect(hex(todayLocal()).textContent).toBe("");
    expect(hex(yesterday).textContent).toBe("✓");
  });

  it("swiping the open pack or the day moves one along, and stops at the ends", async () => {
    const { overlay } = await bootGame();
    const swipe = (sel: string, dx: number, dy = 0) => {
      const el = overlay.querySelector<HTMLElement>(sel)!;
      const fire = (type: string, x: number, y: number) =>
        el.dispatchEvent(new MouseEvent(type, { bubbles: true, clientX: x, clientY: y }));
      fire("pointerdown", 200, 200);
      fire("pointermove", 200 + dx / 2, 200 + dy / 2);
      fire("pointermove", 200 + dx, 200 + dy);
      fire("pointerup", 200 + dx, 200 + dy);
    };
    openPacks(overlay);
    const pack = () => overlay.querySelector<HTMLElement>(".cs-pack.selected")!.dataset.pack;
    expect(pack()).toBe("1");
    swipe(".challenge-card", 90);
    expect(pack()).toBe("1");
    swipe(".challenge-card", -90);
    expect(pack()).toBe("2");
    swipe(".cs-pack-body", -20);
    swipe(".cs-pack-body", -60, 120);
    expect(pack()).toBe("2");
    swipe(".cs-pack-body", 90);
    expect(pack()).toBe("1");

    openTab(overlay, "daily");
    const day = () => overlay.querySelector<HTMLElement>(".cs-tile.selected")!.dataset.day;
    swipe(".cs-day", -90);
    expect(day()).toBe(addDays(todayLocal(), 1));
    swipe(".cs-foot", 90);
    expect(day()).toBe(todayLocal());
    swipe(".cs-foot", 90);
    expect(day()).toBe(addDays(todayLocal(), -1));
    swipe(".cs-day", -90);
    expect(day()).toBe(todayLocal());
  });

  it("Packs tab shelves all six packs and remembers the tab", async () => {
    const { overlay } = await bootGame();
    openPacks(overlay);
    expect(overlay.querySelectorAll('[data-action="pack-select"]')).toHaveLength(6);
    expect(overlay.innerHTML).toContain("First Steps");
    expect(localStorage.getItem("hexrain.challengeSelect.tab.v1")).toBe("packs");
    // A locked pack shows its gate, not its cards.
    overlay.querySelector<HTMLElement>('[data-action="pack-select"][data-pack="2"]')!
      .dispatchEvent(new Event("click", { bubbles: true }));
    expect(overlay.querySelector('[data-challenge-id="2-1"]')).toBeNull();
    expect(overlay.innerHTML).toContain("Complete 3 challenges in First Steps");
  });

  it("daily PLAY opens the intro and GO starts today's run", async () => {
    const { overlay, internals } = await bootGame();
    openTab(overlay, "daily");
    expect(clickAction(overlay, "daily-play")).toBe(true);
    expect(internals.state).toBe("challengeIntro");
    expect(overlay.innerHTML).toContain("DAILY");
    clickAction(overlay, "challenge-go");
    expect(internals.state).toBe("playing");
    expect((internals as unknown as { activeChallenge: { id: string } }).activeChallenge.id).toMatch(/^daily:\d{4}-\d{2}-\d{2}$/);
  });

  it("a daily run banks to the daily store and leaves roster progress alone", async () => {
    const { overlay, internals } = await bootGame();
    openTab(overlay, "daily");
    clickAction(overlay, "daily-play");
    clickAction(overlay, "challenge-go");
    const g = internals as unknown as { score: number; completeChallenge(): void; endChallengeRun(): void; activeChallenge: { id: string } };
    const day = g.activeChallenge.id.slice("daily:".length);
    g.score = 42;
    g.endChallengeRun();
    g.completeChallenge();
    const daily = JSON.parse(localStorage.getItem("hexrain.daily.v1")!);
    expect(daily.days[day]).toMatchObject({ best: 62, attempts: 2, completed: true, bestPct: 100 });
    expect(internals.state).toBe("challengeComplete");
    expect(overlay.innerHTML).toContain(formatDayShort(day));
    const roster = JSON.parse(localStorage.getItem("hexrain.challenges.v1") ?? "{}");
    expect(roster.completed ?? []).toEqual([]);
    expect(Object.keys(roster.best ?? {})).toEqual([]);
  });

  it("clicking a challenge card opens the intro screen", async () => {
    const { overlay, internals } = await bootGame();
    openPacks(overlay);
    const card = overlay.querySelector<HTMLElement>('[data-challenge-id="1-1"]');
    expect(card).toBeTruthy();
    card!.dispatchEvent(new Event("click", { bubbles: true }));
    expect(internals.state).toBe("challengeIntro");
    expect(overlay.querySelector('[data-action="challenge-go"]')).toBeTruthy();
  });

  it("GO from intro starts the run", async () => {
    const { overlay, internals } = await bootGame();
    openPacks(overlay);
    overlay.querySelector<HTMLElement>('[data-challenge-id="1-1"]')!
      .dispatchEvent(new Event("click", { bubbles: true }));
    clickAction(overlay, "challenge-go");
    expect(internals.state).toBe("playing");
  });

  it("BLOCKS button opens the blocks guide", async () => {
    const { overlay, internals } = await bootGame();
    clickAction(overlay, "open-learn");
    expect(clickAction(overlay, "open-blocks")).toBe(true);
    expect(internals.state).toBe("blocksGuide");
    expect(overlay.querySelector('[data-action="close-blocks"]')).toBeTruthy();
  });

  it("EDITOR opens the unlock shop when not unlocked", async () => {
    const { overlay, internals } = await bootGame({ unlocked: false });
    openCommunity(overlay);
    expect(clickAction(overlay, "challenge-editor")).toBe(true);
    expect(internals.state).toBe("unlockShop");
    expect(overlay.querySelector('[data-action="iap-unlock"]')).toBeTruthy();
    expect(overlay.querySelector('[data-action="iap-restore"]')).toBeTruthy();
    expect(overlay.querySelector('[data-action="unlock-shop-back"]')).toBeTruthy();
  });

  it("EDITOR opens the editor home when unlocked", async () => {
    const { overlay, internals } = await bootGame({ unlocked: true });
    openCommunity(overlay);
    expect(clickAction(overlay, "challenge-editor")).toBe(true);
    expect(internals.state).toBe("editorHome");
    expect(overlay.querySelector('[data-action="editor-new"]')).toBeTruthy();
  });

  it("creating a custom challenge from editor home opens the edit screen", async () => {
    const { overlay, internals } = await bootGame({ unlocked: true });
    openCommunity(overlay);
    clickAction(overlay, "challenge-editor");
    expect(clickAction(overlay, "editor-new")).toBe(true);
    expect(internals.state).toBe("editorEdit");
    expect(overlay.querySelector('[data-action="editor-edit-back"]')).toBeTruthy();
    expect(overlay.querySelector('[data-action="editor-add-wave"]')).toBeTruthy();
    expect(overlay.querySelector('[data-action="editor-add-custom-wave"]')).toBeTruthy();
  });

  it("editor SETTINGS dialog renders", async () => {
    const { overlay, internals } = await bootGame({ unlocked: true });
    openCommunity(overlay);
    clickAction(overlay, "challenge-editor");
    clickAction(overlay, "editor-new");
    expect(clickAction(overlay, "editor-open-settings")).toBe(true);
    expect(internals.editorDialog).toBe("settings");
    expect(overlay.querySelector('[data-action="editor-dialog-ok"]')).toBeTruthy();
    expect(overlay.querySelector('[data-action="editor-dialog-cancel"]')).toBeTruthy();
  });

  it("editor ADD WAVE dialog renders with preset chips", async () => {
    const { overlay, internals } = await bootGame({ unlocked: true });
    openCommunity(overlay);
    clickAction(overlay, "challenge-editor");
    clickAction(overlay, "editor-new");
    expect(clickAction(overlay, "editor-add-wave")).toBe(true);
    expect(internals.editorDialog).toBe("wave");
    // Preset chips listed in the dialog body.
    expect(overlay.querySelector('[data-action="editor-preset-pick"]')).toBeTruthy();
  });

  it("editor ADD CUSTOM WAVE dialog renders the slot grid", async () => {
    const { overlay, internals } = await bootGame({ unlocked: true });
    openCommunity(overlay);
    clickAction(overlay, "challenge-editor");
    clickAction(overlay, "editor-new");
    expect(clickAction(overlay, "editor-add-custom-wave")).toBe(true);
    expect(internals.editorDialog).toBe("customWave");
    // Cell-pick buttons in the slot grid.
    expect(overlay.querySelector('[data-action="editor-custom-cell"]')).toBeTruthy();
  });

  it("dialog OK persists and exits the dialog", async () => {
    const { overlay, internals } = await bootGame({ unlocked: true });
    openCommunity(overlay);
    clickAction(overlay, "challenge-editor");
    clickAction(overlay, "editor-new");
    clickAction(overlay, "editor-add-wave");
    // Pick first preset so the dialog has a valid working line.
    overlay.querySelector<HTMLElement>('[data-action="editor-preset-pick"]')!
      .dispatchEvent(new Event("click", { bubbles: true }));
    clickAction(overlay, "editor-dialog-ok");
    expect(internals.editorDialog).toBe(null);
  });

  const stub = {
    recordName: "pub-stub",
    name: "Stub Challenge",
    authorId: "id-stub",
    authorName: "Tester",
    difficulty: 3,
    seed: 1,
    effects: { slowDuration: 5, fastDuration: 5, shieldDuration: 10, droneDuration: 10, dangerSize: 7 },
    waves: ["size=1, rate=0.5, count=5"],
    stars: { one: 1, two: 2, three: 3 },
    version: 1,
    publishedAt: 0,
    updatedAt: 0,
    status: "approved",
    reportCount: 0,
    upvoteCount: 0,
    installCount: 0,
    playCount: 0,
    sourceCustomId: "src",
  };

  it("Packs keeps the roster and the community on separate pages", async () => {
    const { overlay } = await bootGame({ unlocked: true });
    openPacks(overlay);
    expect(overlay.querySelector("[data-challenge-id]")).toBeTruthy();
    expect(overlay.querySelector('[data-action="challenge-editor"]')).toBeNull();
    openCommunity(overlay);
    expect(overlay.querySelector("[data-challenge-id]")).toBeNull();
    expect(overlay.querySelector('[data-action="challenge-editor"]')).toBeTruthy();
  });

  it("a challenge you made is on the Community page, and Back returns there", async () => {
    const { overlay, internals } = await bootGame({ unlocked: true });
    openCommunity(overlay);
    clickAction(overlay, "challenge-editor");
    clickAction(overlay, "editor-new");
    clickAction(overlay, "editor-edit-back");
    clickAction(overlay, "editor-home-back");
    expect(overlay.querySelector(".cs-page.on")?.getAttribute("data-page")).toBe("community");
    expect(clickAction(overlay, "editor-play")).toBe(true);
    clickAction(overlay, "challenge-back");
    expect(internals.state).toBe("challengeSelect");
  });

  it("the community page renders published challenges as cards", () => {
    const render = (over: object) => renderCommunityPacks({
      shelf: "newest", editorUnlocked: true, readable: true, authored: [], bookmarked: [], copies: new Map(),
      browse: { loaded: true, error: false, challenges: [{ ...stub, name: "<b>x</b>" }] } as never,
      ...over,
    });
    expect(render({})).toContain("&lt;b&gt;x&lt;/b&gt;");
    expect(render({})).toContain('data-action="community-play"');
    expect(render({})).toContain('data-action="community-bookmark"');
    expect(render({ browse: { loaded: false, error: true, challenges: [] } })).toContain("Try again");
    const offline = render({ readable: false, shelf: "mine" });
    expect(offline).not.toContain('data-shelf="newest"');
  });

  it("a community challenge plays without a bookmark, and unbookmarking keeps the score", async () => {
    const { overlay, internals } = await bootGame({ unlocked: true });
    const { listCustomChallenges, saveCustomChallengeRun } = await import("../../src/customChallenges");
    const copy = () => listCustomChallenges().find((c) => c.installedFrom === "pub-stub");
    internals.communityChallenges = [stub];
    await internals.openSingleChallenge("pub-stub", "challengeSelect");
    clickAction(overlay, "community-play");
    expect(internals.state).toBe("challengeIntro");
    expect(copy()?.bookmarked).toBe(false);

    saveCustomChallengeRun(copy()!.id, 42, 0.5, 1);
    await internals.openSingleChallenge("pub-stub", "challengeSelect");
    clickAction(overlay, "community-bookmark");
    expect(copy()?.bookmarked).toBe(true);
    clickAction(overlay, "community-bookmark");
    expect(copy()).toMatchObject({ bookmarked: false, best: 42 });
  });

  it("the player's own published challenge can be bookmarked too", async () => {
    const { overlay, internals } = await bootGame({ unlocked: true });
    const { listCustomChallenges, remixCustomChallenge, setPublishedMeta } = await import("../../src/customChallenges");
    const mine = remixCustomChallenge({ name: "Mine", difficulty: 2, effects: {}, waves: ["size=1, rate=0.5, count=5"] });
    setPublishedMeta(mine.id, "pub-stub", 1, 1);
    const marked = () => listCustomChallenges().find((c) => c.id === mine.id)?.bookmarked;
    internals.communityChallenges = [stub];
    for (const on of [true, false]) {
      await internals.openSingleChallenge("pub-stub", "challengeSelect");
      const button = overlay.querySelector('[data-action="community-bookmark"]')!;
      expect(button.getAttribute("aria-pressed")).toBe(String(!on));
      clickAction(overlay, "community-bookmark");
      expect(marked()).toBe(on);
    }
    expect(listCustomChallenges()).toHaveLength(1);
  });

  it("a community challenge opens on its own screen and Back returns", async () => {
    const { overlay, internals } = await bootGame({ unlocked: true });
    internals.communityChallenges = [stub];
    await internals.openSingleChallenge("pub-stub", "challengeSelect");
    expect(overlay.textContent).toContain("Stub Challenge");
    clickAction(overlay, "single-back");
    expect(internals.state).toBe("challengeSelect");
  });

  it("the daily strip announces days ahead and turns to next month", async () => {
    const { overlay } = await bootGame();
    openTab(overlay, "daily");
    const ahead = overlay.querySelector<HTMLElement>('.cs-strip-more[data-dir="1"]')!;
    const day = ahead.dataset.day!;
    ahead.dispatchEvent(new Event("click", { bubbles: true }));
    expect(overlay.querySelector(".cs-tile.selected")?.getAttribute("data-day")).toBe(day);
    expect(overlay.textContent).toContain("Will release on");
    expect(overlay.querySelector('[data-action="daily-play"]')).toBeNull();
    expect(overlay.querySelector('.cs-strip-more[data-dir="1"]')).toBeNull();
  });

  it("the Endless tab returns to the menu", async () => {
    const { overlay, internals } = await bootGame();
    openTab(overlay, "packs");
    openTab(overlay, "endless");
    expect(internals.state).toBe("menu");
    expect(overlay.innerHTML).toContain("HEX RAIN");
  });

  it("BACK from blocks guide returns to Learn to play", async () => {
    const { overlay, internals } = await bootGame();
    clickAction(overlay, "open-learn");
    clickAction(overlay, "learn-page");
    clickAction(overlay, "open-blocks");
    expect(clickAction(overlay, "close-blocks")).toBe(true);
    expect(internals.state).toBe("menu");
    expect(overlay.querySelector('.home-sheet[aria-label="Learn to play"]')).toBeTruthy();
  });

  it("BACK from editor home returns to Packs", async () => {
    const { overlay, internals } = await bootGame({ unlocked: true });
    openCommunity(overlay);
    clickAction(overlay, "challenge-editor");
    expect(clickAction(overlay, "editor-home-back")).toBe(true);
    expect(internals.state).toBe("challengeSelect");
    expect(currentTab(overlay)).toBe("packs");
  });

  it("BACK from editor edit returns to editor home", async () => {
    const { overlay, internals } = await bootGame({ unlocked: true });
    openCommunity(overlay);
    clickAction(overlay, "challenge-editor");
    clickAction(overlay, "editor-new");
    expect(clickAction(overlay, "editor-edit-back")).toBe(true);
    expect(internals.state).toBe("editorHome");
  });

  it("Settings holds the toggles and leads to Achievements, on every tab", async () => {
    const { overlay } = await bootGame();
    for (const tab of ["endless", "daily", "packs"] as const) {
      openTab(overlay, tab);
      clickAction(overlay, "open-settings");
      const sfx = () => overlay.querySelector('[data-action="toggle-sfx"]')!.getAttribute("aria-pressed");
      const before = sfx();
      clickAction(overlay, "toggle-sfx");
      expect(sfx()).not.toBe(before);
      expect(overlay.querySelector('.home-sheet a[href="./credits/index.html"]')).toBeTruthy();
      clickAction(overlay, "open-achievements");
      expect(overlay.querySelectorAll(".ach-row").length).toBeGreaterThan(20);
      clickAction(overlay, "close-home-sheet");
      expect(overlay.querySelector(".home-sheet")).toBeNull();
      expect(currentTab(overlay)).toBe(tab);
    }
  });

  it("Learn to play pages through to Done, and a tap inside doesn't close it", async () => {
    const { overlay, internals } = await bootGame();
    clickAction(overlay, "open-learn");
    const next = () => overlay.querySelector<HTMLElement>('.learn-nav .strong')!;
    let pages = 1;
    while (next().dataset.action === "learn-page") { next().click(); pages += 1; }
    expect(pages).toBe(5);
    overlay.querySelector<HTMLElement>(".learn-text")!.click();
    expect(overlay.querySelector(".home-sheet")).toBeTruthy();
    // Enter belongs to the sheet while it is open, not to PLAY.
    internals.onInput("confirm", true);
    expect(internals.state).toBe("menu");
    next().click();
    expect(overlay.querySelector(".home-sheet")).toBeNull();
  });
});
