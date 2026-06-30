import type { GestureName, GestureState, Landmark, TrackedHand } from "./types";

const fingerTips = [4, 8, 12, 16, 20];
const fingerPips = [3, 6, 10, 14, 18];
// MCP = metacarpophalangeal joint (base knuckle) for fingers 1-4
const fingerMcps = [2, 5, 9, 13, 17];

export function distance(a: Landmark, b: Landmark) {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  const dz = (a.z ?? 0) - (b.z ?? 0);
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}

export function palmCenter(landmarks: Landmark[]): Landmark {
  const ids = [0, 5, 9, 13, 17];
  const sum = ids.reduce(
    (acc, id) => {
      acc.x += landmarks[id].x;
      acc.y += landmarks[id].y;
      acc.z += landmarks[id].z;
      return acc;
    },
    { x: 0, y: 0, z: 0 }
  );

  return { x: sum.x / ids.length, y: sum.y / ids.length, z: sum.z / ids.length };
}

// --- One Euro Filter -------------------------------------------------------
// Adaptive low-pass filter: little smoothing during fast motion (low latency),
// heavy smoothing when still (no jitter). Standard for hand/pose landmarks.
function smoothingAlpha(cutoff: number, dt: number) {
  const tau = 1 / (2 * Math.PI * cutoff);
  return 1 / (1 + tau / dt);
}

class OneEuroFilter {
  private hasPrev = false;
  private prevValue = 0;
  private prevDeriv = 0;
  private readonly dCutoff = 1;

  filter(value: number, dt: number, minCutoff: number, beta: number) {
    if (!this.hasPrev) {
      this.hasPrev = true;
      this.prevValue = value;
      this.prevDeriv = 0;
      return value;
    }

    const dValue = (value - this.prevValue) / dt;
    const aD = smoothingAlpha(this.dCutoff, dt);
    const edValue = aD * dValue + (1 - aD) * this.prevDeriv;
    this.prevDeriv = edValue;

    const cutoff = minCutoff + beta * Math.abs(edValue);
    const a = smoothingAlpha(cutoff, dt);
    const result = a * value + (1 - a) * this.prevValue;
    this.prevValue = result;
    return result;
  }
}

class LandmarkSmoother {
  private filters: OneEuroFilter[][] = [];

  smooth(landmarks: Landmark[], dt: number, minCutoff: number, beta: number) {
    if (this.filters.length !== landmarks.length) {
      this.filters = landmarks.map(() => [
        new OneEuroFilter(),
        new OneEuroFilter(),
        new OneEuroFilter()
      ]);
    }

    return landmarks.map((point, index) => ({
      x: this.filters[index][0].filter(point.x, dt, minCutoff, beta),
      y: this.filters[index][1].filter(point.y, dt, minCutoff, beta),
      z: this.filters[index][2].filter(point.z, dt, minCutoff, beta)
    }));
  }
}

// Smooths each hand independently and survives across frames. Keyed by hand
// identity (handedness) rather than array index, because MediaPipe does not
// guarantee a stable output order — index keying would feed one hand's filter
// the other hand's landmarks on a reorder, causing a visible jump/jitter.
export class HandsSmoother {
  private slots = new Map<string, LandmarkSmoother>();

  smooth(
    rawHands: TrackedHand[],
    dt: number,
    minCutoff: number,
    beta: number
  ): TrackedHand[] {
    // Disambiguate the rare case of two hands labelled the same side.
    const seen = new Map<string, number>();
    return rawHands.map((hand) => {
      const n = seen.get(hand.handedness) ?? 0;
      seen.set(hand.handedness, n + 1);
      const key = `${hand.handedness}#${n}`;

      let smoother = this.slots.get(key);
      if (!smoother) {
        smoother = new LandmarkSmoother();
        this.slots.set(key, smoother);
      }
      const landmarks = smoother.smooth(hand.landmarks, dt, minCutoff, beta);
      return { ...hand, landmarks, palmCenter: palmCenter(landmarks) };
    });
  }

