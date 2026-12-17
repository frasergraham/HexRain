import type { InputAction } from "./types";

export type InputHandler = (action: InputAction, pressed: boolean) => void;
export type RotateHandler = (angle: number | null) => void;
export type SlideHandler = (value: number | null) => void;
// Per-frame horizontal-drag delta in pixels for the canvas slide-to-rotate
// gesture. null fires on touchstart and touchend (no delta to apply).
export type HSlideHandler = (deltaPx: number | null) => void;

const KEY_MAP: Record<string, InputAction> = {
  ArrowLeft: "left",
  KeyA: "left",
  ArrowRight: "right",
  KeyD: "right",
  KeyQ: "rotateCcw",
  KeyZ: "rotateCcw",
  KeyE: "rotateCw",
  KeyX: "rotateCw",
  Space: "confirm",
  Enter: "confirm",
  KeyP: "pause",
};

export function bindInput(
  touchbar: HTMLElement,
  handler: InputHandler,
): () => void {
  // Skip game keybindings when the user is typing in a form field —
  // editor screens have name/seed inputs and dialog forms, and Q/E/Z/X
  // double as rotate keys.
  const isTextInputFocused = (): boolean => {
    const el = document.activeElement as HTMLElement | null;
    if (!el) return false;
    const tag = el.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
    if (el.isContentEditable) return true;
    return false;
  };
  const onKeyDown = (e: KeyboardEvent) => {
    const action = KEY_MAP[e.code];
    if (!action) return;
    if (isTextInputFocused()) return;
    if (e.repeat) return;
    e.preventDefault();
    handler(action, true);
  };
  const onKeyUp = (e: KeyboardEvent) => {
    const action = KEY_MAP[e.code];
    if (!action) return;
    if (isTextInputFocused()) return;
    e.preventDefault();
    handler(action, false);
  };

  window.addEventListener("keydown", onKeyDown);
  window.addEventListener("keyup", onKeyUp);

  const buttons = touchbar.querySelectorAll<HTMLButtonElement>("[data-action]");
  const cleanups: Array<() => void> = [];

  buttons.forEach((btn) => {
    const action = btn.dataset.action as InputAction | undefined;
    if (!action) return;

    const press = (e: Event) => {
      e.preventDefault();
      btn.classList.add("pressed");
      handler(action, true);
    };
    const release = (e: Event) => {
      e.preventDefault();
      btn.classList.remove("pressed");
      handler(action, false);
    };

    btn.addEventListener("touchstart", press, { passive: false });
    btn.addEventListener("touchend", release, { passive: false });
    btn.addEventListener("touchcancel", release, { passive: false });
    btn.addEventListener("mousedown", press);
    btn.addEventListener("mouseup", release);
    btn.addEventListener("mouseleave", release);

    cleanups.push(() => {
      btn.removeEventListener("touchstart", press);
      btn.removeEventListener("touchend", release);
      btn.removeEventListener("touchcancel", release);
      btn.removeEventListener("mousedown", press);
      btn.removeEventListener("mouseup", release);
      btn.removeEventListener("mouseleave", release);
    });
  });

  return () => {
    window.removeEventListener("keydown", onKeyDown);
    window.removeEventListener("keyup", onKeyUp);
    cleanups.forEach((c) => c());
  };
}

export function isTouchDevice(): boolean {
  return "ontouchstart" in window || (navigator.maxTouchPoints ?? 0) > 0;
}

