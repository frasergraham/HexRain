// Editor → Edit screen. The scaffold that hosts the wave list (with
// thumbnails, drag handles, EDIT/× buttons), the name input + Options
// button, the Add Regular Wave / Add Custom Wave buttons, and the
// modal-dialog overlay (wave / customWave / settings).
//
// Pure render — caller (Game) pre-renders the dialog into HTML using
// the screen modules in this directory, then passes the resulting
// string in via `dialogHtml`. After insertion, Game still owns the
// post-render binding (paint canvases, bind drag handles, restore
// scroll positions, position the cell picker).

import { escapeHtml } from "../escape";
import { checkWaveLine, isCustomShapedWave, parseWaveLine, type ParsedWave } from "../../waveDsl";
import { renderTopBar } from "../components/topBar";
import type { CustomChallenge } from "../../customChallenges";

export interface EditorEditProps {
  challenge: CustomChallenge;
  /** Cap from customChallenges.ts. */
  maxWaves: number;
  /** Cap from customChallenges.ts. */
  maxNameLen: number;
  /** Currently-selected wave row (used for play-from-here + highlight). */
  selectedWaveIdx: number;
  /** Pre-rendered dialog markup (or empty string when no dialog open). */
  dialogHtml: string;
}

export function renderEditorEdit(props: EditorEditProps): string {
  const c = props.challenge;
  const wavesAtMax = c.waves.length >= props.maxWaves;
  const rows = c.waves.map((line, idx) => renderWaveRow(line, idx, props.selectedWaveIdx)).join("");

  return `
    <div class="editor-edit cs">
      ${renderTopBar("editor-edit-back", "Save", "Edit challenge")}
      <div class="editor-edit-meta">
        <input class="editor-input" data-editor-field="name" type="text" aria-label="Name" placeholder="Name" maxlength="${props.maxNameLen}" value="${escapeHtml(c.name)}" />
        <button type="button" class="cs-card-btn" data-action="editor-open-settings">Options</button>
      </div>
      <button type="button" class="cs-editor" data-action="editor-edit-play">Play</button>
      <div class="editor-wave-list">
        ${rows}
        <div class="editor-add-wave-row">
          ${wavesAtMax
            ? `<p class="cs-foot">Maximum ${props.maxWaves} waves</p>`
            : `<button type="button" class="cs-card-btn" data-action="editor-add-wave">+ Wave</button>
          <button type="button" class="cs-card-btn" data-action="editor-add-custom-wave">+ Custom wave</button>`}
        </div>
      </div>
      ${props.dialogHtml}
    </div>
  `;
}

function renderWaveRow(line: string, idx: number, selectedWaveIdx: number): string {
  const check = checkWaveLine(line);
  let parsed: ParsedWave | null = null;
  try { parsed = parseWaveLine(line); } catch { parsed = null; }
  const selectedCls = idx === selectedWaveIdx ? " selected" : "";
  const warnCls = check.ok ? "" : " invalid";
  const warnBadge = check.ok
    ? ""
    : `<span class="editor-wave-warn" title="${escapeHtml(check.reason)}" aria-label="Wave invalid">!</span>`;

  const name = `${parsed && isCustomShapedWave(line) ? "Custom wave" : "Wave"} ${idx + 1}`;
  const info = parsed
    ? `Speed ${parsed.baseSpeedMul.toFixed(2)}<br>${Math.round(10 / parsed.spawnInterval)}/10s${
        parsed.countCap !== null && parsed.countCap > 0 ? ` · ×${parsed.countCap}` : ""}`
    : escapeHtml(check.ok ? "" : check.reason);

  return `
    <div class="editor-wave-row${selectedCls}${warnCls}" data-wave-idx="${idx}">
      <button type="button" class="editor-drag-handle" data-action="editor-drag" data-wave-idx="${idx}" aria-label="Drag to reorder">⋮⋮</button>
      <div class="editor-wave-canvas-wrap">
        <canvas class="editor-wave-thumb" data-wave-thumb="${idx}"></canvas>
        ${warnBadge}
      </div>
      <div class="editor-wave-info">
        <span class="editor-wave-name">${name}</span>
        <span class="editor-wave-detail${parsed ? "" : " error"}">${info}</span>
      </div>
      <button type="button" class="cs-card-btn" data-action="editor-open-wave" data-wave-idx="${idx}">Edit</button>
      <button type="button" class="cs-card-btn icon" data-action="editor-delete-wave" data-wave-idx="${idx}" aria-label="Delete wave">✕</button>
    </div>
  `;
}