  reset() {
    this.slots.clear();
  }
}

// Maps the sensitivity slider (0..1) to One Euro parameters.
// Higher sensitivity = less smoothing = more responsive.
export function sensitivityToFilter(sensitivity: number) {
  const s = Math.max(0, Math.min(1, sensitivity));
  return {
    minCutoff: 0.6 + s * 2.4,
    beta: 0.2 + s * 1.3
  };
}

// --- Gesture classification ------------------------------------------------
// Orientation-independent: a curled finger folds its tip back toward the base
// knuckle (MCP), so distance(tip, mcp) shrinks relative to distance(pip, mcp).
// This works at any hand angle, unlike the old pure-vertical (tip.y < pip.y) test
// which failed when the hand tilted — the cause of weak fist/erase detection.
function fingerExtended(landmarks: Landmark[], index: number, palmSize: number) {
  if (index === 0) {
    // Thumb: distance from palm center (already orientation independent).
    const center = palmCenter(landmarks);
    return distance(landmarks[4], center) > palmSize * 0.9;
  }
  const tip = landmarks[fingerTips[index]];
  const pip = landmarks[fingerPips[index]];
  const mcp = landmarks[fingerMcps[index]];
  return distance(tip, mcp) > distance(pip, mcp) * 1.6;
}

// L-shape: thumb + index extended, other three curled (one hand of a frame).
function isLShape(landmarks: Landmark[]) {
  const palmSize = Math.max(distance(landmarks[0], landmarks[9]), 0.001);
  return (
    fingerExtended(landmarks, 0, palmSize) &&
    fingerExtended(landmarks, 1, palmSize) &&
    !fingerExtended(landmarks, 2, palmSize) &&
    !fingerExtended(landmarks, 3, palmSize) &&
    !fingerExtended(landmarks, 4, palmSize)
  );
}

function countExtendedFingers(landmarks: Landmark[]) {
  const palmSize = Math.max(distance(landmarks[0], landmarks[9]), 0.001);
  let extended = 0;
  for (let i = 0; i < fingerTips.length; i += 1) {
    if (fingerExtended(landmarks, i, palmSize)) extended += 1;
  }
  return extended;
}

// Index extended while the other three fingers are curled = pointing.
function isPointing(landmarks: Landmark[]) {
  const palmSize = Math.max(distance(landmarks[0], landmarks[9]), 0.001);
  const indexUp = fingerExtended(landmarks, 1, palmSize);
  const middleDown = !fingerExtended(landmarks, 2, palmSize);
  const ringDown = !fingerExtended(landmarks, 3, palmSize);
  const pinkyDown = !fingerExtended(landmarks, 4, palmSize);
  return indexUp && middleDown && ringDown && pinkyDown;
}

function primaryGestureForHand(
  hand: TrackedHand,
  previousPalmX: number | undefined
): Pick<
  GestureState,
  "activeGesture" | "confidence" | "pinchStrength" | "pointing" | "waveDirection"
