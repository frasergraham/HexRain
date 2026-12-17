// High-level cloud sync layer.
//
// Provider-agnostic surface used by game.ts. On iOS this delegates to
// src/cloudKit.ts. On web every call is a sentinel no-op (returns null,
// false, [] etc), so the UI can compile and render the Community
// section unchanged. When a CloudKit JS / proxy implementation lands
// later it slots in here without touching the UI layer.
//
// Three responsibilities:
//   1. Personal: mirror challenge progress + custom challenges to the
//      private CloudKit DB so a wipe / new device restores them.
//   2. Public: publish, install, query, leaderboard, upvote, report
//      community challenges in the public CloudKit DB.
//   3. Live updates: keep installed copies in sync via a CKQuery
//      subscription on the published-challenge record names.

import { loadDailyProgress, mergeDailyProgress } from "./daily";
import {
  fetchRecord as nativeFetchRecord,
  fetchRecordChecked,
  getAccountStatus,
  getUserRecordName,
  isAccountReady,
  isCloudKitAvailable,
  onPublishedUpdated,
  queryRecords as nativeQueryRecords,
  subscribePublished,
  upsertRecord,
  deleteRecord,
  type CloudKitField,
  type CloudKitQueryOpts,
  type CloudKitQueryResult,
  type CloudKitRecord,
} from "./cloudKit";
import {
  isWebReadConfigured,
  webFetchRecord,
  webQueryRecords,
} from "./cloudWeb";
import {
  loadChallengeProgress,
  type ChallengeProgress,
} from "./challenges";
import {
  applyInstalledUpdate,
  clearPublishedMeta,
  findCustomByPublishedRecord,
  listCustomChallenges,
  loadCustomChallenges,
  setBookmarked,
  setPublishedMeta,
  bookmarkState,
  upsertCustomChallenge,
  type CustomChallenge,
  type CustomChallengeEffects,
  type CustomChallengeStars,
} from "./customChallenges";
import { checkName, type ModerationResult } from "./moderation";
import { challengeContentHash } from "./challengeVersion";
import { hashSeed } from "./rng";
import { clampDifficulty, clampStars } from "./validation";
import { loadString, saveJson, saveString } from "./storage";
import { STORAGE_KEYS } from "./storageKeys";
import {
  clearOverride,
  upsertOverride,
  type OfficialChallengeOverridePayload,
} from "./officialOverrides";
import {
  DIFFICULTY_SCOPES,
  clearOverride as clearEndlessOverride,
  upsertOverride as upsertEndlessOverride,
  type EndlessOverridePayload,
  type EndlessOverrideScope,
} from "./endlessBalance";

// ---------- Identity ------------------------------------------------------

export async function isCloudReady(): Promise<boolean> {
  if (!isCloudKitAvailable()) return false;
  return isAccountReady();
}

export async function cloudUserId(): Promise<string | null> {
  return getUserRecordName();
}

// True when the public corpus can be browsed/read — iOS always (via
// CKContainer.publicCloudDatabase) and web when an API token is
// configured. Used to gate the Community section visibility and the
// queryCommunity early-return.
export function isCommunityReadable(): boolean {
  return isCloudKitAvailable() || isWebReadConfigured();
}

// Read dispatch: native plugin on iOS, REST on web. cloudKit.ts no-ops
// on web (no plugin attached) so without dispatch the community list
// would be empty for web visitors. Web only has read access to the
// public DB; private-DB calls fall through to the native implementation
// (which will no-op on web — the caller already gates writes on
// isCloudReady).
async function fetchRecord(db: "private" | "public", recordName: string): Promise<CloudKitRecord | null> {
  if (db === "public" && !isCloudKitAvailable() && isWebReadConfigured()) {
    return webFetchRecord(recordName);
  }
  return nativeFetchRecord(db, recordName);
}

async function queryRecords(opts: CloudKitQueryOpts): Promise<CloudKitQueryResult> {
  if (opts.db === "public" && !isCloudKitAvailable() && isWebReadConfigured()) {
    return webQueryRecords(opts);
  }
  return nativeQueryRecords(opts);
}

// ---------- Personal (private DB) ----------------------------------------

const PROGRESS_RECORD_NAME = "progress";
const PROGRESS_RECORD_TYPE = "Progress";
const CUSTOM_RECORD_TYPE = "CustomChallenge";

let progressSyncTimer: ReturnType<typeof setTimeout> | null = null;
let progressSyncInFlight = false;
const PROGRESS_DEBOUNCE_MS = 3000;

// Schedule a background push of the local ChallengeProgress + custom
// challenges to the user's private DB. Debounced so a flurry of
// saveChallengeBest calls during a run only triggers one round-trip.
export function syncProgressUp(): void {
  if (!isCloudKitAvailable()) return;
  if (progressSyncTimer) clearTimeout(progressSyncTimer);
  progressSyncTimer = setTimeout(() => {
    progressSyncTimer = null;
    void doSyncProgressUp();
  }, PROGRESS_DEBOUNCE_MS);
}

async function doSyncProgressUp(): Promise<void> {
  if (progressSyncInFlight) return;
  if (!(await isCloudReady())) return;
  progressSyncInFlight = true;
  try {
    const progress = loadChallengeProgress();
    await upsertRecord("private", PROGRESS_RECORD_TYPE, PROGRESS_RECORD_NAME, {
      payload: JSON.stringify(progress),
      modifiedAt: Date.now(),
    });
    // Custom challenges: one record per id. We only push, never reconcile
    // deletions here — a deleted challenge is removed by the explicit
    // delete-on-cloud call from game.ts.
    for (const c of listCustomChallenges()) {
      await upsertRecord("private", CUSTOM_RECORD_TYPE, c.id, customChallengeToFields(c));
    }
  } finally {
    progressSyncInFlight = false;
  }
}

