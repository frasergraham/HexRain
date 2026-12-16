// Packs → Community. The same shape as the official packs: a shelf of
// tiles, the picked one open below it as a grid of cards. Two tiles are
// the player's own (Mine, Bookmarked); the others are ways of browsing
// what people have published.
//
// Pure render — Game owns the browse list's load lifecycle.

import { bookmarkGlyph, IOS_SHARE_GLYPH_SVG } from "../components/icons";
import { renderCard, renderCardScore, renderDot, renderMark, renderShelfTile, type CardProgress } from "../components/packParts";
import { escapeHtml } from "../escape";
import { challengeContentHash } from "../../challengeVersion";
import type { CommunitySort, PublishedChallenge } from "../../cloudSync";
import type { CustomChallenge } from "../../customChallenges";

export type CommunityShelf = "mine" | "bookmarked" | CommunitySort;

const BROWSE: ReadonlyArray<{ id: CommunitySort; name: string; sub: string }> = [
  { id: "newest", name: "New", sub: "Latest from players" },
  { id: "topVoted", name: "Top", sub: "Most liked" },
  { id: "mostPlayed", name: "Popular", sub: "Most played" },
];

export function isBrowseShelf(s: CommunityShelf): s is CommunitySort {
  return BROWSE.some((b) => b.id === s);
}

/** The saved shelf if it can be shown, else the player's own challenges
 *  when they have some, else what's new. */
export function pickCommunityShelf(saved: string, readable: boolean, hasAuthored: boolean): CommunityShelf {
  if (saved === "mine" || saved === "bookmarked") return saved;
  if (!readable) return "mine";
  return BROWSE.find((b) => b.id === saved)?.id ?? (hasAuthored ? "mine" : "newest");
}

export interface CommunityPacksProps {
  shelf: CommunityShelf;
  editorUnlocked: boolean;
  /** Whether published challenges can be reached (iOS plugin or web token). */
  readable: boolean;
  authored: CustomChallenge[];
  bookmarked: CustomChallenge[];
  /** Local copies of published challenges by record name: played,
   *  bookmarked, or the player's own. */
  copies: ReadonlyMap<string, CustomChallenge>;
  /** The browse list for `shelf`, when it is a browse shelf. */
  browse: { loaded: boolean; error: boolean; challenges: PublishedChallenge[] };
}

export function customProgress(c: CustomChallenge): CardProgress {
  return { best: c.best, bestPct: c.bestPct, stars: c.starsEarned, done: c.starsEarned > 0 || c.bestPct >= 100 };
}

