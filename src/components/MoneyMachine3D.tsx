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
  type Mesh,
} from 'three';
import { clampFloorCoord } from '@/lib/storage';
import type {
  HoldingMetrics,
  LevelTierId,
  Position3D,
  ThemeMode,
} from '@/lib/types';
import { formatIDR, getVisualDripRate } from '@/lib/yield-math';

const FLOOR_PLANE = new Plane(new Vector3(0, 1, 0), 0);
const DRAG_THRESHOLD_PX = 6;

export interface MoneyMachine3DProps {
  metric: HoldingMetrics;
  position: [number, number, number];
  isSelected: boolean;
  theme: ThemeMode;
  onSelect: (holdingId: string) => void;
  onDragStateChange: (isDragging: boolean) => void;
  onDragMove: (holdingId: string, x: number, z: number) => void;
  onDragCommit: (holdingId: string, position: Position3D) => void;
}

interface MachineBadgeProps {
  ticker: string;
  level: LevelTierId;
  tierAccent: string;
  tierColor: string;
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

/**
 * Native Three.js Sprite + CanvasTexture telemetry badge.
 * Avoids nested ReactDOM roots (fixes React 19 concurrent unmount error from drei <Html>).
 */
function MachineBadgeSprite({
  ticker,
  level,
  tierAccent,
  tierColor,
  rateLabel,
  isSelected,
  theme,
  positionY,
}: MachineBadgeProps) {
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

      // Card background
      const pad = 16;
      const cardW = width - pad * 2;
      const cardH = height - pad * 2;
      drawRoundedRect(ctx, pad, pad, cardW, cardH, 28);
      ctx.fillStyle = isSelected
        ? isLight
          ? 'rgba(255, 255, 255, 0.98)'
          : 'rgba(9, 9, 11, 0.96)'
        : isLight
          ? 'rgba(255, 255, 255, 0.92)'
          : 'rgba(9, 9, 11, 0.86)';
      ctx.fill();

      // Card border
      ctx.lineWidth = isSelected ? 6 : 4;
      ctx.strokeStyle = isSelected
        ? '#10b981'
        : isLight
          ? 'rgba(148, 163, 184, 0.7)'
          : 'rgba(63, 63, 70, 0.9)';
      ctx.stroke();

      // Row 1: Ticker + Level pill measured together for centered layout
      ctx.font = '700 44px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
      const tickerText = ticker.slice(0, 12);
      const tickerMetrics = ctx.measureText(tickerText);
      const pillText = `Lv.${level}`;
      ctx.font = '700 28px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
      const pillTextWidth = ctx.measureText(pillText).width;
      const pillPadX = 18;
      const pillW = pillTextWidth + pillPadX * 2;
      const pillH = 44;
      const gap = 16;
      const rowTotalW = tickerMetrics.width + gap + pillW;
      const rowStartX = (width - rowTotalW) / 2;
      const rowCenterY = 76;

      ctx.font = '700 44px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
      ctx.fillStyle = isLight ? '#0f172a' : '#fafafa';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(tickerText, rowStartX, rowCenterY);

      const pillX = rowStartX + tickerMetrics.width + gap;
      const pillY = rowCenterY - pillH / 2;
      drawRoundedRect(ctx, pillX, pillY, pillW, pillH, 12);
      ctx.fillStyle = isLight ? `${tierColor}22` : `${tierColor}55`;
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = isLight ? `${tierColor}88` : `${tierAccent}66`;
      ctx.stroke();

      ctx.font = '700 28px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
      ctx.fillStyle = isLight ? tierColor : tierAccent;
      ctx.textAlign = 'center';
      ctx.fillText(pillText, pillX + pillW / 2, rowCenterY + 1);

      // Row 2: Live rate label
      ctx.font = '600 32px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
      ctx.fillStyle = rateLabel.includes('idle')
        ? isLight
          ? '#64748b'
          : '#a1a1aa'
        : isLight
          ? '#059669'
          : '#6ee7b7';
      ctx.textAlign = 'center';
      ctx.fillText(rateLabel, width / 2, 132);
    }

