import "./style.css";
import { preloadSfx } from "./audio";
import { App } from "@capacitor/app";
import { Game } from "./game";
import {
  pullEndlessBalanceConfig,
  pullOfficialOverrides,
  pullProgressDown,
  subscribeToInstalledUpdates,
} from "./cloudSync";
import { reconcileBakedOverrides } from "./officialOverrides";

// First thing on boot: drop any locally-cached overrides whose content
// has been baked into CHALLENGES in this build. Synchronous + cheap;
// runs before the Game reads the override store.
reconcileBakedOverrides();

const canvas = document.getElementById("game") as HTMLCanvasElement | null;
const overlay = document.getElementById("overlay");
const touchbar = document.getElementById("touchbar");
const scoreEl = document.getElementById("score");
const bestEl = document.getElementById("best");

if (!canvas || !overlay || !touchbar || !scoreEl || !bestEl) {
  throw new Error("Missing required DOM nodes");
}

const game = new Game({ canvas, overlay, touchbar, scoreEl, bestEl });
game.start();
preloadSfx();

// Deep-link handling. Two entry points:
//   1. Web: window.location.search has `?challenge=X` because the
//      browser navigated to the URL directly.
//   2. iOS Universal Link: the OS routes the URL into the app via
//      Capacitor's appUrlOpen event (cold launch and warm tap both).
function challengeFromUrl(raw: string | null | undefined): string | null {
  if (!raw) return null;
  try {
    const u = new URL(raw, window.location.origin);
    return u.searchParams.get("challenge");
  } catch {
    return null;
  }
}

// `?daily=YYYY-MM-DD` — a shared daily result. Same two entry points.
function dailyFromUrl(raw: string | null | undefined): string | null {
  if (!raw) return null;
  try {
    return new URL(raw, window.location.origin).searchParams.get("daily");
  } catch {
    return null;
  }
}

// Read both before either strips the query string. A link carrying both
// lands on the challenge, which opens last.
const launchParams = new URLSearchParams(window.location.search);
const sharedDaily = launchParams.get("daily");
const sharedChallenge = launchParams.get("challenge");
if (sharedDaily) {
  window.history.replaceState({}, "", window.location.pathname);
  game.openDaily(sharedDaily);
}

if (sharedChallenge) {
  window.history.replaceState({}, "", window.location.pathname);
  void game.openSingleChallenge(sharedChallenge, "menu");
}

// Cold launch via Universal Link gives Capacitor the launch URL but
// not necessarily window.location — fetch it explicitly. The plugin
// is a no-op on web (returns null) so this branch only fires on iOS.
void App.getLaunchUrl().then((u) => {
  const id = challengeFromUrl(u?.url);
  if (id) void game.openSingleChallenge(id, "menu");
  const day = dailyFromUrl(u?.url);
  if (day) game.openDaily(day);
});

// Warm taps: subscribe for the rest of the app lifetime.
void App.addListener("appUrlOpen", ({ url }) => {
  const id = challengeFromUrl(url);
  if (id) void game.openSingleChallenge(id, "menu");
  const day = dailyFromUrl(url);
  if (day) game.openDaily(day);
});

// Cold-launch CloudKit sync. Personal sync (private DB) needs an
// iCloud account; the override pull only needs public-read, so it
// works on web too. Run progress + overrides in parallel — they
// touch disjoint stores. Subscriptions wait for the personal sync
// since they read installed-challenge metadata that lives there.
//
// Race note: if either pull finishes after the player has already
// opened the challenge-select screen, refresh it so cards reflect
// the new data without a manual back-and-forth.
void (async () => {
  await Promise.all([
    pullProgressDown().then(() => game.refreshAfterCloudPull()),
    pullOfficialOverrides().then(() => game.refreshChallengeSelectIfOpen()),
    pullEndlessBalanceConfig(),
  ]);
  await subscribeToInstalledUpdates();
})();
