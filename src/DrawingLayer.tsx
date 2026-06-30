import { useEffect, useRef } from "react";
import { useAppStore } from "./store";
import type { BrushStyle } from "./store";
import type { TrackedHand } from "./types";
import {
  BACKING_H,
  BACKING_W,
  backingToDisplay,
  coverTransform,
  displayToBacking,
  landmarkToBacking,
  type CoverTransform
} from "./coverTransform";

type DrawingLayerProps = {
  videoRef: React.RefObject<HTMLVideoElement | null>;
  mouseMode: boolean;
};

// The artwork lives on a fixed-resolution backing canvas (video space), so it
// survives window resizes and exports cleanly. The display canvas just blits it.
// Backing dimensions + the cover mapping live in ./coverTransform.
const HISTORY_LIMIT = 12;

const handEdges = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [17, 18], [18, 19], [19, 20],
  [0, 17]
];

function fitCanvas(canvas: HTMLCanvasElement) {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const rect = canvas.getBoundingClientRect();
  const width = Math.max(1, Math.floor(rect.width * dpr));
  const height = Math.max(1, Math.floor(rect.height * dpr));

  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }

  const ctx = canvas.getContext("2d");
  ctx?.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { width: rect.width, height: rect.height, ctx };
}

function drawHandSkeleton(
  ctx: CanvasRenderingContext2D,
  hand: TrackedHand,
  t: CoverTransform,
  displayW: number,
  mirror: boolean
) {
  const points = hand.landmarks.map((point) => {
    const b = landmarkToBacking(point);
    return backingToDisplay(b.x, b.y, t, displayW, mirror);
  });

  ctx.save();
  ctx.lineWidth = 2;
  ctx.strokeStyle = "rgba(114, 239, 255, 0.62)";
  ctx.shadowColor = "rgba(114, 239, 255, 0.75)";
  ctx.shadowBlur = 12;
  ctx.beginPath();
  handEdges.forEach(([from, to]) => {
    ctx.moveTo(points[from].x, points[from].y);
    ctx.lineTo(points[to].x, points[to].y);
  });
  ctx.stroke();

  points.forEach((point, index) => {
    ctx.beginPath();
    ctx.fillStyle = index === 8 ? "#f7c86a" : "rgba(223, 251, 255, 0.82)";
    ctx.arc(point.x, point.y, index === 8 ? 5 : 2.6, 0, Math.PI * 2);
    ctx.fill();
  });
  ctx.restore();
}

