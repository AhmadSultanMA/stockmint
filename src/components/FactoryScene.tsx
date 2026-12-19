'use client';

import { OrbitControls } from '@react-three/drei';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MutableRefObject,
} from 'react';
import {
  InstancedMesh,
  MathUtils,
  Object3D,
  Vector3,
} from 'three';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import { MoneyMachine3D, getMachineNozzleOffset } from './MoneyMachine3D';
import { clampFloorCoord } from '@/lib/storage';
import type { HoldingMetrics, Position3D, ThemeMode } from '@/lib/types';
import { getVisualDripRate } from '@/lib/yield-math';

export interface FactorySceneProps {
  holdingsMetrics: readonly HoldingMetrics[];
  selectedHoldingId: string | null;
  theme: ThemeMode;
  onSelectHolding: (holdingId: string | null) => void;
  onUpdatePosition: (holdingId: string, position: Position3D) => void;
}

const SPACING_X = 4.35;
const SPACING_Z = 4.65;

export function computeMachineLayout(
  count: number
): Array<[number, number, number]> {
  if (count <= 0) {
    return [];
  }
  const cols = Math.ceil(Math.sqrt(count));
  const rows = Math.ceil(count / cols);
  const positions: Array<[number, number, number]> = [];

  for (let i = 0; i < count; i += 1) {
    const col = i % cols;
    const row = Math.floor(i / cols);
    const itemsInRow =
      row === rows - 1 && count % cols !== 0 ? count % cols : cols;
    const x = (col - (itemsInRow - 1) / 2) * SPACING_X;
    const z = (row - (rows - 1) / 2) * SPACING_Z;
    positions.push([x, 0, z]);
  }

  return positions;
}

const MAX_COINS = 220;
const MAX_BILLS = 220;
const PARTICLE_TTL_SEC = 1.25;
const STRIDE = 9; // active, x, y, z, vx, vy, vz, age, spin

interface DripSystemProps {
  holdingsMetrics: readonly HoldingMetrics[];
  positions: ReadonlyArray<[number, number, number]>;
}

/**
 * Dual instanced particle pools (IDR gold coins + emerald Rupiah bills).
 * Zero allocations inside `useFrame` and bounded spawn rates for steady 60fps.
 */