// Daily results (hexrain.daily.v1) mirror to a record of their own —
// same `Progress` type, so no schema change, but a different record
// name, so nothing about the roster progress record is touched. The
// push merges the cloud copy in first: two devices that both played
// offline each keep the other's days instead of the later one winning.
const DAILY_RECORD_NAME = "dailyProgress";
let dailySyncTimer: ReturnType<typeof setTimeout> | null = null;
let dailySyncInFlight = false;
let dailySyncDirty = false;

export function syncDailyUp(): void {
  if (!isCloudKitAvailable()) return;
  if (dailySyncTimer) clearTimeout(dailySyncTimer);
  dailySyncTimer = setTimeout(() => {
    dailySyncTimer = null;
    void doSyncDailyUp();
  }, PROGRESS_DEBOUNCE_MS);
}

async function doSyncDailyUp(): Promise<void> {
  // A result banked while a push is in flight goes out in a follow-up
  // push rather than waiting for the next run to end.
  if (dailySyncInFlight) {
    dailySyncDirty = true;
    return;
  }
  if (!(await isCloudReady())) return;
  dailySyncInFlight = true;
  try {
    // Never push without having merged the cloud copy first: a failed
    // fetch followed by a successful write would replace every other
    // device's days with this device's. The next run retries.
    if (!(await pullDailyDown())) return;
    await upsertRecord("private", PROGRESS_RECORD_TYPE, DAILY_RECORD_NAME, {
      payload: JSON.stringify(loadDailyProgress()),
      modifiedAt: Date.now(),
    });
  } finally {
    dailySyncInFlight = false;
    if (dailySyncDirty) {
      dailySyncDirty = false;
      syncDailyUp();
    }
  }
}

// False when the cloud copy could not be read (as opposed to not existing).
async function pullDailyDown(): Promise<boolean> {
  const { ok, record } = await fetchRecordChecked("private", DAILY_RECORD_NAME);
  if (!ok) return false;
  const payload = record ? stringField(record.fields["payload"]) : null;
  if (payload) mergeDailyProgress(payload);
  return true;
}

// Pull progress + custom challenges down on cold launch. Last-write-
// wins by `modifiedAt`. Runs once per cold launch from main.ts.
export async function pullProgressDown(): Promise<void> {
  if (!(await isCloudReady())) return;
  // Daily results merge rather than overwrite, so order doesn't matter.
  await pullDailyDown();
  // Progress: only overwrite local when the cloud copy is strictly newer.
  const cloud = await fetchRecord("private", PROGRESS_RECORD_NAME);
  if (cloud) {
    const cloudModified = numberField(cloud.fields["modifiedAt"]) ?? cloud.modifiedAt ?? 0;
    const localModified = readLocalProgressModified();
    if (cloudModified > localModified) {
      const payload = stringField(cloud.fields["payload"]);
      if (payload) writeLocalProgressFromCloud(payload, cloudModified);
    }
  }
  // Custom challenges: pull every record in the private store; for
  // each, if it doesn't exist locally, install it; if it does, take
  // whichever updatedAt is newer. The local upsertCustomChallenge
  // already preserves run stats, so cloud-pulled author content
  // doesn't blow away a higher local best.
  const result = await queryRecords({
    db: "private",
    recordType: CUSTOM_RECORD_TYPE,
    limit: 200,
  });
  for (const rec of result.records) {
    const remote = fieldsToCustomChallenge(rec);
    if (!remote) continue;
    const localStore = loadCustomChallenges();
    const local = localStore.challenges.find((c) => c.id === remote.id);
    if (!local || (local.updatedAt ?? 0) < remote.updatedAt) {
      upsertCustomChallenge(remote);
    }
  }
}

// We track the last "synced" modifiedAt in a tiny localStorage entry so
// repeated cold launches don't keep overwriting fresh local edits with
// stale cloud copies just because the cloud record's modifiedAt happens
// to be newer than the local file mtime (which we can't read).
const PROGRESS_LOCAL_MODIFIED_KEY = STORAGE_KEYS.cloudProgressModifiedAt;

function readLocalProgressModified(): number {
  return parseInt(loadString(PROGRESS_LOCAL_MODIFIED_KEY, "0"), 10) || 0;
}

// Exported only for tests — production callers go through pullProgressDown.
export function writeLocalProgressFromCloud(payload: string, modifiedAt: number): void {
  let parsed: ChallengeProgress | null;
  try {
    parsed = JSON.parse(payload) as ChallengeProgress;
  } catch {
    return; // malformed cloud payload
  }
  if (!parsed || parsed.v !== 1) return;
  saveJson(STORAGE_KEYS.challengeProgress, parsed);
  saveString(PROGRESS_LOCAL_MODIFIED_KEY, String(modifiedAt));
}

// ---------- Public (community) -------------------------------------------

const PUBLISHED_RECORD_TYPE = "PublishedChallenge";
const SCORE_RECORD_TYPE = "Score";
const UPVOTE_RECORD_TYPE = "Upvote";
const REPORT_RECORD_TYPE = "Report";
const OFFICIAL_OVERRIDE_RECORD_TYPE = "OfficialChallengeOverride";
const ENDLESS_BALANCE_RECORD_TYPE = "EndlessBalanceOverride";

export type CommunitySort = "newest" | "topVoted" | "mostPlayed";

