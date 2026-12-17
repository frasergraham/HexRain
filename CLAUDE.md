# CLAUDE.md

A pocket-arcade game where you steer a hex blob at the bottom of a portrait
play area. Polyhex clusters fall from above with real Matter.js physics —
angular momentum, restitution, gravity, the lot. Survive, collect, ramp the
score.

## Build & deploy

```sh
npm install
npm run dev          # http://localhost:5173
npm run build        # tsc + vite build into ./dist (Railway, hexrain.xyz)
npm run ios:sync     # build:ios + cap sync ios + patch-cap-plugins
npm run ios:release  # test + ios:sync + archive + export + upload to TestFlight (macOS)
```

The web build is deployed by **Railway** (`railway.json`) — Nixpacks
runs `npm install --include=dev && npm run build` and the start
command static-serves `dist/`. Railway also stands up a per-PR preview
environment at `hexrain-hexrain-pr-N.up.railway.app`. `vite.config.ts`
pins `base: "/"` and `outDir: "dist"`. The iOS build uses `build:ios`
which only overrides `base="./"` (relative URLs are required inside
the WKWebView, served from a non-root origin).

`ios:release` (`ios/Scripts/release.sh`) needs `APPLE_API_KEY` (path to
the `.p8`), `APP_STORE_API_KEY` and `APP_STORE_API_ISSUER` — the same
three Hexwalls uses. `-- --no-upload` stops after the export;
`-- --build N` sets `CURRENT_PROJECT_VERSION` first. The archive signs
automatically with the API key; the export signs manually with the
"Apple Distribution" certificate in the login keychain and the "Hex Rain
App Store" profile (`node ios/Scripts/profile.mjs` creates / installs it).

`ci-templates/testflight.yml.txt` is a GitHub Actions workflow that
runs the same script on a macOS runner (copy it to
`.github/workflows/testflight.yml` to turn it on): Actions → TestFlight
→ Run workflow (any branch), or push a `testflight/<name>` tag. Secrets: `APP_STORE_CONNECT_P8` (the key's
text), `APP_STORE_API_KEY`, `APP_STORE_API_ISSUER`. Build number
defaults to `100 + run number`.
Not usable yet: a clean runner has neither the distribution certificate
nor the profile the export needs.

Add `?debug=1` to the URL for **DEBUG buttons** on the menu that start a
fresh run at 199 / 399 / 599. Runs started this way don't bank a high
score. Debug also force-unlocks every challenge block + the editor + the
PAINFUL difficulty so test runs don't need IAP state in localStorage.

## Balance simulator

```sh
npx tsx scripts/simulate.ts                   # endless × 4 difficulties × 4 skills
npx tsx scripts/simulate.ts --challenges      # also roster mid-block sample
npx tsx scripts/simulate.ts --audit           # tier-share audit vs DIFFICULTY_CONFIG
npx tsx scripts/simulate.ts --json out.json   # emit raw stats
npx tsx scripts/simulate.ts --diff a.json b.json   # delta table for A/B tuning
```

Encounter-level model with a lookahead planner — not physics. Trust
relative deltas between configs more than absolute scores. Skill
profiles in `src/sim/skills.ts` are calibrated against Game Center
top-of-leaderboard data; recalibrate when telemetry changes.

## Challenge workbench

```sh
npm run challenges -- rate --roster                    # all 30 roster challenges
npm run challenges -- rate 4-5 --waves                 # one challenge, with its wave list
npm run challenges -- rate --daily 2026-12-14 --days 7 # a week of dailies
npm run challenges -- rate --file my.json              # JSON ({waves:[…]}) or one wave per line
npm run challenges -- gen --difficulty 3 --count 5     # generate + rate
npm run challenges -- gen --difficulty 4 --fit --out c.json   # redraw until rated == target
```

`rate` plays each challenge with the four sim skill profiles
(`--runs`, default 200 each) and prints the **target** rating next to
the **measured** one, clear rate per skill, the share of runs earning
each star, and the wave that ends the most runs. `gen` runs
`src/challengeGen.ts` and rates the output. Measured rating = mean
clear rate mapped through `RATING_ANCHORS` in `src/sim/rate.ts`. Same
caveat as the balance simulator: trust ordering and gaps, not absolute
percentages.

## Module layout (`src/`)