// Draws the viewfinder framed between two L-shaped hands + a capture progress ring.
function drawFrameOverlay(
  ctx: CanvasRenderingContext2D,
  hands: TrackedHand[],
  t: CoverTransform,
  displayW: number,
  mirror: boolean,
  progress: number
) {
  // Corners = thumb tips (4) and index tips (8) of both hands.
  const corners = [4, 8].flatMap((id) =>
    hands.map((hand) => {
      const b = landmarkToBacking(hand.landmarks[id]);
      return backingToDisplay(b.x, b.y, t, displayW, mirror);
    })
  );
  const xs = corners.map((p) => p.x);
  const ys = corners.map((p) => p.y);
  const left = Math.min(...xs);
  const right = Math.max(...xs);
  const top = Math.min(...ys);
  const bottom = Math.max(...ys);
  const w = right - left;
  const h = bottom - top;
  const seg = Math.max(18, Math.min(w, h) * 0.18);

  ctx.save();
  ctx.strokeStyle = "rgba(247, 200, 106, 0.95)";
  ctx.lineWidth = 3;
  ctx.shadowColor = "rgba(247, 200, 106, 0.8)";
  ctx.shadowBlur = 16;

  // Four corner brackets.
  const corner = (cx: number, cy: number, dx: number, dy: number) => {
    ctx.beginPath();
    ctx.moveTo(cx + dx * seg, cy);
    ctx.lineTo(cx, cy);
    ctx.lineTo(cx, cy + dy * seg);
    ctx.stroke();
  };
  corner(left, top, 1, 1);
  corner(right, top, -1, 1);
  corner(left, bottom, 1, -1);
  corner(right, bottom, -1, -1);

  // Faint full rectangle.
  ctx.globalAlpha = 0.35;
  ctx.lineWidth = 1.5;
  ctx.shadowBlur = 0;
  ctx.strokeRect(left, top, w, h);
  ctx.globalAlpha = 1;

  // Capture progress ring in the centre.
  const cx = (left + right) / 2;
  const cy = (top + bottom) / 2;
  ctx.beginPath();
  ctx.strokeStyle = "rgba(247, 200, 106, 0.3)";
  ctx.lineWidth = 4;
  ctx.arc(cx, cy, 26, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.strokeStyle = "#f7c86a";
  ctx.lineWidth = 4;
  ctx.shadowColor = "#f7c86a";
  ctx.shadowBlur = 12;
  ctx.arc(cx, cy, 26, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * progress);
  ctx.stroke();
  ctx.restore();
}

export function DrawingLayer({ videoRef, mouseMode }: DrawingLayerProps) {
  const inkRef = useRef<HTMLCanvasElement | null>(null);
  const guideRef = useRef<HTMLCanvasElement | null>(null);
  const backingRef = useRef<HTMLCanvasElement | null>(null);
  const lastBackingPointRef = useRef<{ x: number; y: number } | null>(null);
  const lastMidRef = useRef<{ x: number; y: number } | null>(null);
  const hueRef = useRef(0);
  const lastCommandIdRef = useRef(0);
  const historyRef = useRef<ImageData[]>([]);
  const strokeActiveRef = useRef(false);
  const drawingActiveRef = useRef(false);
  const frameStartRef = useRef(0);
  const frameCapturedRef = useRef(false);
  const flashRef = useRef<HTMLDivElement | null>(null);
  // Mouse-fallback state.
  const mousePointRef = useRef<{ x: number; y: number } | null>(null);
  const mouseDrawingRef = useRef(false);

  // Create the persistent backing canvas once.
  if (backingRef.current === null && typeof document !== "undefined") {
    const backing = document.createElement("canvas");
    backing.width = BACKING_W;
    backing.height = BACKING_H;
    backingRef.current = backing;
  }

  function backingCtx() {
    // willReadFrequently: the undo stack snapshots the backing via getImageData.
    return backingRef.current?.getContext("2d", { willReadFrequently: true }) ?? null;
  }

  function pushHistory() {
    const ctx = backingCtx();
    if (!ctx) return;
    const snapshot = ctx.getImageData(0, 0, BACKING_W, BACKING_H);
    historyRef.current.push(snapshot);
    if (historyRef.current.length > HISTORY_LIMIT) historyRef.current.shift();
  }

  function endStroke() {
    lastBackingPointRef.current = null;
    lastMidRef.current = null;
  }

  function strokeTo(
    bx: number,
    by: number,
    color: string,
    size: number,
    erasing: boolean,
    style: BrushStyle
  ) {
    const ctx = backingCtx();
    if (!ctx) return;

    ctx.save();
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    if (erasing) {
      ctx.globalCompositeOperation = "destination-out";
      ctx.lineWidth = size * 2.6;
      ctx.strokeStyle = "rgba(0,0,0,1)";
    } else if (style === "solid") {
      ctx.globalCompositeOperation = "source-over";
      ctx.lineWidth = size;
      ctx.strokeStyle = color;
    } else if (style === "rainbow") {
      hueRef.current = (hueRef.current + 4) % 360;
      const c = `hsl(${hueRef.current}, 100%, 62%)`;
      ctx.globalCompositeOperation = "lighter";
      ctx.lineWidth = size;
      ctx.strokeStyle = c;
      ctx.shadowColor = c;
      ctx.shadowBlur = 14 + size;
    } else {
      ctx.globalCompositeOperation = "lighter";
      ctx.lineWidth = size;
      ctx.strokeStyle = color;
      ctx.shadowColor = color;
      ctx.shadowBlur = 14 + size;
    }

    const last = lastBackingPointRef.current;
    if (!last) {
      // Stroke start: lay down a round dot.
      ctx.beginPath();
      ctx.fillStyle = ctx.strokeStyle as string;
      ctx.arc(bx, by, Math.max(0.5, ctx.lineWidth / 2), 0, Math.PI * 2);
      ctx.fill();
      lastMidRef.current = { x: bx, y: by };
    } else {
      // Quadratic curve through the midpoint = smooth, low-jitter lines.
      const mid = { x: (last.x + bx) / 2, y: (last.y + by) / 2 };
      const startMid = lastMidRef.current ?? last;
      ctx.beginPath();
      ctx.moveTo(startMid.x, startMid.y);
      ctx.quadraticCurveTo(last.x, last.y, mid.x, mid.y);
      ctx.stroke();
      lastMidRef.current = mid;
    }
    ctx.restore();

    lastBackingPointRef.current = { x: bx, y: by };
  }

  function clearBacking() {
    const ctx = backingCtx();
    ctx?.clearRect(0, 0, BACKING_W, BACKING_H);
    endStroke();
  }

  function undoBacking() {
    const ctx = backingCtx();
    const snapshot = historyRef.current.pop();
    if (ctx && snapshot) ctx.putImageData(snapshot, 0, 0);
    endStroke();
  }

  function saveBacking() {
    const backing = backingRef.current;
    if (!backing) return;
    const { mirror } = useAppStore.getState().settings;
    const video = videoRef.current;

    const out = document.createElement("canvas");
    out.width = BACKING_W;
    out.height = BACKING_H;
    const octx = out.getContext("2d");
    if (!octx) return;

    octx.fillStyle = "#02050a";
    octx.fillRect(0, 0, BACKING_W, BACKING_H);

    const drawMirrored = (draw: () => void) => {
      octx.save();
      if (mirror) {
        octx.translate(BACKING_W, 0);
        octx.scale(-1, 1);
      }
      draw();
      octx.restore();
    };

    if (video && video.videoWidth > 0) {
      drawMirrored(() => octx.drawImage(video, 0, 0, BACKING_W, BACKING_H));
    }
    drawMirrored(() => octx.drawImage(backing, 0, 0));

    out.toBlob((blob) => {
      if (!blob) return;
      const url = URL.createObjectURL(blob);
      const stamp = new Date()
        .toISOString()
        .replace(/[:T]/g, "-")
        .slice(0, 19);
      const a = document.createElement("a");
      a.href = url;
      a.download = `手势画作-${stamp}.png`;
      a.click();
      URL.revokeObjectURL(url);
    }, "image/png");
  }

  // Keyboard undo.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        useAppStore.getState().requestCanvasCommand("undo");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Mouse / touch fallback drawing.
  useEffect(() => {
    if (!mouseMode) {
      mouseDrawingRef.current = false;
      mousePointRef.current = null;
      return;
    }
    const ink = inkRef.current;
    if (!ink) return;

    const toBacking = (e: PointerEvent) => {
      const rect = ink.getBoundingClientRect();
      const t = coverTransform(rect.width, rect.height);
      const { mirror } = useAppStore.getState().settings;
      return displayToBacking(
        e.clientX - rect.left,
        e.clientY - rect.top,
        t,
        rect.width,
        mirror
      );
    };

    const onDown = (e: PointerEvent) => {
      mouseDrawingRef.current = true;
      pushHistory();
      endStroke();
      const b = toBacking(e);
      mousePointRef.current = { x: e.clientX, y: e.clientY };
      const { brushColor, brushSize, toolMode, brushStyle } = useAppStore.getState();
      strokeTo(b.x, b.y, brushColor, brushSize, toolMode === "erase", brushStyle);
    };
    const onMove = (e: PointerEvent) => {
      mousePointRef.current = { x: e.clientX, y: e.clientY };
      if (!mouseDrawingRef.current) return;
      const b = toBacking(e);
      const { brushColor, brushSize, toolMode, brushStyle } = useAppStore.getState();
      strokeTo(b.x, b.y, brushColor, brushSize, toolMode === "erase", brushStyle);
    };
    const onUp = () => {
      mouseDrawingRef.current = false;
      endStroke();
    };

    ink.addEventListener("pointerdown", onDown);
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    return () => {
      ink.removeEventListener("pointerdown", onDown);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
  }, [mouseMode]);

  // Main render loop: consume commands, draw gestures, blit backing to display.
  useEffect(() => {
    let raf = 0;

    const frame = () => {
      const ink = inkRef.current;
      const guide = guideRef.current;
      const backing = backingRef.current;
      if (!ink || !guide || !backing) {
        raf = requestAnimationFrame(frame);
        return;
      }

      const inkFit = fitCanvas(ink);
      const guideFit = fitCanvas(guide);
      if (!inkFit.ctx || !guideFit.ctx) {
        raf = requestAnimationFrame(frame);
        return;
      }

      const state = useAppStore.getState();
      const {
        gesture,
        brushColor,
        brushSize,
        toolMode,
        drawMode,
        brushStyle,
        settings,
        canvasCommand
      } = state;
      const mirror = settings.mirror;

      // Consume one-shot canvas commands from the store.
      if (canvasCommand.id !== lastCommandIdRef.current) {
        lastCommandIdRef.current = canvasCommand.id;
        if (canvasCommand.name === "clear") {
          pushHistory();
          clearBacking();
        } else if (canvasCommand.name === "undo") {
          undoBacking();
        } else if (canvasCommand.name === "save") {
          saveBacking();
        }
      }

      const { width, height } = inkFit;
      const guideCtx = guideFit.ctx;
      guideCtx.clearRect(0, 0, guideFit.width, guideFit.height);
      // Map the backing through the camera's REAL aspect ratio so the overlay
      // lines up with the object-fit:cover <video>. Mouse mode has no camera, so
      // it falls back to the backing's native 16:9.
      const video = videoRef.current;
      const videoAspect =
        !mouseMode && video && video.videoWidth > 0
          ? video.videoWidth / video.videoHeight
          : undefined;
      const t = coverTransform(width, height, videoAspect);

      // Frame gesture: viewfinder + hold-to-capture (takes priority, no drawing).
      if (!mouseMode && gesture.activeGesture === "frame" && gesture.hands.length >= 2) {
        strokeActiveRef.current = false;
        drawingActiveRef.current = false;
        endStroke();

        const now = performance.now();
        if (frameStartRef.current === 0) frameStartRef.current = now;
        const HOLD_MS = 1500;
        const progress = Math.min(1, (now - frameStartRef.current) / HOLD_MS);

        drawFrameOverlay(guideCtx, gesture.hands, t, guideFit.width, mirror, progress);

        if (progress >= 1 && !frameCapturedRef.current) {
          frameCapturedRef.current = true;
          saveBacking();
          const el = flashRef.current;
          if (el) {
            el.classList.remove("flash-on");
            void el.offsetWidth; // restart the animation
            el.classList.add("flash-on");
          }
        }

        const inkCtx = inkFit.ctx;
        inkCtx.clearRect(0, 0, width, height);
        inkCtx.save();
        if (mirror) {
          inkCtx.translate(width, 0);
          inkCtx.scale(-1, 1);
        }
        inkCtx.drawImage(
          backing,
          t.offsetX,
          t.offsetY,
          BACKING_W * t.scaleX,
          BACKING_H * t.scaleY
        );
        inkCtx.restore();

        raf = requestAnimationFrame(frame);
        return;
      }
      // Not framing: reset capture state.
      frameStartRef.current = 0;
      frameCapturedRef.current = false;

      // Gesture-driven drawing (skipped in mouse mode).
      const hand = gesture.hands[0];
      if (!mouseMode && hand) {
        drawHandSkeleton(guideCtx, hand, t, guideFit.width, mirror);

        const tipBacking = landmarkToBacking(hand.landmarks[8]);
        const tipDisplay = backingToDisplay(
          tipBacking.x,
          tipBacking.y,
          t,
          width,
          mirror
        );

        // Open palm pauses drawing (as advertised) — halts both draw and erase.
        const paused = gesture.activeGesture === "open_palm";
        const fistErase = gesture.activeGesture === "fist";
        // Draw trigger: pointing (point mode) or pinch with hysteresis
        // (easy to start at 0.5, sticky until 0.3 so strokes don't drop out).
        const trigger =
          drawMode === "point"
            ? gesture.pointing
            : drawingActiveRef.current
              ? gesture.pinchStrength > 0.3
              : gesture.activeGesture === "pinch" && gesture.pinchStrength > 0.5;
        const isErasing = fistErase || (trigger && toolMode === "erase");
        const isDrawing = trigger && toolMode === "draw" && !fistErase;
        const active = !paused && (isDrawing || isErasing);
        drawingActiveRef.current = active;

        const cursorColor = isErasing
          ? "rgba(255, 155, 155, 0.95)"
          : brushStyle === "rainbow"
            ? `hsl(${hueRef.current}, 100%, 62%)`
            : brushColor;
        const drawScale = (t.scaleX + t.scaleY) / 2;
        const radius = Math.max(6, brushSize * drawScale * (isErasing ? 1.2 : 0.75));

        guideCtx.save();
        guideCtx.strokeStyle = cursorColor;
        guideCtx.lineWidth = 2;
        guideCtx.shadowColor = cursorColor;
        guideCtx.shadowBlur = 18;
        guideCtx.beginPath();
        guideCtx.arc(tipDisplay.x, tipDisplay.y, radius, 0, Math.PI * 2);
        guideCtx.stroke();
        if (active) {
          // Filled centre = clear "drawing now" feedback.
          guideCtx.beginPath();
          guideCtx.fillStyle = cursorColor;
          guideCtx.arc(tipDisplay.x, tipDisplay.y, Math.max(3, radius * 0.4), 0, Math.PI * 2);
          guideCtx.fill();
        }
        guideCtx.restore();

        if (active) {
          if (!strokeActiveRef.current) {
            pushHistory();
            strokeActiveRef.current = true;
            endStroke();
          }
          strokeTo(tipBacking.x, tipBacking.y, brushColor, brushSize, isErasing, brushStyle);
        } else {
          strokeActiveRef.current = false;
          endStroke();
        }
      } else if (!mouseMode) {
        strokeActiveRef.current = false;
        drawingActiveRef.current = false;
        endStroke();
      }

      // Mouse cursor preview.
      if (mouseMode && mousePointRef.current) {
        const rect = ink.getBoundingClientRect();
        const cx = mousePointRef.current.x - rect.left;
        const cy = mousePointRef.current.y - rect.top;
        const cursorColor =
          toolMode === "erase" ? "rgba(255, 155, 155, 0.95)" : brushColor;
        guideCtx.save();
        guideCtx.beginPath();
        guideCtx.strokeStyle = cursorColor;
        guideCtx.lineWidth = 2;
        guideCtx.shadowColor = cursorColor;
        guideCtx.shadowBlur = 18;
        guideCtx.arc(cx, cy, Math.max(6, brushSize * ((t.scaleX + t.scaleY) / 2) * 0.75), 0, Math.PI * 2);
        guideCtx.stroke();
        guideCtx.restore();
      }

      // Blit the backing artwork to the display canvas (mirrored to match video).
      const inkCtx = inkFit.ctx;
      inkCtx.clearRect(0, 0, width, height);
      inkCtx.save();
      if (mirror) {
        inkCtx.translate(width, 0);
        inkCtx.scale(-1, 1);
      }
      inkCtx.drawImage(
        backing,
        t.offsetX,
        t.offsetY,
        BACKING_W * t.scaleX,
        BACKING_H * t.scaleY
      );
      inkCtx.restore();

      raf = requestAnimationFrame(frame);
    };

    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [mouseMode, videoRef]);

  return (
    <div className="drawing-layer">
      <canvas
        ref={inkRef}
        className={`ink-canvas${mouseMode ? " ink-canvas--interactive" : ""}`}
      />
      <canvas ref={guideRef} className="guide-canvas" />
      <div ref={flashRef} className="shutter-flash" aria-hidden="true" />
    </div>
  );
}
