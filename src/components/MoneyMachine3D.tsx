'use client';

import { Html } from '@react-three/drei';
import { useFrame, type ThreeEvent } from '@react-three/fiber';
import { useEffect, useRef, useState } from 'react';
import type { Group, Mesh } from 'three';
import type { HoldingMetrics, LevelTierId } from '@/lib/types';
import { formatIDR, getVisualDripRate } from '@/lib/yield-math';

export interface MoneyMachine3DProps {
  metric: HoldingMetrics;
  position: [number, number, number];
  isSelected: boolean;
  onSelect: (holdingId: string) => void;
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
  onSelect,
}: MoneyMachine3DProps) {
  const [hovered, setHovered] = useState(false);
  const pistonRef = useRef<Mesh | null>(null);
  const rotorARef = useRef<Mesh | null>(null);
  const rotorBRef = useRef<Mesh | null>(null);
  const haloRef = useRef<Group | null>(null);
  const phaseRef = useRef(
    (metric.holding.id.charCodeAt(0) || 1) * 0.73
  );

  const { holding, tier, perSecondIDR, effectiveYieldPct } = metric;
  const level = tier.level;
  const dripRate = getVisualDripRate(perSecondIDR);
  const isActive = dripRate > 0;

  useEffect(() => {
    return () => {
      if (hovered) {
        document.body.style.cursor = 'auto';
      }
    };
  }, [hovered]);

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

  const handleClick = (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation();
    onSelect(holding.id);
  };

  const handlePointerOver = (e: ThreeEvent<PointerEvent>) => {
    e.stopPropagation();
    setHovered(true);
    document.body.style.cursor = 'pointer';
  };

  const handlePointerOut = () => {
    setHovered(false);
    document.body.style.cursor = 'auto';
  };

  const nozzle = getMachineNozzleOffset(level);
  const labelHeight = level === 5 ? 3.25 : level === 4 ? 2.75 : level === 3 ? 2.5 : 2.15;
  const ringEmissiveIntensity = isSelected ? 1.6 : hovered ? 1.1 : isActive ? 0.55 : 0.15;

  return (
    <group
      position={position}
      onClick={handleClick}
      onPointerOver={handlePointerOver}
      onPointerOut={handlePointerOut}
    >
      {/* Industrial Plinth Base */}
      <mesh position={[0, 0.14, 0]} receiveShadow castShadow>
        <cylinderGeometry args={[1.35, 1.48, 0.28, 24]} />
        <meshStandardMaterial color="#18181b" metalness={0.65} roughness={0.4} />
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
        <meshStandardMaterial color="#27272a" metalness={0.5} roughness={0.45} />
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

      {/* Floating 3D HTML Telemetry Badge (zero external font CDN requests) */}
      <Html
        position={[0, labelHeight, 0]}
        center
        distanceFactor={11}
        zIndexRange={[10, 0]}
        style={{ pointerEvents: 'none' }}
      >
        <div
          className={`select-none whitespace-nowrap rounded-lg border px-2.5 py-1 text-center shadow-lg backdrop-blur-md transition ${
            isSelected
              ? 'border-emerald-400/80 bg-zinc-950/95 ring-1 ring-emerald-400/40'
              : 'border-zinc-700/80 bg-zinc-950/80'
          }`}
        >
          <div className="flex items-center justify-center gap-1.5">
            <span className="font-mono text-xs font-bold tracking-tight text-zinc-50">
              {holding.ticker}
            </span>
            <span
              className="rounded px-1 py-0.5 font-mono text-[10px] font-semibold"
              style={{
                backgroundColor: `${tier.color}40`,
                color: tier.accent,
              }}
            >
              Lv.{level}
            </span>
          </div>
          <div className="mt-0.5 font-mono text-[10px] tabular-nums text-emerald-300">
            {effectiveYieldPct > 0
              ? `+${formatIDR(perSecondIDR, {
                  decimals: perSecondIDR < 0.01 ? 4 : perSecondIDR < 1 ? 3 : 2,
                })}/s`
              : '0% yield · idle'}
          </div>
        </div>
      </Html>
    </group>
  );
}
