import { useState } from "react";
import { useAppStore } from "./store";
import type { GestureName, ParticleMode, TrackingStatus } from "./types";

const gestureLabels: Record<GestureName, string> = {
  open_palm: "暂停",
  fist: "擦除",
  pinch: "绘画",
  wave: "切换形态",
  two_hands_scale: "缩放粒子",
  frame: "取景框",
  none: "无手势"
};

const statusLabels: Record<TrackingStatus, string> = {
  idle: "待机",
  "requesting-camera": "请求摄像头",
  "loading-model": "加载模型",
  tracking: "追踪中",
  "no-hand": "未见手部",
  "camera-denied": "权限被拒",
  unsupported: "不支持",
  error: "出错"
};

const particleModeLabels: Record<ParticleMode, string> = {
  sphere: "球体",
  ring: "光环",
  spiral: "螺旋",
  "wave field": "波场",
  constellation: "星座"
};

const tips = [
  "捏合拇指与食指即可绘画",
  "可在工具栏切换为「食指」触发：伸食指即画",
  "握拳在指尖下方擦除",
  "左右挥手切换粒子形态",
  "双手张合缩放粒子场",
  "双手比出方框，保持约 1.5 秒即可拍照保存",
  "手感不顺时，调节工具栏的「灵敏度」"
];

export function HUDOverlay() {
  const [showGuide, setShowGuide] = useState(true);
  const hudInfo = useAppStore((state) => state.hudInfo);
  const trackingStatus = useAppStore((state) => state.trackingStatus);
  const particleMode = useAppStore((state) => state.particleMode);
  const paused = useAppStore((state) => state.paused);
  const drawMode = useAppStore((state) => state.drawMode);
  const errorMessage = useAppStore((state) => state.errorMessage);

  // In point mode the index-finger draw lives in the "none" gesture, so show a
  // clearer readout than "无手势" while the user is actually drawing.
  const label =
    drawMode === "point" && hudInfo.pointing && hudInfo.activeGesture === "none"
      ? "指向绘画"
      : gestureLabels[hudInfo.activeGesture];
  const confidence = Math.round(hudInfo.confidence * 100);
  const statusText = paused ? "已暂停" : statusLabels[trackingStatus];

  return (
    <div className="hud">
      <header className="hud-top">
        <div>
          <p className="eyebrow">本地手势追踪</p>
          <h1>空中画布全息</h1>
        </div>
        <div className="status-pill" data-state={paused ? "paused" : trackingStatus}>
          {statusText}
        </div>
      </header>

      <section className="gesture-readout">
        <span className="readout-label">动作</span>
        <strong>{label}</strong>
        <span>{confidence}% 置信度</span>
      </section>

      <aside className="telemetry">
        <div>
          <span>粒子形态</span>
          <strong>{particleModeLabels[particleMode]}</strong>
        </div>
        <div>
          <span>帧率</span>
          <strong>{hudInfo.fps || "--"}</strong>
        </div>
        <div>
          <span>手数</span>
          <strong>{hudInfo.handCount}</strong>
        </div>
      </aside>

      <section className="gesture-guide" aria-label="手势说明">
        <button
          type="button"
          className="guide-toggle"
          onClick={() => setShowGuide((v) => !v)}
        >
          {showGuide ? "隐藏手势说明" : "显示手势说明"}
        </button>
        {showGuide ? tips.map((tip) => <p key={tip}>{tip}</p>) : null}
      </section>

      <footer className="privacy-note">
        摄像头画面仅在本浏览器中处理，画作保留在本页面，不会上传。
      </footer>

      {errorMessage ? <div className="error-toast">{errorMessage}</div> : null}
    </div>
  );
}
