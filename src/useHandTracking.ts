import { useCallback, useEffect, useRef, useState } from "react";
import {
  FilesetResolver,
  HandLandmarker,
  type HandLandmarkerResult
} from "@mediapipe/tasks-vision";
import {
  HandsSmoother,
  classifyGesture,
  sensitivityToFilter,
  stabilizeGesture
} from "./gesture";
import { useAppStore } from "./store";
import type { GestureName, Landmark, TrackedHand } from "./types";
import { emptyGestureState } from "./types";

const wasmBase = "/wasm";
const modelPath = "/models/hand_landmarker.task";

function isWebGLAvailable() {
  try {
    const canvas = document.createElement("canvas");
    return Boolean(
      window.WebGLRenderingContext &&
        (canvas.getContext("webgl") || canvas.getContext("experimental-webgl"))
    );
  } catch {
    return false;
  }
}

async function createLandmarker() {
  const fileset = await FilesetResolver.forVisionTasks(wasmBase);
  const options = {
    baseOptions: { modelAssetPath: modelPath },
    runningMode: "VIDEO" as const,
    numHands: 2,
    minHandDetectionConfidence: 0.55,
    minHandPresenceConfidence: 0.55,
    minTrackingConfidence: 0.55
  };

  try {
    return await HandLandmarker.createFromOptions(fileset, {
      ...options,
      baseOptions: { ...options.baseOptions, delegate: "GPU" }
    });
  } catch {
    // Some machines/drivers reject the GPU delegate — fall back to CPU.
    return HandLandmarker.createFromOptions(fileset, {
      ...options,
      baseOptions: { ...options.baseOptions, delegate: "CPU" }
    });
  }
}

function normalizeResults(result: HandLandmarkerResult): TrackedHand[] {
  return result.landmarks.map((landmarks, index) => {
    const handedness =
      result.handedness[index]?.[0]?.categoryName === "Left" ? "Left" : "Right";
    const points = landmarks.map(
      (point): Landmark => ({ x: point.x, y: point.y, z: point.z ?? 0 })
    );
    const palmCenter = points
      .filter((_, pointIndex) => [0, 5, 9, 13, 17].includes(pointIndex))
      .reduce(
        (acc, point, _, arr) => ({
          x: acc.x + point.x / arr.length,
          y: acc.y + point.y / arr.length,
          z: acc.z + point.z / arr.length
        }),
        { x: 0, y: 0, z: 0 }
      );

    return { handedness, landmarks: points, palmCenter };
  });
}

