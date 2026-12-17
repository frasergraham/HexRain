// Inline SVG icon glyphs that more than one screen needs to render.
// Phase 2 component bucket.

// iOS-style share glyph (square with up arrow). Inline SVG so it
// renders identically across platforms and respects currentColor.
export const IOS_SHARE_GLYPH_SVG = `<svg viewBox="0 0 16 22" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" width="14" height="14"><path d="M8 0L3.5 4.5l1.06 1.06L7.25 2.87V14h1.5V2.87l2.69 2.69L12.5 4.5 8 0z" fill="currentColor"/><path d="M2 8H1a1 1 0 00-1 1v12a1 1 0 001 1h14a1 1 0 001-1V9a1 1 0 00-1-1h-1v1.5h1V20.5H1.5V9.5h1V8z" fill="currentColor"/></svg>`;

/** Outline when off, filled when on. */
export function bookmarkGlyph(on: boolean): string {
  return `<svg viewBox="0 0 16 20" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" width="13" height="16"><path d="M2 1.5h12v17l-6-4.6-6 4.6z" fill="${on ? "currentColor" : "none"}" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg>`;
}
