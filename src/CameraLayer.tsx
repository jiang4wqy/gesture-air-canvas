import { useAppStore } from "./store";

type CameraLayerProps = {
  videoRef: React.RefObject<HTMLVideoElement | null>;
};

export function CameraLayer({ videoRef }: CameraLayerProps) {
  const mirror = useAppStore((state) => state.settings.mirror);

  return (
    <div className="camera-shell" aria-hidden="true">
      <video
        ref={videoRef}
        className={`camera-feed${mirror ? "" : " camera-feed--unmirrored"}`}
        playsInline
        muted
      />
      <div className="camera-veils" />
      <div className="scanlines" />
    </div>
  );
}