// Bind tap-anywhere-on-canvas as a horizontal slide-to-rotate gesture.
// Drag right → onRotate fires with positive deltas (px since the previous
// touch sample); drag left fires negatives. The indicator element is
// just a positioning anchor (a small dot drawn by the knob child) that
// sits under the finger throughout the gesture.
export function bindCanvasSlide(
  surface: HTMLElement,
  indicator: HTMLElement,
  onSlide: HSlideHandler,
): () => void {
  let active = false;
  let activeTouchId: number | null = null;
  let prevClientX = 0;

  const positionIndicator = (clientX: number, clientY: number) => {
    const rect = surface.getBoundingClientRect();
    indicator.style.left = `${clientX - rect.left}px`;
    indicator.style.top = `${clientY - rect.top}px`;
  };

  const start = (clientX: number, clientY: number) => {
    active = true;
    prevClientX = clientX;
    positionIndicator(clientX, clientY);
    indicator.classList.add("show");
    onSlide(null);
  };
  const move = (clientX: number, clientY: number) => {
    if (!active) return;
    positionIndicator(clientX, clientY);
    const dx = clientX - prevClientX;
    prevClientX = clientX;
    if (dx !== 0) onSlide(dx);
  };
  const end = () => {
    if (!active) return;
    active = false;
    activeTouchId = null;
    indicator.classList.remove("show");
    onSlide(null);
  };

  const onTouchStart = (e: TouchEvent) => {
    if (active) return;
    const t = e.changedTouches[0];
    if (!t) return;
    e.preventDefault();
    activeTouchId = t.identifier;
    start(t.clientX, t.clientY);
  };
  const onTouchMove = (e: TouchEvent) => {
    if (!active || activeTouchId === null) return;
    for (let i = 0; i < e.changedTouches.length; i++) {
      const t = e.changedTouches[i]!;
      if (t.identifier === activeTouchId) {
        e.preventDefault();
        move(t.clientX, t.clientY);
        break;
      }
    }
  };
  const onTouchEnd = (e: TouchEvent) => {
    if (!active || activeTouchId === null) return;
    for (let i = 0; i < e.changedTouches.length; i++) {
      if (e.changedTouches[i]!.identifier === activeTouchId) {
        e.preventDefault();
        end();
        break;
      }
    }
  };
  const onMouseDown = (e: MouseEvent) => {
    if (active) return;
    e.preventDefault();
    start(e.clientX, e.clientY);
  };
  const onMouseMove = (e: MouseEvent) => {
    if (active) move(e.clientX, e.clientY);
  };
  const onMouseUp = () => end();

  surface.addEventListener("touchstart", onTouchStart, { passive: false });
  surface.addEventListener("touchmove", onTouchMove, { passive: false });
  surface.addEventListener("touchend", onTouchEnd, { passive: false });
  surface.addEventListener("touchcancel", onTouchEnd, { passive: false });
  surface.addEventListener("mousedown", onMouseDown);
  document.addEventListener("mousemove", onMouseMove);
  document.addEventListener("mouseup", onMouseUp);

  return () => {
    surface.removeEventListener("touchstart", onTouchStart);
    surface.removeEventListener("touchmove", onTouchMove);
    surface.removeEventListener("touchend", onTouchEnd);
    surface.removeEventListener("touchcancel", onTouchEnd);
    surface.removeEventListener("mousedown", onMouseDown);
    document.removeEventListener("mousemove", onMouseMove);
    document.removeEventListener("mouseup", onMouseUp);
  };
}