| File | Purpose |
| --- | --- |
| `main.ts` | DOM bootstrap; instantiates `Game`; cold-launch CloudKit pull + subscription |
| `game.ts` | Engine, state machine, spawn/wave/score/effect logic, all challenge / editor / community UI |
| `player.ts` | Compound body that grows/shrinks; bounds-based clamps; auto-runs connectivity sweep on cell mutations |
| `cluster.ts` | Falling cluster bodies + render (hex / glowy blob / coin) |
| `debris.ts` | Free-floating tumbling fragments that fade out |
| `hex.ts` | Axial math + polyhex shape library + `pathHex` |
| `input.ts` | Keyboard, slider, slide-to-rotate, button bindings |
| `types.ts` | `ClusterKind`, `GameState`, etc. |
| `style.css` | Layout, HUD, touch controls, editor + community card styling |
| `analytics.ts` | GoatCounter pings for play / score / challenge starts |
| `audio.ts` | SFX + music with toggles |
| `rng.ts` | Canonical seeded mulberry32 + FNV-1a `hashSeed` (single source of truth) |
| `waveDsl.ts` | `parseWaveLine` + `composeWaveLine` (round-trip) + `validateChallenge` for the wave DSL |
| `wavePresets.ts` | Editor preset library (calm rain, scripted, etc.) |
| `wavePreview.ts` | Renders the small wave-preview canvas in the editor |
| `challenges.ts` | Roster of 30 hand-authored challenges, `ChallengeProgress` persistence, star thresholds |
| `challengeGen.ts` | `generateChallenge(seedKey, difficulty)` — pure wave-DSL generator. Content: the daily calls it by date, so don't edit in place once shipped |
| `daily.ts` | Daily challenge: day arithmetic, date-keyed generator (`dailyChallenge(day)`), availability (`dailyLock`), `DailyProgress` persistence + streak |
| `customChallenges.ts` | Player-authored challenge store, publish/install metadata, validators |
| `storeKit.ts` | iOS StoreKit 2 bridge for the "Unlock All Challenges" IAP |
| `gameCenter.ts` | iOS Game Center bridge: auth, leaderboards, achievements, display name |
| `cloudKit.ts` | iOS CloudKit bridge — generic upsert/fetch/query/delete + subscription |
| `cloudWeb.ts` | Web read-only CloudKit Web Services REST client (uses `VITE_CLOUDKIT_API_TOKEN`) |
| `cloudSync.ts` | High-level sync: progress mirror, publish/install/leaderboard/upvote/report; dispatches reads to native or web |
| `share.ts` | `shareChallenge(name, recordName)` — Web Share API + clipboard fallback for deep links |
| `moderation.ts` | Client-side bad-words / length / non-printable check on community names |
| **`storage.ts`** | Typed wrappers: `loadString/saveString`, `loadBool/saveBool`, `loadJson/saveJson`, `removeKey`. Single chokepoint for all `localStorage` |
| **`storageKeys.ts`** | Registry of every `hexrain.*` key the app reads or writes |
| **`palettes.ts`** | All `ClusterKind` colour data: `blobPalette`, `hintPalette`, `debrisPalette` (re-exported from `cluster.ts` and used by `debris.ts`) |
| **`validation.ts`** | `clamp`, `clampDifficulty`, `clampStars`, `numOr` — shared by custom-challenge loader + CloudKit field marshalling |
| **`spawn.ts`** | `lateGameSpeedMul(score, ramp?)` + `computeWaveParams(score, spawnIntervalMul, interval?)` — pure score-driven cadence with optional override-aware tunable bundles |
| **`scoring.ts`** | `stepMilestones(score, tiers, startIdx)` + `highestTierCrossed(banked, tiers)` — pure milestone awards |
| **`spawnKind.ts`** | `DIFFICULTY_CONFIG`, tier-weight + score-gate constants, `pickKind` / `pickKindWithWeights` / `pickHelpfulKind` / `pickChallengeKind` — pure spawn-balance data shared by `game.ts` and the offline sim |
| **`endlessBalance.ts`** | CloudKit-delivered overrides for endless balance — per-difficulty `DifficultyConfig` + global endless tunables. Mirrors `officialOverrides.ts` shape. `snapshotEndlessBalance(d)` captured at run start so mid-run pulls don't surprise the player |
| **`sim/*.ts`** | Encounter-level offline simulator. `sim/types.ts`, `sim/skills.ts`, `sim/encounter.ts` (lookahead planner + pHit/pCatch resolver), `sim/endless.ts`, `sim/challenge.ts`, `sim/aggregate.ts` (percentiles, diff), `sim/rate.ts` (`rateChallenge` → measured 1..5 rating). Run via `tsx scripts/simulate.ts` / `npm run challenges` |

iOS native plugins live in `ios/App/CapApp-SPM/Sources/CapApp-SPM/`:
`StoreKitPlugin.swift`, `GameCenterPlugin.swift`, `CloudKitPlugin.swift`.
`scripts/patch-cap-plugins.mjs` re-registers them in
`ios/App/App/capacitor.config.json` after each `cap sync` (Capacitor's
CLI scanner doesn't see plugins inside the app's own SPM target).

