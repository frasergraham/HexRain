// Challenge editor, first screen. The same parts as Packs: two pages
// behind a switch, cards two across, and a shelf to pick from.
//   • My challenges: what the player has made. A card opens for editing;
//     publishing and deleting are on the card.
//   • Remix: pick an unlocked pack (or the bookmarked challenges) and copy
//     one of its challenges into My challenges as a starting point.
//
// Pure render — Game owns the button handlers.

import { renderDifficulty } from "../components/difficulty";
import { renderCard, renderCardScore, renderMark, renderShelfTile } from "../components/packParts";
import { renderTopBar } from "../components/topBar";
import { escapeHtml } from "../escape";
import { customProgress, publishState } from "./communityPacks";
import { packName, type ChallengeDef } from "../../challenges";
import { isOfficialEditId, type CustomChallenge } from "../../customChallenges";

export type EditorPage = "mine" | "remix";

export interface EditorHomeProps {
  page: EditorPage;
  /** Remix page: the picked pack number, or "bookmarked". */
  source: string;
  /** Player-authored customs. */
  authoredCustoms: CustomChallenge[];
  /** Roster challenges available as remix sources (unlocked packs only). */
  remixRoster: ChallengeDef[];
  /** Bookmarked community challenges, also remix sources. */
  remixCommunity: CustomChallenge[];
  /** Admin-only: an Edit button beside Remix on roster cards, to open the
   *  official challenge and dump its JSON for the admin tool. Toggled by
   *  ?debug=1 on the web build. */
  showEditOfficial: boolean;
}

export function renderEditorHome(props: EditorHomeProps): string {
  const pages: ReadonlyArray<[EditorPage, string]> = [["mine", "My challenges"], ["remix", "Remix"]];
  return `
    <div class="editor-home cs">
      ${renderTopBar("editor-home-back", "Back", "Challenge editor")}
      <div class="cs-pages" role="tablist" aria-label="Challenge editor">
        ${pages.map(([id, title]) => `
          <button type="button" role="tab" class="cs-page${id === props.page ? " on" : ""}"
            data-action="editor-page" data-page="${id}" aria-selected="${id === props.page}">${title}</button>
        `).join("")}
      </div>
      ${props.page === "remix" ? renderRemix(props) : renderMine(props.authoredCustoms)}
    </div>
  `;
}

const cards = (list: string[]) => `<div class="challenge-cards">${list.join("")}</div>`;

function renderMine(list: CustomChallenge[]): string {
  return `
    <button type="button" class="cs-editor" data-action="editor-new">+ New challenge</button>
    ${list.length > 0
      ? cards(list.map(authoredCard))
      : `<p class="cs-foot">Nothing here yet. Start a new challenge, or remix one you like.</p>`}
  `;
}

function authoredCard(c: CustomChallenge): string {
  const p = customProgress(c);
  const id = escapeHtml(c.id);
  // An official edit goes out as JSON, never to the public database.
  const official = isOfficialEditId(c.id);
  const published = !official && !!c.publishedRecordName;
  const button = (action: string, label: string) =>
    `<button type="button" class="cs-card-btn" data-action="${action}" data-custom-id="${id}">${label}</button>`;
  // A published challenge has to be unpublished before it can be deleted.
  const [removeAction, removeLabel] = published
    ? ["editor-unpublish", "Unpublish"]
    : ["editor-delete", "Delete"];
  return renderCard({
    open: `data-action="editor-edit" data-custom-id="${id}" aria-label="Edit ${escapeHtml(c.name)}"`,
    tag: official ? "Official edit" : publishState(c),
    name: c.name,
    difficulty: c.difficulty,
    detail: `${c.remixedFrom ? `<span class="cs-ccard-note">Remix of ${escapeHtml(c.remixedFrom)}</span>` : ""}${renderCardScore(p)}`,
    mark: renderMark(p),
    done: p.done,
    actions: `
      ${official ? button("editor-dump-json", "Dump JSON") : button("editor-publish", published ? "Update" : "Publish")}
      <button type="button" class="cs-card-btn icon" data-action="${removeAction}" data-custom-id="${id}" aria-label="${removeLabel}" title="${removeLabel}">✕</button>`,
  });
}

function renderRemix(props: EditorHomeProps): string {
  const { remixRoster, remixCommunity } = props;
  const packs = [...new Set(remixRoster.map((d) => d.block))].sort((a, b) => a - b);
  const sources = [...packs.map(String), ...(remixCommunity.length > 0 ? ["bookmarked"] : [])];
  const picked = sources.includes(props.source) ? props.source : sources[0];
  const inPack = (n: number) => remixRoster.filter((d) => d.block === n).sort((a, b) => a.index - b.index);
  const tile = (source: string, name: string, n: number) => renderShelfTile({
    attrs: `data-action="editor-source" data-source="${source}"`,
    name,
    sub: `${n} ${n === 1 ? "challenge" : "challenges"}`,
    picked: source === picked,
  });
  const list = picked === "bookmarked"
    ? remixCommunity.map(communityCard)
    : inPack(Number(picked)).map((def) => rosterCard(def, props.showEditOfficial));
  return `
    <div class="cs-shelf">
      ${packs.map((n) => tile(String(n), escapeHtml(packName(n)), inPack(n).length)).join("")}
      ${remixCommunity.length > 0 ? tile("bookmarked", "Bookmarked", remixCommunity.length) : ""}
    </div>
    ${cards(list)}
    <p class="cs-foot">Tap one to make your own copy and edit it.</p>
  `;
}

/** Remix sources do one thing, so the whole card is the button. */
function remixCard(attrs: string, tag: string, name: string, difficulty: number): string {
  return `
    <button type="button" class="challenge-card" ${attrs} aria-label="Remix ${escapeHtml(name)}">
      <span class="challenge-card-id">${escapeHtml(tag)}</span>
      <span class="challenge-card-name">${escapeHtml(name)}</span>
      ${renderDifficulty(difficulty)}
    </button>
  `;
}

function rosterCard(def: ChallengeDef, showEditOfficial: boolean): string {
  const id = escapeHtml(def.id);
  if (!showEditOfficial) return remixCard(`data-action="editor-remix" data-roster-id="${id}"`, def.id, def.name, def.difficulty);
  return renderCard({
    open: `data-action="editor-remix" data-roster-id="${id}"`,
    tag: id,
    name: def.name,
    difficulty: def.difficulty,
    detail: "",
    mark: "",
    done: false,
    actions: `<button type="button" class="cs-card-btn" data-action="editor-edit-official" data-roster-id="${id}" title="Admin: edit this official challenge for export">Edit official</button>`,
  });
}

function communityCard(c: CustomChallenge): string {
  return remixCard(
    `data-action="editor-remix-custom" data-custom-id="${escapeHtml(c.id)}"`,
    `by ${c.installedAuthorName ?? "the community"}`,
    c.name,
    c.difficulty,
  );
}
