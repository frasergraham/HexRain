// Input bindings test. Synthesizes keyboard events and asserts the
// handler routes them through KEY_MAP correctly. Also verifies the
// text-input guard (Q/E used both as game keys AND as letters in
// the editor name field).

import { describe, expect, it } from "vitest";
import { bindInput, bindSlider } from "../../src/input";
import type { InputAction } from "../../src/types";

function buildTouchbar(): HTMLElement {
  const el = document.createElement("div");
  el.id = "touchbar";
  el.innerHTML = `
    <button data-action="left">L</button>
    <button data-action="right">R</button>
    <button data-action="rotateCcw">CCW</button>
    <button data-action="rotateCw">CW</button>
  `;
  document.body.appendChild(el);
  return el;
}

describe("bindInput keyboard mapping", () => {
  it("maps each KEY_MAP entry to the right InputAction", () => {
    const touchbar = buildTouchbar();
    const events: Array<[InputAction, boolean]> = [];
    const cleanup = bindInput(touchbar, (a, p) => events.push([a, p]));

    const cases: Array<[string, InputAction]> = [
      ["ArrowLeft", "left"], ["KeyA", "left"],
      ["ArrowRight", "right"], ["KeyD", "right"],
      ["KeyQ", "rotateCcw"], ["KeyZ", "rotateCcw"],
      ["KeyE", "rotateCw"], ["KeyX", "rotateCw"],
      ["Space", "confirm"], ["Enter", "confirm"],
      ["KeyP", "pause"],
    ];
    for (const [code, expected] of cases) {
      window.dispatchEvent(new KeyboardEvent("keydown", { code }));
      window.dispatchEvent(new KeyboardEvent("keyup", { code }));
      const lastDown = events[events.length - 2];
      const lastUp = events[events.length - 1];
      expect(lastDown).toEqual([expected, true]);
      expect(lastUp).toEqual([expected, false]);
    }

    cleanup();
    document.body.removeChild(touchbar);
  });

  it("ignores keys without a mapping", () => {
    const touchbar = buildTouchbar();
    const events: Array<[InputAction, boolean]> = [];
    const cleanup = bindInput(touchbar, (a, p) => events.push([a, p]));

    window.dispatchEvent(new KeyboardEvent("keydown", { code: "F12" }));
    window.dispatchEvent(new KeyboardEvent("keydown", { code: "Escape" }));
    expect(events).toEqual([]);

    cleanup();
    document.body.removeChild(touchbar);
  });

  it("ignores key repeat events", () => {
    const touchbar = buildTouchbar();
    const events: Array<[InputAction, boolean]> = [];
    const cleanup = bindInput(touchbar, (a, p) => events.push([a, p]));

    window.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyA" }));
    window.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyA", repeat: true }));
    window.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyA", repeat: true }));
    expect(events.filter(([, p]) => p === true).length).toBe(1);

    cleanup();
    document.body.removeChild(touchbar);
  });

  it("ignores game keys when an INPUT field is focused (editor name field)", () => {
    const touchbar = buildTouchbar();
    const input = document.createElement("input");
    document.body.appendChild(input);
    input.focus();

    const events: Array<[InputAction, boolean]> = [];
    const cleanup = bindInput(touchbar, (a, p) => events.push([a, p]));

    window.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyA" }));
    window.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyQ" }));
    expect(events).toEqual([]);

    cleanup();
    document.body.removeChild(input);
    document.body.removeChild(touchbar);
  });

  it("touchbar buttons fire press + release callbacks via mouse events", () => {
    const touchbar = buildTouchbar();
    const events: Array<[InputAction, boolean]> = [];
    const cleanup = bindInput(touchbar, (a, p) => events.push([a, p]));

    const leftBtn = touchbar.querySelector<HTMLElement>('[data-action="left"]')!;
    leftBtn.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
    leftBtn.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
    expect(events).toEqual([["left", true], ["left", false]]);
    expect(leftBtn.classList.contains("pressed")).toBe(false);

    cleanup();
    document.body.removeChild(touchbar);
  });

  it("returned cleanup removes window listeners", () => {
    const touchbar = buildTouchbar();
    const events: Array<[InputAction, boolean]> = [];
    const cleanup = bindInput(touchbar, (a, p) => events.push([a, p]));
    cleanup();
    window.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyA" }));
    expect(events).toEqual([]);
    document.body.removeChild(touchbar);
  });
});

// The pad is 364px wide here, so the knob has 300px of travel: x = 32 is
// full left, 182 is centre, 332 is full right.
describe("bindSlider", () => {
  function setup() {
    const pad = document.createElement("div");
    const knob = document.createElement("div");
    document.body.appendChild(pad);
    pad.getBoundingClientRect = () =>
      ({ left: 0, right: 364, width: 364, top: 0, bottom: 88, height: 88, x: 0, y: 0 }) as DOMRect;
    const values: Array<number | null> = [];
    const slider = bindSlider(pad, knob, (v) => values.push(v));
    slider.refresh(0);
    const touch = (type: string, x?: number) => {
      const e = new Event(type, { bubbles: true, cancelable: true });
      const touches = x === undefined ? [] : [{ clientX: x }];
      Object.defineProperty(e, "targetTouches", { value: touches });
      pad.dispatchEvent(e);
    };
    // Read from the knob itself: positioned through a variable on the pad,
    // it only redrew on an iPhone once the finger lifted.
    const ratio = () => Number(/\+ ([\d.]+) \*/.exec(knob.style.left)?.[1]);
    return { slider, values, touch, ratio };
  }

  it("drags from the knob", () => {
    const { values, touch, ratio } = setup();
    touch("touchstart", 182);
    touch("touchmove", 257);
    expect(values).toEqual([0.5]);
    expect(ratio()).toBe(0.75);
    touch("touchend");
    expect(values).toEqual([0.5, null]);
    expect(ratio()).toBe(0.75);
  });

  it("drags from anywhere on the pad, without jumping to the finger", () => {
    const { values, touch, ratio } = setup();
    touch("touchstart", 60);
    expect(values).toEqual([]);
    expect(ratio()).toBe(0.5);
    touch("touchmove", 135);
    expect(values).toEqual([0.5]);
  });

  it("turns round at once after a drag runs past the end", () => {
    const { values, touch } = setup();
    touch("touchstart", 300);
    touch("touchmove", 600);
    expect(values.at(-1)).toBe(1);
    touch("touchmove", 525);
    expect(values.at(-1)).toBe(0.5);
  });

  it("a finger already down when the slider is enabled can drag it", () => {
    const { slider, values, touch, ratio } = setup();
    slider.setEnabled(false);
    touch("touchstart", 182);
    touch("touchmove", 100);
    expect(values).toEqual([]);
    expect(ratio()).toBe(0.5);
    slider.setEnabled(true);
    touch("touchmove", 175);
    expect(values).toEqual([0.5]);
  });

  it("a finger held through a knob reset keeps dragging from the new place", () => {
    const { slider, values, touch } = setup();
    touch("touchstart", 182);
    touch("touchmove", 257);
    slider.refresh(0);
    touch("touchmove", 182);
    expect(values.at(-1)).toBe(-0.5);
  });
});