## Game loop & state

`update(dt)` runs every rAF tick:

1. Drift starfield + age floaters (always).
2. **menu** → run input + a slim physics step so the player can practise.
3. **paused** → return.
4. **gameover** → physics keeps stepping so wreckage tumbles behind the
   overlay; `cleanupOffscreenBodies` trims off-screen things.
5. **playing** → input, hold-repeat, wave/pinch progression, spawn,
   physics, contacts, score-on-pass, lose check.

`Engine.update` is fed `gameDt = dt × effectiveScale`. `effectiveScale`
is `min(timeScale, hint?, tutorial?) × lateGameSpeedMul()`.

States: `menu`, `playing`, `paused`, `gameover`, `challengeSelect`,
`challengeIntro`, `challengeComplete`, `editorHome`, `editorEdit`.

### Scoring

- Each cluster passing the player without contact: **+1**.
- Coin pickup: **+5** (banks immediately).
- During fast: base +1 per pass still banks, but the *extra* multiplier
  points (`(mul-1)` per pass, plus `5×(mul-1)` per coin) accumulate
  into a separate **bonus pool**.
  - Survive the timer: pool pays out as a single dramatic `+N` floater
    above the HUD.
  - **Hit a blue cluster**: pool is forfeited, scattered as red `-N`
    fragments, fast effect ends, multiplier resets.
  - Picking up a slow during fast cleanly ends fast and pays out.

### Lose rule

`DANGER_SIZE = 7`, `LOSE_COMBO = 2`. The danger glow appears at size ≥ 7;
combo only counts blue-cluster hits taken **while already in danger**, so
the player always sees the warning frame before a fatal hit. Custom
challenges can lower `dangerSize` (e.g. hardcore-style runs).

### Late-game ramp

After score `LATE_RAMP_FLOOR_SCORE = 500`, base rate ramps `+10%` per 100
points (`LATE_RAMP_PER_100`), capped at 1.5× at score 1000+. Slow / fast /
hint / tutorial modifiers stack multiplicatively on top.

## Cluster kinds (`ClusterKind`)

| Kind | Look | Behaviour |
| --- | --- | --- |
| `normal` | Blue hex | Avoid. Sticks one hex onto the player on contact. Triggers a 2 s 0.5× recovery slow-mo. Also breaks a fast-bonus pool. |
| `sticky` | Magenta blob ("HEAL") | N-hex cluster rips N-1 closest hexes off the player (floor 1, capped at size-1). Resets combo. Disconnected components prune to debris. |
| `slow` | Yellow blob ("SLOW") | 5 s of `0.5×` time. While active, falling clusters trail rising bubbles. |
| `fast` | Green blob ("FAST") | 5 s of `1.25×` time the first time, +`0.1×`/+`1×` mul per stack. Bonus pool. Speed lines trail clusters. |
| `coin` | Orange spinning disc ("COLLECT") | +5 score. Bursts into 6 tiny radial shards. |
| `shield` | Cyan blob ("SHIELD") | 10 s bubble around the player; absorbs blue hits at 1 s of shield per hit. Sticky still rips. |
| `drone` | Violet sentinel ("DRONE") | Spawns a small mid-screen sensor body that oscillates left/right and shatters blue clusters on contact. 10 s lifetime, `-1 s` per intercept. Only blue. |

Spawn weighting (per spawn during calm/non-swarm waves) is a two-tier
roll. A uniform draw picks a tier, then the kind is chosen uniformly
across whichever kinds inside that tier currently pass their score
gate (failed gates redistribute within the tier; failed sticky tier
falls through to Normal).

```
Sticky tier:    10%  (≥3)            → sticky
Helpful tier:   19%                  → coin (always),
                                       slow (≥5), tiny (≥cfg),
                                       shield (≥200), drone (≥400)
Challenge tier:  5%                  → fast (≥5), big (≥cfg)
Normal tier:    rest                 → blue
```

Tier weights live in `spawnKind.ts` as `SPAWN_*_TIER_WEIGHT` constants.
Per-difficulty `stickyMul` / `helpfulMul` / `challengeMul` scale each
tier independently; `helpfulExclude` drops kinds entirely. The rebalance
shipped 2026-05 keeps Easy at the old "heal-rich training" ratio,
preserves the brutal PAINFUL endpoint, and ramps Medium / Hard
between them. Challenge tier (fast + big — opt-in risk/reward, not
buffs) mildly ramps up with difficulty.

Calm-wave shares at score ≥400 (all kinds eligible):