// Legacy circular-wheel rotator. Currently unused — the canvas-slide
// gesture above replaces it — but kept exported for future fallback.
export function bindCanvasWheel(
  surface: HTMLElement,
  wheel: HTMLElement,
  knob: HTMLElement,
  getInitialAngle: () => number,
  onRotate: RotateHandler,
): () => void {
  let active = false;
  let activeTouchId: number | null = null;
  let centerClientX = 0;
  let centerClientY = 0;

  // The wheel CSS uses negative margins so (left, top) addresses the
  // wheel's centre, not its top-left. The knob is the same.
  const WHEEL_RADIUS = 48; // matches CSS width/2
  const KNOB_HALF = 11;
  const KNOB_R = WHEEL_RADIUS - KNOB_HALF; // distance from wheel centre to knob centre

  const positionWheelAt = (clientCX: number, clientCY: number) => {
    const rect = surface.getBoundingClientRect();
    wheel.style.left = `${clientCX - rect.left}px`;
    wheel.style.top = `${clientCY - rect.top}px`;
    centerClientX = clientCX;
    centerClientY = clientCY;
  };

  const setKnob = (angleFromCenter: number) => {
    const cx = WHEEL_RADIUS;
    const cy = WHEEL_RADIUS;
    knob.style.left = `${cx + Math.cos(angleFromCenter) * KNOB_R}px`;
    knob.style.top = `${cy + Math.sin(angleFromCenter) * KNOB_R}px`;
  };

  const angleAt = (clientX: number, clientY: number): number => {
    const dx = clientX - centerClientX;
    const dy = clientY - centerClientY;
    if (dx === 0 && dy === 0) return -Math.PI / 2;
    return Math.atan2(dy, dx);
  };

  const start = (clientX: number, clientY: number) => {
    active = true;
    // Anchor so the knob — drawn at the player's current angle on the
    // wheel rim — sits exactly under the finger. wheelCenter = touch -
    // KNOB_R * (cos a0, sin a0).
    const a0 = getInitialAngle();
    positionWheelAt(
      clientX - Math.cos(a0) * KNOB_R,
      clientY - Math.sin(a0) * KNOB_R,
    );
    setKnob(a0);
    wheel.classList.add("show");
    onRotate(a0);
  };
  const move = (clientX: number, clientY: number) => {
    if (!active) return;
    const angle = angleAt(clientX, clientY);
    setKnob(angle);
    onRotate(angle);
  };
  const end = () => {
    if (!active) return;
    active = false;
    activeTouchId = null;
    wheel.classList.remove("show");
    onRotate(null);
  };

  const onTouchStart = (e: TouchEvent) => {
    if (active) return; // already tracking — ignore additional fingers here
    const t = e.changedTouches[0];
    if (!t) return;
    e.preventDefault();
    activeTouchId = t.identifier;
    start(t.clientX, t.clientY);
  };
  const onTouchMove = (e: TouchEvent) => {
    if (!active || activeTouchId === null) return;
    for (let i = 0; i < e.changedTouches.length; i++) {
      const t = e.changedTouches[i]!;
      if (t.identifier === activeTouchId) {
        e.preventDefault();
        move(t.clientX, t.clientY);
        break;
      }
    }
  };
  const onTouchEnd = (e: TouchEvent) => {
    if (!active || activeTouchId === null) return;
    for (let i = 0; i < e.changedTouches.length; i++) {
      if (e.changedTouches[i]!.identifier === activeTouchId) {
        e.preventDefault();
        end();
        break;
      }
    }
  };
  const onMouseDown = (e: MouseEvent) => {
    if (active) return;
    e.preventDefault();
    start(e.clientX, e.clientY);
  };
  const onMouseMove = (e: MouseEvent) => {
    if (active) move(e.clientX, e.clientY);
  };
  const onMouseUp = () => end();

  surface.addEventListener("touchstart", onTouchStart, { passive: false });
  surface.addEventListener("touchmove", onTouchMove, { passive: false });
  surface.addEventListener("touchend", onTouchEnd, { passive: false });
  surface.addEventListener("touchcancel", onTouchEnd, { passive: false });
  surface.addEventListener("mousedown", onMouseDown);
  document.addEventListener("mousemove", onMouseMove);
  document.addEventListener("mouseup", onMouseUp);

  return () => {
    surface.removeEventListener("touchstart", onTouchStart);
    surface.removeEventListener("touchmove", onTouchMove);
    surface.removeEventListener("touchend", onTouchEnd);
    surface.removeEventListener("touchcancel", onTouchEnd);
    surface.removeEventListener("mousedown", onMouseDown);
    document.removeEventListener("mousemove", onMouseMove);
    document.removeEventListener("mouseup", onMouseUp);
  };
}

