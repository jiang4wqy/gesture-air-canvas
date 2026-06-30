import { useState } from "react";
import { presetColors, particleModes, useAppStore } from "./store";
import type { BrushStyle } from "./store";
import type { ParticleMode } from "./types";

const brushStyleLabels: Record<BrushStyle, string> = {
  neon: "霓虹",
  solid: "实心",
  rainbow: "彩虹"
};
const brushStyles: BrushStyle[] = ["neon", "solid", "rainbow"];

const particleModeLabels: Record<ParticleMode, string> = {
  sphere: "球体",
  ring: "光环",
  spiral: "螺旋",
  "wave field": "波场",
  constellation: "星座"
};

type ControlPanelProps = {
  onStop: () => void;
};

export function ControlPanel({ onStop }: ControlPanelProps) {
  const [open, setOpen] = useState(true);
  const brushColor = useAppStore((s) => s.brushColor);
  const brushSize = useAppStore((s) => s.brushSize);
  const toolMode = useAppStore((s) => s.toolMode);
  const drawMode = useAppStore((s) => s.drawMode);
  const brushStyle = useAppStore((s) => s.brushStyle);
  const sensitivity = useAppStore((s) => s.sensitivity);
  const particleMode = useAppStore((s) => s.particleMode);
  const settings = useAppStore((s) => s.settings);

  const setBrushColor = useAppStore((s) => s.setBrushColor);
  const setBrushSize = useAppStore((s) => s.setBrushSize);
  const setToolMode = useAppStore((s) => s.setToolMode);
  const setDrawMode = useAppStore((s) => s.setDrawMode);
  const setBrushStyle = useAppStore((s) => s.setBrushStyle);
  const setSensitivity = useAppStore((s) => s.setSensitivity);
  const setParticleMode = useAppStore((s) => s.setParticleMode);
  const toggleSetting = useAppStore((s) => s.toggleSetting);
  const requestCanvasCommand = useAppStore((s) => s.requestCanvasCommand);

  return (
    <div className={`control-panel${open ? "" : " control-panel--closed"}`}>
      <button
        type="button"
        className="panel-toggle"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
      >
        {open ? "隐藏工具栏 ›" : "‹ 工具栏"}
      </button>

      {open ? (
        <div className="panel-body">
          <section className="panel-group">
            <span className="panel-label">画笔颜色</span>
            <div className="swatches">
              {presetColors.map((color) => (
                <button
                  key={color}
                  type="button"
                  className={`swatch${color === brushColor ? " swatch--active" : ""}`}
                  style={{ background: color }}
                  onClick={() => setBrushColor(color)}
                  aria-label={`颜色 ${color}`}
                />
              ))}
              <label className="swatch swatch--custom" aria-label="自定义颜色">
                <input
                  type="color"
                  value={brushColor}
                  onChange={(e) => setBrushColor(e.target.value)}
                />
              </label>
            </div>
          </section>

          <section className="panel-group">
            <span className="panel-label">画笔大小 · {brushSize}</span>
            <input
              type="range"
              min={2}
              max={48}
              value={brushSize}
              onChange={(e) => setBrushSize(Number(e.target.value))}
            />
          </section>

          <section className="panel-group">
            <span className="panel-label">笔刷风格</span>
            <select
              value={brushStyle}
              onChange={(e) => setBrushStyle(e.target.value as BrushStyle)}
            >
              {brushStyles.map((style) => (
                <option key={style} value={style}>
                  {brushStyleLabels[style]}
                </option>
              ))}
            </select>
          </section>

          <section className="panel-group">
            <span className="panel-label">工具</span>
            <div className="seg">
              <button
                type="button"
                className={toolMode === "draw" ? "seg-active" : ""}
                onClick={() => setToolMode("draw")}
              >
                绘画
              </button>
              <button
                type="button"
                className={toolMode === "erase" ? "seg-active" : ""}
                onClick={() => setToolMode("erase")}
              >
                擦除
              </button>
            </div>
          </section>

          <section className="panel-group">
            <span className="panel-label">绘画触发</span>
            <div className="seg">
              <button
                type="button"
                className={drawMode === "pinch" ? "seg-active" : ""}
                onClick={() => setDrawMode("pinch")}
              >
                捏合
              </button>
              <button
                type="button"
                className={drawMode === "point" ? "seg-active" : ""}
                onClick={() => setDrawMode("point")}
              >
                食指
              </button>
            </div>
          </section>

          <section className="panel-group">
            <span className="panel-label">
              灵敏度 · {Math.round(sensitivity * 100)}
            </span>
            <input
              type="range"
              min={0}
              max={100}
              value={Math.round(sensitivity * 100)}
              onChange={(e) => setSensitivity(Number(e.target.value) / 100)}
            />
          </section>

          <section className="panel-group panel-actions">
            <button type="button" onClick={() => requestCanvasCommand("undo")}>
              撤销
            </button>
            <button type="button" onClick={() => requestCanvasCommand("clear")}>
              清空
            </button>
            <button
              type="button"
              className="primary"
              onClick={() => requestCanvasCommand("save")}
            >
              保存 PNG
            </button>
          </section>

          <section className="panel-group">
            <span className="panel-label">粒子形态</span>
            <select
              value={particleMode}
              onChange={(e) => setParticleMode(e.target.value as ParticleMode)}
            >
              {particleModes.map((mode) => (
                <option key={mode} value={mode}>
                  {particleModeLabels[mode]}
                </option>
              ))}
            </select>
          </section>

          <section className="panel-group panel-switches">
            <label>
              <input
                type="checkbox"
                checked={settings.mirror}
                onChange={() => toggleSetting("mirror")}
              />
              镜像画面
            </label>
            <label>
              <input
                type="checkbox"
                checked={settings.showParticles}
                onChange={() => toggleSetting("showParticles")}
              />
              显示粒子
            </label>
            <label>
              <input
                type="checkbox"
                checked={settings.lowPower}
                onChange={() => toggleSetting("lowPower")}
              />
              低功耗
            </label>
          </section>

          <button type="button" className="panel-stop" onClick={onStop}>
            停止摄像头
          </button>
        </div>
      ) : null}
    </div>
  );
}