export interface PublishedChallenge {
  recordName: string;
  name: string;
  authorId: string;
  authorName: string;
  difficulty: 1 | 2 | 3 | 4 | 5;
  seed: number;
  effects: CustomChallengeEffects;
  waves: string[];
  stars: CustomChallengeStars;
  version: number;
  publishedAt: number;
  updatedAt: number;
  status: "approved" | "pending" | "hidden";
  reportCount: number;
  upvoteCount: number;
  installCount: number;
  /** Total attempts (run completes + deaths) across all players.
   *  Denormalised — authoritative count is `sum(attempts)` over the
   *  Score rows. Bumped from submitCommunityScore. */
  playCount: number;
  sourceCustomId: string;
}

export interface PublishResult {
  ok: boolean;
  published?: PublishedChallenge;
  moderation?: ModerationResult;
  error?: string;
}

// Publish (or re-publish) a custom challenge to the public DB. The
// public record name is deterministic per (authorId, sourceCustomId)
// so a re-publish updates the same row instead of creating duplicates.
export async function publishChallenge(
  custom: CustomChallenge,
  authorName: string,
): Promise<PublishResult> {
  const moderation = checkName(custom.name);
  if (!moderation.ok) return { ok: false, moderation };
  if (!(await isCloudReady())) return { ok: false, error: "iCloud not available" };
  const authorId = await getUserRecordName();
  if (!authorId) return { ok: false, error: "Could not resolve iCloud user" };

  const recordName = custom.publishedRecordName ?? makePublishedRecordName(authorId, custom.id);
  const previousVersion = custom.publishedVersion ?? 0;
  const now = Date.now();
  const version = previousVersion + 1;

  const fields: Record<string, CloudKitField> = {
    name: custom.name,
    authorId,
    authorName: authorName || "Anonymous",
    difficulty: custom.difficulty,
    seed: custom.seed,
    effects: JSON.stringify(custom.effects),
    waves: custom.waves,
    stars: JSON.stringify(custom.stars),
    version,
    publishedAt: previousVersion === 0 ? now : (custom.publishedVersion ? Date.now() - 1 : now),
    updatedAt: now,
    status: "approved",
    sourceCustomId: custom.id,
  };

  const upserted = await upsertRecord("public", PUBLISHED_RECORD_TYPE, recordName, fields);
  if (!upserted) return { ok: false, error: "Publish failed" };
  // Stamp the content hash that matches what we just sent up. The
  // intro screen compares this against the live local content hash
  // to detect "in-progress draft" state and gates the leaderboard
  // panel + score submission accordingly.
  const contentHash = challengeContentHash({ waves: custom.waves, effects: custom.effects });
  setPublishedMeta(custom.id, recordName, version, contentHash);
  const published = recordToPublished(upserted);
  return published
    ? { ok: true, published }
    : { ok: true };
}

export async function unpublishChallenge(custom: CustomChallenge): Promise<boolean> {
  if (!custom.publishedRecordName) return true;
  if (!(await isCloudReady())) return false;
  const ok = await deleteRecord("public", custom.publishedRecordName);
  if (ok) clearPublishedMeta(custom.id);
  return ok;
}

// Delete the user's private-DB mirror of a custom challenge. Called
// from the local delete path so a swipe-delete (or uninstall) on
// device A doesn't get re-hydrated by `pullProgressDown` on the next
// cold launch. Best-effort and silent — the local store is the
// authority; cloud cleanup is a follow-up.
export function deleteCustomChallengeCloud(id: string): void {
  if (!isCloudKitAvailable()) return;
  void deleteRecord("private", id);
}

export interface CommunityQueryOpts {
  sort: CommunitySort;
  limit?: number;
  cursor?: string | null;
}

export interface CommunityQueryResult {
  challenges: PublishedChallenge[];
  cursor: string | null;
}

export async function queryCommunity(opts: CommunityQueryOpts): Promise<CommunityQueryResult> {
  if (!isCommunityReadable()) return { challenges: [], cursor: null };
  const sortField =
    opts.sort === "newest" ? "publishedAt"
    : opts.sort === "topVoted" ? "upvoteCount"
    : "installCount";
  const result = await queryRecords({
    db: "public",
    recordType: PUBLISHED_RECORD_TYPE,
    predicate: 'status == "approved"',
    sortBy: { field: sortField, ascending: false },
    limit: opts.limit ?? 30,
    cursor: opts.cursor ?? null,
  });
  return {
    challenges: result.records.map(recordToPublished).filter((p): p is PublishedChallenge => p !== null),
    cursor: result.cursor,
  };
}

// Fetch a single PublishedChallenge by record name. Returns null if
// the challenge doesn't exist, has been hidden, or the network fails.
// Used by the deep-link single-challenge view.
export async function fetchCommunityChallenge(recordName: string): Promise<PublishedChallenge | null> {
  if (!isCommunityReadable()) return null;
  const rec = await fetchRecord("public", recordName);
  if (!rec) return null;
  return recordToPublished(rec);
}

// The player's local copy of a community challenge, made on first play or
// bookmark. A run needs one: it holds the best score and stars, and names
// the leaderboard. Your own published challenge uses the original.
export function communityCopy(p: PublishedChallenge): CustomChallenge {
  const content = {
    name: p.name,
    difficulty: p.difficulty,
    seed: p.seed,
    effects: { ...p.effects },
    waves: [...p.waves],
    stars: { ...p.stars },
    installedVersion: p.version,
    installedAuthorName: p.authorName,
  };
  const existing = findCustomByPublishedRecord(p.recordName);
  if (!existing) {
    return upsertCustomChallenge({
      ...content,
      id: `custom:installed:${p.recordName}`,
      createdAt: Date.now(),
      updatedAt: Date.now(),
      best: 0,
      bestPct: 0,
      starsEarned: 0,
      installedFrom: p.recordName,
      bookmarked: false,
    });
  }
  if (existing.publishedRecordName || p.version <= (existing.installedVersion ?? 0)) return existing;
  applyInstalledUpdate(p.recordName, content);
  return findCustomByPublishedRecord(p.recordName) ?? existing;
}