// Legacy fixed-pad rotator. Currently unused now that the canvas itself
// is the rotate surface, but kept exported for any future fallback.
export function bindRotatePad(
  pad: HTMLElement,
  knob: HTMLElement,
  onRotate: RotateHandler,
): () => void {
  let active = false;
  const KNOB_HALF = 15; // half of the 30px knob
  const KNOB_INSET = 6; // distance from pad edge to knob centre when at the rim

  const resetKnob = () => {
    knob.style.top = `${KNOB_INSET}px`;
    knob.style.left = `calc(50% - ${KNOB_HALF}px)`;
  };

  const positionKnob = (angle: number) => {
    const rect = pad.getBoundingClientRect();
    const r = rect.width / 2 - KNOB_INSET - KNOB_HALF;
    const cx = rect.width / 2;
    const cy = rect.height / 2;
    const x = cx + r * Math.cos(angle);
    const y = cy + r * Math.sin(angle);
    knob.style.top = `${y - KNOB_HALF}px`;
    knob.style.left = `${x - KNOB_HALF}px`;
  };

  const computeAngle = (clientX: number, clientY: number): number => {
    const rect = pad.getBoundingClientRect();
    const dx = clientX - (rect.left + rect.width / 2);
    const dy = clientY - (rect.top + rect.height / 2);
    return Math.atan2(dy, dx);
  };

  const start = (clientX: number, clientY: number) => {
    active = true;
    pad.classList.add("active");
    const angle = computeAngle(clientX, clientY);
    positionKnob(angle);
    onRotate(angle);
  };

  const move = (clientX: number, clientY: number) => {
    if (!active) return;
    const angle = computeAngle(clientX, clientY);
    positionKnob(angle);
    onRotate(angle);
  };

  const end = () => {
    if (!active) return;
    active = false;
    pad.classList.remove("active");
    onRotate(null);
    resetKnob();
  };

  // Use targetTouches so multi-touch (e.g. one finger on this pad and a
  // second finger elsewhere) doesn't cross-contaminate. targetTouches only
  // contains touches that started on this element.
  const onTouchStart = (e: TouchEvent) => {
    e.preventDefault();
    const t = e.targetTouches[0];
    if (t) start(t.clientX, t.clientY);
  };
  const onTouchMove = (e: TouchEvent) => {
    e.preventDefault();
    const t = e.targetTouches[0];
    if (t) move(t.clientX, t.clientY);
  };
  const onTouchEnd = (e: TouchEvent) => {
    e.preventDefault();
    if (e.targetTouches.length === 0) end();
  };
  const onMouseDown = (e: MouseEvent) => {
    e.preventDefault();
    start(e.clientX, e.clientY);
  };
  const onMouseMove = (e: MouseEvent) => {
    if (active) move(e.clientX, e.clientY);
  };
  const onMouseUp = () => end();

  pad.addEventListener("touchstart", onTouchStart, { passive: false });
  pad.addEventListener("touchmove", onTouchMove, { passive: false });
  pad.addEventListener("touchend", onTouchEnd, { passive: false });
  pad.addEventListener("touchcancel", onTouchEnd, { passive: false });
  pad.addEventListener("mousedown", onMouseDown);
  document.addEventListener("mousemove", onMouseMove);
  document.addEventListener("mouseup", onMouseUp);

  resetKnob();

  return () => {
    pad.removeEventListener("touchstart", onTouchStart);
    pad.removeEventListener("touchmove", onTouchMove);
    pad.removeEventListener("touchend", onTouchEnd);
    pad.removeEventListener("touchcancel", onTouchEnd);
    pad.removeEventListener("mousedown", onMouseDown);
    document.removeEventListener("mousemove", onMouseMove);
    document.removeEventListener("mouseup", onMouseUp);
  };
}

// Bind a horizontal slider: while a finger (or mouse) is on the pad, the
// callback fires with a value in [-1, 1] mapped to the touch x position.
// On release, the callback fires with null.
export interface SliderHandle {
  /** Tear down the listeners and the resize observer. */
  unbind: () => void;
  /** Re-position the knob. Pass a value (-1..1) to set it
   *  explicitly, or omit to re-render the current value. Call after
   *  toggling the touchbar's display from none → flex so the knob
   *  finds its real x once the pad has a measured width, or to
   *  reset the knob to centre at the start of a fresh run. */
  refresh: (value?: number) => void;
  /** Lock the knob (paused, counting back in) or release it. A finger
   *  already on the pad when it is released can drag straight away. */
  setEnabled: (enabled: boolean) => void;
}

