import { useCallback, useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp } from 'lucide-react';
import { soundFx } from '../audio/soundEffects';
import { BlueHudHead, RedHudHead } from '../assets/jumpContest';
import { createBlueSpiky3D, createRedCloud3D, type Character3DRig } from '../three/speedRun/characters3d';
import {
  buildSkyCourseWorld,
  LANE_X,
  SPEED_RUN_LEVELS,
  type SkyCourseWorld,
  type SpeedRunLevel,
} from '../three/speedRun/course3d';
import { createSpeedRunMaterials } from '../three/speedRun/materials';
import type { GameStateSnapshot, TelemetryPacket } from '../types/game';
import { registerMemoryCleanup } from '../utils/memoryCleanup';
import { recordMokoGameResult } from '../utils/mokoProgress';
import { liveTelemetryBus } from '../utils/telemetryBus';
import { useRemoteGameCommands } from '../hooks/useRemoteGameCommands';
import {
  AdaptiveResolutionScaler,
  computeCappedRenderSize,
  createSafeWebGLRenderer,
  getThreeRenderConfig,
} from '../utils/tvPerformance';

interface SpeedRun3DGameProps {
  telemetryP1: TelemetryPacket | null;
  telemetryP2?: TelemetryPacket | null;
  playerCount: 1 | 2;
  onPlayerCountChange: (count: 1 | 2) => void;
  onGameStateChange?: (snapshot: GameStateSnapshot) => void;
  externalPaused?: boolean;
  fullscreenLayout?: boolean;
}

type RacePhase = 'READY' | 'COUNTDOWN' | 'PLAYING' | 'FINISHED';
type ActionCue = 'JUMP' | 'DUCK' | 'LEFT' | 'RIGHT';

interface RacerRuntime {
  id: 1 | 2;
  isCpu: boolean;
  x: number;
  y: number;
  z: number;
  vy: number;
  laneIdx: number;
  grounded: boolean;
  coins: number;
  boostTimer: number;
  duckTimer: number;
  bonkTimer: number;
  invulnTimer: number;
  finished: boolean;
  finishTimeMs: number | null;
  runCycle: number;
  lastPadIdx: number;
  lastSpringIdx: number;
  lastCheckpointZ: number;
  lastCheckpointY: number;
  laneCooldown: number;
  jumpEdgeCooldown: number;
  smokeSpawnAccum: number;
}

interface SmokePuffParticle {
  mesh: THREE.Mesh;
  active: boolean;
  age: number;
  life: number;
  vx: number;
  vy: number;
  vz: number;
}