// Put a challenge on the Bookmarked shelf or take it off. The copy and its
// best score stay either way. The public count (`installCount`) follows
// best-effort.
export function bookmarkCommunity(copy: CustomChallenge, on: boolean): void {
  const recordName = copy.publishedRecordName ?? copy.installedFrom;
  if (!recordName || copy.bookmarked === on) return;
  setBookmarked(copy.id, on);
  void (async () => {
    await refreshSubscriptions();
    const rec = await fetchRecord("public", recordName);
    if (!rec) return;
    const count = numberField(rec.fields["installCount"]) ?? 0;
    await bumpField("public", recordName, "installCount", Math.max(0, count + (on ? 1 : -1)));
  })().catch((err) => console.warn("[community] bookmark sync failed:", err));
}

// ---------- Official challenge overrides ---------------------------------

// Pull the full set of OfficialChallengeOverride records on cold launch.
// The corpus is small (one record per overridden roster id, typically
// well under 30) so we fetch unfiltered and reconcile client-side:
//   - status == "live"     → upsert into the local override store
//   - status == "retired"  → clear any local cache for that id
//   - status == "draft"    → ignored (admin work-in-progress)
//
// No-op when no community read path exists. Doesn't require an iCloud
// account — overrides live in the public DB and are world-readable.
export async function pullOfficialOverrides(): Promise<void> {
  if (!isCommunityReadable()) return;
  const result = await queryRecords({
    db: "public",
    recordType: OFFICIAL_OVERRIDE_RECORD_TYPE,
    limit: 100,
  });
  for (const rec of result.records) {
    const status = stringField(rec.fields["status"]) ?? "draft";
    const challengeId = stringField(rec.fields["challengeId"]);
    if (!challengeId) continue;
    if (status === "retired") {
      clearOverride(challengeId);
      continue;
    }
    if (status !== "live") continue;
    const payload = recordToOverridePayload(rec);
    if (!payload) continue;
    upsertOverride(payload);
  }
}

function recordToOverridePayload(rec: CloudKitRecord): OfficialChallengeOverridePayload | null {
  const challengeId = stringField(rec.fields["challengeId"]);
  if (!challengeId) return null;
  const name = stringField(rec.fields["name"]);
  if (!name) return null;
  const difficulty = clampDifficulty(numberField(rec.fields["difficulty"]) ?? 3);
  const waves = decodeWaves(rec.fields["waves"]);
  if (waves.length === 0) return null;
  const version = numberField(rec.fields["version"]) ?? 1;
  const updatedAt = numberField(rec.fields["updatedAt"]) ?? rec.modifiedAt ?? Date.now();
  const note = stringField(rec.fields["note"]) ?? undefined;

  // effects + stars are JSON-encoded the same way they are on
  // PublishedChallenge. Empty/malformed → omit (caller treats absent
  // effects as "use roster defaults", absent stars as "recompute").
  const effectsRaw = stringField(rec.fields["effects"]);
  let effects: OfficialChallengeOverridePayload["effects"] | undefined;
  if (effectsRaw) {
    try {
      const parsed = JSON.parse(effectsRaw) as OfficialChallengeOverridePayload["effects"];
      if (parsed && typeof parsed === "object") effects = parsed;
    } catch { /* fall through */ }
  }

  const starsRaw = stringField(rec.fields["stars"]);
  let stars: OfficialChallengeOverridePayload["stars"] | undefined;
  if (starsRaw) {
    try {
      const parsed = JSON.parse(starsRaw) as { one?: number; two?: number; three?: number };
      if (parsed && typeof parsed.one === "number" && typeof parsed.two === "number" && typeof parsed.three === "number") {
        stars = { one: parsed.one, two: parsed.two, three: parsed.three };
      }
    } catch { /* fall through */ }
  }

  return {
    challengeId,
    name,
    difficulty,
    effects,
    waves,
    stars,
    version,
    updatedAt,
    note,
  };
}

// ---------- Endless balance overrides ------------------------------------

// Pull EndlessBalanceOverride records on cold launch. Mirrors
// pullOfficialOverrides — small corpus (≤ 5 records, one per scope),
// fetched unfiltered, reconciled client-side by status.
//
// status semantics:
//   - "live"    → upsert into the local store
//   - "retired" → clear any local cache for that scope
//   - "draft"   → ignored
//
// Public DB, world-readable — works on web with VITE_CLOUDKIT_API_TOKEN
// configured, no iCloud account required.
export async function pullEndlessBalanceConfig(): Promise<void> {
  if (!isCommunityReadable()) return;
  // Best-effort: a CloudKit hiccup or a missing record type (schema
  // not yet deployed) must not reject Promise.all in main.ts and
  // block subscribeToInstalledUpdates. Log + carry on.
  try {
    const result = await queryRecords({
      db: "public",
      recordType: ENDLESS_BALANCE_RECORD_TYPE,
      limit: 10,
    });
    for (const rec of result.records) {
      const status = stringField(rec.fields["status"]) ?? "draft";
      const scope = stringField(rec.fields["scope"]);
      if (!scope || !isValidEndlessScope(scope)) continue;
      if (status === "retired") {
        clearEndlessOverride(scope);
        continue;
      }
      if (status !== "live") continue;
      const payload = recordToEndlessPayload(rec, scope);
      if (!payload) continue;
      upsertEndlessOverride(payload);
    }
  } catch (err) {
    console.warn("endlessBalance: pull failed", err);
  }
}

function isValidEndlessScope(s: string): s is EndlessOverrideScope {
  return s === "global" || (DIFFICULTY_SCOPES as readonly string[]).includes(s);
}