export function bindSlider(
  pad: HTMLElement,
  knob: HTMLElement,
  onSlide: SlideHandler,
): SliderHandle {
  let active = false;
  let enabled = true;
  const KNOB_HALF = 24;
  const PAD_INSET = 8;

  // Relative drag: a finger anywhere on the pad moves the knob by as much
  // as the finger moves, so the knob never jumps to the finger. The pad
  // used to ignore a touch that landed off the knob until it was lifted,
  // which read as the knob being stuck.
  let currentValue = 0;
  let lastClientX = 0;

  /** How far the knob can move, end to end, in pixels. */
  const travel = (): number =>
    Math.max(0, pad.getBoundingClientRect().width - 2 * (PAD_INSET + KNOB_HALF));

  const positionKnob = (value: number): void => {
    // Slide the knob's own layer (see .moveknob) from the centre, in
    // measured pixels. Moving it with `left` needs the strip repainted,
    // and on an iPhone that only happened once the finger lifted. While
    // the pad is display:none this is 0; the ResizeObserver below places
    // the knob when the pad gets its width.
    knob.style.transform = `translate3d(${(value * travel()) / 2}px, 0, 0)`;
    currentValue = value;
  };

  const start = (clientX: number): void => {
    active = true;
    lastClientX = clientX;
    if (enabled) pad.classList.add("active");
  };
  const move = (clientX: number) => {
    if (!active) return;
    const dx = clientX - lastClientX;
    lastClientX = clientX;
    // Disabled (paused, or counting back in): keep following the finger
    // so the drag picks up from where it is when the pad comes back.
    if (!enabled) return;
    const usable = travel();
    if (usable === 0) return;
    const v = Math.max(-1, Math.min(1, currentValue + (dx / usable) * 2));
    positionKnob(v);
    onSlide(v);
  };
  const end = () => {
    if (!active) return;
    active = false;
    pad.classList.remove("active");
    onSlide(null);
    // Knob stays where it was released so the slider visually reflects
    // the player's current rail position, instead of snapping back to
    // centre and implying the player has moved.
  };

  // Same multi-touch handling as the rotate pad — read targetTouches so a
  // second finger on a sibling control can't hijack this one.
  const onTouchStart = (e: TouchEvent) => {
    e.preventDefault();
    const t = e.targetTouches[0];
    if (t) start(t.clientX);
  };
  const onTouchMove = (e: TouchEvent) => {
    if (!active) return;
    e.preventDefault();
    const t = e.targetTouches[0];
    if (t) move(t.clientX);
  };
  const onTouchEnd = (e: TouchEvent) => {
    if (!active) return;
    e.preventDefault();
    const t = e.targetTouches[0];
    // Another finger is still on the pad: carry on from that one.
    if (t) lastClientX = t.clientX;
    else end();
  };
  const onMouseDown = (e: MouseEvent) => {
    start(e.clientX);
    e.preventDefault();
  };
  const onMouseMove = (e: MouseEvent) => {
    if (active) move(e.clientX);
  };
  const onMouseUp = () => end();

  pad.addEventListener("touchstart", onTouchStart, { passive: false });
  pad.addEventListener("touchmove", onTouchMove, { passive: false });
  pad.addEventListener("touchend", onTouchEnd, { passive: false });
  pad.addEventListener("touchcancel", onTouchEnd, { passive: false });
  pad.addEventListener("mousedown", onMouseDown);
  document.addEventListener("mousemove", onMouseMove);
  document.addEventListener("mouseup", onMouseUp);

  // Defer initial knob positioning until the pad has a measured width.
  requestAnimationFrame(() => positionKnob(0));

  // The pad starts with display:none on the menu (CSS hides the
  // touchbar outside of "in-play"). When the game later flips to
  // in-play and the touchbar becomes visible, the pad's width jumps
  // from 0 to its real value — without observing this, the knob
  // stays at the (degenerate) position computed against zero width
  // and reads as stuck on the left edge. ResizeObserver fires on
  // every dimension change, so re-position the knob each time using
  // the current value.
  const ro = new ResizeObserver(() => positionKnob(currentValue));
  ro.observe(pad);

  return {
    unbind: () => {
      pad.removeEventListener("touchstart", onTouchStart);
      pad.removeEventListener("touchmove", onTouchMove);
      pad.removeEventListener("touchend", onTouchEnd);
      pad.removeEventListener("touchcancel", onTouchEnd);
      pad.removeEventListener("mousedown", onMouseDown);
      document.removeEventListener("mousemove", onMouseMove);
      document.removeEventListener("mouseup", onMouseUp);
      ro.disconnect();
    },
    refresh: (value?: number) =>
      positionKnob(typeof value === "number" ? value : currentValue),
    setEnabled: (on: boolean) => {
      enabled = on;
      pad.classList.toggle("disabled", !on);
      pad.classList.toggle("active", on && active);
    },
  };
}
