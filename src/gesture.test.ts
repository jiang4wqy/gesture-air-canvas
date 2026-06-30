import { describe, expect, it } from "vitest";
import { HandsSmoother, classifyGesture, sensitivityToFilter } from "./gesture";
import type { Landmark, TrackedHand } from "./types";

// --- Hand fixtures ---------------------------------------------------------
// Build a realistic 21-point hand whose geometry drives the same fingerExtended
// / pinch heuristics the classifier uses. Fingers point "up" (smaller y).

type Finger = "ext" | "curl";

function point(x: number, y: number): Landmark {
  return { x, y, z: 0 };
}

function makeHand(opts: {
  ox: number;
  oy?: number;
  handedness?: "Left" | "Right";
  thumb?: Finger;
  index?: Finger;
  middle?: Finger;
  ring?: Finger;
  pinky?: Finger;
  pinch?: boolean;
}): TrackedHand {
  const {
    ox,
    oy = 0.4,
    handedness = "Left",
    thumb = "ext",
    index = "ext",
    middle = "ext",
    ring = "ext",
    pinky = "ext",
    pinch = false
  } = opts;

  const lm: Landmark[] = new Array(21).fill(null).map(() => point(ox, oy));

  // MCP knuckles (and wrist) — these define palm size + palm center.
  lm[0] = point(ox, oy + 0.2); // wrist
  lm[5] = point(ox - 0.05, oy); // index mcp
  lm[9] = point(ox, oy); // middle mcp
  lm[13] = point(ox + 0.05, oy); // ring mcp
  lm[17] = point(ox + 0.1, oy); // pinky mcp

  const finger = (mcpX: number, mcpY: number, pip: number, tip: number, s: Finger) => {
    lm[pip] = point(mcpX, mcpY - 0.06);
    lm[tip] = point(mcpX, mcpY - (s === "ext" ? 0.14 : 0.02));
  };
  finger(lm[5].x, lm[5].y, 6, 8, index);
  finger(lm[9].x, lm[9].y, 10, 12, middle);
  finger(lm[13].x, lm[13].y, 14, 16, ring);
  finger(lm[17].x, lm[17].y, 18, 20, pinky);

  // Thumb.
  lm[2] = point(ox - 0.1, oy + 0.1); // thumb mcp
  if (thumb === "ext") {
    lm[3] = point(ox - 0.14, oy + 0.05);
    lm[4] = point(ox - 0.18, oy);
  } else {
    lm[3] = point(ox - 0.06, oy + 0.07);
    lm[4] = point(ox - 0.02, oy + 0.06);
  }

  // Pinch: thumb tip meets the (extended) index tip.
  if (pinch) {
    lm[8] = point(ox - 0.05, oy - 0.14);
    lm[4] = point(ox - 0.05, oy - 0.1);
  }

  const ids = [0, 5, 9, 13, 17];
  const palmCenter = ids.reduce(
    (acc, id) => ({
      x: acc.x + lm[id].x / ids.length,
      y: acc.y + lm[id].y / ids.length,
      z: 0
    }),
    { x: 0, y: 0, z: 0 }
  );

  return { handedness, landmarks: lm, palmCenter };
}

const openHand = (ox: number, handedness: "Left" | "Right" = "Left") =>
  makeHand({ ox, handedness });
const pinchHand = (ox: number, handedness: "Left" | "Right" = "Left") =>
  makeHand({ ox, handedness, index: "ext", middle: "curl", ring: "curl", pinky: "curl", thumb: "curl", pinch: true });
const fistHand = (ox: number, handedness: "Left" | "Right" = "Left") =>
  makeHand({ ox, handedness, thumb: "curl", index: "curl", middle: "curl", ring: "curl", pinky: "curl" });
const lShape = (ox: number, handedness: "Left" | "Right" = "Left") =>
  makeHand({ ox, handedness, thumb: "ext", index: "ext", middle: "curl", ring: "curl", pinky: "curl" });

// --- Single-hand classification (anchors the fixtures) ----------------------
describe("classifyGesture — single hand", () => {
  it("classifies an open hand as open_palm", () => {
    expect(classifyGesture([openHand(0.5)], new Map()).activeGesture).toBe("open_palm");
  });

  it("classifies a pinch as pinch", () => {
    const g = classifyGesture([pinchHand(0.5)], new Map());
    expect(g.activeGesture).toBe("pinch");
    expect(g.pinchStrength).toBeGreaterThan(0.5);
  });

  it("classifies a closed fist as fist", () => {
    expect(classifyGesture([fistHand(0.5)], new Map()).activeGesture).toBe("fist");
  });
});

// --- The two-hands regression (HIGH severity fix) ---------------------------
describe("classifyGesture — two hands", () => {
  it("does NOT interrupt an active pinch when a second hand enters the frame", () => {
    // hands[0] is pinching (drawing); a second open hand appears far to the side.
    const g = classifyGesture([pinchHand(0.3, "Right"), openHand(0.8, "Left")], new Map());
    expect(g.activeGesture).toBe("pinch");
    expect(g.pinchStrength).toBeGreaterThan(0.5);
  });

  it("still scales particles when both hands are open and held apart", () => {
    const g = classifyGesture([openHand(0.3, "Right"), openHand(0.8, "Left")], new Map());
    expect(g.activeGesture).toBe("two_hands_scale");
    expect(g.twoHandDistance).toBeGreaterThan(0.12);
  });

  it("still triggers the frame/photo gesture with two L-shaped hands", () => {
    const g = classifyGesture([lShape(0.3, "Right"), lShape(0.8, "Left")], new Map());
    expect(g.activeGesture).toBe("frame");
  });
});

// --- Smoother identity (MEDIUM severity fix) --------------------------------
describe("HandsSmoother — per-hand identity", () => {
  it("keeps each hand on its own filter when MediaPipe swaps array order", () => {
    const smoother = new HandsSmoother();
    const { minCutoff, beta } = sensitivityToFilter(0.5);
    const left = openHand(0.2, "Left"); // stays at x≈0.2
    const right = openHand(0.8, "Right"); // stays at x≈0.8

    let lastLeftX = 0;
    for (let f = 0; f < 40; f += 1) {
      // Alternate the detection order every frame.
      const frame = f % 2 === 0 ? [left, right] : [right, left];
      const out = smoother.smooth(frame, 1 / 30, minCutoff, beta);
      const leftOut = out.find((h) => h.handedness === "Left");
      lastLeftX = leftOut!.palmCenter.x;
    }

    // The Left hand sits at palmCenter.x ≈ 0.22. If slots were keyed by array
    // index, slot 0 would average the two hands and drift toward ≈0.5.
    expect(lastLeftX).toBeLessThan(0.35);
  });
});