function recordToEndlessPayload(
  rec: CloudKitRecord,
  scope: EndlessOverrideScope,
): EndlessOverridePayload | null {
  const version = numberField(rec.fields["version"]) ?? 1;
  // Refuse to synthesise a timestamp: falling back to Date.now() means
  // the freshly-minted "now" beats whatever's in localStorage on every
  // cold launch, triggering wasted upserts. If the record genuinely
  // lacks both updatedAt and modifiedAt the publisher messed up — skip.
  const updatedAt = numberField(rec.fields["updatedAt"]) ?? rec.modifiedAt;
  if (typeof updatedAt !== "number" || !Number.isFinite(updatedAt)) {
    console.warn(`endlessBalance: ${rec.recordName} missing updatedAt + modifiedAt, skipping`);
    return null;
  }
  const note = stringField(rec.fields["note"]) ?? undefined;

  const configRaw = stringField(rec.fields["config"]);
  let config: EndlessOverridePayload["config"];
  if (configRaw) {
    try {
      const parsed = JSON.parse(configRaw) as EndlessOverridePayload["config"];
      if (parsed && typeof parsed === "object") config = parsed;
    } catch { /* fall through */ }
  }

  const globalRaw = stringField(rec.fields["global"]);
  let global: EndlessOverridePayload["global"];
  if (globalRaw) {
    try {
      const parsed = JSON.parse(globalRaw) as EndlessOverridePayload["global"];
      if (parsed && typeof parsed === "object") global = parsed;
    } catch { /* fall through */ }
  }

  return { scope, config, global, version, updatedAt, note };
}

// ---------- Leaderboard --------------------------------------------------

export interface CommunityScore {
  recordName: string;
  challengeKey: string;
  challengeVersion: number;
  /** Legacy: present for community rows that still carry the
   *  `challengeRef` REFERENCE field. Empty string for official rows
   *  (which key by `challengeKey` only). */
  challengeRecordName: string;
  playerId: string;
  playerName: string;
  score: number;
  /** Whole percent of the challenge reached, 0..100. */
  pct: number;
  recordedAt: number;
  /** How many runs this player has logged on this challenge. Bumped
   *  on every submitChallengeScore call; the leaderboard surfaces it
   *  as "· N plays" next to the player's best score. */
  attempts: number;
}

export const SCORE_TOP_N = 10;

// `Score.pct` is INT64, so it holds a whole percent. Builds up to 1.1
// wrote the 0..1 fraction instead, where a finished run is 1; those rows
// (and players still on those builds) mean 1 stays reserved for "100%".
// A run that got 1% of the way is therefore written as 0.
export function encodeScorePct(fraction: number): number {
  const whole = Math.floor(Math.max(0, Math.min(1, fraction)) * 100 + 1e-9);
  return whole === 1 ? 0 : whole;
}

export function decodeScorePct(stored: number): number {
  return stored <= 1 ? Math.round(Math.max(0, stored) * 100) : Math.min(100, Math.round(stored));
}

// Top-10 cap: at most this many `Score` rows live per (challengeKey,
// challengeVersion) tuple. Getting on the leaderboard is itself an
// achievement — runs that don't make the cut bump the parent's
// playCount but write no Score row.
const SCORE_CAP = SCORE_TOP_N;

// Build the deterministic per-(player, challengeKey, version) record
// name. Including the version in the key means a content bump produces
// a *new* row name; old-version scores become orphaned for the purge
// job to sweep up rather than silently shadowed by the new version.
function makeScoreRecordName(playerId: string, challengeKey: string, version: number): string {
  return `score-${shortHash(playerId)}-${shortHash(challengeKey)}-v${Math.max(1, Math.round(version))}`;
}

// Score → leaderboard row decoder. Tolerates both the new
// `challengeKey`/`challengeVersion` shape and the legacy
// `challengeRef`-only shape so a backfill-in-progress Score table
// keeps reading cleanly.
function decodeChallengeRefName(rec: CloudKitRecord): string {
  const ref = rec.fields["challengeRef"];
  if (typeof ref === "object" && ref && "recordName" in ref) {
    return (ref as { recordName: string }).recordName;
  }
  return stringField(ref as CloudKitField | undefined) ?? "";
}