function InstancedDripParticles({ holdingsMetrics, positions }: DripSystemProps) {
  const coinMeshRef = useRef<InstancedMesh | null>(null);
  const billMeshRef = useRef<InstancedMesh | null>(null);

  const coinDataRef = useRef<Float32Array>(new Float32Array(MAX_COINS * STRIDE));
  const billDataRef = useRef<Float32Array>(new Float32Array(MAX_BILLS * STRIDE));
  const coinCursorRef = useRef(0);
  const billCursorRef = useRef(0);
  const spawnAccRef = useRef<Float32Array>(new Float32Array(64));
  const dummy = useMemo(() => new Object3D(), []);

  // Hide all instances initially and dispose GPU instance buffers on unmount
  useEffect(() => {
    const coins = coinMeshRef.current;
    const bills = billMeshRef.current;

    const zeroInit = (mesh: InstancedMesh | null, max: number) => {
      if (!mesh) {
        return;
      }
      dummy.scale.setScalar(0);
      dummy.updateMatrix();
      for (let i = 0; i < max; i += 1) {
        mesh.setMatrixAt(i, dummy.matrix);
      }
      mesh.instanceMatrix.needsUpdate = true;
    };

    zeroInit(coins, MAX_COINS);
    zeroInit(bills, MAX_BILLS);

    return () => {
      coins?.dispose();
      bills?.dispose();
    };
  }, [dummy]);

  useFrame((_, rawDelta) => {
    const delta = Math.min(rawDelta, 0.05);
    const count = holdingsMetrics.length;

    if (spawnAccRef.current.length < count) {
      spawnAccRef.current = new Float32Array(Math.max(count * 2, 64));
    } else if (count < spawnAccRef.current.length) {
      spawnAccRef.current.fill(0, count);
    }

    const coinData = coinDataRef.current;
    const billData = billDataRef.current;

    // 1. Spawn due particles from active machines
    for (let i = 0; i < count; i += 1) {
      const metric = holdingsMetrics[i];
      const pos = positions[i];
      if (!metric || !pos) {
        continue;
      }

      const rate = getVisualDripRate(metric.perSecondIDR);
      if (rate <= 0) {
        spawnAccRef.current[i] = 0;
        continue;
      }

      const nextAcc = (spawnAccRef.current[i] ?? 0) + rate * delta;
      const toSpawn = Math.min(2, Math.floor(nextAcc));
      spawnAccRef.current[i] = nextAcc - toSpawn;

      if (toSpawn <= 0) {
        continue;
      }

      const nozzle = getMachineNozzleOffset(metric.tier.level);
      const emitBill =
        metric.tier.level >= 4 ||
        (metric.tier.level === 3 && ((coinCursorRef.current + i) & 1) === 0);

      for (let s = 0; s < toSpawn; s += 1) {
        const targetBuf = emitBill ? billData : coinData;
        const slot = emitBill
          ? billCursorRef.current % MAX_BILLS
          : coinCursorRef.current % MAX_COINS;

        if (emitBill) {
          billCursorRef.current = (billCursorRef.current + 1) % MAX_BILLS;
        } else {
          coinCursorRef.current = (coinCursorRef.current + 1) % MAX_COINS;
        }

        const base = slot * STRIDE;
        const jitterX = (Math.sin((slot + i + 1) * 12.9898) * 0.5) * 0.24;
        targetBuf[base] = 1; // active
        targetBuf[base + 1] = pos[0] + nozzle[0] + jitterX;
        targetBuf[base + 2] = pos[1] + nozzle[1];
        targetBuf[base + 3] = pos[2] + nozzle[2] + 0.08;
        targetBuf[base + 4] = jitterX * 0.45; // vx
        targetBuf[base + 5] = 0.85 + (slot % 3) * 0.14; // vy
        targetBuf[base + 6] = 0.55 + (slot % 4) * 0.08; // vz
        targetBuf[base + 7] = 0; // age
        targetBuf[base + 8] = ((slot % 2 === 0 ? 1 : -1) * (2.6 + (slot % 3))); // spin
      }
    }

    // 2. Step physics & write matrices
    const stepPool = (
      buf: Float32Array,
      max: number,
      mesh: InstancedMesh | null,
      gravity: number,
      baseScale: number
    ) => {
      if (!mesh) {
        return;
      }

      for (let i = 0; i < max; i += 1) {
        const base = i * STRIDE;
        if (buf[base] === 0) {
          continue;
        }

        const age = (buf[base + 7] ?? 0) + delta;
        if (age >= PARTICLE_TTL_SEC) {
          buf[base] = 0;
          dummy.scale.setScalar(0);
          dummy.updateMatrix();
          mesh.setMatrixAt(i, dummy.matrix);
          continue;
        }

        buf[base + 7] = age;
        const vy = (buf[base + 5] ?? 0) - gravity * delta;
        buf[base + 5] = vy;

        const nx = (buf[base + 1] ?? 0) + (buf[base + 4] ?? 0) * delta;
        const ny = Math.max(0.32, (buf[base + 2] ?? 0) + vy * delta);
        const nz = (buf[base + 3] ?? 0) + (buf[base + 6] ?? 0) * delta;

        buf[base + 1] = nx;
        buf[base + 2] = ny;
        buf[base + 3] = nz;

        const lifeRatio = age / PARTICLE_TTL_SEC;
        const fade =
          lifeRatio < 0.15
            ? lifeRatio / 0.15
            : lifeRatio > 0.78
              ? Math.max(0, 1 - (lifeRatio - 0.78) / 0.22)
              : 1;

        const spin = buf[base + 8] ?? 2;
        dummy.position.set(nx, ny, nz);
        dummy.rotation.set(age * spin, age * spin * 0.7, age * 1.3);
        dummy.scale.setScalar(baseScale * fade);
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
      }

      mesh.instanceMatrix.needsUpdate = true;
    };

    stepPool(coinData, MAX_COINS, coinMeshRef.current, 3.8, 1);
    stepPool(billData, MAX_BILLS, billMeshRef.current, 2.3, 1);
  });

  return (
    <group>
      {/* Golden IDR Coins */}
      <instancedMesh
        ref={coinMeshRef}
        args={[undefined, undefined, MAX_COINS]}
        frustumCulled={false}
      >
        <cylinderGeometry args={[0.11, 0.11, 0.032, 14]} />
        <meshStandardMaterial
          color="#fbbf24"
          emissive="#d97706"
          emissiveIntensity={0.35}
          metalness={0.88}
          roughness={0.2}
        />
      </instancedMesh>

      {/* Sovereign Emerald IDR Bills */}
      <instancedMesh
        ref={billMeshRef}
        args={[undefined, undefined, MAX_BILLS]}
        frustumCulled={false}
      >
        <boxGeometry args={[0.26, 0.016, 0.13]} />
        <meshStandardMaterial
          color="#34d399"
          emissive="#059669"
          emissiveIntensity={0.3}
          metalness={0.25}
          roughness={0.45}
        />
      </instancedMesh>
    </group>
  );
}