| Difficulty | (sticky / helpful / challenge muls) | Sticky | Helpful | Challenge | Normal |
| --- | --- | --- | --- | --- | --- |
| Easy    | ×1.50 / ×1.32 / ×1.0  | 15.0% | 25.1% | 5.0% | 54.9% |
| Medium  | ×1.00 / ×0.90 / ×1.1  | 10.0% | 17.1% | 5.5% | 67.4% |
| Hard    | ×0.50 / ×0.45 / ×1.2  |  5.0% |  8.6% | 6.0% | 80.5% |
| PAINFUL | ×0.04 / ×0.05 / ×1.2  |  0.4% |  1.0% | 6.0% | 92.7% |

Combined (calm + swarm) normal:special ratios — swarms are 35% of waves
at an 88/12 normal/sticky mix:

| Difficulty | Normal | Specials | **N : S** |
| --- | ---: | ---: | ---: |
| Easy    | 66.5% | 33.5% | **1.99 : 1** |
| Medium  | 74.6% | 25.4% | **2.94 : 1** |
| Hard    | 83.3% | 16.7% | **4.99 : 1** |
| PAINFUL | 91.0% |  9.0% | **10.13 : 1** |

PAINFUL re-enables `slow` + `tiny` (no `helpfulExclude`) and sets
`dangerSize: 5` (was 3) so the rarer heals have room to land.

Swarm waves (35% of waves) drop single-hex sequences at 0.18 s cadence;
12% of swarm hexes spawn as red heals (≥3) — only normal + sticky.

### Endless balance overrides (CloudKit)

Endless balance is tunable from CloudKit without an app release. The
`EndlessBalanceOverride` record type (public DB, world-readable) carries
per-difficulty `DifficultyConfig` overrides and global tunable overrides
(tier weights, fall velocities, late-ramp, spawn intervals, swarm,
geometry score gates). Pulled at cold launch by `pullEndlessBalanceConfig`
alongside `pullOfficialOverrides`. Applied via a snapshot captured at
run start (`Game.endlessSnapshot`) so mid-run pulls don't surprise the
player — the next run picks up the new values.

Five scopes: `endlessBalance-easy`, `endlessBalance-medium`,
`endlessBalance-hard`, `endlessBalance-hardcore`, `endlessBalance-global`.
`status` field gates `live` vs `retired` vs `draft`. See
`src/endlessBalance.ts` and `cloudkit/README.md` for the push workflow.

### Wave system (endless mode)

Alternates `calm` ↔ `wave`. Each wave start:

- Picks a **safe column** (-half..+half) that new spawns avoid → no
  impossible setups.
- 35% chance of being a swarm.
- After score 600, 50% chance of being a **pinched** wave (red-tinted
  inset panels narrow the playable area; spawn columns and player rail
  clamp inward).

Score-gated extras for normal cluster spawns:
- ≥200: ~30% drop at a non-vertical angle.
- ≥400: ~18% spawn from the left/right edge at a downward diagonal,
  always entering in the upper half.

## Challenge mode

The challenge select screen (`ui/screens/challengeSelect.ts`) is two of the home
tabs (see Home below): **Daily challenge** and **Challenge packs**. Packs holds the
roster (hand-authored, locked behind a 3-of-5 unlock gate) plus custom
(player-authored, locally stored) and community (player-published,
hosted in iCloud) challenges. The tab and the open pack persist in
`hexrain.challengeSelect.tab.v1` / `.pack.v1`.

### Daily (`src/daily.ts`)

One generated challenge per calendar day, the same for everyone, run
through the normal `startChallenge()` pipeline as a synthetic
`ChallengeDef` with id `daily:YYYY-MM-DD`.

- **A day is a pure function of its date.** No feed, no network. The
  generator is therefore content: `GEN_RULES` is a dated history —
  retune by appending an entry that takes effect from a future day,
  never by editing one. `tests/daily.test.ts` snapshots shipped days;
  if that snapshot fails, do not update it.
- **The week climbs**: difficulty Mon→Sun is `1,2,2,3,3,4,5`, with
  `8 + 2×difficulty` waves. Spawn order is seeded by the id (same
  per-wave `hashSeed` as the roster); physics outcomes still vary.
  A daily always runs on `DIFFICULTY_CONFIG.medium`, whatever the menu's
  endless difficulty is — one board, one set of rules.
- **Day boundary is local midnight** (`todayLocal`). Day strings are
  names, and arithmetic on them is UTC so DST can't skip one.
- **Availability** (`dailyLock`): today + the previous 6 days are free
  (`DAILY_FREE_WINDOW`); older days need `purchasedUnlock` (or debug),
  except a day already played, which stays open. Nothing exists before
  `DAILY_EPOCH`.