// Submit a score for any kind of challenge — community ("pub:<rn>")
// or official ("off:<id>"). Top-10 cap is enforced here:
//
//   1. Read the current top SCORE_CAP for this (key, version).
//   2. If we're already in the table, only upsert when our new score
//      is higher; bump attempts unconditionally.
//   3. If we're NOT in the table:
//        - score above the worst in-table → upsert + delete the
//          displaced row (fewer rows means cheaper queries).
//        - score below or equal to the worst → skip the upsert. The
//          parent's playCount bumps regardless so totals stay honest.
//
// `challengeRecordName` is optional — present only for community
// challenges where we want the parent record's `playCount` denorm
// to bump. Official challenges pass undefined.
export async function submitChallengeScore(
  challengeKey: string,
  challengeVersion: number,
  playerName: string,
  score: number,
  pct: number,
  challengeRecordName?: string,
): Promise<void> {
  if (!(await isCloudReady())) return;
  const playerId = await getUserRecordName();
  if (!playerId) return;

  const recordName = makeScoreRecordName(playerId, challengeKey, challengeVersion);
  const existing = await fetchRecord("public", recordName);
  const prevScore = existing ? (numberField(existing.fields["score"]) ?? 0) : 0;
  const prevPct = existing ? decodeScorePct(numberField(existing.fields["pct"]) ?? 0) : 0;
  const prevAttempts = existing ? (numberField(existing.fields["attempts"]) ?? 0) : 0;
  const newScoreRaw = Math.max(0, Math.round(score));
  const newPctRaw = encodeScorePct(pct);

  // Always bump the parent's playCount, even when this run doesn't
  // earn a `Score` row — it's a lifetime attempt counter, not a
  // leaderboard row count.
  if (challengeRecordName) {
    const challenge = await fetchRecord("public", challengeRecordName);
    if (challenge) {
      const cur = numberField(challenge.fields["playCount"]) ?? 0;
      void bumpField("public", challengeRecordName, "playCount", cur + 1);
    }
  }

  // Existing in-table row: keep updating it. New scores only ever
  // raise the player's score; attempts always tick up.
  if (existing) {
    const isBest = newScoreRaw > prevScore;
    const fields: Record<string, CloudKitField> = {
      challengeKey,
      challengeVersion: Math.max(1, Math.round(challengeVersion)),
      playerId,
      playerName: playerName || "Anonymous",
      score: isBest ? newScoreRaw : prevScore,
      pct: isBest ? newPctRaw : prevPct,
      recordedAt: Date.now(),
      attempts: prevAttempts + 1,
    };
    if (challengeRecordName) {
      fields["challengeRef"] = { recordName: challengeRecordName, action: "deleteSelf" };
    }
    await upsertRecord("public", SCORE_RECORD_TYPE, recordName, fields);
    return;
  }

  // No existing row → consult the current top to decide whether this
  // run earns a slot. We over-fetch by one (CAP+1) so we can both
  // count and identify the displaced row in a single round-trip.
  const top = await topScoresByKey(challengeKey, challengeVersion, SCORE_CAP + 1);
  if (top.length >= SCORE_CAP) {
    const worst = top[SCORE_CAP - 1]!;
    if (newScoreRaw <= worst.score) {
      // Below the cut. Parent count already bumped above; no Score
      // row written.
      return;
    }
    // We made the cut — evict the worst row to keep the table at CAP.
    // Fire-and-forget: even if the delete races and fails, the next
    // submitter (or the moderator's purge job) will clean up.
    void deleteRecord("public", worst.recordName);
  }

  const fields: Record<string, CloudKitField> = {
    challengeKey,
    challengeVersion: Math.max(1, Math.round(challengeVersion)),
    playerId,
    playerName: playerName || "Anonymous",
    score: newScoreRaw,
    pct: newPctRaw,
    recordedAt: Date.now(),
    attempts: 1,
  };
  if (challengeRecordName) {
    fields["challengeRef"] = { recordName: challengeRecordName, action: "deleteSelf" };
  }
  await upsertRecord("public", SCORE_RECORD_TYPE, recordName, fields);
}

// Thin compat shim so existing community-only call sites don't have
// to be rewritten in the same change. Computes the new-style key from
// the published-challenge record name and forwards.
export async function submitCommunityScore(
  challengeRecordName: string,
  playerName: string,
  score: number,
  pct: number,
  challengeVersion = 1,
): Promise<void> {
  return submitChallengeScore(
    `pub:${challengeRecordName}`,
    challengeVersion,
    playerName,
    score,
    pct,
    challengeRecordName,
  );
}

// Query the top-N rows for a given (challengeKey, version). Filters
// by version at query time so a content edit hides stale rows
// immediately even before the moderator purge job has run.
export async function topScoresByKey(
  challengeKey: string,
  challengeVersion: number,
  limit = SCORE_TOP_N,
): Promise<CommunityScore[]> {
  if (!isCommunityReadable()) return [];
  const v = Math.max(1, Math.round(challengeVersion));
  const result = await queryRecords({
    db: "public",
    recordType: SCORE_RECORD_TYPE,
    predicate: `challengeKey == "${challengeKey}" AND challengeVersion == ${v}`,
    sortBy: { field: "score", ascending: false },
    limit,
  });
  return result.records
    .map(recordToScore)
    .filter((s): s is CommunityScore => s !== null);
}

// Legacy entry point kept for any caller that still uses the
// recordName-keyed API. Resolves to the current published version
// via the parent record (best-effort) so old code paths still see
// fresh rows. Prefer `topScoresByKey` for new call sites.
export async function topScores(
  challengeRecordName: string,
  limit = SCORE_TOP_N,
): Promise<CommunityScore[]> {
  if (!isCommunityReadable()) return [];
  const parent = await fetchRecord("public", challengeRecordName);
  const version = parent ? (numberField(parent.fields["version"]) ?? 1) : 1;
  return topScoresByKey(`pub:${challengeRecordName}`, version, limit);
}

// ---------- Upvote -------------------------------------------------------

export async function upvote(challengeRecordName: string): Promise<boolean> {
  if (!(await isCloudReady())) return false;
  const playerId = await getUserRecordName();
  if (!playerId) return false;
  const recordName = `upvote-${shortHash(playerId)}-${shortHash(challengeRecordName)}`;
  const existing = await fetchRecord("public", recordName);
  if (existing) return true; // already voted
  await upsertRecord("public", UPVOTE_RECORD_TYPE, recordName, {
    challengeRef: { recordName: challengeRecordName, action: "deleteSelf" },
    playerId,
  });
  // Best-effort denorm bump on the parent record. Authoritative count
  // lives in the Upvote rows; the moderator script has a recount-upvotes
  // command for when this drifts.
  const challenge = await fetchRecord("public", challengeRecordName);
  if (challenge) {
    const cur = numberField(challenge.fields["upvoteCount"]) ?? 0;
    void bumpField("public", challengeRecordName, "upvoteCount", cur + 1);
  }
  return true;
}

