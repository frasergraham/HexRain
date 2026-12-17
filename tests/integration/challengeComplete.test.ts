import { afterEach, describe, expect, it, vi } from "vitest";
import { ChallengeComplete } from "../../src/ui/screens/challengeComplete";

// jsdom has no layout, so give the bar a width and the labels a size.
const BAR = 300;
const LABEL = 20;

function labelCentres(two: number, three: number): number[] {
  vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(LABEL);
  vi.spyOn(HTMLElement.prototype, "offsetLeft", "get").mockImplementation(function (this: HTMLElement) {
    return (parseFloat(this.style.left) / 100) * BAR;
  });
  const props = {
    idLabel: "1-4", name: "Open Sky", score: three + 43, best: three + 43, isNewBest: true,
    thresholds: { one: 1, two, three }, earnedStars: 3, newlyUnlocked: [], canShare: false, canShowLeaderboard: false,
  } as unknown as Parameters<typeof ChallengeComplete.render>[0];
  const root = document.createElement("div");
  root.innerHTML = ChallengeComplete.render(props);
  const dispose = ChallengeComplete.bind?.(root, props);
  if (typeof dispose === "function") dispose();
  return Array.from(root.querySelectorAll<HTMLElement>(".bar-tier")).map(
    (t) => t.offsetLeft + parseFloat(t.style.getPropertyValue("--nudge")),
  );
}

afterEach(() => vi.restoreAllMocks());

describe("star labels over the score bar", () => {
  it("move apart when the marks are close", () => {
    const [low, high] = labelCentres(169, 172);
    expect(high! - low!).toBeGreaterThan(LABEL);
  });

  it("sit on their marks when there is room", () => {
    const max = (303 + 43) * 1.05;
    const [low, high] = labelCentres(260, 303);
    expect(low).toBeCloseTo((260 / max) * BAR, 1);
    expect(high).toBeCloseTo((303 / max) * BAR, 1);
  });
});