- **Progress** lives in its own key, `hexrain.daily.v1`
  (`{ days: { [day]: { best, bestPct, stars, attempts, completed } } }`).
  It never touches `hexrain.challenges.v1`, block unlocks or block
  achievements. Mirrored to a private `Progress`-type record named
  `dailyProgress` (`syncDailyUp` / `pullDailyDown` in `cloudSync.ts`)
  and **merged per day, best-of each field** (`mergeDailyProgress`) —
  not last-write-wins, so two devices never lose each other's days.
- **Leaderboard**: the generic `Score` record, key `daily:<day>`,
  version = the generator rule's `version`. Shown on the intro screen.
- **Entry points**: the home switch's Daily challenge tab (its note is
  today's stars, % or "New today"), and `?daily=YYYY-MM-DD` deep links
  (`Game.openDaily`; web query param + iOS universal link via the
  second component in `public/.well-known/apple-app-site-association`).
  An invalid or future day lands on today.
- **Share**: daily complete / game-over screens have SHARE RESULT
  (`shareDailyResult` in `share.ts`) — share sheet on iOS, clipboard
  on desktop.
- **Rollover**: `checkDayRollover` (30 s tick + on foreground)
  re-renders when the local date changes.

The intro, complete and challenge game-over screens share the select
screen's flat chrome (role-named CSS variables scoped to `.cs`,
`.challenge-intro`, `.challenge-gameover` at the end of `style.css`).
The endless game-over is not restyled.

### Home: one switch, three tabs

`ui/components/homeChrome.ts` frames the three top-level screens:
Endless (`screens/menu.ts`, state `menu`), Daily challenge and Challenge
packs (`screens/challengeSelect.ts`, state `challengeSelect`). The switch
at the top replaces Back buttons between them; `Game.openHomeTab` is the
one way across. Learn to play (?) and Settings (cog) float over the bottom
corners of all three; content scrolls underneath them. They open sheets (`screens/homeSheets.ts`, `Game.homeSheet`):

- **Settings**: SFX, music, achievements, replay hints, credits.
- **Learn to play**: five cards, and the blocks guide.
- Packs has two pages (`Game` keeps the choice in `STORAGE_KEYS.packsPage`):
  **Official**, the roster, and **Community** (`screens/communityPacks.ts`),
  which holds My challenges, Bookmarked, the three browse lists and the
  challenge editor button. Both are a shelf of tiles over a grid of cards.
- The day strip shows one calendar month, to the end of next month. Days
  ahead are announced ("Will release on…") and never playable. Pulling the
  strip past its end turns the month (`ui/stripPull.ts`, after Hex Walls).

Progress hexes in the day strip and the pack shelf share one language: a
tick when cleared, a pie filled to the best % when only tried, empty when
not. Swiping the daily card or the open pack moves one day / one pack
(`ui/homeSwipe.ts`, which clicks the existing buttons).

Keep the marks apart: **hexes** are progress (green cleared, amber tried),
**gold stars** are score, **blue bars** are difficulty
(`ui/components/difficulty.ts`, the only way to draw it). A finished
challenge run ends in `ui/components/resultActions.ts`: play again, the
daily's extras, one Back.

The look follows Hex Walls' PuzzleKitUI (ModeSwitch, TeachSheet,
SettingsSheet) but shares no code with it: that package is SwiftUI, and
its web half has no UI.

### Move slider

`bindSlider` in `input.ts` is a relative drag from **anywhere** on the
pad. Never make it ignore a touch (off the knob, or during the 3-2-1
resume count): a touch ignored at the start is dead until it is lifted,
and the handle looks stuck. While paused it is disabled but still follows
the finger, so a thumb already down can drag as soon as play resumes.
The handle is its own layer (`will-change: transform`) and moves by
transform. Don't move it with `left`, directly or through a CSS variable,
as 1.2's builds up to 11 did: on an iPhone it then only redrew once the
finger lifted. That never shows up in the simulator.

A **pack is a roster block** under a shelf name (`PACK_NAMES` in
`challenges.ts`). Ids (`B-I`), the progress key and the unlock rule are
unchanged, so pack names are copy and can be edited freely.

### Roster (`src/challenges.ts`)

Thirty challenges in six blocks of five (`B-I` ids like `1-3`). Each
challenge is a `ChallengeDef`: `name`, `difficulty (1..5)`, `block`,
`index`, optional `effects` (per-effect duration overrides + `dangerSize`),
and a `waves: string[]` list parsed by the wave DSL.

`ChallengeProgress` is persisted at `localStorage["hexrain.challenges.v1"]`:

```
best:           Record<id, score>     // best score per challenge
bestPct:        Record<id, percent>   // best % completion (0-100)
stars:          Record<id, 0..3>      // best star count earned
completed:      string[]              // ids ever 100%-completed
unlockedBlocks: number[]              // [1] grows as 3-of-5 gates trip
purchasedUnlock: boolean              // iOS IAP flag (see below)
```