export async function removeUpvote(challengeRecordName: string): Promise<boolean> {
  if (!(await isCloudReady())) return false;
  const playerId = await getUserRecordName();
  if (!playerId) return false;
  const recordName = `upvote-${shortHash(playerId)}-${shortHash(challengeRecordName)}`;
  const ok = await deleteRecord("public", recordName);
  if (!ok) return false;
  const challenge = await fetchRecord("public", challengeRecordName);
  if (challenge) {
    const cur = numberField(challenge.fields["upvoteCount"]) ?? 0;
    void bumpField("public", challengeRecordName, "upvoteCount", Math.max(0, cur - 1));
  }
  return true;
}

export async function hasUpvoted(challengeRecordName: string): Promise<boolean> {
  if (!(await isCloudReady())) return false;
  const playerId = await getUserRecordName();
  if (!playerId) return false;
  const recordName = `upvote-${shortHash(playerId)}-${shortHash(challengeRecordName)}`;
  const r = await fetchRecord("public", recordName);
  return r !== null;
}

// ---------- Report -------------------------------------------------------

export type ReportReason =
  | "inappropriate_name"
  | "unplayable"
  | "offensive_content"
  | "other";

export async function reportChallenge(
  challengeRecordName: string,
  reason: ReportReason,
  note?: string,
): Promise<boolean> {
  if (!(await isCloudReady())) return false;
  const reporterId = await getUserRecordName();
  if (!reporterId) return false;
  // One report per (reporter, challenge). Re-reporting overwrites the
  // existing record (newer reason wins) so the report queue isn't spammed.
  const recordName = `report-${shortHash(reporterId)}-${shortHash(challengeRecordName)}`;
  await upsertRecord("public", REPORT_RECORD_TYPE, recordName, {
    challengeRef: { recordName: challengeRecordName, action: "none" },
    reporterId,
    reason,
    note: note ? note.slice(0, 240) : "",
    reportedAt: Date.now(),
  });
  // Bump the denormalised count so the moderator script can sort.
  const challenge = await fetchRecord("public", challengeRecordName);
  if (challenge) {
    const cur = numberField(challenge.fields["reportCount"]) ?? 0;
    void bumpField("public", challengeRecordName, "reportCount", cur + 1);
  }
  return true;
}

// ---------- Subscription / live updates ----------------------------------

let subscriptionInitialised = false;

export async function subscribeToInstalledUpdates(): Promise<void> {
  if (!isCloudKitAvailable()) return;
  if (!subscriptionInitialised) {
    subscriptionInitialised = true;
    onPublishedUpdated((record) => {
      const local = findCustomByPublishedRecord(record.recordName);
      if (!local || !local.installedFrom) return;
      const patch = recordToPublished(record);
      if (!patch) return;
      applyInstalledUpdate(record.recordName, {
        name: patch.name,
        difficulty: patch.difficulty,
        seed: patch.seed,
        effects: patch.effects,
        waves: patch.waves,
        stars: patch.stars,
        installedVersion: patch.version,
        installedAuthorName: patch.authorName,
      });
    });
  }
  await refreshSubscriptions();
}

async function refreshSubscriptions(): Promise<void> {
  // Bookmarked copies follow the author's edits in the background; the
  // others catch up when next played (communityCopy).
  const installed = listCustomChallenges()
    .filter((c) => c.bookmarked)
    .map((c) => c.installedFrom)
    .filter((rn): rn is string => typeof rn === "string" && rn.length > 0);
  await subscribePublished(installed);
}

// ---------- Helpers ------------------------------------------------------

function makePublishedRecordName(authorId: string, sourceCustomId: string): string {
  return `pub-${shortHash(authorId)}-${shortHash(sourceCustomId)}`;
}

// Quick non-cryptographic hash → short base-36 string. CloudKit record
// names allow [A-Za-z0-9_-] up to 255 chars; we just need stable
// readable per-(author, custom) identifiers. Uses the canonical FNV-1a
// hash in rng.ts so we don't carry three copies of it across the repo.
function shortHash(input: string): string {
  return hashSeed(input).toString(36);
}

// Exported for tests.
export function customChallengeToFields(c: CustomChallenge): Record<string, CloudKitField> {
  return {
    name: c.name,
    seed: c.seed,
    difficulty: c.difficulty,
    effects: JSON.stringify(c.effects),
    // `bookmarked` rides in this JSON: production CloudKit rejects a field
    // its schema doesn't have, and older builds ignore the extra key.
    stars: JSON.stringify({ ...c.stars, bookmarked: bookmarkState(c) }),
    waves: c.waves,
    createdAt: c.createdAt,
    updatedAt: c.updatedAt,
    best: c.best,
    bestPct: c.bestPct,
    starsEarned: c.starsEarned,
    remixedFrom: c.remixedFrom ?? "",
    publishedRecordName: c.publishedRecordName ?? "",
    publishedVersion: c.publishedVersion ?? 0,
    publishedContentHash: c.publishedContentHash ?? 0,
    installedFrom: c.installedFrom ?? "",
    installedVersion: c.installedVersion ?? 0,
    installedAuthorName: c.installedAuthorName ?? "",
  };
}

// Shared decoders for the JSON-encoded sub-objects on both record
// types (effects + stars). Tolerates missing / malformed JSON by
// returning the per-field defaults.
function decodeEffects(raw: string | null): CustomChallengeEffects {
  let parsed: Partial<CustomChallengeEffects> = {};
  if (raw) {
    try { parsed = JSON.parse(raw) as Partial<CustomChallengeEffects>; } catch { /* fall back */ }
  }
  return {
    slowDuration: parsed.slowDuration ?? 5,
    fastDuration: parsed.fastDuration ?? 5,
    shieldDuration: parsed.shieldDuration ?? 10,
    droneDuration: parsed.droneDuration ?? 10,
    dangerSize: parsed.dangerSize ?? 7,
  };
}

