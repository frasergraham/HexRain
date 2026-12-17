import { describe, expect, it } from "vitest";
import { ARM_PX, pullBy, pullTurn } from "../src/ui/stripPull";

const at = (fromLead: boolean, fromTrail: boolean) => ({ px: 0, fromLead, fromTrail });

describe("pulling the day strip past its end", () => {
  it("turns only once the name is fully out", () => {
    expect(pullTurn(pullBy(at(true, false), -(ARM_PX - 1)))).toBe(0);
    expect(pullTurn(pullBy(at(true, false), -ARM_PX))).toBe(-1);
    expect(pullTurn(pullBy(at(false, true), ARM_PX))).toBe(1);
  });

  it("ignores a drag that began mid-month or heads inward", () => {
    expect(pullBy(at(false, false), -200).px).toBe(0);
    expect(pullBy(at(true, false), 200).px).toBe(0);
  });

  it("can be called off by dragging back, without turning the other way", () => {
    const pulled = pullBy(at(true, true), -100);
    expect(pullTurn(pullBy(pulled, 60))).toBe(0);
    expect(pullBy(pulled, 300).px).toBe(0);
  });
});
