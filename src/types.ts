export type GestureName =
  | "open_palm"
  | "fist"
  | "pinch"
  | "wave"
  | "two_hands_scale"
  | "frame"
  | "none";

export type Landmark = {
  x: number;
  y: number;
  z: number;
};

export type TrackedHand = {
  handedness: "Left" | "Right";
  landmarks: Landmark[];
  palmCenter: Landmark;
};

export type GestureState = {
  activeGesture: GestureName;
  confidence: number;
  hands: TrackedHand[];
  pinchStrength: number;
  pointing: boolean;
  waveDirection: "left" | "right" | null;
  twoHandDistance: number | null;
};

export type TrackingStatus =
  | "idle"
  | "requesting-camera"
  | "loading-model"
  | "tracking"
  | "no-hand"
  | "camera-denied"
  | "unsupported"
  | "error";

export type ParticleMode =
  | "sphere"
  | "ring"
  | "spiral"
  | "wave field"
  | "constellation";

export const emptyGestureState: GestureState = {
  activeGesture: "none",
  confidence: 0,
  hands: [],
  pinchStrength: 0,
  pointing: false,
  waveDirection: null,
  twoHandDistance: null
};
