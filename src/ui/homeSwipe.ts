// Sideways swipes on the home screens: the daily card moves a day, the
// open pack moves along the shelf. The card follows the finger, and a
// committed swipe clicks the button that already makes the move (‹ ›, or
// the neighbouring pack), so limits, sounds and saving stay in one place.

/** Travel before a drag counts as sideways rather than a scroll or tap. */
const AXIS_PX = 10;
/** Travel that commits the move on release. */
const COMMIT_PX = 48;

interface Drag {
  panel: HTMLElement;
  x: number;
  y: number;
  sideways: boolean;
}

/** The card a touch at `target` would drag, if any. */
function panelFor(target: HTMLElement | null): HTMLElement | null {
  const pack = target?.closest<HTMLElement>(".cs-pack-body");
  if (pack) return pack;
  // The daily has one card, so the space around it swipes too. The day
  // strip is left out: it scrolls sideways by itself.
  const body = target?.closest<HTMLElement>('.home[data-tab="daily"] .home-body');
  if (!body || target?.closest(".cs-strip")) return null;
  return body.querySelector<HTMLElement>(".cs-day");
}

/** The button that moves one step: +1 is later / the next pack. */
function stepButton(panel: HTMLElement, step: 1 | -1): HTMLButtonElement | null {
  let button: Element | null | undefined;
  if (panel.classList.contains("cs-day")) {
    button = panel.querySelectorAll(".cs-nav")[step === 1 ? 1 : 0];
  } else {
    const picked = panel.parentElement?.querySelector(".cs-pack.selected");
    button = step === 1 ? picked?.nextElementSibling : picked?.previousElementSibling;
  }
  return button instanceof HTMLButtonElement && !button.disabled ? button : null;
}

export function bindHomeSwipe(overlay: HTMLElement): void {
  let drag: Drag | null = null;
  // A drag that ends over a button must not also press it.
  let swallowClick = false;

  const settle = (panel: HTMLElement) => {
    panel.style.transition = "transform 160ms ease-out";
    panel.style.transform = "";
    setTimeout(() => { panel.style.transition = ""; }, 200);
  };

  overlay.addEventListener("pointerdown", (e) => {
    swallowClick = false;
    if (e.isPrimary === false || e.button > 0) return;
    const panel = panelFor(e.target as HTMLElement | null);
    drag = panel ? { panel, x: e.clientX, y: e.clientY, sideways: false } : null;
  });

  overlay.addEventListener("pointermove", (e) => {
    if (!drag || e.isPrimary === false) return;
    const dx = e.clientX - drag.x;
    const dy = e.clientY - drag.y;
    if (!drag.sideways) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) < AXIS_PX) return;
      if (Math.abs(dx) <= Math.abs(dy)) {
        drag = null;
        return;
      }
      drag.sideways = true;
    }
    // Nothing that way: the card gives a little and no more.
    const give = stepButton(drag.panel, dx < 0 ? 1 : -1) ? 1 : 0.2;
    drag.panel.style.transform = `translateX(${dx * give}px)`;
  });

  overlay.addEventListener("pointerup", (e) => {
    if (!drag || e.isPrimary === false) return;
    const { panel, x, sideways } = drag;
    drag = null;
    if (!sideways) return;
    const dx = e.clientX - x;
    const step = dx < 0 ? 1 : -1;
    const button = Math.abs(dx) >= COMMIT_PX ? stepButton(panel, step) : null;
    if (button) {
      button.click();
      overlay
        .querySelector(".cs-day, .cs-pack-body")
        ?.classList.add(step === 1 ? "cs-enter-right" : "cs-enter-left");
    } else {
      settle(panel);
    }
    swallowClick = true;
  });

  overlay.addEventListener("pointercancel", () => {
    if (drag?.sideways) settle(drag.panel);
    drag = null;
  });

  overlay.addEventListener("click", (e) => {
    // Only a pointer's click: scripted and keyboard ones have no detail.
    if (!swallowClick || !e.detail) return;
    swallowClick = false;
    e.preventDefault();
    e.stopImmediatePropagation();
  }, true);
}