    const tex = new CanvasTexture(canvas);
    tex.colorSpace = SRGBColorSpace;
    tex.minFilter = LinearFilter;
    tex.magFilter = LinearFilter;
    tex.needsUpdate = true;
    return tex;
  }, [ticker, level, tierAccent, tierColor, rateLabel, isSelected, theme]);

  useEffect(() => {
    return () => {
      texture.dispose();
    };
  }, [texture]);

  return (
    <sprite
      position={[0, positionY, 0]}
      scale={[2.2, 0.82, 1]}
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
 * World-space offset from machine origin to its front coin/bill output nozzle.
 */
export function getMachineNozzleOffset(
  level: LevelTierId
): [number, number, number] {
  switch (level) {
    case 1:
      return [0, 0.72, 0.92];
    case 2:
      return [0, 0.88, 1.02];
    case 3:
      return [0, 1.05, 1.08];
    case 4:
      return [0, 1.18, 1.16];
    case 5:
      return [0, 1.38, 1.24];
  }
}

export function MoneyMachine3D({
  metric,
  position,
  isSelected,
  theme,
  onSelect,
  onDragStateChange,
  onDragMove,
  onDragCommit,
}: MoneyMachine3DProps) {
  const [hovered, setHovered] = useState(false);
  const [isDraggingThis, setIsDraggingThis] = useState(false);
  const pistonRef = useRef<Mesh | null>(null);
  const rotorARef = useRef<Mesh | null>(null);
  const rotorBRef = useRef<Mesh | null>(null);
  const haloRef = useRef<Group | null>(null);
  const cleanupDragListenersRef = useRef<(() => void) | null>(null);
  const phaseRef = useRef(
    (metric.holding.id.charCodeAt(0) || 1) * 0.73
  );

  const { holding, tier, perSecondIDR, effectiveYieldPct } = metric;
  const level = tier.level;
  const dripRate = getVisualDripRate(perSecondIDR);
  const isActive = dripRate > 0;

  useEffect(() => {
    return () => {
      cleanupDragListenersRef.current?.();
      cleanupDragListenersRef.current = null;
      document.body.style.cursor = 'auto';
    };
  }, []);

  // Drive mechanical motion smoothly based on bounded visual drip rate
  useFrame((_, rawDelta) => {
    const delta = Math.min(rawDelta, 0.05);
    const speed = isActive ? 1.4 + dripRate * 0.55 : 0.25;
    phaseRef.current += delta * speed;
    const t = phaseRef.current;

    if (pistonRef.current) {
      const stroke = isActive ? 0.16 : 0.02;
      const baseY = level >= 3 ? 1.65 : 1.22;
      pistonRef.current.position.y = baseY + Math.sin(t * 2.4) * stroke;
    }

    if (rotorARef.current) {
      rotorARef.current.rotation.x += delta * (isActive ? speed * 1.8 : 0.2);
    }

    if (rotorBRef.current) {
      rotorBRef.current.rotation.x -= delta * (isActive ? speed * 1.8 : 0.2);
    }

    if (haloRef.current) {
      haloRef.current.rotation.y += delta * (isActive ? 0.9 + dripRate * 0.12 : 0.18);
      haloRef.current.position.y = 2.45 + Math.sin(t * 1.5) * 0.07;
    }
  });

  const handlePointerDown = (e: ThreeEvent<PointerEvent>) => {
    if (e.nativeEvent.pointerType === 'mouse' && e.nativeEvent.button !== 0) {
      return;
    }
    e.stopPropagation();

    // Clean up any stale drag session first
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

    // Pause OrbitControls synchronously before camera drag can engage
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
        onDragCommit(holding.id, { x: latestX, z: latestZ });
      } else if (!cancelled) {
        onSelect(holding.id);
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
        onDragMove(holding.id, latestX, latestZ);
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

  const nozzle = getMachineNozzleOffset(level);
  const labelHeight =
    level === 5
      ? 3.95
      : level === 4
        ? 3.4
        : level === 3
          ? 3.25
          : 2.55;
  const ringEmissiveIntensity = isSelected ? 1.5 : hovered ? 1.05 : isActive ? 0.5 : 0.12;
  const isLight = theme === 'light';
  const rateLabel =
    effectiveYieldPct > 0
      ? `+${formatIDR(perSecondIDR, {
          decimals: perSecondIDR < 0.01 ? 4 : perSecondIDR < 1 ? 3 : 2,
        })}/s`
      : '0% yield · idle';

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
          <meshBasicMaterial color="#10b981" transparent opacity={0.85} />
        </mesh>
      )}
      {/* Industrial Plinth Base */}
      <mesh position={[0, 0.14, 0]} receiveShadow castShadow>
        <cylinderGeometry args={[1.35, 1.48, 0.28, 24]} />
        <meshStandardMaterial
          color={isLight ? '#cbd5e1' : '#18181b'}
          metalness={isLight ? 0.35 : 0.65}
          roughness={isLight ? 0.5 : 0.4}
        />
      </mesh>

      {/* Status Selection / Activity Ring */}
      <mesh position={[0, 0.29, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[1.18, 1.33, 32]} />
        <meshStandardMaterial
          color={tier.accent}
          emissive={tier.accent}
          emissiveIntensity={ringEmissiveIntensity}
          roughness={0.25}
        />
      </mesh>

      {/* Front Collection Tray */}
      <mesh position={[0, 0.22, nozzle[2] + 0.36]} receiveShadow castShadow>
        <boxGeometry args={[0.92, 0.16, 0.68]} />
        <meshStandardMaterial
          color={isLight ? '#94a3b8' : '#27272a'}
          metalness={isLight ? 0.3 : 0.5}
          roughness={0.45}
        />
      </mesh>

      {/* Output Chute */}
      <mesh position={nozzle} rotation={[0.32, 0, 0]} castShadow>
        <boxGeometry args={[0.56, 0.22, 0.48]} />
        <meshStandardMaterial
          color={tier.color}
          metalness={0.75}
          roughness={0.28}
        />
      </mesh>

      {/* LEVEL 1: Starter Press (Compact Reciprocating Stamp) */}
      {level === 1 && (
        <group>
          <mesh position={[0, 0.62, 0]} castShadow receiveShadow>
            <boxGeometry args={[1.15, 0.68, 1.05]} />
            <meshStandardMaterial color="#334155" metalness={0.55} roughness={0.45} />
          </mesh>
          <mesh position={[-0.42, 1.2, -0.15]} castShadow>
            <cylinderGeometry args={[0.07, 0.07, 0.9, 12]} />
            <meshStandardMaterial color="#94a3b8" metalness={0.8} roughness={0.25} />
          </mesh>
          <mesh position={[0.42, 1.2, -0.15]} castShadow>
            <cylinderGeometry args={[0.07, 0.07, 0.9, 12]} />
            <meshStandardMaterial color="#94a3b8" metalness={0.8} roughness={0.25} />
          </mesh>
          <mesh position={[0, 1.62, -0.15]} castShadow>
            <boxGeometry args={[1.05, 0.16, 0.42]} />
            <meshStandardMaterial color="#475569" metalness={0.6} roughness={0.35} />
          </mesh>
          <mesh ref={pistonRef} position={[0, 1.22, -0.15]} castShadow>
            <boxGeometry args={[0.58, 0.32, 0.52]} />
            <meshStandardMaterial
              color={tier.accent}
              metalness={0.7}
              roughness={0.3}
            />
          </mesh>
        </group>
      )}

      {/* LEVEL 2: Bronze Mint (Rotary Coining Mill) */}
      {level === 2 && (
        <group>
          <mesh position={[0, 0.75, 0]} castShadow receiveShadow>
            <boxGeometry args={[1.36, 0.94, 1.18]} />
            <meshStandardMaterial color="#78350f" metalness={0.68} roughness={0.35} />
          </mesh>
          <mesh
            ref={rotorARef}
            position={[0, 1.05, 0.35]}
            rotation={[0, 0, Math.PI / 2]}
            castShadow
          >
            <cylinderGeometry args={[0.2, 0.2, 1.12, 16]} />
            <meshStandardMaterial color="#f59e0b" metalness={0.85} roughness={0.22} />
          </mesh>
          <mesh
            ref={rotorBRef}
            position={[0, 0.72, 0.42]}
            rotation={[0, 0, Math.PI / 2]}
            castShadow
          >
            <cylinderGeometry args={[0.18, 0.18, 1.12, 16]} />
            <meshStandardMaterial color="#d97706" metalness={0.85} roughness={0.25} />
          </mesh>
          <mesh position={[0, 1.44, -0.12]} castShadow>
            <cylinderGeometry args={[0.48, 0.32, 0.44, 16]} />
            <meshStandardMaterial color="#b45309" metalness={0.72} roughness={0.3} />
          </mesh>
        </group>
      )}

      {/* LEVEL 3: Silver Foundry (Hydraulic Tower Press) */}
      {level === 3 && (
        <group>
          <mesh position={[0, 0.85, 0]} castShadow receiveShadow>
            <boxGeometry args={[1.48, 1.14, 1.28]} />
            <meshStandardMaterial color="#475569" metalness={0.78} roughness={0.26} />
          </mesh>
          <mesh position={[-0.52, 1.68, 0]} castShadow>
            <cylinderGeometry args={[0.09, 0.09, 1.25, 16]} />
            <meshStandardMaterial color="#e2e8f0" metalness={0.92} roughness={0.16} />
          </mesh>
          <mesh position={[0.52, 1.68, 0]} castShadow>
            <cylinderGeometry args={[0.09, 0.09, 1.25, 16]} />
            <meshStandardMaterial color="#e2e8f0" metalness={0.92} roughness={0.16} />
          </mesh>
          <mesh position={[0, 2.22, 0]} castShadow>
            <boxGeometry args={[1.36, 0.26, 0.92]} />
            <meshStandardMaterial color="#94a3b8" metalness={0.85} roughness={0.2} />
          </mesh>
          <mesh ref={pistonRef} position={[0, 1.65, 0]} castShadow>
            <boxGeometry args={[0.84, 0.38, 0.78]} />
            <meshStandardMaterial
              color="#f8fafc"
              emissive="#38bdf8"
              emissiveIntensity={isActive ? 0.28 : 0.05}
              metalness={0.88}
              roughness={0.18}
            />
          </mesh>
        </group>
      )}

      {/* LEVEL 4: Gold Engine (Bullion Turbine Mint) */}
      {level === 4 && (
        <group>
          <mesh position={[0, 0.95, 0]} castShadow receiveShadow>
            <boxGeometry args={[1.64, 1.34, 1.4]} />
            <meshStandardMaterial color="#92400e" metalness={0.82} roughness={0.24} />
          </mesh>
          <mesh
            ref={rotorARef}
            position={[0, 1.2, 0.72]}
            rotation={[Math.PI / 2, 0, 0]}
            castShadow
          >
            <torusGeometry args={[0.38, 0.09, 12, 24]} />
            <meshStandardMaterial
              color="#fde047"
              emissive="#f59e0b"
              emissiveIntensity={isActive ? 0.5 : 0.1}
              metalness={0.9}
              roughness={0.18}
            />
          </mesh>
          <mesh ref={pistonRef} position={[0, 1.65, 0]} castShadow>
            <cylinderGeometry args={[0.48, 0.58, 0.62, 20]} />
            <meshStandardMaterial color="#fbbf24" metalness={0.9} roughness={0.18} />
          </mesh>
          <mesh position={[-0.55, 2.05, -0.38]} castShadow>
            <cylinderGeometry args={[0.12, 0.15, 0.95, 14]} />
            <meshStandardMaterial color="#f59e0b" metalness={0.88} roughness={0.2} />
          </mesh>
          <mesh position={[0.55, 2.05, -0.38]} castShadow>
            <cylinderGeometry args={[0.12, 0.15, 0.95, 14]} />
            <meshStandardMaterial color="#f59e0b" metalness={0.88} roughness={0.2} />
          </mesh>
        </group>
      )}

      {/* LEVEL 5: Sovereign Vault (Emerald Citadel + Quantum Core) */}
      {level === 5 && (
        <group>
          <mesh position={[0, 0.96, 0]} castShadow receiveShadow>
            <boxGeometry args={[1.76, 1.36, 1.52]} />
            <meshStandardMaterial color="#115e59" metalness={0.78} roughness={0.24} />
          </mesh>
          <mesh position={[0, 1.76, 0]} castShadow>
            <boxGeometry args={[1.32, 0.34, 1.18]} />
            <meshStandardMaterial color="#0f766e" metalness={0.85} roughness={0.2} />
          </mesh>
          {(
            [
              [-0.7, -0.58],
              [0.7, -0.58],
              [-0.7, 0.58],
              [0.7, 0.58],
            ] as const
          ).map(([px, pz], idx) => (
            <mesh key={idx} position={[px, 1.85, pz]} castShadow>
              <cylinderGeometry args={[0.08, 0.1, 1.6, 12]} />
              <meshStandardMaterial color="#fbbf24" metalness={0.92} roughness={0.16} />
            </mesh>
          ))}
          <group ref={haloRef} position={[0, 2.45, 0]}>
            <mesh castShadow>
              <octahedronGeometry args={[0.36, 0]} />
              <meshStandardMaterial
                color="#5eead4"
                emissive="#2dd4bf"
                emissiveIntensity={isActive ? 1.1 : 0.25}
                metalness={0.5}
                roughness={0.15}
              />
            </mesh>
            <mesh rotation={[Math.PI / 3, 0, 0]}>
              <torusGeometry args={[0.56, 0.045, 12, 28]} />
              <meshStandardMaterial
                color="#fde047"
                emissive="#f59e0b"
                emissiveIntensity={0.45}
                metalness={0.92}
                roughness={0.15}
              />
            </mesh>
          </group>
        </group>
      )}

      {/* Floating 3D Sprite Telemetry Badge (React 19 safe, zero nested root unmount errors) */}
      <MachineBadgeSprite
        ticker={holding.ticker}
        level={level}
        tierAccent={tier.accent}
        tierColor={tier.color}
        rateLabel={rateLabel}
        isSelected={isSelected}
        theme={theme}
        positionY={labelHeight}
      />
    </group>
  );
}
