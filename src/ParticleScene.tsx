import { Canvas, useFrame } from "@react-three/fiber";
import { Sparkles } from "@react-three/drei";
import { useMemo, useRef } from "react";
import * as THREE from "three";
import { useAppStore } from "./store";
import type { Landmark, ParticleMode } from "./types";

const isMobile =
  typeof navigator !== "undefined" &&
  /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
const particleCount = isMobile ? 10000 : 20000;

function randomSpherePoint(radius: number, index: number, total: number) {
  const phi = Math.acos(1 - (2 * (index + 0.5)) / total);
  const theta = Math.PI * (1 + Math.sqrt(5)) * index;
  const r = radius * (0.75 + Math.random() * 0.25);

  return new THREE.Vector3(
    Math.cos(theta) * Math.sin(phi) * r,
    Math.sin(theta) * Math.sin(phi) * r,
    Math.cos(phi) * r
  );
}

function targetForMode(mode: ParticleMode, index: number, total: number) {
  const t = index / total;
  const angle = t * Math.PI * 2;

  if (mode === "ring") {
    const radius = 1.65 + Math.sin(index * 0.11) * 0.22;
    return new THREE.Vector3(
      Math.cos(angle) * radius,
      Math.sin(index * 0.037) * 0.36,
      Math.sin(angle) * radius
    );
  }

  if (mode === "spiral") {
    const turns = 7.5;
    const spiralAngle = t * Math.PI * 2 * turns;
    const radius = 0.22 + t * 1.9;
    return new THREE.Vector3(
      Math.cos(spiralAngle) * radius,
      (t - 0.5) * 3,
      Math.sin(spiralAngle) * radius
    );
  }

  if (mode === "wave field") {
    const side = Math.sqrt(total);
    const x = ((index % side) / side - 0.5) * 4.2;
    const z = (Math.floor(index / side) / side - 0.5) * 3.2;
    const y = Math.sin(x * 2.2 + z * 1.4) * 0.28;
    return new THREE.Vector3(x, y, z);
  }

  if (mode === "constellation") {
    const cluster = index % 12;
    const clusterAngle = (cluster / 12) * Math.PI * 2;
    const center = new THREE.Vector3(
      Math.cos(clusterAngle) * 1.7,
      Math.sin(cluster * 1.37) * 0.95,
      Math.sin(clusterAngle) * 1.15
    );
    return center.add(randomSpherePoint(0.42, index, total));
  }

  return randomSpherePoint(1.45, index, total);
}

function landmarkToWorld(point: Landmark | undefined) {
  if (!point) return new THREE.Vector3(0, 0, 0);
  return new THREE.Vector3((0.5 - point.x) * 4, (0.5 - point.y) * 2.7, 0.25);
}