interface CameraRigProps {
  selectedHoldingId: string | null;
  selectedPosition: [number, number, number] | null;
  machineCount: number;
  isDraggingMachine: boolean;
  controlsRef: MutableRefObject<OrbitControlsImpl | null>;
}

function CameraRig({
  selectedHoldingId,
  selectedPosition,
  machineCount,
  isDraggingMachine,
  controlsRef,
}: CameraRigProps) {
  const { size } = useThree();
  const isTweeningRef = useRef(false);
  const goalPosRef = useRef(new Vector3(0, 7.5, 11));
  const goalTargetRef = useRef(new Vector3(0, 0.9, 0));
  const selectedPositionRef = useRef(selectedPosition);

  useEffect(() => {
    selectedPositionRef.current = selectedPosition;
  }, [selectedPosition]);

  const isPortrait = size.width < 640;

  // Focus camera only when selection ID, count, or orientation changes — never mid-drag
  useEffect(() => {
    const pos = selectedPositionRef.current;
    if (selectedHoldingId && pos) {
      const [x, , z] = pos;
      const dist = isPortrait ? 5.6 : 4.3;
      goalTargetRef.current.set(x, 1.15, z);
      goalPosRef.current.set(x + dist * 0.68, 3.35, z + dist);
      isTweeningRef.current = true;
      return;
    }

    const cols = Math.max(1, Math.ceil(Math.sqrt(Math.max(1, machineCount))));
    const spread = Math.max(1, cols - 1) * SPACING_X;
    const baseZ = (isPortrait ? 8.8 : 6.8) + spread * (isPortrait ? 0.95 : 0.72);
    const baseY = (isPortrait ? 6.2 : 5.0) + spread * 0.42;

    goalTargetRef.current.set(0, 0.85, 0);
    goalPosRef.current.set(0, baseY, baseZ);
    isTweeningRef.current = true;
  }, [selectedHoldingId, machineCount, isPortrait]);

  useFrame(({ camera }, rawDelta) => {
    if (isDraggingMachine) {
      isTweeningRef.current = false;
      return;
    }
    if (!isTweeningRef.current || !controlsRef.current) {
      return;
    }
    const delta = Math.min(rawDelta, 0.05);
    const controls = controlsRef.current;

    camera.position.x = MathUtils.damp(
      camera.position.x,
      goalPosRef.current.x,
      5.2,
      delta
    );
    camera.position.y = MathUtils.damp(
      camera.position.y,
      goalPosRef.current.y,
      5.2,
      delta
    );
    camera.position.z = MathUtils.damp(
      camera.position.z,
      goalPosRef.current.z,
      5.2,
      delta
    );

    controls.target.x = MathUtils.damp(
      controls.target.x,
      goalTargetRef.current.x,
      6.0,
      delta
    );
    controls.target.y = MathUtils.damp(
      controls.target.y,
      goalTargetRef.current.y,
      6.0,
      delta
    );
    controls.target.z = MathUtils.damp(
      controls.target.z,
      goalTargetRef.current.z,
      6.0,
      delta
    );

    controls.update();

    if (
      camera.position.distanceTo(goalPosRef.current) < 0.04 &&
      controls.target.distanceTo(goalTargetRef.current) < 0.04
    ) {
      isTweeningRef.current = false;
    }
  });

  return (
    <OrbitControls
      ref={controlsRef}
      makeDefault
      enabled={!isDraggingMachine}
      enableDamping
      dampingFactor={0.08}
      minDistance={2.8}
      maxDistance={42}
      maxPolarAngle={Math.PI / 2 - 0.06}
      onStart={() => {
        // Yield immediately when the user manually orbits/pans/zooms
        isTweeningRef.current = false;
      }}
    />
  );
}

