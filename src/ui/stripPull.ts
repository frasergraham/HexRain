// Pulling the day strip past its own end turns the month, as in Hex Walls
// (packages/puzzlekit-web/src/strip-pull.ts there). The next month's name
// slides out as you pull; once it is fully out, letting go turns.
//
// A browser clamps scrollLeft and reports no overscroll, so the pull is
// counted: movement asked for while the rail has no room left. It must
// START at the end. A flick that merely arrives there is just scrolling.

/** Pull that brings the name fully out. Matches .cs-strip-month's width. */
export const ARM_PX = 64;
/** A wheel reports no release; this long without one stands in for it. */
const IDLE_MS = 170;

export interface Pull {
  /** Positive reaches back, negative forward. */
  px: number;
  fromLead: boolean;
  fromTrail: boolean;
}

/** Fold in one movement; dx > 0 asks to scroll forward. */
export function pullBy(p: Pull, dx: number): Pull {
  const back = p.fromLead && (p.px > 0 || (p.px === 0 && dx < 0));
  const forward = p.fromTrail && (p.px < 0 || (p.px === 0 && dx > 0));
  if (!back && !forward) return p;
  const px = p.px - dx;
  return { ...p, px: back ? Math.max(0, px) : Math.min(0, px) };
}

/** Which way letting go now would turn: -1 back, 1 forward, 0 not at all. */
export function pullTurn(p: Pull): -1 | 0 | 1 {
  return Math.abs(p.px) < ARM_PX ? 0 : p.px > 0 ? -1 : 1;
}

export function bindStripPull(overlay: HTMLElement): void {
  let strip: HTMLElement | null = null;
  let pull: Pull | null = null;
  let lastX = 0;
  let idle = 0;

  const monthButton = (dir: -1 | 1) =>
    strip?.querySelector<HTMLButtonElement>(`.cs-strip-more[data-dir="${dir}"]`) ?? null;

  const begin = (target: EventTarget | null): boolean => {
    strip = (target as HTMLElement | null)?.closest<HTMLElement>(".cs-strip") ?? null;
    const rail = strip?.querySelector<HTMLElement>(".cs-strip-rail");
    if (!rail) return false;
    pull = {
      px: 0,
      fromLead: rail.scrollLeft <= 1 && !!monthButton(-1),
      fromTrail: rail.scrollLeft >= rail.scrollWidth - rail.clientWidth - 1 && !!monthButton(1),
    };
    return true;
  };

  const move = (dx: number) => {
    if (!pull || !strip) return;
    pull = pullBy(pull, dx);
    const over = Math.max(0, Math.abs(pull.px) - ARM_PX);
    const shift = Math.sign(pull.px) * (Math.min(Math.abs(pull.px), ARM_PX) + over * 0.3);
    strip.classList.toggle("pulling", shift !== 0);
    strip.classList.toggle("armed", pullTurn(pull) !== 0);
    strip.style.setProperty("--pull", `${shift}px`);
  };

  const end = (commit: boolean) => {
    const dir = pull && commit ? pullTurn(pull) : 0;
    const button = dir === 0 ? null : monthButton(dir);
    strip?.classList.remove("pulling", "armed");
    strip?.style.removeProperty("--pull");
    pull = null;
    strip = null;
    if (!button) return;
    // The button already makes the move; the new month arrives from the
    // side it was pulled from.
    button.click();
    overlay.querySelector(".cs-strip")?.classList.add(dir === 1 ? "cs-enter-right" : "cs-enter-left");
  };

  // Touch events, not pointer ones: the browser cancels the pointer as
  // soon as it starts scrolling the rail itself.
  overlay.addEventListener("touchstart", (e) => {
    clearTimeout(idle);
    if (e.touches.length !== 1) return end(false);
    if (begin(e.target)) lastX = e.touches[0]!.clientX;
  }, { passive: true });
  overlay.addEventListener("touchmove", (e) => {
    const x = e.touches[0]?.clientX;
    if (!pull || x === undefined) return;
    move(lastX - x);
    lastX = x;
  }, { passive: true });
  overlay.addEventListener("touchend", () => end(true));
  overlay.addEventListener("touchcancel", () => end(false));

  overlay.addEventListener("wheel", (e) => {
    if (Math.abs(e.deltaX) <= Math.abs(e.deltaY)) return;
    if (!pull && !begin(e.target)) return;
    move(e.deltaX);
    clearTimeout(idle);
    idle = window.setTimeout(() => end(true), IDLE_MS);
  }, { passive: true });
}
