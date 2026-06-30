import { useRef, useState } from "react";
import { CameraLayer } from "./CameraLayer";
import { ControlPanel } from "./ControlPanel";
import { DrawingLayer } from "./DrawingLayer";
import { HUDOverlay } from "./HUDOverlay";
import { ParticleScene } from "./ParticleScene";
import { useAppStore } from "./store";
import { useHandTracking } from "./useHandTracking";

function StartPanel({
  onStart,
  onMouseMode
}: {
  onStart: () => void;
  onMouseMode: () => void;
}) {
  const status = useAppStore((state) => state.trackingStatus);
  const errorMessage = useAppStore((state) => state.errorMessage);
  const isBusy = status === "requesting-camera" || status === "loading-model";
  const hadError =
    status === "camera-denied" || status === "error" || status === "unsupported";

  const primaryLabel = isBusy
    ? "正在初始化…"
    : hadError
      ? "重试"
      : "启用摄像头";

  return (
    <div className="start-panel">
      <p className="eyebrow">网络摄像头 · 空中画布</p>
      <h2>把你的手变成画笔。</h2>
      <p>
        捏合绘画，握拳擦除，挥手切换粒子形态，双手调整画笔大小。摄像头画面全程在本地处理。
      </p>
      <button type="button" onClick={onStart} disabled={isBusy}>
        {primaryLabel}
      </button>
      <button type="button" className="ghost" onClick={onMouseMode} disabled={isBusy}>
        用鼠标绘画（无需摄像头）
      </button>
      {errorMessage ? <span className="start-error">{errorMessage}</span> : null}
    </div>
  );
}

export default function App() {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const { start, stop, started } = useHandTracking(videoRef);
  const [mouseMode, setMouseMode] = useState(false);

  const active = started || mouseMode;

  const handleStop = () => {
    stop();
    setMouseMode(false);
  };

  return (
    <main className="app-shell">
      <CameraLayer videoRef={videoRef} />
      <DrawingLayer videoRef={videoRef} mouseMode={mouseMode && !started} />
      <ParticleScene />
      {active ? <HUDOverlay /> : null}
      {active ? <ControlPanel onStop={handleStop} /> : null}
      {!active ? (
        <StartPanel onStart={start} onMouseMode={() => setMouseMode(true)} />
      ) : null}
    </main>
  );
}