function formatRaceTime(ms: number): string {
  const safe = Math.max(0, ms);
  const mins = Math.floor(safe / 60000);
  const secs = Math.floor((safe % 60000) / 1000);
  const hundredths = Math.floor((safe % 1000) / 10);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(hundredths).padStart(2, '0')}`;
}

function findGroundUnder(
  world: SkyCourseWorld,
  x: number,
  z: number,
  prevY: number,
): number | null {
  let bestY: number | null = null;
  for (const p of world.platforms) {
    if (
      z <= p.zStart + 0.35 &&
      z >= p.zEnd - 0.35 &&
      x >= p.xMin - 0.35 &&
      x <= p.xMax + 0.35 &&
      prevY >= p.topY - 0.9
    ) {
      if (bestY === null || p.topY > bestY) {
        bestY = p.topY;
      }
    }
  }
  return bestY;
}

function findSafeRespawnPoint(
  world: SkyCourseWorld,
  racer: RacerRuntime,
): { x: number; y: number; z: number } {
  let best = world.platforms[0];
  let bestDist = Infinity;
  const targetZ = Math.max(racer.z, racer.lastCheckpointZ);
  for (const p of world.platforms) {
    const centerZ = (p.zStart + p.zEnd) * 0.5;
    if (centerZ >= targetZ - 6) {
      const dist = Math.abs(centerZ - targetZ);
      if (dist < bestDist) {
        bestDist = dist;
        best = p;
      }
    }
  }
  const safeZ = Math.min(best.zStart - 1.8, Math.max(best.zEnd + 2.0, (best.zStart + best.zEnd) * 0.5));
  return { x: 0, y: Math.max(best.topY, racer.lastCheckpointY) + 1.2, z: safeZ };
}

function computeUpcomingCue(world: SkyCourseWorld, racer: RacerRuntime): ActionCue | null {
  if (racer.finished) return null;

  let bestDist = Infinity;
  let bestCue: ActionCue | null = null;

  // 1. Track Hazards (jump hurdles, duck gates, harmful lane blockers)
  for (const h of world.trackHazards) {
    const dist = racer.z - h.z;
    if (dist <= 0.4 || dist > 22.0) continue;

    if (h.kind === 'jump-hurdle') {
      if (racer.grounded && dist < bestDist) {
        bestDist = dist;
        bestCue = 'JUMP';
      }
    } else if (h.kind === 'duck-gate') {
      if (racer.duckTimer <= 0 && dist < bestDist) {
        bestDist = dist;
        bestCue = 'DUCK';
      }
    } else if (h.kind === 'lane-blocker') {
      if (h.lanes.includes(racer.laneIdx) && dist < bestDist) {
        // Pick nearest unblocked lane
        let bestLane = -1;
        let bestLaneDist = Infinity;
        for (const candidate of [0, 1, 2]) {
          if (!h.lanes.includes(candidate)) {
            const d = Math.abs(candidate - racer.laneIdx);
            if (d < bestLaneDist) {
              bestLaneDist = d;
              bestLane = candidate;
            }
          }
        }
        if (bestLane !== -1) {
          bestDist = dist;
          bestCue = bestLane < racer.laneIdx ? 'LEFT' : 'RIGHT';
        }
      }
    }
  }

  // 2. Rotating Sweepers
  for (const obs of world.obstacles) {
    const dist = racer.z - obs.z;
    if (dist <= 0.4 || dist > 18.0) continue;
    if (obs.type === 'low-bar') {
      if (racer.grounded && dist < bestDist) {
        bestDist = dist;
        bestCue = 'JUMP';
      }
    } else if (racer.duckTimer <= 0 && dist < bestDist) {
      bestDist = dist;
      bestCue = 'DUCK';
    }
  }

  // 3. Upcoming Platform Gap
  if (racer.grounded) {
    for (const p of world.platforms) {
      if (racer.z <= p.zStart + 0.3 && racer.z >= p.zEnd - 0.3) {
        const distToEdge = racer.z - p.zEnd;
        if (distToEdge > 0.2 && distToEdge < 10.5 && p.zEnd > world.finishZ) {
          const hasNextTouching = world.platforms.some(
            (other) => other !== p && other.zStart >= p.zEnd - 0.4 && other.zEnd < p.zEnd,
          );
          if (!hasNextTouching && distToEdge < bestDist) {
            bestDist = distToEdge;
            bestCue = 'JUMP';
          }
        }
        break;
      }
    }
  }

  return bestCue;
}

function createInitialRacer(id: 1 | 2, playerCount: 1 | 2): RacerRuntime {
  const laneIdx = id === 1 ? (playerCount === 1 ? 1 : 0) : 2;
  return {
    id,
    isCpu: false,
    x: LANE_X[laneIdx],
    y: 0,
    z: id === 1 ? -1 : -1.4,
    vy: 0,
    laneIdx,
    grounded: true,
    coins: 0,
    boostTimer: 0,
    duckTimer: 0,
    bonkTimer: 0,
    invulnTimer: 0,
    finished: false,
    finishTimeMs: null,
    runCycle: id === 1 ? 0 : Math.PI * 0.7,
    lastPadIdx: -1,
    lastSpringIdx: -1,
    lastCheckpointZ: -1,
    lastCheckpointY: 0,
    laneCooldown: 0,
    jumpEdgeCooldown: 0,
    smokeSpawnAccum: 0,
  };
}

function CueCard({
  cue,
  playerLabel,
  compact = false,
}: {
  cue: ActionCue;
  playerLabel?: string;
  compact?: boolean;
}) {
  const config =
    cue === 'JUMP'
      ? {
          bg: 'bg-amber-400',
          shadow: 'shadow-[0_8px_0_#92400e]',
          text: 'text-slate-950',
          label: '¡SALTA!',
          Icon: ArrowUp,
        }
      : cue === 'DUCK'
        ? {
            bg: 'bg-violet-600',
            shadow: 'shadow-[0_8px_0_#4c1d95]',
            text: 'text-white',
            label: '¡AGÁCHATE!',
            Icon: ArrowDown,
          }
        : cue === 'LEFT'
          ? {
              bg: 'bg-rose-500',
              shadow: 'shadow-[0_8px_0_#9f1239]',
              text: 'text-white',
              label: '¡IZQUIERDA!',
              Icon: ArrowLeft,
            }
          : {
              bg: 'bg-rose-500',
              shadow: 'shadow-[0_8px_0_#9f1239]',
              text: 'text-white',
              label: '¡DERECHA!',
              Icon: ArrowRight,
            };

  const Icon = config.Icon;

  return (
    <div
      className={`flex flex-col items-center justify-center rounded-[28px] border-4 border-white ${config.bg} ${config.shadow} ${config.text} ${
        compact ? 'px-5 py-3 min-w-[132px]' : 'px-7 py-4 sm:px-9 sm:py-5 min-w-[168px] sm:min-w-[205px]'
      }`}
    >
      {playerLabel && (
        <span className="text-[11px] font-black uppercase tracking-wider opacity-90 mb-0.5">
          {playerLabel}
        </span>
      )}
      <Icon
        className={
          compact
            ? 'w-12 h-12 sm:w-14 sm:h-14 stroke-[3.5]'
            : 'w-16 h-16 sm:w-24 sm:h-24 stroke-[3.5]'
        }
      />
      <span
        className={`font-display font-black tracking-wide leading-none mt-1 ${
          compact ? 'text-lg sm:text-xl' : 'text-2xl sm:text-3xl'
        }`}
      >
        {config.label}
      </span>
    </div>
  );
}

export function SpeedRun3DGame({
  telemetryP1,
  telemetryP2,
  playerCount,
  onPlayerCountChange,
  onGameStateChange,
  externalPaused = false,
  fullscreenLayout = false,
}: SpeedRun3DGameProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);

  const [phase, setPhase] = useState<RacePhase>('READY');
  const [level, setLevel] = useState<SpeedRunLevel>(1);
  const [cameraMode, setCameraMode] = useState<'third-person' | 'first-person'>(() => {
    try {
      const saved =
        typeof localStorage !== 'undefined'
          ? localStorage.getItem('moko_speedrun_camera_mode_v1')
          : null;
      return saved === 'first-person' ? 'first-person' : 'third-person';
    } catch {
      return 'third-person';
    }
  });
  const [countdownNum, setCountdownNum] = useState<number>(3);
  const [hudCoinsP1, setHudCoinsP1] = useState(0);
  const [hudCoinsP2, setHudCoinsP2] = useState(0);
  const [hudElapsedSec, setHudElapsedSec] = useState(0);
  const [finishElapsedMs, setFinishElapsedMs] = useState(0);
  const [hudProgressPct, setHudProgressPct] = useState(0);
  const [isSpeedBoosted, setIsSpeedBoosted] = useState(false);
  const [cueP1, setCueP1] = useState<ActionCue | null>(null);
  const [cueP2, setCueP2] = useState<ActionCue | null>(null);
  const [calloutText, setCalloutText] = useState<string | null>(null);
  const [winnerId, setWinnerId] = useState<1 | 2 | 'tie' | null>(null);
  const [unlockedBadge, setUnlockedBadge] = useState<string | null>(null);
  const [contextLost, setContextLost] = useState(false);
  const [webglError, setWebglError] = useState<string | null>(null);

  const timerTextRef = useRef<HTMLSpanElement | null>(null);

  const phaseRef = useRef<RacePhase>('READY');
  const levelRef = useRef<SpeedRunLevel>(1);
  const cameraModeRef = useRef<'third-person' | 'first-person'>(cameraMode);
  const rebuildCourseRef = useRef<((nextLevel: SpeedRunLevel) => void) | null>(null);
  const playerCountRef = useRef<1 | 2>(playerCount);
  const externalPausedRef = useRef<boolean>(externalPaused);
  const telemetryP1Ref = useRef<TelemetryPacket | null>(
    telemetryP1 ?? liveTelemetryBus.getLatest(1),
  );
  const telemetryP2Ref = useRef<TelemetryPacket | null>(
    telemetryP2 ?? liveTelemetryBus.getLatest(2),
  );
  const onGameStateRef = useRef(onGameStateChange);

  playerCountRef.current = playerCount;
  externalPausedRef.current = externalPaused;
  levelRef.current = level;
  cameraModeRef.current = cameraMode;

  const handleSelectCameraMode = useCallback((mode: 'third-person' | 'first-person') => {
    cameraModeRef.current = mode;
    setCameraMode(mode);
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem('moko_speedrun_camera_mode_v1', mode);
      }
    } catch {
      // Ignore storage errors
    }
  }, []);
  if (telemetryP1) telemetryP1Ref.current = telemetryP1;
  if (telemetryP2) telemetryP2Ref.current = telemetryP2;
  onGameStateRef.current = onGameStateChange;

  const racersRef = useRef<[RacerRuntime, RacerRuntime]>([
    createInitialRacer(1, playerCount),
    createInitialRacer(2, playerCount),
  ]);
  const raceStartPerfRef = useRef<number>(0);
  const countdownStartPerfRef = useRef<number>(0);
  const lastCountdownBeepRef = useRef<number>(4);
  const calloutUntilPerfRef = useRef<number>(0);
  const calloutMsgRef = useRef<string | null>(null);
  const recordedFinishRef = useRef<boolean>(false);
  const worldRef = useRef<SkyCourseWorld | null>(null);
  const manualActionQueueRef = useRef<
    Array<{ player: 1 | 2; action: 'LEFT' | 'RIGHT' | 'JUMP' | 'DUCK' }>
  >([]);
  const keyStateRef = useRef<Record<string, boolean>>({});
  const lastJumpSeqP1Ref = useRef<number | null>(null);
  const lastJumpSeqP2Ref = useRef<number | null>(null);

  const showCallout = useCallback((msg: string, durationMs = 1100) => {
    calloutMsgRef.current = msg;
    calloutUntilPerfRef.current = performance.now() + durationMs;
    setCalloutText(msg);
  }, []);

  useEffect(() => {
    return liveTelemetryBus.subscribeTelemetry((pkt) => {
      if (pkt.playerSlot === 2) {
        telemetryP2Ref.current = pkt;
        if (typeof pkt.jumpSeq === 'number') {
          if (
            !externalPausedRef.current &&
            lastJumpSeqP2Ref.current !== null &&
            pkt.jumpSeq > lastJumpSeqP2Ref.current &&
            phaseRef.current === 'PLAYING'
          ) {
            manualActionQueueRef.current.push({ player: 2, action: 'JUMP' });
          }
          lastJumpSeqP2Ref.current = pkt.jumpSeq;
        }
      } else {
        telemetryP1Ref.current = pkt;
        if (typeof pkt.jumpSeq === 'number') {
          if (
            !externalPausedRef.current &&
            lastJumpSeqP1Ref.current !== null &&
            pkt.jumpSeq > lastJumpSeqP1Ref.current &&
            phaseRef.current === 'PLAYING'
          ) {
            manualActionQueueRef.current.push({ player: 1, action: 'JUMP' });
          }
          lastJumpSeqP1Ref.current = pkt.jumpSeq;
        }
        if (pkt.p2 && typeof pkt.p2.jumpSeq === 'number' && playerCountRef.current === 2) {
          if (
            !externalPausedRef.current &&
            lastJumpSeqP2Ref.current !== null &&
            pkt.p2.jumpSeq > lastJumpSeqP2Ref.current &&
            phaseRef.current === 'PLAYING'
          ) {
            manualActionQueueRef.current.push({ player: 2, action: 'JUMP' });
          }
          lastJumpSeqP2Ref.current = pkt.p2.jumpSeq;
        }
      }
    });
  }, []);

  const resetRaceState = useCallback((targetPhase: RacePhase, targetLevel?: SpeedRunLevel) => {
    const resolvedLevel = targetLevel ?? levelRef.current;
    if (targetLevel && targetLevel !== levelRef.current) {
      levelRef.current = targetLevel;
      setLevel(targetLevel);
      rebuildCourseRef.current?.(targetLevel);
    } else if (worldRef.current && worldRef.current.level !== resolvedLevel) {
      rebuildCourseRef.current?.(resolvedLevel);
    }

    const count = playerCountRef.current;
    racersRef.current = [
      createInitialRacer(1, count),
      createInitialRacer(2, count),
    ];
    manualActionQueueRef.current = [];
    recordedFinishRef.current = false;

    if (worldRef.current) {
      for (const coin of worldRef.current.coins) {
        coin.collectedByP1 = false;
        coin.collectedByP2 = false;
        coin.mesh.visible = true;
      }
      for (const sp of worldRef.current.springPads) {
        sp.pressTimer = 0;
        sp.capMesh.position.y = 0.42;
      }
    }

    const now = performance.now();
    phaseRef.current = targetPhase;
    raceStartPerfRef.current = now;
    countdownStartPerfRef.current = now;
    lastCountdownBeepRef.current = 4;
    calloutMsgRef.current = null;
    calloutUntilPerfRef.current = 0;

    setPhase(targetPhase);
    setCountdownNum(3);
    setHudCoinsP1(0);
    setHudCoinsP2(0);
    setHudElapsedSec(0);
    setFinishElapsedMs(0);
    if (timerTextRef.current) {
      timerTextRef.current.textContent = '00:00.00';
    }
    setHudProgressPct(0);
    setIsSpeedBoosted(false);
    setCueP1(null);
    setCueP2(null);
    setCalloutText(null);
    setWinnerId(null);
    setUnlockedBadge(null);
  }, []);

  const handleSelectLevel = useCallback(
    (nextLevel: SpeedRunLevel) => {
      levelRef.current = nextLevel;
      setLevel(nextLevel);
      rebuildCourseRef.current?.(nextLevel);
      if (phaseRef.current === 'READY') {
        resetRaceState('READY', nextLevel);
      }
    },
    [resetRaceState],
  );

  const startRace = useCallback(
    (overrideLevel?: SpeedRunLevel) => {
      resetRaceState('COUNTDOWN', overrideLevel);
      soundFx.playCountdownTick();
    },
    [resetRaceState],
  );

  useRemoteGameCommands({
    onStartGame: () => {
      if (phaseRef.current === 'READY' || phaseRef.current === 'FINISHED') {
        startRace();
      }
    },
    onSetLevel: (lvl) => {
      const clamped = (lvl === 2 ? 2 : lvl === 3 ? 3 : 1) as SpeedRunLevel;
      handleSelectLevel(clamped);
    },
  });

  useEffect(() => {
    if (phaseRef.current === 'READY') {
      resetRaceState('READY');
    }
  }, [playerCount, resetRaceState]);

  // Report live scoreboard snapshot back to Mobile controller via TV WebSocket (deduped by integer seconds)
  useEffect(() => {
    onGameStateRef.current?.({
      game: 'speed-run-3d',
      status: phase,
      countdownSec: phase === 'COUNTDOWN' ? countdownNum : undefined,
      jumps: hudCoinsP1,
      jumpsP2: hudCoinsP2,
      remainingSec: hudElapsedSec,
      durationSec: 60,
      playerCount,
      level,
      supportsLevels: true,
      levelLabels: ['Nivel 1', 'Nivel 2', 'Nivel 3'],
    });
  }, [phase, countdownNum, hudCoinsP1, hudCoinsP2, hudElapsedSec, playerCount, level]);

  // Keyboard support for testing or couch play without camera
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat || externalPausedRef.current) return;
      keyStateRef.current[e.code] = true;

      if (e.code === 'KeyA') manualActionQueueRef.current.push({ player: 1, action: 'LEFT' });
      if (e.code === 'KeyD') manualActionQueueRef.current.push({ player: 1, action: 'RIGHT' });
      if (e.code === 'KeyW' || e.code === 'Space') {
        if (phaseRef.current === 'PLAYING') e.preventDefault();
        manualActionQueueRef.current.push({ player: 1, action: 'JUMP' });
      }
      if (e.code === 'KeyS') manualActionQueueRef.current.push({ player: 1, action: 'DUCK' });

      if (e.code === 'ArrowLeft') manualActionQueueRef.current.push({ player: 2, action: 'LEFT' });
      if (e.code === 'ArrowRight') manualActionQueueRef.current.push({ player: 2, action: 'RIGHT' });
      if (e.code === 'ArrowUp' || e.code === 'Enter') {
        manualActionQueueRef.current.push({ player: 2, action: 'JUMP' });
      }
      if (e.code === 'ArrowDown') manualActionQueueRef.current.push({ player: 2, action: 'DUCK' });
    };
    const onKeyUp = (e: KeyboardEvent) => {
      keyStateRef.current[e.code] = false;
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, []);

  // Main Three.js Scene & Simulation Loop
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const cfg = getThreeRenderConfig();
    const isSoftwareGl = cfg.isSoftwareGl;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = createSafeWebGLRenderer({
        alpha: false,
        stencil: false,
        antialias: cfg.antialias,
        powerPreference: cfg.tier === 'tv-low' ? 'low-power' : 'high-performance',
      });
    } catch {
      setWebglError('Tu navegador o Smart TV no soporta gráficos 3D WebGL. Prueba el juego "Concurso Saltos 2D".');
      return;
    }

    renderer.setPixelRatio(cfg.pixelRatio);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = cfg.useACES ? THREE.ACESFilmicToneMapping : THREE.NoToneMapping;
    if (cfg.useACES) {
      renderer.toneMappingExposure = 1.06;
    }
    renderer.shadowMap.enabled = cfg.shadows;
    if (cfg.shadows) {
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    }

    const rawWidth = Math.max(container.clientWidth, 320);
    const rawHeight = Math.max(container.clientHeight, 240);
    const initSized = computeCappedRenderSize(
      rawWidth,
      rawHeight,
      cfg.maxInternalWidth,
      cfg.maxInternalHeight,
    );
    renderer.setSize(initSized.width, initSized.height, false);
    const scaler = new AdaptiveResolutionScaler(
      renderer,
      cfg.pixelRatio,
      cfg.isSoftwareGl || cfg.isTv ? 0.6 : 0.75,
    );
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.display = 'block';
    container.appendChild(renderer.domElement);

    const onContextLost = (ev: Event) => {
      ev.preventDefault();
      setContextLost(true);
    };
    const onContextRestored = () => {
      setContextLost(false);
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', onContextRestored);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x38bdf8);
    scene.fog = new THREE.Fog(0x7dd3fc, 55, 185);

    let pmremGenerator: THREE.PMREMGenerator | null = null;
    let envTarget: THREE.WebGLRenderTarget | null = null;
    if (cfg.useEnvMap) {
      try {
        pmremGenerator = new THREE.PMREMGenerator(renderer);
        envTarget = pmremGenerator.fromScene(new RoomEnvironment(), 0.04);
        scene.environment = envTarget.texture;
        scene.environmentIntensity = 0.65;
      } catch {
        // Fallback safely on older WebGL implementations without PMREM
      }
    }

    let currentAspect = rawWidth / rawHeight;
    const camera = new THREE.PerspectiveCamera(currentAspect < 1 ? 66 : 54, currentAspect, 0.15, 300);
    // Straight-ahead frontal chase view (never sideways!)
    camera.position.set(0, 4.3, 8.0);

    const hemiLight = new THREE.HemisphereLight(
      0xe0f2fe,
      0x65a30d,
      cfg.useEnvMap ? 1.05 : 1.38,
    );
    scene.add(hemiLight);

    const sunLight = new THREE.DirectionalLight(0xfffbeb, cfg.useEnvMap ? 1.85 : 2.1);
    sunLight.position.set(14, 26, 14);
    sunLight.castShadow = cfg.shadows;
    if (cfg.shadows) {
      sunLight.shadow.mapSize.set(1024, 1024);
      sunLight.shadow.camera.near = 2;
      sunLight.shadow.camera.far = 90;
      sunLight.shadow.camera.left = -22;
      sunLight.shadow.camera.right = 22;
      sunLight.shadow.camera.top = 22;
      sunLight.shadow.camera.bottom = -22;
      sunLight.shadow.bias = -0.0005;
    }
    scene.add(sunLight);
    scene.add(sunLight.target);

    // World & Brand Mascot Characters
    const mats = createSpeedRunMaterials();
    let world = buildSkyCourseWorld(mats, levelRef.current);
    worldRef.current = world;
    scene.add(world.group);

    rebuildCourseRef.current = (nextLevel: SpeedRunLevel) => {
      scene.remove(world.group);
      world.dispose();
      world = buildSkyCourseWorld(mats, nextLevel);
      worldRef.current = world;
      scene.add(world.group);
    };

    const blueRig: Character3DRig = createBlueSpiky3D(mats);
    const redRig: Character3DRig = createRedCloud3D(mats);
    scene.add(blueRig.root);
    scene.add(redRig.root);

    // Pre-allocated Smoke Puff particle pool (zero GC during gameplay)
    const smokeGeo = new THREE.SphereGeometry(0.28, 10, 8);
    const smokePool: SmokePuffParticle[] = [];
    for (let i = 0; i < 24; i++) {
      const m = new THREE.Mesh(smokeGeo, mats.smokePuff);
      m.visible = false;
      scene.add(m);
      smokePool.push({
        mesh: m,
        active: false,
        age: 0,
        life: 0.45,
        vx: 0,
        vy: 0,
        vz: 0,
      });
    }

    const spawnSmoke = (x: number, y: number, z: number, count: number) => {
      let spawned = 0;
      for (const p of smokePool) {
        if (!p.active) {
          p.active = true;
          p.age = 0;
          p.life = 0.36 + Math.random() * 0.16;
          p.vx = (Math.random() - 0.5) * 1.4;
          p.vy = 0.8 + Math.random() * 1.2;
          p.vz = 1.2 + Math.random() * 1.5;
          p.mesh.position.set(x + (Math.random() - 0.5) * 0.4, y + 0.2, z + 0.2);
          p.mesh.scale.setScalar(0.55);
          p.mesh.visible = true;
          spawned++;
          if (spawned >= count) break;
        }
      }
    };

    if (!isSoftwareGl) {
      try {
        renderer.compile(scene, camera);
      } catch {
        // Ignore non-fatal compile prewarm errors on restricted TV GPUs
      }
    }

    const applyResize = (w: number, h: number) => {
      const safeW = Math.max(w, 320);
      const safeH = Math.max(h, 240);
      currentAspect = safeW / safeH;
      camera.aspect = currentAspect;
      camera.updateProjectionMatrix();
      const sized = computeCappedRenderSize(
        safeW,
        safeH,
        cfg.maxInternalWidth,
        cfg.maxInternalHeight,
      );
      renderer.setSize(sized.width, sized.height, false);
    };

    let resizeObserver: ResizeObserver | null = null;
    const onWindowResize = () => {
      if (container) {
        applyResize(container.clientWidth, container.clientHeight);
      }
    };
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver((entries) => {
        for (const entry of entries) {
          applyResize(entry.contentRect.width, entry.contentRect.height);
        }
      });
      resizeObserver.observe(container);
    } else {
      window.addEventListener('resize', onWindowResize);
    }

    // Pre-allocated camera & vector helpers (zero allocations inside loop)
    const _camDesiredPos = new THREE.Vector3();
    const _camTarget = new THREE.Vector3();
    const _camLookSmooth = new THREE.Vector3(0, 1.3, -12);

    let lastHudPushPerf = 0;
    let disposed = false;
    let rafId = 0;
    let prevPerf = performance.now();

    const triggerJump = (racer: RacerRuntime, forceY = 11.6) => {
      if (!racer.grounded && forceY < 15) return;
      racer.vy = forceY;
      racer.grounded = false;
      spawnSmoke(racer.x, racer.y, racer.z, 3);
      if (forceY >= 15) {
        soundFx.playSpringBoing();
      } else if (racer.id === 1) {
        soundFx.playFunnyJumpP1();
      } else {
        soundFx.playFunnyJumpP2();
      }
    };

    const applyPlayerInputs = (r1: RacerRuntime, r2: RacerRuntime, dt: number) => {
      while (manualActionQueueRef.current.length > 0) {
        const ev = manualActionQueueRef.current.shift()!;
        const target = ev.player === 1 ? r1 : r2;
        if (target.isCpu || target.finished) continue;
        if (ev.action === 'LEFT') target.laneIdx = Math.max(0, target.laneIdx - 1);
        if (ev.action === 'RIGHT') target.laneIdx = Math.min(2, target.laneIdx + 1);
        if (ev.action === 'JUMP') {
          triggerJump(target);
          target.jumpEdgeCooldown = 0.35;
        }
        if (ev.action === 'DUCK') target.duckTimer = 0.75;
      }

      const t1 = telemetryP1Ref.current;
      const t2 = telemetryP2Ref.current;

      const processMotion = (
        racer: RacerRuntime,
        actions: string[] | undefined,
        laneHint: 'MOVE_LEFT' | 'CENTER' | 'MOVE_RIGHT' | null,
        hasJumpSeq: boolean,
      ) => {
        if (!actions || racer.isCpu || racer.finished) return;

        racer.laneCooldown = Math.max(0, racer.laneCooldown - dt);
        racer.jumpEdgeCooldown = Math.max(0, racer.jumpEdgeCooldown - dt);

        if (laneHint) {
          racer.laneIdx = laneHint === 'MOVE_LEFT' ? 0 : laneHint === 'MOVE_RIGHT' ? 2 : 1;
        } else if (racer.laneCooldown <= 0) {
          if (actions.includes('MOVE_LEFT')) {
            racer.laneIdx = Math.max(0, racer.laneIdx - 1);
            racer.laneCooldown = 0.34;
          } else if (actions.includes('MOVE_RIGHT')) {
            racer.laneIdx = Math.min(2, racer.laneIdx + 1);
            racer.laneCooldown = 0.34;
          }
        }

        if (!hasJumpSeq && actions.includes('JUMP') && racer.jumpEdgeCooldown <= 0) {
          triggerJump(racer);
          racer.jumpEdgeCooldown = 0.35;
        }

        if (actions.includes('DUCK') && racer.grounded) {
          racer.duckTimer = Math.max(racer.duckTimer, 0.55);
        }

        if (actions.includes('RUN_IN_PLACE')) {
          racer.boostTimer = Math.max(racer.boostTimer, 0.35);
        }
      };

      if (t1) {
        processMotion(
          r1,
          t1.activeActions,
          t1.calibrated ? t1.lane : null,
          typeof t1.jumpSeq === 'number',
        );
      }

      if (playerCountRef.current === 2) {
        if (t2) {
          processMotion(
            r2,
            t2.activeActions,
            t2.calibrated ? t2.lane : null,
            typeof t2.jumpSeq === 'number',
          );
        } else if (t1?.p2) {
          processMotion(
            r2,
            t1.p2.activeActions,
            t1.p2.calibrated ? (t1.p2.lane ?? null) : null,
            typeof t1.p2.jumpSeq === 'number',
          );
        }
      }
    };

    const applyObstacleBonk = (racer: RacerRuntime) => {
      racer.bonkTimer = 0.36;
      racer.invulnTimer = 1.15;
      racer.vy = 6.2;
      racer.grounded = false;
      racer.coins = Math.max(0, racer.coins - 1);
      soundFx.playObstacleBonk();
      spawnSmoke(racer.x, racer.y + 0.6, racer.z, 5);
    };

    const stepRacerPhysics = (
      racer: RacerRuntime,
      otherRacer: RacerRuntime | null,
      rig: Character3DRig,
      dt: number,
      elapsedSec: number,
    ) => {
      racer.boostTimer = Math.max(0, racer.boostTimer - dt);
      racer.duckTimer = Math.max(0, racer.duckTimer - dt);
      racer.bonkTimer = Math.max(0, racer.bonkTimer - dt);
      racer.invulnTimer = Math.max(0, racer.invulnTimer - dt);

      const sameLaneOffset =
        otherRacer && otherRacer.laneIdx === racer.laneIdx
          ? racer.id === 1
            ? -0.56
            : 0.56
          : 0;
      const targetX = LANE_X[racer.laneIdx] + sameLaneOffset;
      racer.x = THREE.MathUtils.damp(racer.x, targetX, 11, dt);

      if (phaseRef.current === 'PLAYING' && !racer.finished) {
        let forwardSpeed = world.levelConfig.baseSpeed;
        if (racer.boostTimer > 0) forwardSpeed = world.levelConfig.boostSpeed;
        if (racer.bonkTimer > 0) forwardSpeed = -2.6;

        racer.z -= forwardSpeed * dt;
        racer.runCycle += dt * (racer.boostTimer > 0 ? 18 : 12);

        if (racer.grounded) {
          racer.smokeSpawnAccum += dt * (racer.boostTimer > 0 ? 12 : 4.5);
          if (racer.smokeSpawnAccum >= 1) {
            racer.smokeSpawnAccum = 0;
            spawnSmoke(racer.x, racer.y, racer.z, 1);
          }
        }

        // Gravity & platform collision
        racer.vy -= 27 * dt;
        const prevY = racer.y;
        racer.y += racer.vy * dt;

        const floorY = findGroundUnder(world, racer.x, racer.z, prevY);
        if (floorY !== null && racer.y <= floorY && racer.vy <= 0) {
          racer.y = floorY;
          racer.vy = 0;
          racer.grounded = true;
        } else if (floorY === null || racer.y > floorY + 0.05) {
          racer.grounded = false;
        }

        // Checkpoints tracking
        for (const cp of world.checkpoints) {
          if (racer.z <= cp.z && cp.z < racer.lastCheckpointZ) {
            racer.lastCheckpointZ = cp.z;
            racer.lastCheckpointY = cp.y;
            showCallout('🎯 ¡CHECKPOINT!', 900);
          }
        }

        // Cloud abyss respawn
        if (racer.y < -4.8) {
          const safe = findSafeRespawnPoint(world, racer);
          racer.x = safe.x;
          racer.y = safe.y;
          racer.z = safe.z;
          racer.vy = 2.0;
          racer.laneIdx = 1;
          racer.invulnTimer = 1.2;
          soundFx.playSmokePoof();
          spawnSmoke(racer.x, racer.y, racer.z, 5);
        }

        // Blue Speed Boost Pads
        for (let i = 0; i < world.boostPads.length; i++) {
          const pad = world.boostPads[i];
          const dx = Math.abs(racer.x - pad.x);
          const dz = Math.abs(racer.z - pad.z);
          if (dx < pad.radius && dz < pad.radius && racer.grounded) {
            if (racer.lastPadIdx !== i || racer.boostTimer < 0.8) {
              racer.lastPadIdx = i;
              racer.boostTimer = 1.6;
              soundFx.playBoostPad();
              spawnSmoke(racer.x, racer.y, racer.z, 4);
              showCallout('⚡ ¡TURBO!', 900);
            }
          }
        }

        // Red Spring Bounce Pads
        for (let i = 0; i < world.springPads.length; i++) {
          const sp = world.springPads[i];
          const dx = Math.abs(racer.x - sp.x);
          const dz = Math.abs(racer.z - sp.z);
          if (dx < sp.radius && dz < sp.radius && Math.abs(racer.vy) < 12) {
            if (racer.lastSpringIdx !== i || sp.pressTimer <= 0) {
              racer.lastSpringIdx = i;
              sp.pressTimer = 0.25;
              triggerJump(racer, 17.5);
            }
          }
        }

        // Track Hazards (jump hurdles, duck gates, harmful lane blockers)
        if (racer.invulnTimer <= 0) {
          for (const h of world.trackHazards) {
            if (Math.abs(racer.z - h.z) < h.halfDepth) {
              if (h.kind === 'jump-hurdle') {
                if (racer.y < h.y + 0.62) {
                  applyObstacleBonk(racer);
                  break;
                }
              } else if (h.kind === 'duck-gate') {
                if (racer.duckTimer <= 0 && racer.y < h.y + 2.15) {
                  applyObstacleBonk(racer);
                  break;
                }
              } else if (h.kind === 'lane-blocker') {
                let hitLane = false;
                for (const bLane of h.lanes) {
                  if (Math.abs(racer.x - LANE_X[bLane]) < 1.0 && racer.y < h.y + 2.45) {
                    hitLane = true;
                    break;
                  }
                }
                if (hitLane) {
                  applyObstacleBonk(racer);
                  break;
                }
              }
            }
          }
        }

        // Sweeper Obstacles
        if (racer.invulnTimer <= 0) {
          for (const obs of world.obstacles) {
            const angle = elapsedSec * obs.speed + obs.phase;
            const barHalf = obs.radius;
            const localX = racer.x - obs.x;
            const localZ = racer.z - obs.z;
            const distSq = localX * localX + localZ * localZ;
            if (distSq <= barHalf * barHalf) {
              const dirX = Math.cos(angle);
              const dirZ = -Math.sin(angle);
              const perpDist = Math.abs(localX * dirZ - localZ * dirX);
              if (perpDist < 0.65) {
                const clearanceLow = racer.y >= obs.y + 0.22;
                const clearanceHigh = racer.duckTimer > 0 && racer.y < obs.y - 0.5;
                const hit = obs.type === 'low-bar' ? !clearanceLow : !clearanceHigh;
                if (hit) {
                  applyObstacleBonk(racer);
                  break;
                }
              }
            }
          }
        }

        // Collectible Coins
        for (const coin of world.coins) {
          if (coin.collectedByP1 || coin.collectedByP2) continue;
          const dx = racer.x - coin.x;
          const dy = racer.y + 0.85 - coin.y;
          const dz = racer.z - coin.z;
          if (dx * dx + dy * dy + dz * dz < 1.75) {
            if (racer.id === 1) coin.collectedByP1 = true;
            else coin.collectedByP2 = true;
            coin.mesh.visible = false;
            racer.coins += 1;
            soundFx.playCoinCollect();
            spawnSmoke(coin.x, coin.y - 0.3, coin.z, 3);
          }
        }

        // Finish Archway Check
        if (racer.z <= world.finishZ) {
          racer.finished = true;
          racer.finishTimeMs = performance.now() - raceStartPerfRef.current;
          soundFx.playRoundFinish();
          spawnSmoke(racer.x, racer.y + 0.8, racer.z, 8);
        }
      } else if (phaseRef.current === 'READY' || phaseRef.current === 'COUNTDOWN') {
        racer.runCycle += dt * 4.5;
      } else if (phaseRef.current === 'FINISHED') {
        racer.runCycle += dt * 6;
      }

      // Sync 3D Character Rig transform + expressive limbs
      rig.root.position.set(racer.x, racer.y, racer.z);

      const groundNow = findGroundUnder(world, racer.x, racer.z, racer.y + 0.5);
      if (groundNow !== null) {
        const heightAbove = Math.max(0, racer.y - groundNow);
        rig.shadow.visible = true;
        rig.shadow.position.y = groundNow - racer.y + 0.03;
        const s = Math.max(0.42, 1.0 - heightAbove * 0.12);
        rig.shadow.scale.setScalar(s);
      } else {
        rig.shadow.visible = false;
      }

      const targetScaleY =
        racer.duckTimer > 0
          ? 0.52
          : !racer.grounded
            ? 1.12
            : 1.0 + Math.abs(Math.sin(racer.runCycle)) * 0.05;
      const targetScaleXZ = racer.duckTimer > 0 ? 1.26 : !racer.grounded ? 0.92 : 1.0;

      rig.bodyGroup.scale.y = THREE.MathUtils.damp(rig.bodyGroup.scale.y, targetScaleY, 16, dt);
      rig.bodyGroup.scale.x = THREE.MathUtils.damp(rig.bodyGroup.scale.x, targetScaleXZ, 16, dt);
      rig.bodyGroup.scale.z = THREE.MathUtils.damp(rig.bodyGroup.scale.z, targetScaleXZ, 16, dt);

      // Straight-ahead orientation: face camera in READY/FINISHED, face down-track (-Z) while running
      const desiredRotY =
        phaseRef.current === 'READY' || phaseRef.current === 'FINISHED'
          ? Math.sin(elapsedSec * 3.5) * 0.2
          : Math.PI - (racer.x - targetX) * 0.18;

      rig.bodyGroup.rotation.y = THREE.MathUtils.damp(
        rig.bodyGroup.rotation.y,
        desiredRotY,
        11,
        dt,
      );
      rig.bodyGroup.rotation.x = racer.bonkTimer > 0 ? -0.45 : phaseRef.current === 'PLAYING' ? 0.14 : 0;
      rig.bodyGroup.position.y =
        (racer.duckTimer > 0 ? 0.54 : 0.96) +
        (phaseRef.current === 'FINISHED' ? Math.abs(Math.sin(elapsedSec * 6)) * 0.55 : Math.abs(Math.sin(racer.runCycle)) * 0.09);

      rig.bodyGroup.visible =
        racer.invulnTimer <= 0 || Math.floor(racer.invulnTimer * 18) % 2 === 0;

      const swing = phaseRef.current === 'PLAYING' && racer.grounded ? Math.sin(racer.runCycle) * 0.85 : 0;
      rig.leftLeg.rotation.x = swing;
      rig.rightLeg.rotation.x = -swing;
      rig.leftArm.rotation.z = !racer.grounded || phaseRef.current === 'FINISHED' ? -0.85 : Math.sin(racer.runCycle) * 0.45;
      rig.rightArm.rotation.z = !racer.grounded || phaseRef.current === 'FINISHED' ? 0.85 : -Math.sin(racer.runCycle) * 0.45;
    };

    const tick = () => {
      if (disposed) return;

      const now = performance.now();
      const frameMs = now - prevPerf;
      scaler.recordFrame(frameMs);
      const dt = Math.min(0.05, Math.max(0.001, frameMs / 1000));
      prevPerf = now;
      const elapsedSec = now / 1000;

      const [r1, r2] = racersRef.current;
      const isSolo = playerCountRef.current === 1;

      if (externalPausedRef.current) {
        raceStartPerfRef.current += frameMs;
        countdownStartPerfRef.current += frameMs;
        calloutUntilPerfRef.current += frameMs;
        manualActionQueueRef.current = [];
        renderer.render(scene, camera);
        if (isSoftwareGl) {
          afterDraw(tick);
        } else {
          rafId = requestAnimationFrame(tick);
        }
        return;
      }

      if (phaseRef.current === 'COUNTDOWN') {
        const cdElapsed = now - countdownStartPerfRef.current;
        const remaining = 3 - Math.floor(cdElapsed / 850);
        if (remaining >= 1) {
          if (remaining !== lastCountdownBeepRef.current) {
            lastCountdownBeepRef.current = remaining;
            setCountdownNum(remaining);
            soundFx.playCountdownTick();
          }
        } else {
          phaseRef.current = 'PLAYING';
          raceStartPerfRef.current = now;
          setPhase('PLAYING');
          soundFx.playBoostPad();
          showCallout('🚀 ¡A CORRER!', 900);
        }
      }

      if (phaseRef.current === 'PLAYING') {
        applyPlayerInputs(r1, r2, dt);
      }

      stepRacerPhysics(r1, isSolo ? null : r2, blueRig, dt, elapsedSec);
      if (isSolo) {
        redRig.root.visible = false;
      } else {
        redRig.root.visible = true;
        stepRacerPhysics(r2, r1, redRig, dt, elapsedSec);

        // Keep trailing kid comfortably in view during 2-player races
        if (phaseRef.current === 'PLAYING' && !r1.finished && !r2.finished) {
          const leader = r1.z <= r2.z ? r1 : r2;
          const trailer = r1.z <= r2.z ? r2 : r1;
          if (trailer.z - leader.z > 14.5) {
            trailer.z = leader.z + 9.0;
            const safeFloor = findGroundUnder(world, trailer.x, trailer.z, 6);
            if (safeFloor !== null) {
              trailer.y = safeFloor;
              trailer.vy = 0;
              trailer.grounded = true;
            }
            trailer.invulnTimer = Math.max(trailer.invulnTimer, 0.9);
            spawnSmoke(trailer.x, trailer.y + 0.4, trailer.z, 3);
          }
        }
      }

      // Distance-cull & animate world elements around leadZ so fogged/passed meshes skip GPU draw calls
      const cullZ = isSolo ? r1.z : Math.min(r1.z, r2.z);
      const trailCullZ = isSolo ? r1.z : Math.max(r1.z, r2.z);
      const minVisZ = cullZ - 175;
      const maxVisZ = trailCullZ + 16;

      for (const obs of world.obstacles) {
        const inRange = obs.z <= maxVisZ && obs.z >= minVisZ;
        if (obs.pivot.visible !== inRange) obs.pivot.visible = inRange;
        if (inRange) {
          obs.pivot.rotation.y = elapsedSec * obs.speed + obs.phase;
        }
      }
      for (const h of world.trackHazards) {
        const inRange = h.z <= maxVisZ && h.z >= minVisZ;
        if (h.mesh.visible !== inRange) h.mesh.visible = inRange;
        if (inRange && h.spinnerMesh) {
          h.spinnerMesh.rotation.y = elapsedSec * 2.5;
        }
      }
      for (const coin of world.coins) {
        const collected = coin.collectedByP1 || coin.collectedByP2;
        const inRange = !collected && coin.z <= maxVisZ && coin.z >= minVisZ;
        if (coin.mesh.visible !== inRange) coin.mesh.visible = inRange;
        if (inRange) {
          coin.mesh.rotation.y = elapsedSec * 2.8 + coin.z * 0.1;
          coin.mesh.position.y = coin.y + Math.sin(elapsedSec * 3.5 + coin.z) * 0.12;
        }
      }
      for (const cg of world.clouds) {
        const inRange = cg.position.z <= maxVisZ + 18 && cg.position.z >= minVisZ - 25;
        if (cg.visible !== inRange) cg.visible = inRange;
      }
      for (const sp of world.springPads) {
        if (sp.pressTimer > 0) {
          sp.pressTimer = Math.max(0, sp.pressTimer - dt);
          sp.capMesh.position.y = sp.pressTimer > 0.12 ? 0.24 : 0.62;
        } else {
          sp.capMesh.position.y = THREE.MathUtils.damp(sp.capMesh.position.y, 0.42, 14, dt);
        }
      }
      world.finishStar.rotation.y = elapsedSec * 1.8;

      // Update Smoke Puff pool
      for (const p of smokePool) {
        if (!p.active) continue;
        p.age += dt;
        if (p.age >= p.life) {
          p.active = false;
          p.mesh.visible = false;
          continue;
        }
        const t = p.age / p.life;
        p.mesh.position.x += p.vx * dt;
        p.mesh.position.y += p.vy * dt;
        p.mesh.position.z += p.vz * dt;
        p.mesh.scale.setScalar(0.55 + t * 1.15);
      }

      // Check race completion
      if (phaseRef.current === 'PLAYING' && (r1.finished || (!isSolo && r2.finished))) {
        const finalMs = now - raceStartPerfRef.current;
        phaseRef.current = 'FINISHED';
        setPhase('FINISHED');
        setFinishElapsedMs(finalMs);
        setHudElapsedSec(Math.floor(finalMs / 1000));
        if (timerTextRef.current) {
          timerTextRef.current.textContent = formatRaceTime(finalMs);
        }
        setCueP1(null);
        setCueP2(null);
        if (isSolo) {
          setWinnerId(1);
        } else if (r1.finished && r2.finished) {
          setWinnerId(r1.coins >= r2.coins ? 1 : 2);
        } else {
          setWinnerId(r1.finished ? 1 : 2);
        }

        if (!recordedFinishRef.current) {
          recordedFinishRef.current = true;
          const totalScore = isSolo ? r1.coins + 10 : Math.max(r1.coins, r2.coins) + 10;
          const res = recordMokoGameResult({
            game: 'speed-run-3d',
            score: totalScore,
            playerCount: playerCountRef.current,
          });
          setUnlockedBadge(res.newlyUnlocked[0]?.title ?? null);
        }
      }

      // Camera rig: 3rd-person frontal chase OR immersive 1st-person eye-level view
      const isFirstPerson = cameraModeRef.current === 'first-person';
      const hideSoloAvatar = isFirstPerson && isSolo && phaseRef.current !== 'FINISHED';
      blueRig.root.visible = !hideSoloAvatar;

      const leadZ = isSolo ? r1.z : Math.min(r1.z, r2.z);
      const trailZ = isSolo ? r1.z : Math.max(r1.z, r2.z);
      const zGap = Math.max(0, trailZ - leadZ);
      const extraBack = isSolo ? 0 : Math.min(4.8, zGap * 0.46);
      const avgX = isSolo ? r1.x : (r1.x + r2.x) * 0.5;
      const leadY = Math.max(0, Math.min(4.5, isSolo ? r1.y : (r1.y + r2.y) * 0.5));

      let targetFov: number;
      if (isFirstPerson && phaseRef.current !== 'FINISHED') {
        if (isSolo) {
          const headBob =
            phaseRef.current === 'PLAYING' && r1.grounded && r1.duckTimer <= 0
              ? Math.abs(Math.sin(r1.runCycle)) * 0.08
              : 0;
          const eyeHeight = (r1.duckTimer > 0 ? 0.78 : 1.52) + headBob;
          const eyeY = r1.y + eyeHeight;
          _camDesiredPos.set(r1.x, eyeY, r1.z - 0.18);
          camera.position.lerp(_camDesiredPos, 1 - Math.exp(-15.0 * dt));

          _camTarget.set(r1.x * 0.92, eyeY - 0.18, r1.z - 22.0);
          _camLookSmooth.lerp(_camTarget, 1 - Math.exp(-16.0 * dt));
        } else {
          const avgDuck = r1.duckTimer > 0 && r2.duckTimer > 0 ? 0.95 : 1.72;
          const eyeY = leadY + avgDuck;
          _camDesiredPos.set(avgX * 0.7, eyeY, leadZ + 2.1 + extraBack * 0.55);
          camera.position.lerp(_camDesiredPos, 1 - Math.exp(-11.0 * dt));

          _camTarget.set(avgX * 0.5, eyeY - 0.12, leadZ - 22.0);
          _camLookSmooth.lerp(_camTarget, 1 - Math.exp(-12.0 * dt));
        }
        camera.lookAt(_camLookSmooth);

        const fpBaseFov = currentAspect < 1 ? 80 : 72;
        targetFov = r1.boostTimer > 0 || (!isSolo && r2.boostTimer > 0) ? fpBaseFov + 10 : fpBaseFov;
      } else {
        _camDesiredPos.set(avgX * 0.5, leadY + 4.2 + extraBack * 0.2, leadZ + 8.0 + extraBack);
        camera.position.lerp(_camDesiredPos, 1 - Math.exp(-6.0 * dt));

        _camTarget.set(avgX * 0.35, leadY + 1.35, leadZ - 14.0);
        _camLookSmooth.lerp(_camTarget, 1 - Math.exp(-7.5 * dt));
        camera.lookAt(_camLookSmooth);

        const baseFov = currentAspect < 1 ? 66 : 54;
        targetFov = r1.boostTimer > 0 || (!isSolo && r2.boostTimer > 0) ? baseFov + 7 : baseFov;
      }

      if (Math.abs(camera.fov - targetFov) > 0.1) {
        camera.fov = THREE.MathUtils.damp(camera.fov, targetFov, 7, dt);
        camera.updateProjectionMatrix();
      }

      if (cfg.shadows) {
        sunLight.position.set(avgX + 14, leadY + 26, leadZ + 14);
        sunLight.target.position.set(avgX, leadY, leadZ - 10);
      }

      // Throttled HUD & upcoming cue sync (~12Hz DOM timer + deduped state)
      if (now - lastHudPushPerf > 85) {
        lastHudPushPerf = now;
        setHudCoinsP1((prev) => (prev === r1.coins ? prev : r1.coins));
        setHudCoinsP2((prev) => (prev === r2.coins ? prev : r2.coins));
        const boosted = r1.boostTimer > 0 || r2.boostTimer > 0;
        setIsSpeedBoosted((prev) => (prev === boosted ? prev : boosted));

        if (calloutMsgRef.current && now > calloutUntilPerfRef.current) {
          calloutMsgRef.current = null;
          setCalloutText(null);
        }

        if (phaseRef.current === 'PLAYING') {
          const raceElapsedMs = now - raceStartPerfRef.current;
          if (timerTextRef.current) {
            timerTextRef.current.textContent = formatRaceTime(raceElapsedMs);
          }
          const secInt = Math.floor(raceElapsedMs / 1000);
          setHudElapsedSec((prev) => (prev === secInt ? prev : secInt));
          const pct = Math.round(Math.max(0, Math.min(100, (-leadZ / Math.abs(world.finishZ)) * 100)));
          setHudProgressPct((prev) => (prev === pct ? prev : pct));

          const nextCue1 = computeUpcomingCue(world, r1);
          const nextCue2 = isSolo ? null : computeUpcomingCue(world, r2);
          setCueP1((prev) => (prev === nextCue1 ? prev : nextCue1));
          setCueP2((prev) => (prev === nextCue2 ? prev : nextCue2));
        }
      }

      renderer.render(scene, camera);

      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        rafId = requestAnimationFrame(tick);
      }
    };

    const glCtx = renderer.getContext();
    let syncTimerId = 0;
    const afterDraw = (cb: () => void) => {
      if (disposed) return;
      if (typeof WebGL2RenderingContext !== 'undefined' && glCtx instanceof WebGL2RenderingContext) {
        const sync = glCtx.fenceSync(glCtx.SYNC_GPU_COMMANDS_COMPLETE, 0);
        if (sync) {
          glCtx.flush();
          const poll = () => {
            if (disposed) {
              glCtx.deleteSync(sync);
              return;
            }
            const status = glCtx.clientWaitSync(sync, 0, 0);
            if (status === glCtx.TIMEOUT_EXPIRED) {
              syncTimerId = window.setTimeout(poll, 16);
              return;
            }
            glCtx.deleteSync(sync);
            cb();
          };
          syncTimerId = window.setTimeout(poll, 16);
          return;
        }
      }
      syncTimerId = window.setTimeout(cb, 80);
    };

    if (isSoftwareGl) {
      tick();
    } else {
      rafId = requestAnimationFrame(tick);
    }

    const disposeAll = () => {
      if (disposed) return;
      disposed = true;
      cancelAnimationFrame(rafId);
      clearTimeout(syncTimerId);
      resizeObserver?.disconnect();
      window.removeEventListener('resize', onWindowResize);
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', onContextRestored);

      rebuildCourseRef.current = null;
      blueRig.dispose();
      redRig.dispose();
      world.dispose();
      smokeGeo.dispose();
      mats.dispose();
      envTarget?.dispose();
      pmremGenerator?.dispose();
      renderer.dispose();
      try {
        renderer.forceContextLoss();
      } catch {
        // Ignore if context already lost
      }

      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
      worldRef.current = null;
    };

    const unregisterMemory = registerMemoryCleanup(disposeAll);

    return () => {
      unregisterMemory();
      disposeAll();
    };
  }, [showCallout]);

  return (
    <div
      className={
        fullscreenLayout
          ? 'relative w-full h-full overflow-hidden bg-[#38bdf8] select-none'
          : 'relative w-full aspect-video min-h-[380px] max-h-[78vh] rounded-3xl overflow-hidden border-4 border-white/25 bg-[#38bdf8] shadow-2xl select-none'
      }
    >
      {/* Dedicated Three.js Canvas Mount */}
      <div ref={mountRef} className="absolute inset-0 w-full h-full" />

      {/* Top HUD Overlay (Zero backdrop-blur over WebGL; right clearance for TV top-right buttons) */}
      <div
        className={`pointer-events-none absolute top-3 inset-x-3 sm:top-4 sm:inset-x-5 z-10 flex items-start justify-between gap-2 ${
          fullscreenLayout ? 'pr-40 sm:pr-44' : ''
        }`}
      >
        {/* Top-Left: Blue & Red Coin Badges */}
        <div className="flex items-center gap-2 sm:gap-3">
          <div className="flex items-center gap-2 bg-[#0055FF] border-4 border-white rounded-2xl px-2.5 py-1.5 shadow-[0_5px_0_rgba(15,23,42,0.35)]">
            <div className="scale-75 -my-2 -mx-1.5">
              <BlueHudHead />
            </div>
            <span className="font-display font-mono tabular-nums text-2xl sm:text-3xl font-extrabold text-white pr-1">
              {hudCoinsP1}
            </span>
          </div>

          {playerCount === 2 && (
            <div className="flex items-center gap-2 bg-[#F03A17] border-4 border-white rounded-2xl px-2.5 py-1.5 shadow-[0_5px_0_rgba(15,23,42,0.35)]">
              <div className="scale-75 -my-2 -mx-1.5">
                <RedHudHead />
              </div>
              <span className="font-display font-mono tabular-nums text-2xl sm:text-3xl font-extrabold text-white pr-1">
                {hudCoinsP2}
              </span>
            </div>
          )}
        </div>

        {/* Top-Center: Level + Stopwatch */}
        <div className="flex items-center gap-2.5 bg-[#003399] border-4 border-white rounded-full px-4 py-1.5 shadow-[0_5px_0_rgba(15,23,42,0.35)]">
          <span className="font-display text-xs sm:text-sm font-black uppercase tracking-wider text-amber-300">
            N{level}
          </span>
          <svg viewBox="0 0 36 36" className="w-7 h-7 shrink-0" aria-hidden="true">
            <rect x="14" y="1" width="8" height="4" rx="1.5" fill="#FACC15" />
            <circle cx="18" cy="20" r="13" fill="#FFFFFF" stroke="#60A5FA" strokeWidth="2.5" />
            <line x1="18" y1="20" x2="18" y2="11" stroke="#0f172a" strokeWidth="2.5" strokeLinecap="round" />
            <line x1="18" y1="20" x2="24" y2="20" stroke="#EF4444" strokeWidth="2.2" strokeLinecap="round" />
          </svg>
          <span
            ref={timerTextRef}
            className="font-display font-mono tabular-nums text-xl sm:text-2xl font-extrabold text-white tracking-wider"
          >
            00:00.00
          </span>
        </div>

        {/* Top-Right: Course Progress Bar to Checkered Flag */}
        <div className="hidden sm:flex items-center gap-1.5 bg-[#003399] border-4 border-white rounded-full p-1.5 shadow-[0_5px_0_rgba(15,23,42,0.35)]">
          <div className="w-32 md:w-44 h-5 rounded-full bg-[#0f172a] overflow-hidden p-0.5">
            <div
              className="h-full rounded-full bg-gradient-to-r from-amber-300 to-amber-500 transition-[width] duration-75"
              style={{ width: `${Math.max(4, Math.round(hudProgressPct))}%` }}
            />
          </div>
          <span className="text-lg pr-1" aria-hidden="true">
            🏁
          </span>
        </div>
      </div>

      {/* Big On-Screen Directional / Jump / Duck Obstacle Cue Icons */}
      {phase === 'PLAYING' && !externalPaused && (cueP1 || cueP2) && (
        <div className="pointer-events-none absolute top-20 sm:top-24 inset-x-4 z-15 flex justify-center">
          {playerCount === 1 && cueP1 ? (
            <div
              className={`flex w-full max-w-2xl ${
                cueP1 === 'LEFT'
                  ? 'justify-start pl-4 sm:pl-12'
                  : cueP1 === 'RIGHT'
                    ? 'justify-end pr-4 sm:pr-12'
                    : 'justify-center'
              }`}
            >
              <CueCard cue={cueP1} />
            </div>
          ) : playerCount === 2 ? (
            cueP1 && cueP2 && cueP1 === cueP2 ? (
              <CueCard cue={cueP1} />
            ) : (
              <div className="flex items-center justify-center gap-6">
                {cueP1 && <CueCard cue={cueP1} playerLabel="Azul" compact />}
                {cueP2 && <CueCard cue={cueP2} playerLabel="Rojo" compact />}
              </div>
            )
          ) : null}
        </div>
      )}

      {/* Brief Boost / Checkpoint Callout */}
      {phase === 'PLAYING' && calloutText && !cueP1 && !cueP2 && (
        <div className="pointer-events-none absolute top-24 left-1/2 -translate-x-1/2 z-15">
          <div
            className={`px-6 py-2.5 rounded-2xl border-4 border-white font-display text-xl sm:text-2xl font-black shadow-[0_6px_0_rgba(15,23,42,0.35)] ${
              isSpeedBoosted ? 'bg-[#0055FF] text-white' : 'bg-emerald-500 text-slate-950'
            }`}
          >
            {calloutText}
          </div>
        </div>
      )}

      {/* 3-2-1 Countdown Overlay */}
      {phase === 'COUNTDOWN' && (
        <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center">
          <div className="px-10 py-6 rounded-[36px] bg-amber-400 border-[6px] border-white shadow-[0_12px_0_#92400e] text-slate-950 font-display text-7xl sm:text-8xl font-black">
            {countdownNum}
          </div>
        </div>
      )}

      {/* Bottom UI only in non-TV embedded mode (bottom zone stays completely clean in TV fullscreenLayout) */}
      {!fullscreenLayout && (
        <div className="pointer-events-none absolute bottom-3 left-3 sm:bottom-4 sm:left-5 z-10 flex items-center gap-2">
          <div
            className={`flex items-center gap-2 border-4 border-white rounded-2xl px-3.5 py-1.5 shadow-[0_5px_0_rgba(15,23,42,0.35)] transition-transform duration-150 ${
              isSpeedBoosted
                ? 'bg-[#0055FF] scale-110'
                : 'bg-[#003399]/95 scale-100'
            }`}
          >
            <span className="text-xl leading-none" aria-hidden="true">
              ⚡
            </span>
            <div className="leading-tight">
              <div className="font-display text-xs sm:text-sm font-black italic tracking-wider text-white">
                SPEED RUN
              </div>
              <div className="text-[10px] font-bold text-amber-300">
                {isSpeedBoosted ? '¡TURBO ACTIVADO!' : 'Salta · Esquiva · Corre'}
              </div>
            </div>
          </div>
        </div>
      )}

      {!fullscreenLayout && phase === 'PLAYING' && (
        <div className="absolute bottom-3 right-3 sm:bottom-4 sm:right-28 z-10 flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => manualActionQueueRef.current.push({ player: 1, action: 'LEFT' })}
            className="h-9 px-2.5 rounded-xl bg-slate-900/85 hover:bg-slate-800 border-2 border-white/60 text-white text-xs font-extrabold cursor-pointer"
          >
            ⬅️
          </button>
          <button
            type="button"
            onClick={() => manualActionQueueRef.current.push({ player: 1, action: 'JUMP' })}
            className="h-9 px-3 rounded-xl bg-amber-400 hover:bg-amber-300 border-2 border-white text-slate-950 text-xs font-extrabold cursor-pointer"
          >
            🦘 Salta
          </button>
          <button
            type="button"
            onClick={() => manualActionQueueRef.current.push({ player: 1, action: 'DUCK' })}
            className="h-9 px-2.5 rounded-xl bg-violet-500 hover:bg-violet-400 border-2 border-white text-white text-xs font-extrabold cursor-pointer"
          >
            🦆
          </button>
          <button
            type="button"
            onClick={() => manualActionQueueRef.current.push({ player: 1, action: 'RIGHT' })}
            className="h-9 px-2.5 rounded-xl bg-slate-900/85 hover:bg-slate-800 border-2 border-white/60 text-white text-xs font-extrabold cursor-pointer"
          >
            ➡️
          </button>
        </div>
      )}

      {/* Start Overlay (Opaque solid card, zero backdrop-blur) */}
      {phase === 'READY' && (
        <div className="absolute inset-0 z-20 bg-slate-950/65 flex items-center justify-center p-4">
          <div className="bg-[#FFF8E7] border-4 border-white rounded-3xl p-5 sm:p-7 max-w-lg w-full text-center space-y-4 shadow-[0_12px_0_rgba(15,23,42,0.35)]">
            <div className="inline-block px-3 py-1 rounded-xl bg-[#0055FF] text-white text-xs font-extrabold tracking-wide">
              {cameraMode === 'first-person'
                ? '1ª PERSONA · 3 NIVELES'
                : 'VISTA FRONTAL · 3 NIVELES'}
            </div>
            <h2 className="font-display text-2xl sm:text-3xl font-extrabold text-slate-900 leading-tight">
              ¡Speed Run 3D entre Nubes!
            </h2>
            <p className="text-xs sm:text-sm text-slate-700 font-medium leading-relaxed">
              {SPEED_RUN_LEVELS[level].subtitle}
            </p>

            {/* Level selector (3 levels) */}
            <div className="grid grid-cols-3 gap-2 p-1.5 bg-sky-100 border-2 border-sky-300 rounded-2xl">
              {([1, 2, 3] as const).map((lvl) => (
                <button
                  key={lvl}
                  type="button"
                  onClick={() => handleSelectLevel(lvl)}
                  className={`py-2 px-1.5 rounded-xl text-xs sm:text-sm font-extrabold transition-colors cursor-pointer ${
                    level === lvl
                      ? 'bg-[#0055FF] text-white shadow'
                      : 'text-slate-700 hover:bg-white/80'
                  }`}
                >
                  <div>Nivel {lvl}</div>
                  <div className="text-[10px] opacity-85 font-bold">
                    {lvl === 1 ? 'Fácil' : lvl === 2 ? 'Medio' : 'Experto'}
                  </div>
                </button>
              ))}
            </div>

            {/* 1 or 2 Players Switch */}
            <div className="grid grid-cols-2 gap-2 p-1.5 bg-amber-100/90 border-2 border-amber-300 rounded-2xl">
              <button
                type="button"
                onClick={() => onPlayerCountChange(1)}
                className={`py-2.5 rounded-xl text-xs sm:text-sm font-extrabold transition-colors cursor-pointer ${
                  playerCount === 1
                    ? 'bg-[#0055FF] text-white shadow'
                    : 'text-slate-700 hover:bg-white/70'
                }`}
              >
                1 Niño (Solo)
              </button>
              <button
                type="button"
                onClick={() => onPlayerCountChange(2)}
                className={`py-2.5 rounded-xl text-xs sm:text-sm font-extrabold transition-colors cursor-pointer ${
                  playerCount === 2
                    ? 'bg-[#F03A17] text-white shadow'
                    : 'text-slate-700 hover:bg-white/70'
                }`}
              >
                2 Niños (Azul vs Rojo)
              </button>
            </div>

            {/* Camera perspective selector */}
            <div className="grid grid-cols-2 gap-2 p-1.5 bg-violet-100/90 border-2 border-violet-300 rounded-2xl">
              <button
                type="button"
                onClick={() => handleSelectCameraMode('third-person')}
                className={`py-2.5 px-2 rounded-xl text-xs sm:text-sm font-extrabold transition-colors cursor-pointer ${
                  cameraMode === 'third-person'
                    ? 'bg-slate-900 text-white shadow'
                    : 'text-slate-700 hover:bg-white/75'
                }`}
              >
                🎥 3ª Persona
              </button>
              <button
                type="button"
                onClick={() => handleSelectCameraMode('first-person')}
                className={`py-2.5 px-2 rounded-xl text-xs sm:text-sm font-extrabold transition-colors cursor-pointer ${
                  cameraMode === 'first-person'
                    ? 'bg-violet-600 text-white shadow'
                    : 'text-slate-700 hover:bg-white/75'
                }`}
              >
                👁️ 1ª Persona
              </button>
            </div>

            <button
              type="button"
              onClick={() => startRace()}
              className="w-full h-14 rounded-2xl bg-emerald-500 hover:bg-emerald-400 active:translate-y-0.5 text-slate-950 font-display text-lg font-extrabold border-4 border-white shadow-[0_5px_0_#065f46] transition-all cursor-pointer"
            >
              ¡EMPEZAR NIVEL {level}! 🏁
            </button>
          </div>
        </div>
      )}

      {/* Finish Podium Overlay */}
      {phase === 'FINISHED' && !onGameStateChange && (
        <div className="absolute inset-0 z-20 bg-slate-950/70 flex items-center justify-center p-4">
          <div className="bg-[#FFF8E7] border-4 border-white rounded-3xl p-6 sm:p-8 max-w-md w-full text-center space-y-4 shadow-[0_12px_0_rgba(15,23,42,0.4)]">
            <div className="text-4xl">🏆</div>
            <h2 className="font-display text-2xl sm:text-3xl font-extrabold text-slate-900">
              {playerCount === 1
                ? `¡Nivel ${level} completado!`
                : winnerId === 1
                  ? '¡Chispa Azul gana la carrera!'
                  : '¡Nube Roja gana la carrera!'}
            </h2>
            <p className="font-mono tabular-nums text-sm font-bold text-slate-600">
              Nivel {level} · Tiempo: {formatRaceTime(finishElapsedMs)}
            </p>

            {unlockedBadge && (
              <div className="bg-amber-400/25 border-2 border-amber-500 rounded-2xl px-3 py-2 text-xs font-extrabold text-amber-900">
                🏅 ¡Nuevo logro desbloqueado: {unlockedBadge}!
              </div>
            )}

            {playerCount === 1 ? (
              <div className="bg-[#0055FF] text-white rounded-2xl p-4 border-2 border-white">
                <div className="text-xs font-bold opacity-90">🔵 Chispa Azul · Monedas</div>
                <div className="font-mono tabular-nums text-4xl font-extrabold">
                  {hudCoinsP1} ⭐
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-3 pt-1">
                <div className="bg-[#0055FF] text-white rounded-2xl p-3 border-2 border-white">
                  <div className="text-xs font-bold opacity-90">🔵 Chispa Azul</div>
                  <div className="font-mono tabular-nums text-3xl font-extrabold">
                    {hudCoinsP1} ⭐
                  </div>
                </div>
                <div className="bg-[#F03A17] text-white rounded-2xl p-3 border-2 border-white">
                  <div className="text-xs font-bold opacity-90">🔴 Nube Roja</div>
                  <div className="font-mono tabular-nums text-3xl font-extrabold">
                    {hudCoinsP2} ⭐
                  </div>
                </div>
              </div>
            )}

            <div className="flex flex-col gap-2.5">
              {level < 3 && (
                <button
                  type="button"
                  onClick={() => startRace((level + 1) as SpeedRunLevel)}
                  className="w-full h-14 rounded-2xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-display text-lg font-extrabold border-4 border-white shadow-[0_5px_0_#065f46] transition-all cursor-pointer"
                >
                  ¡SIGUIENTE: NIVEL {level + 1}! 🚀
                </button>
              )}
              <button
                type="button"
                onClick={() => startRace(level)}
                className="w-full h-12 rounded-2xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-display text-base font-extrabold border-4 border-white shadow-[0_5px_0_#92400e] transition-all cursor-pointer"
              >
                Repetir Nivel {level} 🔄
              </button>
            </div>
          </div>
        </div>
      )}

      {(contextLost || webglError) && (
        <div className="absolute inset-0 z-30 bg-slate-950/92 flex items-center justify-center p-6 text-center">
          <p className="text-sm font-bold text-amber-300 max-w-md">
            {webglError ||
              'El contexto 3D WebGL se ha reiniciado. Recarga la vista si no vuelve automáticamente.'}
          </p>
        </div>
      )}
    </div>
  );
}