> {
  const { landmarks } = hand;
  const center = hand.palmCenter;
  const palmSize = Math.max(distance(landmarks[0], landmarks[9]), 0.001);
  const pinchDistance = distance(landmarks[4], landmarks[8]) / palmSize;
  // Easier to reach full strength than before (was 0.18 / 0.42).
  const pinchStrength = Math.max(0, Math.min(1, 1 - (pinchDistance - 0.12) / 0.36));
  const extendedFingers = countExtendedFingers(landmarks);
  const pointing = isPointing(landmarks);
  const horizontalVelocity =
    previousPalmX === undefined ? 0 : center.x - previousPalmX;

  if (Math.abs(horizontalVelocity) > 0.08 && extendedFingers >= 3) {
    return {
      activeGesture: "wave",
      confidence: Math.min(1, Math.abs(horizontalVelocity) * 8),
      pinchStrength: 0,
      pointing: false,
      waveDirection: horizontalVelocity > 0 ? "right" : "left"
    };
  }

  // Lower entry threshold (was 0.66) for snappier pinch-to-draw.
  // Require >=1 extended finger so a tight fist (thumb near fingers) is NOT
  // mistaken for a pinch — otherwise erase fails to trigger.
  if (pinchStrength > 0.5 && extendedFingers >= 1) {
    return {
      activeGesture: "pinch",
      confidence: pinchStrength,
      pinchStrength,
      pointing: false,
      waveDirection: null
    };
  }

  if (extendedFingers >= 4) {
    return {
      activeGesture: "open_palm",
      confidence: Math.min(1, 0.72 + extendedFingers * 0.06),
      pinchStrength: 0,
      pointing: false,
      waveDirection: null
    };
  }

  if (extendedFingers <= 1 && !pointing) {
    return {
      activeGesture: "fist",
      confidence: 0.86,
      pinchStrength: 0,
      pointing: false,
      waveDirection: null
    };
  }

  return {
    activeGesture: "none",
    confidence: 0.3,
    pinchStrength,
    pointing,
    waveDirection: null
  };
}

export function classifyGesture(
  hands: TrackedHand[],
  previousPalmXByHand: Map<string, number>
): GestureState {
  if (hands.length === 0) {
    return {
      activeGesture: "none",
      confidence: 0,
      hands,
      pinchStrength: 0,
      pointing: false,
      waveDirection: null,
      twoHandDistance: null
    };
  }

  // Evaluate the primary hand first so an in-progress pinch-draw is never
  // hijacked by a stray second hand entering the frame.
  const primaryHand = hands[0];
  const result = primaryGestureForHand(
    primaryHand,
    previousPalmXByHand.get(primaryHand.handedness)
  );

  // Two-hand gestures (photo frame / particle scale) only when the primary hand
  // is NOT pinch-drawing — otherwise a second hand would break the stroke.
  if (hands.length >= 2 && result.activeGesture !== "pinch") {
    const twoHandDistance = distance(hands[0].palmCenter, hands[1].palmCenter);

    // Frame gesture: both hands make an L-shape and are held apart, framing a
    // rectangle. Checked before two_hands_scale so it takes priority.
    if (
      twoHandDistance > 0.25 &&
      isLShape(hands[0].landmarks) &&
      isLShape(hands[1].landmarks)
    ) {
      return {
        activeGesture: "frame",
        confidence: Math.min(1, twoHandDistance * 1.8),
        hands,
        pinchStrength: 0,
        pointing: false,
        waveDirection: null,
        twoHandDistance
      };
    }

    if (twoHandDistance > 0.12) {
      return {
        activeGesture: "two_hands_scale",
        confidence: Math.min(1, twoHandDistance * 2.2),
        hands,
        pinchStrength: 0,
        pointing: false,
        waveDirection: null,
        twoHandDistance
      };
    }
  }

  return {
    ...result,
    hands,
    twoHandDistance: null
  };
}

export function stabilizeGesture(
  candidate: GestureName,
  current: GestureName,
  stableCandidate: { name: GestureName; count: number }
) {
  if (candidate === stableCandidate.name) {
    stableCandidate.count += 1;
  } else {
    stableCandidate.name = candidate;
    stableCandidate.count = 1;
  }

  // Lower frame counts than before for snappier activation; the One Euro
  // filter already removes the jitter that previously required long debounce.
  if (candidate === "wave") return stableCandidate.count >= 2 ? candidate : current;
  if (candidate === "fist") return stableCandidate.count >= 2 ? candidate : current;
  if (candidate === "frame") return stableCandidate.count >= 3 ? candidate : current;
  if (candidate === "none") return stableCandidate.count >= 3 ? candidate : current;
  return stableCandidate.count >= 3 ? candidate : current;
}
