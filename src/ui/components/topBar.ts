// Header for the editor's screens and wave dialogs: a plain back link on
// the left and the title centred. `title` is escaped here.

import { escapeHtml } from "../escape";

export function renderTopBar(action: string, back: string, title: string): string {
  return `
    <div class="cs-top">
      <button type="button" class="cs-back" data-action="${action}"><span aria-hidden="true">‹</span>${back}</button>
      <span class="cs-top-title">${escapeHtml(title)}</span>
    </div>
  `;
}