export function renderCommunityPacks(props: CommunityPacksProps): string {
  const { shelf } = props;
  const tiles = [
    ownTile("mine", "My challenges", props.editorUnlocked ? "Made by you" : "Locked", props.authored, shelf, !props.editorUnlocked),
    ownTile("bookmarked", "Bookmarked", "Kept for later", props.bookmarked, shelf, false),
    ...(props.readable ? BROWSE.map((b) => tile(b.id, b.name, b.sub, shelf, "", "Browse")) : []),
  ].join("");

  return `
    <div class="cs-shelf" data-cs-shelf>${tiles}</div>
    ${renderOpen(props)}
    ${props.readable
      ? ""
      : `<p class="cs-foot">Challenges published by other players can't be reached from here.</p>`}
    <button type="button" class="cs-editor" data-action="challenge-editor">
      <span>${props.editorUnlocked ? "" : "🔒 "}Challenge editor</span>
      <span class="cs-editor-sub">Build your own and share it</span>
    </button>
  `;
}

function tile(id: CommunityShelf, name: string, sub: string, picked: CommunityShelf, middle: string, count: string, cls = ""): string {
  return renderShelfTile({
    attrs: `data-action="community-shelf" data-shelf="${id}"`,
    name, sub, picked: id === picked, middle, count, cls,
  });
}

const MAX_DOTS = 5;

function ownTile(id: CommunityShelf, name: string, sub: string, list: CustomChallenge[], picked: CommunityShelf, locked: boolean): string {
  const shown = locked ? [] : list;
  const done = shown.filter((c) => customProgress(c).done).length;
  const dots = shown.slice(0, MAX_DOTS).map((c) => renderDot(customProgress(c))).join("");
  return tile(
    id, name, sub, picked,
    dots ? `<span class="cs-dots">${dots}</span>` : "",
    shown.length > 0 ? `${done}/${shown.length}` : locked ? "" : "None yet",
    locked ? " locked" : "",
  );
}

function renderOpen(props: CommunityPacksProps): string {
  const { shelf } = props;
  if (shelf === "mine") {
    if (!props.editorUnlocked) {
      return panel("My challenges", "", empty("Unlock the challenge editor to build your own."), true);
    }
    return panel(
      "My challenges",
      count(props.authored.length),
      props.authored.length > 0
        ? cards(props.authored.map(authoredCard))
        : empty("Nothing here yet. Build one in the challenge editor."),
    );
  }
  if (shelf === "bookmarked") {
    return panel(
      "Bookmarked",
      count(props.bookmarked.length),
      props.bookmarked.length > 0
        ? cards(props.bookmarked.map(bookmarkedCard))
        : empty("Bookmark a community challenge to keep it here."),
    );
  }
  const { name, sub } = BROWSE.find((b) => b.id === shelf)!;
  const { loaded, error, challenges } = props.browse;
  let body: string;
  if (error) {
    body = `
      <div class="challenge-block-lock">
        <p>Couldn't load community challenges.</p>
        <button type="button" class="cs-card-btn" data-action="community-shelf" data-shelf="${shelf}">Try again</button>
      </div>`;
  } else if (challenges.length > 0) {
    body = cards(challenges.map((p) => publishedCard(p, props.copies.get(p.recordName))));
  } else {
    body = empty(loaded ? "No community challenges yet. Publish one from the editor to start the list." : "Loading…");
  }
  return panel(name, sub, body);
}

const count = (n: number) => `${n} ${n === 1 ? "challenge" : "challenges"}`;
const cards = (list: string[]) => `<div class="challenge-cards">${list.join("")}</div>`;
const empty = (text: string) => `<div class="challenge-block-lock"><p>${text}</p></div>`;

function panel(title: string, sub: string, body: string, locked = false): string {
  return `
    <section class="challenge-block cs-pack-body${locked ? " locked" : ""}">
      <header class="challenge-block-header">
        <span class="cs-pack-title">${title}</span>
        <span class="cs-pack-sub">${sub}</span>
      </header>
      ${body}
    </section>
  `;
}

function shareButton(recordName: string, name: string): string {
  return `<button type="button" class="cs-card-btn icon" data-action="community-share" data-record-name="${escapeHtml(recordName)}" data-share-name="${escapeHtml(name)}" aria-label="Share">${IOS_SHARE_GLYPH_SVG}</button>`;
}

function bookmarkButton(recordName: string, on: boolean): string {
  return `<button type="button" class="cs-card-btn icon${on ? " marked" : ""}" data-action="community-bookmark" data-record-name="${escapeHtml(recordName)}" aria-label="Bookmark" aria-pressed="${on}">${bookmarkGlyph(on)}</button>`;
}

/** Edits made since the last publish drift the content hash. */
export function publishState(c: CustomChallenge): string {
  if (!c.publishedRecordName) return "Private";
  const draft = c.publishedContentHash != null
    && challengeContentHash({ waves: c.waves, effects: c.effects }) !== c.publishedContentHash;
  return draft ? "Unpublished edits" : "Published";
}

function authoredCard(c: CustomChallenge): string {
  const p = customProgress(c);
  const id = escapeHtml(c.id);
  return renderCard({
    open: `data-action="editor-play" data-custom-id="${id}"`,
    tag: publishState(c),
    name: c.name,
    difficulty: c.difficulty,
    detail: renderCardScore(p),
    mark: renderMark(p),
    done: p.done,
    actions: `
      <button type="button" class="cs-card-btn" data-action="editor-edit" data-custom-id="${id}">Edit</button>
      ${c.publishedRecordName ? shareButton(c.publishedRecordName, c.name) : ""}`,
  });
}

function bookmarkedCard(c: CustomChallenge): string {
  const own = !!c.publishedRecordName;
  const recordName = c.publishedRecordName ?? c.installedFrom;
  const p = customProgress(c);
  const id = escapeHtml(c.id);
  return renderCard({
    open: `data-action="installed-play" data-custom-id="${id}"`,
    tag: own ? "by you" : `by ${escapeHtml(c.installedAuthorName ?? "the community")}`,
    name: c.name,
    difficulty: c.difficulty,
    detail: renderCardScore(p),
    mark: renderMark(p),
    done: p.done,
    actions: `
      ${own
        ? `<button type="button" class="cs-card-btn" data-action="editor-edit" data-custom-id="${id}">Edit</button>`
        : `<button type="button" class="cs-card-btn" data-action="editor-remix-custom" data-custom-id="${id}">Remix</button>`}
      ${recordName ? shareButton(recordName, c.name) + bookmarkButton(recordName, true) : ""}`,
  });
}

function publishedCard(p: PublishedChallenge, copy: CustomChallenge | undefined): string {
  const progress = copy ? customProgress(copy) : null;
  const rn = escapeHtml(p.recordName);
  return renderCard({
    // Like, report and share live on the challenge's own screen.
    open: `data-action="community-open" data-record-name="${rn}"`,
    tag: `by ${escapeHtml(p.authorName)}`,
    name: p.name,
    difficulty: p.difficulty,
    detail: `
      <div class="challenge-card-stats">
        <span title="Plays">▶ ${p.playCount}</span>
        <span title="Likes">♥ ${p.upvoteCount}</span>
      </div>`,
    mark: progress ? renderMark(progress) : "",
    done: progress?.done ?? false,
    actions: `
      <button type="button" class="cs-card-btn strong" data-action="community-play" data-record-name="${rn}">Play</button>
      ${bookmarkButton(p.recordName, !!copy?.bookmarked)}`,
  });
}
