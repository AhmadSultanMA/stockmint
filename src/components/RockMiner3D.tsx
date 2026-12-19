'use client';

import { useFrame, type ThreeEvent } from '@react-three/fiber';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  CanvasTexture,
  LinearFilter,
  Plane,
  Raycaster,
  SRGBColorSpace,
  Vector2,
  Vector3,
  type Camera,
  type Group,
  type MeshStandardMaterial,
} from 'three';
import { clampFloorCoord } from '@/lib/storage';
import type {
  JobMetrics,
  Position3D,
  SalaryBasis,
  ThemeMode,
} from '@/lib/types';
import { formatIDR, getVisualDripRate } from '@/lib/yield-math';

const FLOOR_PLANE = new Plane(new Vector3(0, 1, 0), 0);
const DRAG_THRESHOLD_PX = 6;

export interface RockMiner3DProps {
  metric: JobMetrics;
  position: [number, number, number];
  isSelected: boolean;
  theme: ThemeMode;
  onSelect: (jobId: string) => void;
  onDragStateChange: (isDragging: boolean) => void;
  onDragMove: (jobId: string, x: number, z: number) => void;
  onDragCommit: (jobId: string, position: Position3D) => void;
}

interface MinerBadgeProps {
  title: string;
  basis: SalaryBasis;
  rateLabel: string;
  isSelected: boolean;
  theme: ThemeMode;
  positionY: number;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function MinerBadgeSprite({
  title,
  basis,
  rateLabel,
  isSelected,
  theme,
  positionY,
}: MinerBadgeProps) {
  const texture = useMemo(() => {
    const canvas = document.createElement('canvas');
    const width = 512;
    const height = 192;
    canvas.width = width;
    canvas.height = height;

    const ctx = canvas.getContext('2d');
    if (ctx) {
      const isLight = theme === 'light';
      ctx.clearRect(0, 0, width, height);

      const pad = 16;
      drawRoundedRect(ctx, pad, pad, width - pad * 2, height - pad * 2, 28);
      ctx.fillStyle = isSelected
        ? isLight
          ? 'rgba(255, 255, 255, 0.98)'
          : 'rgba(9, 9, 11, 0.96)'
        : isLight
          ? 'rgba(255, 255, 255, 0.92)'
          : 'rgba(9, 9, 11, 0.86)';
      ctx.fill();

      ctx.lineWidth = isSelected ? 6 : 4;
      ctx.strokeStyle = isSelected
        ? '#f59e0b'
        : isLight
          ? 'rgba(148, 163, 184, 0.7)'
          : 'rgba(63, 63, 70, 0.9)';
      ctx.stroke();

      const trimmedTitle =
        title.length > 13 ? `${title.slice(0, 12)}…` : title;
      ctx.font = '700 38px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
      const titleMetrics = ctx.measureText(trimmedTitle);

      const pillText = `JOB·${basis.toUpperCase()}`;
      ctx.font = '700 24px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
      const pillW = ctx.measureText(pillText).width + 28;
      const pillH = 40;
      const gap = 14;
      const rowTotalW = titleMetrics.width + gap + pillW;
      const rowStartX = Math.max(30, (width - rowTotalW) / 2);
      const rowCenterY = 74;

      ctx.font = '700 38px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
      ctx.fillStyle = isLight ? '#0f172a' : '#fafafa';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(trimmedTitle, rowStartX, rowCenterY);

      const pillX = rowStartX + titleMetrics.width + gap;
      const pillY = rowCenterY - pillH / 2;
      drawRoundedRect(ctx, pillX, pillY, pillW, pillH, 12);
      ctx.fillStyle = isLight ? '#f59e0b24' : '#b4530955';
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = isLight ? '#d9770688' : '#fbbf2477';
      ctx.stroke();

      ctx.font = '700 24px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
      ctx.fillStyle = isLight ? '#b45309' : '#fbbf24';
      ctx.textAlign = 'center';
      ctx.fillText(pillText, pillX + pillW / 2, rowCenterY + 1);

      ctx.font = '600 32px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
      ctx.fillStyle = rateLabel.includes('idle')
        ? isLight
          ? '#64748b'
          : '#a1a1aa'
        : isLight
          ? '#d97706'
          : '#fcd34d';
      ctx.textAlign = 'center';
      ctx.fillText(rateLabel, width / 2, 132);
    }

    const tex = new CanvasTexture(canvas);
    tex.colorSpace = SRGBColorSpace;
    tex.minFilter = LinearFilter;
    tex.magFilter = LinearFilter;
    tex.needsUpdate = true;
    return tex;
  }, [title, basis, rateLabel, isSelected, theme]);

  useEffect(() => {
    return () => {
      texture.dispose();
    };
  }, [texture]);

  return (
    <sprite
      position={[0, positionY, 0]}
      scale={[2.3, 0.85, 1]}
      renderOrder={20}
    >
      <spriteMaterial
        map={texture}
        transparent
        depthTest={false}
        depthWrite={false}
        sizeAttenuation
      />
    </sprite>
  );
}

/**
 * World-space offset from miner pad origin to the ore rock strike point
 * where IDR coin & bill particles burst out.
 */
export function getMinerImpactOffset(): [number, number, number] {
  return [0.34, 0.96, 0.44];
}

export function RockMiner3D({
  metric,
  position,
  isSelected,
  theme,
  onSelect,
  onDragStateChange,
  onDragMove,
  onDragCommit,
}: RockMiner3DProps) {
  const [hovered, setHovered] = useState(false);
  const [isDraggingThis, setIsDraggingThis] = useState(false);
  const upperBodyRef = useRef<Group | null>(null);
  const armPivotRef = useRef<Group | null>(null);
  const rockClusterRef = useRef<Group | null>(null);
  const oreMatRef = useRef<MeshStandardMaterial | null>(null);
  const cleanupDragListenersRef = useRef<(() => void) | null>(null);
  const phaseRef = useRef((metric.job.id.charCodeAt(0) || 2) * 0.61);

  const { job, basis, perSecondIDR } = metric;
  const dripRate = getVisualDripRate(perSecondIDR);
  const isActive = dripRate > 0;
  const isLight = theme === 'light';

  useEffect(() => {
    return () => {
      cleanupDragListenersRef.current?.();
      cleanupDragListenersRef.current = null;
      document.body.style.cursor = 'auto';
    };
  }, []);

  useFrame((_, rawDelta) => {
    const delta = Math.min(rawDelta, 0.05);
    // Bounded swing cadence (cycles/sec) driven by job's IDR/s drip rate
    const cyclesPerSec = isActive
      ? Math.min(2.3, 0.75 + dripRate * 0.14)
      : 0.18;
    phaseRef.current = (phaseRef.current + delta * cyclesPerSec) % 1;
    const c = phaseRef.current;

    // Asymmetric mining curve: 0..0.62 wind-up overhead, 0.62..0.78 fast strike onto rock, 0.78..1.00 rebound
    let armAngle = -0.35;
    let bodyLean = 0.05;
    let impactPulse = 0;

    if (!isActive) {
      armAngle = 0.25 + Math.sin(c * Math.PI * 2) * 0.06;
      bodyLean = 0.04;
    } else if (c < 0.62) {
      const u = c / 0.62;
      const ease = u * u * (3 - 2 * u);
      armAngle = 0.78 - ease * 1.65; // lift pickaxe back overhead (-0.87 rad)
      bodyLean = 0.18 - ease * 0.26;
    } else if (c < 0.78) {
      const u = (c - 0.62) / 0.16;
      const slam = u * u;
      armAngle = -0.87 + slam * 1.82; // slam forward onto ore rock (+0.95 rad)
      bodyLean = -0.08 + slam * 0.34;
      if (u > 0.7) {
        impactPulse = 1;
      }
    } else {
      const u = (c - 0.78) / 0.22;
      armAngle = 0.95 - u * 0.17;
      bodyLean = 0.26 - u * 0.08;
      impactPulse = Math.max(0, 1 - u * 2.2);
    }

    if (armPivotRef.current) {
      armPivotRef.current.rotation.x = armAngle;
    }
    if (upperBodyRef.current) {
      upperBodyRef.current.rotation.x = bodyLean;
    }
    if (rockClusterRef.current) {
      const shake = impactPulse * 0.035;
      rockClusterRef.current.position.set(
        0.34 + (impactPulse > 0 ? Math.sin(c * 90) * shake : 0),
        0.24,
        0.44 - shake * 0.5
      );
      const scalePop = 1 + impactPulse * 0.035;
      rockClusterRef.current.scale.set(scalePop, 1 - impactPulse * 0.025, scalePop);
    }
    if (oreMatRef.current) {
      oreMatRef.current.emissiveIntensity = isActive
        ? 0.45 + impactPulse * 1.15
        : 0.15;
    }
  });

  const handlePointerDown = (e: ThreeEvent<PointerEvent>) => {
    if (e.nativeEvent.pointerType === 'mouse' && e.nativeEvent.button !== 0) {
      return;
    }
    e.stopPropagation();
    cleanupDragListenersRef.current?.();

    const pointerId = e.nativeEvent.pointerId;
    const startClientX = e.nativeEvent.clientX;
    const startClientY = e.nativeEvent.clientY;
    const activeCamera: Camera = e.camera;
    const canvasEl = e.nativeEvent.target as HTMLElement | null;

    const hitVec = new Vector3();
    const hasInitialHit = e.ray.intersectPlane(FLOOR_PLANE, hitVec) !== null;
    const offsetX = hasInitialHit ? position[0] - hitVec.x : 0;
    const offsetZ = hasInitialHit ? position[2] - hitVec.z : 0;

    const raycaster = new Raycaster();
    const ndc = new Vector2();
    let exceededThreshold = false;
    let latestX = clampFloorCoord(position[0]);
    let latestZ = clampFloorCoord(position[2]);

    onDragStateChange(true);

    const finishInteraction = (cancelled: boolean) => {
      window.removeEventListener('pointermove', onWindowPointerMove);
      window.removeEventListener('pointerup', onWindowPointerUp, true);
      window.removeEventListener('pointercancel', onWindowPointerCancel, true);
      window.removeEventListener('blur', onWindowBlur);
      cleanupDragListenersRef.current = null;

      setIsDraggingThis(false);
      onDragStateChange(false);
      document.body.style.cursor = hovered ? 'grab' : 'auto';

      if (exceededThreshold) {
        onDragCommit(job.id, { x: latestX, z: latestZ });
      } else if (!cancelled) {
        onSelect(job.id);
      }
    };

    const onWindowPointerMove = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) {
        return;
      }
      const distPx = Math.hypot(
        ev.clientX - startClientX,
        ev.clientY - startClientY
      );
      if (!exceededThreshold) {
        if (distPx < DRAG_THRESHOLD_PX) {
          return;
        }
        exceededThreshold = true;
        setIsDraggingThis(true);
        document.body.style.cursor = 'grabbing';
      }
      if (!canvasEl) {
        return;
      }
      const rect = canvasEl.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) {
        return;
      }
      ndc.set(
        ((ev.clientX - rect.left) / rect.width) * 2 - 1,
        -((ev.clientY - rect.top) / rect.height) * 2 + 1
      );
      raycaster.setFromCamera(ndc, activeCamera);