**Stars.** Finishing is 1 star. The 2 and 3 star scores of roster
challenges and dailies are measured, not guessed: `npm run grade-stars`
simulates each one and writes `src/starGrades.ts` (2 = a casual player's
median finish, 3 = the top 15% of an expert's). Rerun it after changing
roster waves, the daily generator, scoring or the simulator, and before
the graded dailies run out (end of 2027). Each entry carries a fingerprint
of the waves it was graded on; `computeStarThresholds` ignores a stale one
and uses `formulaStarThresholds`, as it does for custom challenges.
Progress credits saved bests against the current marks on read and never
saves to do it, because roster progress syncs last-write-wins.

Challenge blocks unlock organically (3 of 5 in block N → block N+1 unlocks)
or via the iOS in-app purchase **`com.hexrain.app.unlockall`**
("Unlock All Challenges"). The IAP is wired through `src/storeKit.ts` ↔
`StoreKitPlugin.swift`. The `purchasedUnlock` flag also unlocks PAINFUL
difficulty and the Challenge Editor. For local IAP testing add
`ios/App/App/Configuration.storekit` to the Xcode scheme (Run → StoreKit
Configuration). PAINFUL also unlocks organically by scoring
`HARDCORE_UNLOCK_SCORE = 1000` on Hard.

### Wave DSL (`src/waveDsl.ts`)

A wave is a single comma-separated line:

```
size=2-3, rate=0.7, speed=1.2, count=10, pct=normal:75,coin:25
```

Tokens:
- `size=` single value or `min-max` polyhex size range
- `rate=` seconds between spawns (probabilistic path)
- `slotRate=` seconds between slot tokens (scripted path)
- `speed=` base fall multiplier
- `count=` cap on probabilistic spawns; `count=0` disables that path
- `dur=` wave time-cap (seconds)
- `walls=none|pinch|zigzag|narrow` — wall variant + amplitude/period
- `safeCol=none|<n>` — locked safe column, or `none` to allow anywhere
- `origin=top|left|right` — spawn edge
- `dir=` / `dirRandom=1` — initial tilt
- `pct=kind:weight,kind:weight,…` — probabilistic kind mix
- Slot tokens (`<size><col><angleIdx>` like `137`, optionally prefixed
  with a kind letter like `S137` for sticky, `C230` for coin) — fire in
  sequence at `slotRate`. `000` is a skip.

`validateChallenge` rejects waves that would do nothing
(no count, no slots, no `dur+rate`).

### Custom Challenge Editor (`src/customChallenges.ts` + editor methods in `game.ts`)

Player-authored challenges live in `localStorage["hexrain.customChallenges.v1"]`.
Each `CustomChallenge` has its own seed (so replays are deterministic),
editable star thresholds, and the same wave list as the roster — fed
through the same `startChallenge()` pipeline as a synthetic
`ChallengeDef` via `toChallengeDef`.

Constants: `MAX_WAVES_PER_CUSTOM = 100`, `MAX_CUSTOM_NAME_LEN = 36`.
IDs use a `custom:` prefix (UUID) so they never collide with the
roster's `B-I` ids.

States: `editorHome` (list), `editorEdit` (single-challenge wave list).

**editorHome** is built from the Packs parts (`ui/components/packParts.ts`)
with two pages. **My challenges**: a New challenge button, then one card per
challenge the player made. The card opens the editor (which has PLAY), with
Publish / Update and a ✕ that deletes, or unpublishes a published one, both
after a confirm. **Remix**: a shelf of unlocked packs plus Bookmarked; tapping
a card clones it into a fresh editable copy, independent of the source.

The editor's screens and wave dialogs share one header
(`ui/components/topBar.ts`) and one block at the end of `style.css`.

**editorEdit** shows the wave list with reorder/delete, a wave-add
button (preset picker → composes a wave-DSL line), a Custom Wave editor
(slot-grid for visual scripted patterns), a SETTINGS dialog for
difficulty + per-effect durations + `dangerSize` + manual/auto star
thresholds. Wave preview canvas renders a small graphical projection
of the current wave so the author can see what they're authoring before
playing it.

The editor is gated behind `purchasedUnlock || debugEnabled` plus
the `VITE_EDITOR_UNLOCKED` env flag (default `"1"` in `.env.example`)
which currently auto-unlocks the editor on iOS while the IAP flow
stabilises in TestFlight. Set it to `"0"` for a ship build that
re-locks the editor behind the IAP.

### Community challenges (CloudKit)

iOS-only. Players publish their custom challenges to a shared CloudKit
container so other players can browse, install, play (with their own
leaderboard entries), upvote, and report inappropriate content.

**Container:** `iCloud.com.hexrain.app` (the default container for the
bundle id). The schema lives in source control at
[`cloudkit/schema.ckdb`](cloudkit/schema.ckdb); see
[`cloudkit/README.md`](cloudkit/README.md) for the `cktool` workflow.

**Record types:**
- `Progress` (private) — single record per user, JSON blob mirroring
  `hexrain.challenges.v1`. Last-write-wins by `modifiedAt`.
- `CustomChallenge` (private) — one per local custom, mirrors the
  full editor record.
- `PublishedChallenge` (public) — author's published copy. Adds
  `authorId`, `authorName` (from Game Center display name at publish),
  `version`, `status` (`approved`|`pending`|`hidden`),
  `installCount`, `playCount`, `upvoteCount`, `reportCount`.
- `Score` (public) — one row per (player, challenge); stores best
  `score`, `pct` (whole percent, 0–100; 1 means 100%, as builds up to
  1.1 wrote it), and per-player `attempts` count. Upserted on every
  run end.
- `Upvote` (public) — one row per (player, challenge). Existence = liked.
- `Report` (public) — one row per (reporter, challenge). Consumed by
  `scripts/moderator.mjs`.

**TS layers:**
- `cloudKit.ts` — Capacitor bridge mirroring `storeKit.ts` shape.
  Generic `fetchRecord` / `upsertRecord` / `queryRecords` /
  `deleteRecord` / `subscribePublished` / `onPublishedUpdated`. All
  methods are no-ops on web; iOS errors are caught and turned into
  sentinel returns (no exceptions leak to the game loop).
- `cloudSync.ts` — high-level surface used by `game.ts`.
  - **Personal sync.** `syncProgressUp()` (debounced 3 s) is fired from
    `challenges.ts:save()` and `customChallenges.ts:saveStore()` so any
    write to the local stores eventually ends up in the user's private
    DB. `pullProgressDown()` runs once on cold launch (from `main.ts`)
    and replaces local with cloud only when `cloud.modifiedAt` >
    last-synced timestamp.
  - **Publish.** `publishChallenge(custom, authorName)` runs the
    moderation check on the name, then upserts a `PublishedChallenge`
    keyed deterministically on `(authorId, sourceCustomId)` so re-publish
    bumps `version` rather than creating duplicates. `unpublishChallenge`
    deletes the public record (subscribers keep their installed copy).
  - **Browse.** `queryCommunity({ sort })` returns the public corpus
    filtered to `status == "approved"`, sorted by `publishedAt` (NEW),
    `upvoteCount` (TOP), or `installCount` (ACTIVE). The `installed`
    filter renders the player's installed list locally (with a parallel
    fetch to refresh live counts) and works offline.
  - **Play and bookmark.** Playing or bookmarking makes a local copy
    (`communityCopy`) tagged with `installedFrom: recordName` and
    `installedVersion: N`; it holds the best score and stars.
    `bookmarked` only decides whether it is on the Bookmarked shelf:
    removing a bookmark keeps the copy. A copy with no value (made before
    bookmarks) counts as bookmarked. The player's own published
    challenges can be bookmarked too, and start out not. In the private CloudKit record the
    flag rides inside the `stars` JSON, so the schema is unchanged.
    `bookmarkCommunity` moves `installCount` best-effort.
  - **Live updates.** `subscribeToInstalledUpdates()` registers a
    CKQuerySubscription on the player's bookmarked record names. On
    publish-side edits, `applyInstalledUpdate` patches the local copy
    in place — preserving local `best` / `bestPct` / `starsEarned`
    (silent auto-update with stat preservation, the model the user
    chose at planning time).
  - **Leaderboard.** `submitCommunityScore` upserts the per-player
    `Score` row (writes a new high score only when score > prev, but
    always bumps `attempts` and parent `playCount`). `topScores`
    returns the top 20 sorted by score desc.
  - **Upvote.** `upvote` / `removeUpvote` write/delete the per-player
    `Upvote` row and bump the denormalised `upvoteCount`. `hasUpvoted`
    drives the heart icon's filled state.
  - **Report.** `reportChallenge(rn, reason, note?)` writes a `Report`
    row and bumps `reportCount`.