export function useHandTracking(videoRef: React.RefObject<HTMLVideoElement | null>) {
  const [started, setStarted] = useState(false);
  const streamRef = useRef<MediaStream | null>(null);
  const landmarkerRef = useRef<HandLandmarker | null>(null);
  const rafRef = useRef<number | null>(null);
  const smootherRef = useRef(new HandsSmoother());
  const lastFrameTimeRef = useRef(0);
  const previousPalmXByHandRef = useRef(new Map<string, number>());
  const stableCandidateRef = useRef<{ name: GestureName; count: number }>({
    name: "none",
    count: 0
  });
  const currentGestureRef = useRef<GestureName>("none");
  const lastWaveAtRef = useRef(0);
  const lastHandSeenAtRef = useRef(0);
  const lastVideoTimeRef = useRef(-1);
  const fpsSampleRef = useRef({ last: performance.now(), frames: 0, fps: 0 });
  const hudPushRef = useRef(0);

  const setGesture = useAppStore((state) => state.setGesture);
  const setTrackingStatus = useAppStore((state) => state.setTrackingStatus);
  const setErrorMessage = useAppStore((state) => state.setErrorMessage);
  const setHudInfo = useAppStore((state) => state.setHudInfo);
  const setPaused = useAppStore((state) => state.setPaused);
  const cycleParticleMode = useAppStore((state) => state.cycleParticleMode);

  const stop = useCallback(() => {
    if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    rafRef.current = null;
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    landmarkerRef.current?.close();
    landmarkerRef.current = null;
    smootherRef.current.reset();
    lastFrameTimeRef.current = 0;
    lastVideoTimeRef.current = -1;
    setStarted(false);
    setPaused(false);
    setGesture(emptyGestureState);
    setTrackingStatus("idle");
  }, [setGesture, setPaused, setTrackingStatus]);

  const detectFrame = useCallback(() => {
    const video = videoRef.current;
    const landmarker = landmarkerRef.current;

    if (!video || !landmarker || video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) {
      rafRef.current = requestAnimationFrame(detectFrame);
      return;
    }

    const now = performance.now();

    // MediaPipe throws if two frames share a timestamp; only detect on new frames.
    if (video.currentTime === lastVideoTimeRef.current) {
      rafRef.current = requestAnimationFrame(detectFrame);
      return;
    }
    lastVideoTimeRef.current = video.currentTime;

    const result = landmarker.detectForVideo(video, now);
    const rawHands = normalizeResults(result);

    const dt =
      lastFrameTimeRef.current === 0
        ? 1 / 30
        : Math.min(0.1, Math.max(0.001, (now - lastFrameTimeRef.current) / 1000));
    lastFrameTimeRef.current = now;
    const { minCutoff, beta } = sensitivityToFilter(
      useAppStore.getState().sensitivity
    );
    const hands = smootherRef.current.smooth(rawHands, dt, minCutoff, beta);

    let nextGesture = classifyGesture(hands, previousPalmXByHandRef.current);
    hands.forEach((hand) => {
      previousPalmXByHandRef.current.set(hand.handedness, hand.palmCenter.x);
    });

    if (hands.length > 0) {
      lastHandSeenAtRef.current = now;
      setTrackingStatus("tracking");
    } else {
      // Drop stale palm positions so a quick re-entry isn't read as a wave.
      previousPalmXByHandRef.current.clear();
      if (now - lastHandSeenAtRef.current > 500) {
        setTrackingStatus("no-hand");
        nextGesture = emptyGestureState;
      }
    }

    const stableGesture = stabilizeGesture(
      nextGesture.activeGesture,
      currentGestureRef.current,
      stableCandidateRef.current
    );
    currentGestureRef.current = stableGesture;
    nextGesture = { ...nextGesture, activeGesture: stableGesture };

    if (
      stableGesture === "wave" &&
      now - lastWaveAtRef.current > 500 &&
      nextGesture.waveDirection
    ) {
      cycleParticleMode(nextGesture.waveDirection);
      lastWaveAtRef.current = now;
    }

    // Drawing/particle loops read gesture via getState() (no React render).
    setGesture(nextGesture);

    fpsSampleRef.current.frames += 1;
    if (now - fpsSampleRef.current.last > 500) {
      const elapsed = now - fpsSampleRef.current.last;
      fpsSampleRef.current.fps = Math.round(
        (fpsSampleRef.current.frames * 1000) / elapsed
      );
      fpsSampleRef.current.last = now;
      fpsSampleRef.current.frames = 0;
    }

    // Push the lightweight HUD slice at ~10Hz instead of every frame.
    if (now - hudPushRef.current > 100) {
      hudPushRef.current = now;
      setHudInfo({
        activeGesture: nextGesture.activeGesture,
        confidence: nextGesture.confidence,
        handCount: hands.length,
        fps: fpsSampleRef.current.fps,
        pointing: nextGesture.pointing
      });
    }

    rafRef.current = requestAnimationFrame(detectFrame);
  }, [cycleParticleMode, setGesture, setHudInfo, setTrackingStatus, videoRef]);

  const start = useCallback(async () => {
    if (started) return;
    setErrorMessage(null);

    if (!navigator.mediaDevices?.getUserMedia) {
      setTrackingStatus("unsupported");
      setErrorMessage("当前浏览器不支持摄像头访问。");
      return;
    }

    if (!isWebGLAvailable()) {
      setTrackingStatus("unsupported");
      setErrorMessage("当前浏览器不支持 WebGL，无法渲染 3D 粒子场。");
      return;
    }

    try {
      setTrackingStatus("requesting-camera");
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: "user",
          width: { ideal: 1280 },
          height: { ideal: 720 },
          frameRate: { ideal: 60 }
        },
        audio: false
      });
      streamRef.current = stream;

      const video = videoRef.current;
      if (!video) throw new Error("视频元素尚未挂载。");
      video.srcObject = stream;
      await video.play();

      setTrackingStatus("loading-model");
      try {
        landmarkerRef.current = await createLandmarker();
      } catch {
        // Most often the model wasn't downloaded (offline install). Give an
        // actionable message instead of a raw "Failed to fetch".
        throw new Error(
          "手部模型加载失败：请联网后运行 `npm run fetch-assets` 重新下载模型，并确认 public/models/hand_landmarker.task 存在。"
        );
      }

      setStarted(true);
      lastHandSeenAtRef.current = performance.now();
      lastVideoTimeRef.current = -1;
      lastFrameTimeRef.current = 0;
      smootherRef.current.reset();
      rafRef.current = requestAnimationFrame(detectFrame);
    } catch (error) {
      streamRef.current?.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
      const message =
        error instanceof DOMException && error.name === "NotAllowedError"
          ? "摄像头权限被拒绝。请允许摄像头后重试。"
          : error instanceof Error
            ? error.message
            : "手势识别初始化失败。";
      setTrackingStatus(
        error instanceof DOMException && error.name === "NotAllowedError"
          ? "camera-denied"
          : "error"
      );
      setErrorMessage(message);
    }
  }, [detectFrame, setErrorMessage, setTrackingStatus, started, videoRef]);

  // Pause detection (and the camera) while the tab is hidden to save battery.
  useEffect(() => {
    const handleVisibility = () => {
      const video = videoRef.current;
      if (document.hidden) {
        if (rafRef.current !== null) {
          cancelAnimationFrame(rafRef.current);
          rafRef.current = null;
        }
        video?.pause();
        if (streamRef.current) setPaused(true);
      } else if (streamRef.current && landmarkerRef.current) {
        setPaused(false);
        video?.play().catch(() => undefined);
        if (rafRef.current === null) {
          lastVideoTimeRef.current = -1;
          rafRef.current = requestAnimationFrame(detectFrame);
        }
      }
    };

    document.addEventListener("visibilitychange", handleVisibility);
    return () =>
      document.removeEventListener("visibilitychange", handleVisibility);
  }, [detectFrame, setPaused, videoRef]);

  useEffect(() => stop, [stop]);

  return { start, stop, started };
}