      if (raycaster.ray.intersectPlane(FLOOR_PLANE, hitVec) !== null) {
        latestX = clampFloorCoord(hitVec.x + offsetX);
        latestZ = clampFloorCoord(hitVec.z + offsetZ);
        onDragMove(job.id, latestX, latestZ);
      }
    };

    const onWindowPointerUp = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) {
        return;
      }
      finishInteraction(false);
    };

    const onWindowPointerCancel = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) {
        return;
      }
      finishInteraction(true);
    };

    const onWindowBlur = () => {
      finishInteraction(true);
    };

    window.addEventListener('pointermove', onWindowPointerMove);
    window.addEventListener('pointerup', onWindowPointerUp, true);
    window.addEventListener('pointercancel', onWindowPointerCancel, true);
    window.addEventListener('blur', onWindowBlur);

    cleanupDragListenersRef.current = () => {
      window.removeEventListener('pointermove', onWindowPointerMove);
      window.removeEventListener('pointerup', onWindowPointerUp, true);
      window.removeEventListener('pointercancel', onWindowPointerCancel, true);
      window.removeEventListener('blur', onWindowBlur);
      onDragStateChange(false);
    };
  };

  const handlePointerOver = (e: ThreeEvent<PointerEvent>) => {
    e.stopPropagation();
    setHovered(true);
    if (!isDraggingThis) {
      document.body.style.cursor = 'grab';
    }
  };

  const handlePointerOut = () => {
    setHovered(false);
    if (!isDraggingThis) {
      document.body.style.cursor = 'auto';
    }
  };

  const ringEmissiveIntensity = isSelected
    ? 1.5
    : hovered
      ? 1.05
      : isActive
        ? 0.55
        : 0.14;
  const rateLabel =
    perSecondIDR > 0
      ? `+${formatIDR(perSecondIDR, {
          decimals: perSecondIDR < 0.01 ? 4 : perSecondIDR < 1 ? 3 : 2,
        })}/s`
      : 'Rp 0 · idle';

  // Angle from worker (-0.34, -0.38) facing toward ore rock (+0.34, +0.44)
  const facingYaw = Math.atan2(0.68, 0.82);

  return (
    <group
      position={position}
      onPointerDown={handlePointerDown}
      onClick={(e) => e.stopPropagation()}
      onPointerOver={handlePointerOver}
      onPointerOut={handlePointerOut}
    >
      {/* Active Floor Drag Placement Reticle */}
      {isDraggingThis && (
        <mesh position={[0, 0.03, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[1.55, 1.72, 36]} />
          <meshBasicMaterial color="#f59e0b" transparent opacity={0.9} />
        </mesh>
      )}

      {/* Quarry Workpad Plinth */}
      <mesh position={[0, 0.12, 0]} receiveShadow castShadow>
        <cylinderGeometry args={[1.38, 1.5, 0.24, 20]} />
        <meshStandardMaterial
          color={isLight ? '#cbd5e1' : '#1c1917'}
          metalness={0.28}
          roughness={0.68}
        />
      </mesh>

      {/* Amber Selection / Active Job Ring */}
      <mesh position={[0, 0.25, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[1.2, 1.35, 32]} />
        <meshStandardMaterial
          color="#f59e0b"
          emissive="#f59e0b"
          emissiveIntensity={ringEmissiveIntensity}
          roughness={0.28}
        />
      </mesh>

      {/* ORE ROCK NODE */}
      <group ref={rockClusterRef} position={[0.34, 0.24, 0.44]}>
        {/* Main Craggy Boulder */}
        <mesh position={[0, 0.44, 0]} rotation={[0.2, 0.5, -0.15]} castShadow receiveShadow>
          <dodecahedronGeometry args={[0.56, 0]} />
          <meshStandardMaterial
            color={isLight ? '#64748b' : '#3f3f46'}
            metalness={0.22}
            roughness={0.85}
          />
        </mesh>
        {/* Secondary Flanking Rock */}
        <mesh position={[0.34, 0.26, -0.22]} rotation={[-0.3, 0.8, 0.2]} castShadow receiveShadow>
          <dodecahedronGeometry args={[0.34, 0]} />
          <meshStandardMaterial
            color={isLight ? '#475569' : '#27272a'}
            metalness={0.2}
            roughness={0.88}
          />
        </mesh>
        <mesh position={[-0.28, 0.22, 0.32]} rotation={[0.4, -0.4, 0.1]} castShadow receiveShadow>
          <dodecahedronGeometry args={[0.28, 0]} />
          <meshStandardMaterial
            color={isLight ? '#475569' : '#27272a'}
            metalness={0.2}
            roughness={0.88}
          />
        </mesh>

        {/* Glowing Gold & Emerald IDR Ore Veins */}
        <mesh position={[-0.14, 0.68, -0.18]} rotation={[0.3, 0.4, 0.5]} castShadow>
          <octahedronGeometry args={[0.17, 0]} />
          <meshStandardMaterial
            ref={oreMatRef}
            color="#fbbf24"
            emissive="#f59e0b"
            emissiveIntensity={0.45}
            metalness={0.88}
            roughness={0.18}
          />
        </mesh>
        <mesh position={[0.18, 0.58, 0.22]} rotation={[-0.4, 0.2, 0.6]} castShadow>
          <octahedronGeometry args={[0.14, 0]} />
          <meshStandardMaterial
            color="#34d399"
            emissive="#10b981"
            emissiveIntensity={isActive ? 0.55 : 0.15}
            metalness={0.65}
            roughness={0.22}
          />
        </mesh>
        <mesh position={[0.06, 0.86, -0.02]} rotation={[0.1, 0.9, -0.3]} castShadow>
          <octahedronGeometry args={[0.12, 0]} />
          <meshStandardMaterial
            color="#fde047"
            emissive="#d97706"
            emissiveIntensity={isActive ? 0.5 : 0.15}
            metalness={0.9}
            roughness={0.18}
          />
        </mesh>
      </group>

      {/* PROCEDURAL 3D MINER CHARACTER */}
      <group position={[-0.34, 0.24, -0.38]} rotation={[0, facingYaw, 0]}>
        {/* Work Boots */}
        <mesh position={[-0.13, 0.08, 0.04]} castShadow>
          <boxGeometry args={[0.15, 0.16, 0.24]} />
          <meshStandardMaterial color="#451a03" roughness={0.75} />
        </mesh>
        <mesh position={[0.13, 0.08, 0.04]} castShadow>
          <boxGeometry args={[0.15, 0.16, 0.24]} />
          <meshStandardMaterial color="#451a03" roughness={0.75} />
        </mesh>

        {/* Denim / Utility Trousers (Legs) */}
        <mesh position={[-0.13, 0.34, 0]} castShadow>
          <boxGeometry args={[0.16, 0.38, 0.18]} />
          <meshStandardMaterial color="#1e3a8a" roughness={0.7} />
        </mesh>
        <mesh position={[0.13, 0.34, 0]} castShadow>
          <boxGeometry args={[0.16, 0.38, 0.18]} />
          <meshStandardMaterial color="#1e3a8a" roughness={0.7} />
        </mesh>

        {/* Upper Body Pivot (hips at y = 0.53) */}
        <group ref={upperBodyRef} position={[0, 0.53, 0]}>
          {/* Work Shirt & Hi-Vis Safety Vest */}
          <mesh position={[0, 0.24, 0]} castShadow>
            <boxGeometry args={[0.42, 0.46, 0.25]} />
            <meshStandardMaterial color="#ea580c" roughness={0.55} />
          </mesh>
          {/* Reflective Safety Stripes */}
          <mesh position={[0, 0.18, 0]} castShadow>
            <boxGeometry args={[0.43, 0.06, 0.26]} />
            <meshStandardMaterial
              color="#fde047"
              emissive="#eab308"
              emissiveIntensity={0.25}
              roughness={0.35}
            />
          </mesh>

          {/* Head */}
          <mesh position={[0, 0.61, 0]} castShadow>
            <sphereGeometry args={[0.165, 16, 16]} />
            <meshStandardMaterial color="#fDBA74" roughness={0.6} />
          </mesh>

          {/* Miner Hard-Hat + Headlamp */}
          <group position={[0, 0.68, 0]}>
            <mesh castShadow>
              <sphereGeometry
                args={[0.185, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.55]}
              />
              <meshStandardMaterial
                color="#facc15"
                metalness={0.25}
                roughness={0.3}
              />
            </mesh>
            {/* Helmet Brim */}
            <mesh position={[0, 0.01, 0.03]} rotation={[0.08, 0, 0]} castShadow>
              <cylinderGeometry args={[0.21, 0.22, 0.025, 18]} />
              <meshStandardMaterial color="#eab308" roughness={0.35} />
            </mesh>
            {/* Glowing LED Headlamp */}
            <mesh position={[0, 0.07, 0.18]}>
              <cylinderGeometry
                args={[0.045, 0.045, 0.05, 12]}
                // Rotate cylinder to face forward along +Z
              />
              <meshStandardMaterial
                color="#fef08a"
                emissive="#fef08a"
                emissiveIntensity={1.2}
              />
            </mesh>
          </group>

          {/* Articulated Arms + Pickaxe Swing Pivot (shoulders at y = 0.4) */}
          <group ref={armPivotRef} position={[0, 0.4, 0.02]}>
            {/* Left & Right Arms */}
            <mesh
              position={[-0.22, -0.02, 0.2]}
              rotation={[Math.PI / 2.3, 0, -0.22]}
              castShadow
            >
              <cylinderGeometry args={[0.055, 0.05, 0.46, 10]} />
              <meshStandardMaterial color="#334155" roughness={0.6} />
            </mesh>
            <mesh
              position={[0.22, -0.02, 0.2]}
              rotation={[Math.PI / 2.3, 0, 0.22]}
              castShadow
            >
              <cylinderGeometry args={[0.055, 0.05, 0.46, 10]} />
              <meshStandardMaterial color="#334155" roughness={0.6} />
            </mesh>

            {/* Pickaxe Assembly */}
            <group position={[0, 0.06, 0.36]} rotation={[0.45, 0, 0]}>
              {/* Ash Wood Handle */}
              <mesh position={[0, 0.24, 0]} castShadow>
                <cylinderGeometry args={[0.032, 0.038, 0.88, 10]} />
                <meshStandardMaterial color="#92400e" roughness={0.65} />
              </mesh>
              {/* Forged Steel Collar */}
              <mesh position={[0, 0.62, 0]} castShadow>
                <boxGeometry args={[0.11, 0.12, 0.13]} />
                <meshStandardMaterial
                  color="#94a3b8"
                  metalness={0.85}
                  roughness={0.25}
                />
              </mesh>
              {/* Forward Pick Prong */}
              <mesh
                position={[0, 0.59, 0.22]}
                rotation={[Math.PI / 2 + 0.18, 0, 0]}
                castShadow
              >
                <coneGeometry args={[0.052, 0.38, 8]} />
                <meshStandardMaterial
                  color="#e2e8f0"
                  metalness={0.9}
                  roughness={0.2}
                />
              </mesh>
              {/* Rear Pick Prong */}
              <mesh
                position={[0, 0.59, -0.2]}
                rotation={[-Math.PI / 2 - 0.16, 0, 0]}
                castShadow
              >
                <coneGeometry args={[0.048, 0.34, 8]} />
                <meshStandardMaterial
                  color="#cbd5e1"
                  metalness={0.88}
                  roughness={0.22}
                />
              </mesh>
            </group>
          </group>
        </group>
      </group>

      {/* Floating 3D Sprite Telemetry Badge */}
      <MinerBadgeSprite
        title={job.title}
        basis={basis}
        rateLabel={rateLabel}
        isSelected={isSelected}
        theme={theme}
        positionY={2.5}
      />
    </group>
  );
}