**UI (game.ts):**
- Packs → Community (`screens/communityPacks.ts`): a shelf of My
  challenges, Bookmarked, New, Top and Popular. The last three query
  CloudKit when opened; a failed load waits for "Try again". A published
  card plays, with a bookmark toggle beside it; tapping it opens the challenge's own screen
  (`screens/singleChallenge.ts`) with like, report and share.
- Editor Home's PUBLISH button is enabled whenever the CloudKit bridge
  is available (iOS) — UPDATE when already published, plus a sibling
  UNPUBLISH button. Published rows wear a green `PUBLISHED vN` badge.
- **Leaderboard sheet** lists top 20 with `rank · player · N PLAYS · score`.
- **Report dialog** is a radio (inappropriate name / offensive content /
  unplayable / other) + 240-char optional note + SUBMIT.
- Score submission for community runs fires from `completeChallenge` +
  `endChallengeRun` whenever the played challenge has `installedFrom`.

**Moderation:**
- `src/moderation.ts` is a small client-side speed bump: bad-words
  substring match (with leetspeak normalisation), length and
  non-printable character checks. Updated word list is in source.
- `scripts/moderator.mjs` is a Node CLI talking to CloudKit Web
  Services REST API. Subcommands: `list-reports [--since 7d]`,
  `hide <recordName>`, `unhide <recordName>`, `recount-upvotes
  <recordName>`, `recount-plays <recordName>`. Setup + workflow
  documented in [`MODERATION.md`](MODERATION.md). Server-to-server
  token lives at `~/.config/hexrain/moderator-token.json` (gitignored).