function decodeStars(raw: string | null): CustomChallengeStars {
  let parsed: Partial<CustomChallengeStars> = {};
  if (raw) {
    try { parsed = JSON.parse(raw) as Partial<CustomChallengeStars>; } catch { /* fall back */ }
  }
  return { one: parsed.one ?? 1, two: parsed.two ?? 2, three: parsed.three ?? 3 };
}

function decodeWaves(raw: CloudKitField | undefined): string[] {
  return Array.isArray(raw) ? (raw as unknown[]).filter((w): w is string => typeof w === "string") : [];
}

// Exported for tests.
export function fieldsToCustomChallenge(rec: CloudKitRecord): CustomChallenge | null {
  const publishedRecordName = stringField(rec.fields["publishedRecordName"]) || undefined;
  const installedFrom = stringField(rec.fields["installedFrom"]) || undefined;
  const flag = /"bookmarked":(true|false)/.exec(stringField(rec.fields["stars"]) ?? "")?.[1];
  return {
    id: rec.recordName,
    name: stringField(rec.fields["name"]) ?? "Untitled",
    seed: numberField(rec.fields["seed"]) ?? 0,
    difficulty: clampDifficulty(numberField(rec.fields["difficulty"]) ?? 3),
    effects: decodeEffects(stringField(rec.fields["effects"])),
    stars: decodeStars(stringField(rec.fields["stars"])),
    waves: decodeWaves(rec.fields["waves"]),
    createdAt: numberField(rec.fields["createdAt"]) ?? Date.now(),
    updatedAt: numberField(rec.fields["updatedAt"]) ?? Date.now(),
    best: numberField(rec.fields["best"]) ?? 0,
    bestPct: numberField(rec.fields["bestPct"]) ?? 0,
    starsEarned: clampStars(numberField(rec.fields["starsEarned"]) ?? 0),
    remixedFrom: stringField(rec.fields["remixedFrom"]) || undefined,
    publishedRecordName,
    publishedVersion: numberField(rec.fields["publishedVersion"]) || undefined,
    publishedContentHash: numberField(rec.fields["publishedContentHash"]) || undefined,
    installedFrom,
    installedVersion: numberField(rec.fields["installedVersion"]) || undefined,
    installedAuthorName: stringField(rec.fields["installedAuthorName"]) || undefined,
    bookmarked: bookmarkState({
      publishedRecordName, installedFrom, bookmarked: flag === undefined ? undefined : flag === "true",
    }),
  };
}

function recordToPublished(rec: CloudKitRecord): PublishedChallenge | null {
  return {
    recordName: rec.recordName,
    name: stringField(rec.fields["name"]) ?? "Untitled",
    authorId: stringField(rec.fields["authorId"]) ?? "",
    authorName: stringField(rec.fields["authorName"]) ?? "Anonymous",
    difficulty: clampDifficulty(numberField(rec.fields["difficulty"]) ?? 3),
    seed: numberField(rec.fields["seed"]) ?? 0,
    effects: decodeEffects(stringField(rec.fields["effects"])),
    waves: decodeWaves(rec.fields["waves"]),
    stars: decodeStars(stringField(rec.fields["stars"])),
    version: numberField(rec.fields["version"]) ?? 1,
    publishedAt: numberField(rec.fields["publishedAt"]) ?? rec.createdAt ?? Date.now(),
    updatedAt: numberField(rec.fields["updatedAt"]) ?? rec.modifiedAt ?? Date.now(),
    status: (stringField(rec.fields["status"]) as PublishedChallenge["status"]) ?? "approved",
    reportCount: numberField(rec.fields["reportCount"]) ?? 0,
    upvoteCount: numberField(rec.fields["upvoteCount"]) ?? 0,
    installCount: numberField(rec.fields["installCount"]) ?? 0,
    playCount: numberField(rec.fields["playCount"]) ?? 0,
    sourceCustomId: stringField(rec.fields["sourceCustomId"]) ?? "",
  };
}

function recordToScore(rec: CloudKitRecord): CommunityScore | null {
  try {
    const challengeRecordName = decodeChallengeRefName(rec);
    let challengeKey = stringField(rec.fields["challengeKey"]) ?? "";
    if (!challengeKey && challengeRecordName) {
      // Legacy row written before the schema migration — synthesise
      // the new-style key so the unified query path still works.
      challengeKey = `pub:${challengeRecordName}`;
    }
    return {
      recordName: rec.recordName,
      challengeKey,
      challengeVersion: numberField(rec.fields["challengeVersion"]) ?? 1,
      challengeRecordName,
      playerId: stringField(rec.fields["playerId"]) ?? "",
      playerName: stringField(rec.fields["playerName"]) ?? "Anonymous",
      score: numberField(rec.fields["score"]) ?? 0,
      pct: decodeScorePct(numberField(rec.fields["pct"]) ?? 0),
      recordedAt: numberField(rec.fields["recordedAt"]) ?? rec.modifiedAt ?? 0,
      attempts: numberField(rec.fields["attempts"]) ?? 1,
    };
  } catch {
    return null;
  }
}

async function bumpField(
  db: "private" | "public",
  recordName: string,
  field: string,
  value: number,
): Promise<void> {
  const existing = await fetchRecord(db, recordName);
  if (!existing) return;
  await upsertRecord(db, existing.recordType, recordName, {
    ...existing.fields,
    [field]: value,
  });
}

function stringField(v: CloudKitField | undefined): string | null {
  return typeof v === "string" ? v : null;
}

function numberField(v: CloudKitField | undefined): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

// clampDifficulty / clampStars live in src/validation.ts (shared with
// customChallenges.ts).

// Re-export so callers can do an account-status check without also
// pulling cloudKit.ts (keeps the import surface narrow).
export { getAccountStatus };