function detectWebGLSupport(): boolean {
  if (typeof window === 'undefined') {
    return true;
  }
  try {
    const canvas = document.createElement('canvas');
    return Boolean(
      canvas.getContext('webgl2') || canvas.getContext('webgl')
    );
  } catch {
    return false;
  }
}

export function FactoryScene({
  holdingsMetrics,
  selectedHoldingId,
  theme,
  onSelectHolding,
  onUpdatePosition,
}: FactorySceneProps) {
  const [webglSupported] = useState<boolean>(() => detectWebGLSupport());
  const [isDraggingMachine, setIsDraggingMachine] = useState(false);
  const [activeDrag, setActiveDrag] = useState<{
    id: string;
    x: number;
    z: number;
  } | null>(null);
  const controlsRef = useRef<OrbitControlsImpl | null>(null);
  const lastDragCommitMsRef = useRef(0);
  const isLight = theme === 'light';

  useEffect(() => {
    return () => {
      document.body.style.cursor = 'auto';
    };
  }, []);

  const handleDragStateChange = useCallback((dragging: boolean) => {
    if (controlsRef.current) {
      controlsRef.current.enabled = !dragging;
    }
    setIsDraggingMachine(dragging);
    if (!dragging) {
      setActiveDrag(null);
    }
  }, []);

  const handleDragMove = useCallback((holdingId: string, x: number, z: number) => {
    setActiveDrag({ id: holdingId, x, z });
  }, []);

  const handleDragCommit = useCallback(
    (holdingId: string, pos: Position3D) => {
      lastDragCommitMsRef.current = Date.now();
      setActiveDrag(null);
      onUpdatePosition(holdingId, pos);
    },
    [onUpdatePosition]
  );

  const gridPositions = useMemo(
    () => computeMachineLayout(holdingsMetrics.length),
    [holdingsMetrics.length]
  );

  const positions = useMemo<Array<[number, number, number]>>(() => {
    return holdingsMetrics.map((metric, idx) => {
      if (activeDrag && activeDrag.id === metric.holding.id) {
        return [activeDrag.x, 0, activeDrag.z];
      }
      if (metric.holding.position3D) {
        return [
          clampFloorCoord(metric.holding.position3D.x),
          0,
          clampFloorCoord(metric.holding.position3D.z),
        ];
      }
      return gridPositions[idx] ?? [0, 0, 0];
    });
  }, [holdingsMetrics, gridPositions, activeDrag]);

  const selectedPosition = useMemo<[number, number, number] | null>(() => {
    if (!selectedHoldingId) {
      return null;
    }
    const idx = holdingsMetrics.findIndex(
      (m) => m.holding.id === selectedHoldingId
    );
    return idx >= 0 ? (positions[idx] ?? null) : null;
  }, [selectedHoldingId, holdingsMetrics, positions]);

  if (!webglSupported) {
    return (
      <div
        className={`flex h-full w-full items-center justify-center p-6 text-center ${
          isLight ? 'bg-slate-100' : 'bg-zinc-950'
        }`}
      >
        <div
          className={`max-w-md rounded-2xl border p-6 ${
            isLight
              ? 'border-slate-200 bg-white/90 text-slate-900'
              : 'border-zinc-800 bg-zinc-900/80 text-zinc-100'
          }`}
        >
          <h2 className="text-base font-semibold">
            3D WebGL View Unavailable
          </h2>
          <p
            className={`mt-2 text-xs ${
              isLight ? 'text-slate-600' : 'text-zinc-400'
            }`}
          >
            Your browser or device does not currently expose WebGL hardware
            acceleration. Your live IDR dividend counter and holdings drawer
            remain fully operational above.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="h-full w-full">
      <Canvas
        shadows="percentage"
        dpr={[1, 1.75]}
        gl={{ antialias: true, powerPreference: 'high-performance' }}
        camera={{ position: [0, 7.2, 11], fov: 44, near: 0.1, far: 140 }}
        onPointerMissed={() => {
          if (
            isDraggingMachine ||
            Date.now() - lastDragCommitMsRef.current < 180
          ) {
            return;
          }
          onSelectHolding(null);
        }}
      >
        <color
          attach="background"
          args={[isLight ? '#eef2f6' : '#09090b']}
        />
        <fog
          attach="fog"
          args={[isLight ? '#eef2f6' : '#09090b', 24, 62]}
        />

        {/* Studio Industrial Lighting (zero external HDRI fetches) */}
        <ambientLight intensity={isLight ? 1.15 : 0.78} />
        <hemisphereLight
          args={
            isLight
              ? ['#ffffff', '#cbd5e1', 1.15]
              : ['#e2e8f0', '#18181b', 0.9]
          }
        />
        <directionalLight
          position={[9, 16, 11]}
          intensity={isLight ? 1.85 : 1.75}
          castShadow
          shadow-mapSize-width={1024}
          shadow-mapSize-height={1024}
          shadow-camera-near={1}
          shadow-camera-far={45}
          shadow-camera-left={-16}
          shadow-camera-right={16}
          shadow-camera-top={16}
          shadow-camera-bottom={-16}
        />
        <pointLight
          position={[-8, 6, -6]}
          intensity={isLight ? 0.55 : 0.95}
          color={isLight ? '#38bdf8' : '#2dd4bf'}
        />
        <pointLight
          position={[8, 5, 6]}
          intensity={isLight ? 0.5 : 0.75}
          color="#f59e0b"
        />

        {/* Factory Floor & Precision Grid */}
        <mesh
          rotation={[-Math.PI / 2, 0, 0]}
          position={[0, 0, 0]}
          receiveShadow
        >
          <planeGeometry args={[96, 96]} />
          <meshStandardMaterial
            color={isLight ? '#e2e8f0' : '#0c0d10'}
            metalness={isLight ? 0.08 : 0.35}
            roughness={isLight ? 0.88 : 0.78}
          />
        </mesh>
        <gridHelper
          args={
            isLight
              ? [64, 32, '#94a3b8', '#cbd5e1']
              : [64, 32, '#1f2937', '#14161b']
          }
          position={[0, 0.01, 0]}
        />

        {/* 1 Machine per Holding */}
        {holdingsMetrics.map((metric, idx) => (
          <MoneyMachine3D
            key={metric.holding.id}
            metric={metric}
            position={positions[idx] ?? [0, 0, 0]}
            isSelected={selectedHoldingId === metric.holding.id}
            theme={theme}
            onSelect={(id) => onSelectHolding(id)}
            onDragStateChange={handleDragStateChange}
            onDragMove={handleDragMove}
            onDragCommit={handleDragCommit}
          />
        ))}

        {/* Instanced Coin & Bill Drip System */}
        <InstancedDripParticles
          holdingsMetrics={holdingsMetrics}
          positions={positions}
        />

        {/* Smooth Click-to-Inspect & Overview Camera Rig */}
        <CameraRig
          selectedHoldingId={selectedHoldingId}
          selectedPosition={selectedPosition}
          machineCount={holdingsMetrics.length}
          isDraggingMachine={isDraggingMachine}
          controlsRef={controlsRef}
        />
      </Canvas>
    </div>
  );
}
