import { create } from "zustand";
import type {
  GestureName,
  GestureState,
  ParticleMode,
  TrackingStatus
} from "./types";
import { emptyGestureState } from "./types";

const particleModes: ParticleMode[] = [
  "sphere",
  "ring",
  "spiral",
  "wave field",
  "constellation"
];

export type ToolMode = "draw" | "erase";
export type DrawMode = "pinch" | "point";
export type BrushStyle = "neon" | "solid" | "rainbow";

export type AppSettings = {
  mirror: boolean;
  showParticles: boolean;
  lowPower: boolean;
};

export type HudInfo = {
  activeGesture: GestureName;
  confidence: number;
  handCount: number;
  fps: number;
  pointing: boolean;
};

export type CanvasCommandName = "clear" | "undo" | "save" | "";

export type CanvasCommand = {
  id: number;
  name: CanvasCommandName;
};

export const presetColors = [
  "#72efff",
  "#9cffd2",
  "#f7c86a",
  "#ff7bd5",
  "#ffffff",
  "#ff6b6b",
  "#b78bff"
];

const emptyHudInfo: HudInfo = {
  activeGesture: "none",
  confidence: 0,
  handCount: 0,
  fps: 0,
  pointing: false
};

type AppStore = {
  gesture: GestureState;
  trackingStatus: TrackingStatus;
  errorMessage: string | null;
  paused: boolean;
  particleMode: ParticleMode;
  particleModeIndex: number;
  brushColor: string;
  brushSize: number;
  toolMode: ToolMode;
  drawMode: DrawMode;
  brushStyle: BrushStyle;
  sensitivity: number;
  settings: AppSettings;
  hudInfo: HudInfo;
  canvasCommand: CanvasCommand;
  setGesture: (gesture: GestureState) => void;
  setTrackingStatus: (status: TrackingStatus) => void;
  setErrorMessage: (message: string | null) => void;
  setPaused: (paused: boolean) => void;
  setHudInfo: (info: HudInfo) => void;
  cycleParticleMode: (direction?: "left" | "right" | null) => void;
  setParticleMode: (mode: ParticleMode) => void;
  setBrushColor: (color: string) => void;
  setBrushSize: (size: number) => void;
  setToolMode: (mode: ToolMode) => void;
  setDrawMode: (mode: DrawMode) => void;
  setBrushStyle: (style: BrushStyle) => void;
  setSensitivity: (value: number) => void;
  toggleSetting: (key: keyof AppSettings) => void;
  requestCanvasCommand: (name: Exclude<CanvasCommandName, "">) => void;
};

export const useAppStore = create<AppStore>((set, get) => ({
  gesture: emptyGestureState,
  trackingStatus: "idle",
  errorMessage: null,
  paused: false,
  particleMode: particleModes[0],
  particleModeIndex: 0,
  brushColor: presetColors[0],
  brushSize: 14,
  toolMode: "draw",
  drawMode: "pinch",
  brushStyle: "neon",
  sensitivity: 0.5,
  settings: {
    mirror: true,
    showParticles: true,
    lowPower: false
  },
  hudInfo: emptyHudInfo,
  canvasCommand: { id: 0, name: "" },
  setGesture: (gesture) => set({ gesture }),
  setTrackingStatus: (trackingStatus) => set({ trackingStatus }),
  setErrorMessage: (errorMessage) => set({ errorMessage }),
  setPaused: (paused) => set({ paused }),
  setHudInfo: (hudInfo) => set({ hudInfo }),
  cycleParticleMode: (direction) => {
    const delta = direction === "left" ? -1 : 1;
    const nextIndex =
      (get().particleModeIndex + delta + particleModes.length) %
      particleModes.length;

    set({
      particleModeIndex: nextIndex,
      particleMode: particleModes[nextIndex]
    });
  },
  setParticleMode: (mode) =>
    set({
      particleMode: mode,
      particleModeIndex: Math.max(0, particleModes.indexOf(mode))
    }),
  setBrushColor: (brushColor) => set({ brushColor }),
  setBrushSize: (brushSize) => set({ brushSize }),
  setToolMode: (toolMode) => set({ toolMode }),
  setDrawMode: (drawMode) => set({ drawMode }),
  setBrushStyle: (brushStyle) => set({ brushStyle }),
  setSensitivity: (sensitivity) => set({ sensitivity }),
  toggleSetting: (key) =>
    set((state) => ({
      settings: { ...state.settings, [key]: !state.settings[key] }
    })),
  requestCanvasCommand: (name) =>
    set((state) => ({
      canvasCommand: { id: state.canvasCommand.id + 1, name }
    }))
}));

export { particleModes };