function ParticleField() {
  const pointsRef = useRef<THREE.Points>(null);
  const geometryRef = useRef<THREE.BufferGeometry>(null);
  const materialRef = useRef<THREE.PointsMaterial>(null);
  const lastModeRef = useRef<ParticleMode>("sphere");
  const lastActiveRef = useRef(-1);
  const targetPositionsRef = useRef<Float32Array>(new Float32Array(particleCount * 3));

  const { positions, colors, velocities } = useMemo(() => {
    const positions = new Float32Array(particleCount * 3);
    const colors = new Float32Array(particleCount * 3);
    const velocities = new Float32Array(particleCount * 3);

    for (let i = 0; i < particleCount; i += 1) {
      const point = targetForMode("sphere", i, particleCount);
      const offset = i * 3;
      positions[offset] = point.x;
      positions[offset + 1] = point.y;
      positions[offset + 2] = point.z;
      colors[offset] = 0.2;
      colors[offset + 1] = 0.86;
      colors[offset + 2] = 1;
      velocities[offset] = (Math.random() - 0.5) * 0.004;
      velocities[offset + 1] = (Math.random() - 0.5) * 0.004;
      velocities[offset + 2] = (Math.random() - 0.5) * 0.004;
    }

    return { positions, colors, velocities };
  }, []);

  function rebuildTargets(mode: ParticleMode) {
    const targetPositions = targetPositionsRef.current;
    for (let i = 0; i < particleCount; i += 1) {
      const target = targetForMode(mode, i, particleCount);
      const offset = i * 3;
      targetPositions[offset] = target.x;
      targetPositions[offset + 1] = target.y;
      targetPositions[offset + 2] = target.z;
    }
  }

  useMemo(() => rebuildTargets("sphere"), []);

  useFrame(({ clock }) => {
    const state = useAppStore.getState();
    const { gesture, particleMode, paused, settings } = state;
    if (paused) return;

    const targetPositions = targetPositionsRef.current;
    const geometry = geometryRef.current;
    const positionAttr = geometry?.getAttribute("position");
    const colorAttr = geometry?.getAttribute("color");

    if (!geometry || !positionAttr || !colorAttr) return;

    if (lastModeRef.current !== particleMode) {
      rebuildTargets(particleMode);
      lastModeRef.current = particleMode;
    }

    // Low-power mode renders/updates only half the particles.
    const activeCount = settings.lowPower
      ? Math.floor(particleCount / 2)
      : particleCount;
    if (lastActiveRef.current !== activeCount) {
      geometry.setDrawRange(0, activeCount);
      lastActiveRef.current = activeCount;
    }

    const elapsed = clock.elapsedTime;
    const hand = gesture.hands[0];
    const pinchPoint = landmarkToWorld(hand?.landmarks[8]);
    const twoHandScale =
      gesture.twoHandDistance === null
        ? 1
        : THREE.MathUtils.clamp(gesture.twoHandDistance * 2.3, 0.72, 1.85);
    const gestureScale =
      gesture.activeGesture === "open_palm"
        ? 1.45
        : gesture.activeGesture === "fist"
          ? 0.42
          : gesture.activeGesture === "two_hands_scale"
            ? twoHandScale
            : 1;
    const attraction =
      gesture.activeGesture === "fist"
        ? 0.13
        : gesture.activeGesture === "pinch"
          ? 0.18
          : 0.055;
    const goldMix =
      gesture.activeGesture === "pinch" ? gesture.pinchStrength : 0;

    for (let i = 0; i < activeCount; i += 1) {
      const offset = i * 3;
      let targetX = targetPositions[offset] * gestureScale;
      let targetY = targetPositions[offset + 1] * gestureScale;
      let targetZ = targetPositions[offset + 2] * gestureScale;

      if (gesture.activeGesture === "pinch") {
        const localPull = 0.28 + gesture.pinchStrength * 0.5;
        targetX = THREE.MathUtils.lerp(targetX, pinchPoint.x, localPull);
        targetY = THREE.MathUtils.lerp(targetY, pinchPoint.y, localPull);
        targetZ = THREE.MathUtils.lerp(targetZ, pinchPoint.z, localPull);
      }

      if (gesture.activeGesture === "open_palm") {
        targetY += Math.sin(elapsed * 2 + i * 0.015) * 0.28;
        targetX += Math.cos(elapsed * 1.4 + i * 0.01) * 0.1;
      }

      positions[offset] +=
        (targetX - positions[offset]) * attraction + velocities[offset];
      positions[offset + 1] +=
        (targetY - positions[offset + 1]) * attraction + velocities[offset + 1];
      positions[offset + 2] +=
        (targetZ - positions[offset + 2]) * attraction + velocities[offset + 2];

      const pulse = 0.5 + Math.sin(elapsed * 2.5 + i * 0.013) * 0.5;
      colors[offset] = THREE.MathUtils.lerp(0.12 + pulse * 0.14, 1, goldMix);
      colors[offset + 1] = THREE.MathUtils.lerp(0.78 + pulse * 0.18, 0.76, goldMix);
      colors[offset + 2] = THREE.MathUtils.lerp(1, 0.22, goldMix);
    }

    positionAttr.needsUpdate = true;
    colorAttr.needsUpdate = true;

    if (pointsRef.current) {
      pointsRef.current.rotation.y +=
        gesture.activeGesture === "fist" ? 0.012 : 0.0035;
      pointsRef.current.rotation.x = Math.sin(elapsed * 0.23) * 0.08;
    }

    if (materialRef.current) {
      materialRef.current.size =
        gesture.activeGesture === "open_palm" ? 0.021 : 0.016;
      materialRef.current.opacity =
        gesture.activeGesture === "none" ? 0.68 : 0.92;
    }
  });

  return (
    <points ref={pointsRef}>
      <bufferGeometry ref={geometryRef}>
        <bufferAttribute
          attach="attributes-position"
          args={[positions, 3]}
        />
        <bufferAttribute
          attach="attributes-color"
          args={[colors, 3]}
        />
      </bufferGeometry>
      <pointsMaterial
        ref={materialRef}
        size={0.016}
        vertexColors
        transparent
        opacity={0.9}
        blending={THREE.AdditiveBlending}
        depthWrite={false}
      />
    </points>
  );
}

export function ParticleScene() {
  const showParticles = useAppStore((state) => state.settings.showParticles);
  const lowPower = useAppStore((state) => state.settings.lowPower);
  const paused = useAppStore((state) => state.paused);

  if (!showParticles) return null;

  const maxDpr = lowPower ? 1 : isMobile ? 1.25 : 1.75;

  return (
    <Canvas
      className="particle-canvas"
      camera={{ position: [0, 0, 5.4], fov: 52 }}
      gl={{ antialias: !lowPower, alpha: true, powerPreference: "high-performance" }}
      dpr={[1, maxDpr]}
      frameloop={paused ? "never" : "always"}
    >
      <fog attach="fog" args={["#04101d", 4.2, 8.4]} />
      <ambientLight intensity={0.7} />
      <pointLight position={[2.5, 2, 3]} intensity={2.2} color="#6ee7ff" />
      <pointLight position={[-2, -1.5, 2]} intensity={1.5} color="#f8c76b" />
      {!lowPower ? (
        <Sparkles
          count={80}
          speed={0.25}
          size={2.5}
          scale={[4, 2.4, 3.4]}
          color="#8feaff"
        />
      ) : null}
      <ParticleField />
    </Canvas>
  );
}