- Hidden records vanish from public queries (filter on
  `status == "approved"`); they're not deleted so they can be unhidden
  if a report turns out to be a false positive.

## UI / controls

### Desktop
`A`/`←` `D`/`→` move · `Q`/`Z` `E`/`X` rotate · `Space`/`Enter` start
or restart · `P` pause.

### Mobile
- **Slider** (full width, slim pill) at the bottom: thumb position →
  player x via `setX` (direct, no lag).
- **Slide-to-rotate** anywhere on the canvas. Horizontal `dx` × `0.02`
  rad/px → `Body.setAngle`. A 22 px green dot indicator follows the
  finger. Multi-touch via `touchIdentifier`.
- **Aspect lock** — the play area locks to a portrait aspect ratio so
  ultrawide / very tall windows don't deform gameplay.

### HUD overlays

- Score / Best in the header. On iOS, tapping BEST opens the GameKit
  leaderboard sheet (pauses if a run is in progress).
- Top-of-board countdown bar while a slow/fast effect is active.
- Below the bar, while fast: `{N}X · +{pool}` running tally.
- First-appearance kind hints (per page session; cleared on reload):
  big block-cap glowing labels above the cluster (AVOID / HEAL / SLOW /
  FAST / COLLECT / SHIELD / DRONE) with the game forced to 0.5× while
  any hint cluster is on screen.
- Rotate tutorial: first 1→2 growth this session shows a horizontal
  double-headed arrow + "ROTATE" label and forces 0.25×.
- `+5`, `3X`, `+N`, `-N` floaters (rise, scale-in, fade); the fast
  bonus payout uses the **grand** profile (huge font, ease-out cubic
  pop, slow drift up).

### Cosmetic
Two-plane parallax starfield (back: `±8 px` parallax, front: `±22 px`)
that drifts downward at 6 / 18 px/s for a "moving forward" feel.

## Game Center (iOS)

Wired via `src/gameCenter.ts` ↔ `GameCenterPlugin.swift`. Authenticates
on cold launch (no-op on web). Exposes:

- Three difficulty leaderboards (`easy`, `medium`, `hard`, `hardcore`).
- A 30-achievement set (score-club, fast-multiplier, bonus payout,
  trifecta, survivor, challenge-block-completion).
- Display name (used as `authorName` when publishing community
  challenges) via `getGameCenterDisplayName()`.
- Native sheet presenters for leaderboard + achievements (tap BEST
  on the HUD or any achievement badge on the menu).

Achievements are mirrored to localStorage so the menu's polyhex badge
strip survives reinstalls; on auth `syncAchievementsFromGameCenter`
replaces the local set with the canonical Game Center one.

## Tunables

All in `game.ts`:

```
HEX_SIZE_BASE, BOARD_COLS                       layout
BASE_FALL_SPEED, MAX_FALL_SPEED, SPEED_RAMP     fall velocities
SPAWN_INTERVAL_*, SWARM_*                       cadence
DANGER_SIZE, LOSE_COMBO, STICK_INVULN_MS        lose / hit rules
SLOW_/FAST_/STICK_SLOW_BUFFER_*                 effect durations
SLOW_TIMESCALE, FAST_TIMESCALE_BASE/_STEP,
  FAST_MULTIPLIER_BASE/_STEP                    effect rates
SHIELD_/DRONE_*                                 shield + drone
DEFAULT_LATE_RAMP_* (spawn.ts), lateRamp*       endless ramp (per-snapshot)
HARDCORE_UNLOCK_SCORE                           PAINFUL difficulty unlock
ROTATE_SLIDE_SENS                               touch rotation feel
VITE_EDITOR_UNLOCKED (env)                      editor temp-unlock toggle
```
