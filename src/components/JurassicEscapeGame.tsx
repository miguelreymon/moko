import { useCallback, useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp } from 'lucide-react';
import { soundFx } from '../audio/soundEffects';
import { BlueHudHead, RedHudHead } from '../assets/jumpContest';
import {
  buildJurassicCourseWorld,
  JURASSIC_LANE_X,
  JURASSIC_LEVELS,
  type JurassicLevel,
  type JurassicWorld,
} from '../three/jurassicEscape/jurassicCourse3d';
import { createJurassicTRex3D, type TRex3DRig } from '../three/jurassicEscape/trex3d';
import {
  createBlueSpiky3D,
  createRedCloud3D,
  type Character3DRig,
} from '../three/speedRun/characters3d';
import { createSpeedRunMaterials } from '../three/speedRun/materials';
import type { GameStateSnapshot, TelemetryPacket } from '../types/game';
import { registerMemoryCleanup } from '../utils/memoryCleanup';
import { recordMokoGameResult } from '../utils/mokoProgress';
import { liveTelemetryBus } from '../utils/telemetryBus';
import { useRemoteGameCommands } from '../hooks/useRemoteGameCommands';
import {
  AdaptiveResolutionScaler,
  computeCappedRenderSize,
  createCartoonMaterial,
  createSafeWebGLRenderer,
  getThreeRenderConfig,
} from '../utils/tvPerformance';

interface JurassicEscapeGameProps {
  telemetryP1: TelemetryPacket | null;
  telemetryP2?: TelemetryPacket | null;
  playerCount: 1 | 2;
  onPlayerCountChange: (count: 1 | 2) => void;
  onGameStateChange?: (snapshot: GameStateSnapshot) => void;
  externalPaused?: boolean;
  fullscreenLayout?: boolean;
}

type ChasePhase = 'READY' | 'COUNTDOWN' | 'PLAYING' | 'FINISHED';
type ChaseOutcome = 'escaped' | 'caught' | null;
type ActionCue = 'JUMP' | 'DUCK' | 'LEFT' | 'RIGHT';

interface RunnerRuntime {
  id: 1 | 2;
  x: number;
  y: number;
  z: number;
  vy: number;
  laneIdx: number;
  grounded: boolean;
  eggs: number;
  boostTimer: number;
  duckTimer: number;
  bonkTimer: number;
  invulnTimer: number;
  finished: boolean;
  runCycle: number;
  lastPadIdx: number;
  lastSpringIdx: number;
  lastCheckpointZ: number;
  lastCheckpointY: number;
  laneCooldown: number;
  jumpEdgeCooldown: number;
  dustAccum: number;
}

interface DustPuff {
  mesh: THREE.Mesh;
  active: boolean;
  age: number;
  life: number;
  vx: number;
  vy: number;
  vz: number;
}

const INITIAL_DINO_GAP = 7.6;
const MAX_DINO_GAP = 13.8;
const CATCH_GAP_THRESHOLD = 1.35;

function formatChaseTime(ms: number): string {
  const safe = Math.max(0, ms);
  const mins = Math.floor(safe / 60000);
  const secs = Math.floor((safe % 60000) / 1000);
  const hundredths = Math.floor((safe % 1000) / 10);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(hundredths).padStart(2, '0')}`;
}

function findGroundUnder(
  world: JurassicWorld,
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
  world: JurassicWorld,
  runner: RunnerRuntime,
): { x: number; y: number; z: number } {
  let best = world.platforms[0];
  let bestDist = Infinity;
  const targetZ = Math.max(runner.z, runner.lastCheckpointZ);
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
  const safeZ = Math.min(
    best.zStart - 1.8,
    Math.max(best.zEnd + 2.0, (best.zStart + best.zEnd) * 0.5),
  );
  return { x: 0, y: Math.max(best.topY, runner.lastCheckpointY) + 1.2, z: safeZ };
}

function computeUpcomingCue(world: JurassicWorld, runner: RunnerRuntime): ActionCue | null {
  if (runner.finished) return null;

  let bestDist = Infinity;
  let bestCue: ActionCue | null = null;

  for (const h of world.hazards) {
    const dist = runner.z - h.z;
    if (dist <= 0.4 || dist > 20.0) continue;

    if (h.kind === 'jump-hurdle') {
      if (runner.grounded && dist < bestDist) {
        bestDist = dist;
        bestCue = 'JUMP';
      }
    } else if (h.kind === 'duck-gate') {
      if (runner.duckTimer <= 0 && dist < bestDist) {
        bestDist = dist;
        bestCue = 'DUCK';
      }
    } else if (h.kind === 'lane-blocker') {
      if (h.lanes.includes(runner.laneIdx) && dist < bestDist) {
        let bestLane = -1;
        let bestLaneDist = Infinity;
        for (const candidate of [0, 1, 2]) {
          if (!h.lanes.includes(candidate)) {
            const d = Math.abs(candidate - runner.laneIdx);
            if (d < bestLaneDist) {
              bestLaneDist = d;
              bestLane = candidate;
            }
          }
        }
        if (bestLane !== -1) {
          bestDist = dist;
          bestCue = bestLane < runner.laneIdx ? 'LEFT' : 'RIGHT';
        }
      }
    }
  }

  // Platform gap check
  if (runner.grounded) {
    for (const p of world.platforms) {
      if (runner.z <= p.zStart + 0.3 && runner.z >= p.zEnd - 0.3) {
        const distToEdge = runner.z - p.zEnd;
        if (distToEdge > 0.2 && distToEdge < 9.5 && p.zEnd > world.finishZ) {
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

function createInitialRunner(id: 1 | 2, playerCount: 1 | 2): RunnerRuntime {
  const laneIdx = id === 1 ? (playerCount === 1 ? 1 : 0) : 2;
  return {
    id,
    x: JURASSIC_LANE_X[laneIdx],
    y: 0,
    z: id === 1 ? -1.0 : -1.3,
    vy: 0,
    laneIdx,
    grounded: true,
    eggs: 0,
    boostTimer: 0,
    duckTimer: 0,
    bonkTimer: 0,
    invulnTimer: 0,
    finished: false,
    runCycle: id === 1 ? 0 : Math.PI * 0.7,
    lastPadIdx: -1,
    lastSpringIdx: -1,
    lastCheckpointZ: -1.0,
    lastCheckpointY: 0,
    laneCooldown: 0,
    jumpEdgeCooldown: 0,
    dustAccum: 0,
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
        compact
          ? 'px-5 py-3 min-w-[132px]'
          : 'px-7 py-4 sm:px-9 sm:py-5 min-w-[168px] sm:min-w-[205px]'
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
            : 'w-16 h-16 sm:w-22 sm:h-22 stroke-[3.5]'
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

export function JurassicEscapeGame({
  telemetryP1,
  telemetryP2,
  playerCount,
  onPlayerCountChange,
  onGameStateChange,
  externalPaused = false,
  fullscreenLayout = false,
}: JurassicEscapeGameProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);

  const [phase, setPhase] = useState<ChasePhase>('READY');
  const [outcome, setOutcome] = useState<ChaseOutcome>(null);
  const [level, setLevel] = useState<JurassicLevel>(1);
  const [countdownNum, setCountdownNum] = useState<number>(3);
  const [hudEggsP1, setHudEggsP1] = useState(0);
  const [hudEggsP2, setHudEggsP2] = useState(0);
  const [hudElapsedSec, setHudElapsedSec] = useState(0);
  const [finishElapsedMs, setFinishElapsedMs] = useState(0);
  const [hudProgressPct, setHudProgressPct] = useState(0);
  const [hudDinoGap, setHudDinoGap] = useState(INITIAL_DINO_GAP);
  const [isSpeedBoosted, setIsSpeedBoosted] = useState(false);
  const [cueP1, setCueP1] = useState<ActionCue | null>(null);
  const [cueP2, setCueP2] = useState<ActionCue | null>(null);
  const [calloutText, setCalloutText] = useState<string | null>(null);
  const [unlockedBadge, setUnlockedBadge] = useState<string | null>(null);
  const [contextLost, setContextLost] = useState(false);
  const [webglError, setWebglError] = useState<string | null>(null);

  const timerTextRef = useRef<HTMLSpanElement | null>(null);

  const phaseRef = useRef<ChasePhase>('READY');
  const levelRef = useRef<JurassicLevel>(1);
  const rebuildCourseRef = useRef<((nextLevel: JurassicLevel) => void) | null>(null);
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
  if (telemetryP1) telemetryP1Ref.current = telemetryP1;
  if (telemetryP2) telemetryP2Ref.current = telemetryP2;
  onGameStateRef.current = onGameStateChange;

  const runnersRef = useRef<[RunnerRuntime, RunnerRuntime]>([
    createInitialRunner(1, playerCount),
    createInitialRunner(2, playerCount),
  ]);
  const dinoStateRef = useRef({
    gap: INITIAL_DINO_GAP,
    z: -1.0 + INITIAL_DINO_GAP,
    x: -1.1,
    y: 0,
    cycle: 0,
    stompStep: 0,
    shakeTimer: 0,
    roarCooldown: 0,
  });

  const raceStartPerfRef = useRef<number>(0);
  const countdownStartPerfRef = useRef<number>(0);
  const lastCountdownBeepRef = useRef<number>(4);
  const calloutUntilPerfRef = useRef<number>(0);
  const calloutMsgRef = useRef<string | null>(null);
  const recordedFinishRef = useRef<boolean>(false);
  const worldRef = useRef<JurassicWorld | null>(null);
  const manualActionQueueRef = useRef<
    Array<{ player: 1 | 2; action: 'LEFT' | 'RIGHT' | 'JUMP' | 'DUCK' | 'BOOST' }>
  >([]);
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

  const resetChaseState = useCallback(
    (targetPhase: ChasePhase, targetLevel?: JurassicLevel) => {
      const resolvedLevel = targetLevel ?? levelRef.current;
      if (targetLevel && targetLevel !== levelRef.current) {
        levelRef.current = targetLevel;
        setLevel(targetLevel);
        rebuildCourseRef.current?.(targetLevel);
      } else if (worldRef.current && worldRef.current.level !== resolvedLevel) {
        rebuildCourseRef.current?.(resolvedLevel);
      }

      const count = playerCountRef.current;
      runnersRef.current = [
        createInitialRunner(1, count),
        createInitialRunner(2, count),
      ];
      dinoStateRef.current = {
        gap: INITIAL_DINO_GAP,
        z: -1.0 + INITIAL_DINO_GAP,
        x: -1.1,
        y: 0,
        cycle: 0,
        stompStep: 0,
        shakeTimer: 0,
        roarCooldown: 0,
      };
      manualActionQueueRef.current = [];
      recordedFinishRef.current = false;

      if (worldRef.current) {
        for (const egg of worldRef.current.eggs) {
          egg.collectedByP1 = false;
          egg.collectedByP2 = false;
          egg.mesh.visible = true;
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
      setOutcome(null);
      setCountdownNum(3);
      setHudEggsP1(0);
      setHudEggsP2(0);
      setHudElapsedSec(0);
      setFinishElapsedMs(0);
      if (timerTextRef.current) {
        timerTextRef.current.textContent = '00:00.00';
      }
      setHudProgressPct(0);
      setHudDinoGap(INITIAL_DINO_GAP);
      setIsSpeedBoosted(false);
      setCueP1(null);
      setCueP2(null);
      setCalloutText(null);
      setUnlockedBadge(null);
    },
    [],
  );

  const handleSelectLevel = useCallback(
    (nextLevel: JurassicLevel) => {
      levelRef.current = nextLevel;
      setLevel(nextLevel);
      rebuildCourseRef.current?.(nextLevel);
      if (phaseRef.current === 'READY') {
        resetChaseState('READY', nextLevel);
      }
    },
    [resetChaseState],
  );

  const startChase = useCallback(
    (overrideLevel?: JurassicLevel) => {
      resetChaseState('COUNTDOWN', overrideLevel);
      soundFx.playCountdownTick();
    },
    [resetChaseState],
  );

  useRemoteGameCommands({
    onStartGame: () => {
      if (phaseRef.current === 'READY' || phaseRef.current === 'FINISHED') {
        startChase();
      }
    },
    onSetLevel: (lvl) => {
      const clamped = (lvl === 2 ? 2 : lvl === 3 ? 3 : 1) as JurassicLevel;
      handleSelectLevel(clamped);
    },
  });

  useEffect(() => {
    if (phaseRef.current === 'READY') {
      resetChaseState('READY');
    }
  }, [playerCount, resetChaseState]);

  useEffect(() => {
    onGameStateRef.current?.({
      game: 'huida-jurasica',
      status: phase,
      countdownSec: phase === 'COUNTDOWN' ? countdownNum : undefined,
      jumps: hudEggsP1,
      jumpsP2: hudEggsP2,
      remainingSec: hudElapsedSec,
      durationSec: 60,
      playerCount,
      level,
      supportsLevels: true,
      levelLabels: ['Nivel 1', 'Nivel 2', 'Nivel 3'],
    });
  }, [phase, countdownNum, hudEggsP1, hudEggsP2, hudElapsedSec, playerCount, level]);

  // Keyboard support for testing or couch play
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat || externalPausedRef.current) return;

      if (e.code === 'KeyA') manualActionQueueRef.current.push({ player: 1, action: 'LEFT' });
      if (e.code === 'KeyD') manualActionQueueRef.current.push({ player: 1, action: 'RIGHT' });
      if (e.code === 'KeyW' || e.code === 'Space') {
        if (phaseRef.current === 'PLAYING') e.preventDefault();
        manualActionQueueRef.current.push({ player: 1, action: 'JUMP' });
      }
      if (e.code === 'KeyS') manualActionQueueRef.current.push({ player: 1, action: 'DUCK' });
      if (e.code === 'ShiftLeft') {
        manualActionQueueRef.current.push({ player: 1, action: 'BOOST' });
      }

      if (e.code === 'ArrowLeft') {
        manualActionQueueRef.current.push({ player: 2, action: 'LEFT' });
      }
      if (e.code === 'ArrowRight') {
        manualActionQueueRef.current.push({ player: 2, action: 'RIGHT' });
      }
      if (e.code === 'ArrowUp' || e.code === 'Enter') {
        manualActionQueueRef.current.push({ player: 2, action: 'JUMP' });
      }
      if (e.code === 'ArrowDown') {
        manualActionQueueRef.current.push({ player: 2, action: 'DUCK' });
      }
      if (e.code === 'ShiftRight') {
        manualActionQueueRef.current.push({ player: 2, action: 'BOOST' });
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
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
      setWebglError(
        'Tu navegador o Smart TV no soporta gráficos 3D WebGL. Prueba otro minijuego 2D.',
      );
      return;
    }

    renderer.setPixelRatio(cfg.pixelRatio);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = cfg.useACES ? THREE.ACESFilmicToneMapping : THREE.NoToneMapping;
    if (cfg.useACES) {
      renderer.toneMappingExposure = 1.05;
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
    scene.fog = new THREE.Fog(0x86efac, 48, 175);

    let pmremGenerator: THREE.PMREMGenerator | null = null;
    let envTarget: THREE.WebGLRenderTarget | null = null;
    if (cfg.useEnvMap) {
      try {
        pmremGenerator = new THREE.PMREMGenerator(renderer);
        envTarget = pmremGenerator.fromScene(new RoomEnvironment(), 0.04);
        scene.environment = envTarget.texture;
        scene.environmentIntensity = 0.68;
      } catch {
        // Fallback safely on older WebGL implementations without PMREM
      }
    }

    let currentAspect = rawWidth / rawHeight;
    const camera = new THREE.PerspectiveCamera(currentAspect < 1 ? 66 : 55, currentAspect, 0.3, 300);
    camera.position.set(4.8, 5.6, 12.6);

    const hemiLight = new THREE.HemisphereLight(
      0xe0f2fe,
      0x14532d,
      cfg.useEnvMap ? 1.0 : 1.38,
    );
    scene.add(hemiLight);

    const sunLight = new THREE.DirectionalLight(0xfff7ed, cfg.useEnvMap ? 1.9 : 2.15);
    sunLight.position.set(16, 28, 14);
    sunLight.castShadow = cfg.shadows;
    if (cfg.shadows) {
      sunLight.shadow.mapSize.set(1024, 1024);
      sunLight.shadow.camera.near = 2;
      sunLight.shadow.camera.far = 95;
      sunLight.shadow.camera.left = -24;
      sunLight.shadow.camera.right = 24;
      sunLight.shadow.camera.top = 24;
      sunLight.shadow.camera.bottom = -24;
      sunLight.shadow.bias = -0.0005;
    }
    scene.add(sunLight);
    scene.add(sunLight.target);

    // Jungle World, Moko Protagonists & Chasing T-Rex
    const mats = createSpeedRunMaterials();
    let world = buildJurassicCourseWorld(levelRef.current);
    worldRef.current = world;
    scene.add(world.group);

    rebuildCourseRef.current = (nextLevel: JurassicLevel) => {
      scene.remove(world.group);
      world.dispose();
      world = buildJurassicCourseWorld(nextLevel);
      worldRef.current = world;
      scene.add(world.group);
    };

    const blueRig: Character3DRig = createBlueSpiky3D(mats);
    const redRig: Character3DRig = createRedCloud3D(mats);
    const trexRig: TRex3DRig = createJurassicTRex3D();
    // Critical: T-Rex faces forward down-track (-Z) chasing behind the runner(s)!
    trexRig.root.rotation.y = Math.PI;
    scene.add(blueRig.root, redRig.root, trexRig.root);

    // Pre-allocated dust puff particle pool (zero GC during gameplay)
    const dustGeo = new THREE.SphereGeometry(0.32, 9, 8);
    const dustMat = createCartoonMaterial({
      color: 0xd6d3d1,
      roughness: 0.9,
      metalness: 0.0,
    });
    const dustPool: DustPuff[] = [];
    for (let i = 0; i < 24; i++) {
      const m = new THREE.Mesh(dustGeo, dustMat);
      m.visible = false;
      scene.add(m);
      dustPool.push({
        mesh: m,
        active: false,
        age: 0,
        life: 0.45,
        vx: 0,
        vy: 0,
        vz: 0,
      });
    }

    const spawnDust = (x: number, y: number, z: number, count: number, scaleMult = 1.0) => {
      let spawned = 0;
      for (const p of dustPool) {
        if (!p.active) {
          p.active = true;
          p.age = 0;
          p.life = 0.36 + Math.random() * 0.16;
          p.vx = (Math.random() - 0.5) * 1.6;
          p.vy = 0.85 + Math.random() * 1.3;
          p.vz = 1.4 + Math.random() * 1.4;
          p.mesh.position.set(x + (Math.random() - 0.5) * 0.6, y + 0.2, z + 0.25);
          p.mesh.scale.setScalar(0.5 * scaleMult);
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

    // Pre-allocated vector helpers (zero allocations inside tick)
    const _camDesiredPos = new THREE.Vector3();
    const _camTarget = new THREE.Vector3();
    const _camLookSmooth = new THREE.Vector3(0, 1.3, -10);

    let lastHudPushPerf = 0;
    let disposed = false;
    let rafId = 0;
    let prevPerf = performance.now();

    const triggerJump = (runner: RunnerRuntime, forceY = 11.8) => {
      if (!runner.grounded && forceY < 15) return;
      runner.vy = forceY;
      runner.grounded = false;
      spawnDust(runner.x, runner.y, runner.z, 3);
      if (forceY >= 15) {
        soundFx.playSpringBoing();
      } else if (runner.id === 1) {
        soundFx.playFunnyJumpP1();
      } else {
        soundFx.playFunnyJumpP2();
      }
    };

    const applyPlayerInputs = (r1: RunnerRuntime, r2: RunnerRuntime, dt: number) => {
      while (manualActionQueueRef.current.length > 0) {
        const ev = manualActionQueueRef.current.shift()!;
        const target = ev.player === 1 ? r1 : r2;
        if (target.finished) continue;
        if (ev.action === 'LEFT') target.laneIdx = Math.max(0, target.laneIdx - 1);
        if (ev.action === 'RIGHT') target.laneIdx = Math.min(2, target.laneIdx + 1);
        if (ev.action === 'JUMP') {
          triggerJump(target);
          target.jumpEdgeCooldown = 0.35;
        }
        if (ev.action === 'DUCK') target.duckTimer = 0.78;
        if (ev.action === 'BOOST') target.boostTimer = Math.max(target.boostTimer, 0.85);
      }

      const t1 = telemetryP1Ref.current;
      const t2 = telemetryP2Ref.current;

      const processMotion = (
        runner: RunnerRuntime,
        actions: string[] | undefined,
        laneHint: 'MOVE_LEFT' | 'CENTER' | 'MOVE_RIGHT' | null,
        hasJumpSeq: boolean,
      ) => {
        if (!actions || runner.finished) return;

        runner.laneCooldown = Math.max(0, runner.laneCooldown - dt);
        runner.jumpEdgeCooldown = Math.max(0, runner.jumpEdgeCooldown - dt);

        if (laneHint) {
          runner.laneIdx = laneHint === 'MOVE_LEFT' ? 0 : laneHint === 'MOVE_RIGHT' ? 2 : 1;
        } else if (runner.laneCooldown <= 0) {
          if (actions.includes('MOVE_LEFT')) {
            runner.laneIdx = Math.max(0, runner.laneIdx - 1);
            runner.laneCooldown = 0.34;
          } else if (actions.includes('MOVE_RIGHT')) {
            runner.laneIdx = Math.min(2, runner.laneIdx + 1);
            runner.laneCooldown = 0.34;
          }
        }

        if (!hasJumpSeq && actions.includes('JUMP') && runner.jumpEdgeCooldown <= 0) {
          triggerJump(runner);
          runner.jumpEdgeCooldown = 0.35;
        }

        if (actions.includes('DUCK') && runner.grounded) {
          runner.duckTimer = Math.max(runner.duckTimer, 0.58);
        }

        if (actions.includes('RUN_IN_PLACE')) {
          runner.boostTimer = Math.max(runner.boostTimer, 0.42);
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

    const applyHazardStumble = (runner: RunnerRuntime) => {
      runner.bonkTimer = 0.44;
      runner.invulnTimer = 1.35;
      runner.vy = 5.6;
      runner.grounded = false;
      runner.eggs = Math.max(0, runner.eggs - 1);

      // T-Rex surges closer when a runner stumbles!
      const dino = dinoStateRef.current;
      dino.gap = Math.max(CATCH_GAP_THRESHOLD, dino.gap - 2.15);
      dino.shakeTimer = 0.42;
      if (dino.roarCooldown <= 0) {
        soundFx.playDinoRoar();
        dino.roarCooldown = 1.4;
      } else {
        soundFx.playObstacleBonk();
      }
      spawnDust(runner.x, runner.y + 0.6, runner.z, 5);
      showCallout('🦖 ¡CUIDADO! ¡EL T-REX SE ACERCA!', 1050);
    };

    const stepRunnerPhysics = (
      runner: RunnerRuntime,
      otherRunner: RunnerRuntime | null,
      rig: Character3DRig,
      dt: number,
      elapsedSec: number,
    ) => {
      runner.boostTimer = Math.max(0, runner.boostTimer - dt);
      runner.duckTimer = Math.max(0, runner.duckTimer - dt);
      runner.bonkTimer = Math.max(0, runner.bonkTimer - dt);
      runner.invulnTimer = Math.max(0, runner.invulnTimer - dt);

      const sameLaneOffset =
        otherRunner && otherRunner.laneIdx === runner.laneIdx
          ? runner.id === 1
            ? -0.56
            : 0.56
          : 0;
      const targetX = JURASSIC_LANE_X[runner.laneIdx] + sameLaneOffset;
      runner.x = THREE.MathUtils.damp(runner.x, targetX, 11, dt);

      if (phaseRef.current === 'PLAYING' && !runner.finished) {
        let forwardSpeed = world.levelConfig.baseSpeed;
        if (runner.boostTimer > 0) forwardSpeed = world.levelConfig.boostSpeed;
        if (runner.bonkTimer > 0) forwardSpeed = 1.2;

        // Forward movement down the jungle track (-Z)
        runner.z -= forwardSpeed * dt;
        runner.runCycle += dt * (runner.boostTimer > 0 ? 19 : 13);

        if (runner.grounded) {
          runner.dustAccum += dt * (runner.boostTimer > 0 ? 12 : 4.5);
          if (runner.dustAccum >= 1) {
            runner.dustAccum = 0;
            spawnDust(runner.x, runner.y, runner.z, 1, 0.75);
          }
        }

        // Gravity & ground collision
        runner.vy -= 27 * dt;
        const prevY = runner.y;
        runner.y += runner.vy * dt;

        const floorY = findGroundUnder(world, runner.x, runner.z, prevY);
        if (floorY !== null && runner.y <= floorY && runner.vy <= 0) {
          runner.y = floorY;
          runner.vy = 0;
          runner.grounded = true;
        } else if (floorY === null || runner.y > floorY + 0.05) {
          runner.grounded = false;
        }

        // Checkpoints
        for (const cp of world.checkpoints) {
          if (runner.z <= cp.z && cp.z < runner.lastCheckpointZ) {
            runner.lastCheckpointZ = cp.z;
            runner.lastCheckpointY = cp.y;
            showCallout('🌴 ¡ZONA SEGURA!', 900);
          }
        }

        // Gorge / River abyss respawn (also lets T-Rex close distance)
        if (runner.y < -4.2) {
          const safe = findSafeRespawnPoint(world, runner);
          runner.x = safe.x;
          runner.y = safe.y;
          runner.z = safe.z;
          runner.vy = 2.0;
          runner.laneIdx = 1;
          runner.invulnTimer = 1.35;
          dinoStateRef.current.gap = Math.max(
            CATCH_GAP_THRESHOLD,
            dinoStateRef.current.gap - 1.8,
          );
          soundFx.playDinoRoar();
          spawnDust(runner.x, runner.y, runner.z, 5);
        }

        // Amber Boost Pads
        for (let i = 0; i < world.boostPads.length; i++) {
          const pad = world.boostPads[i];
          const dx = Math.abs(runner.x - pad.x);
          const dz = Math.abs(runner.z - pad.z);
          if (dx < pad.radius && dz < pad.radius && runner.grounded) {
            if (runner.lastPadIdx !== i || runner.boostTimer < 0.8) {
              runner.lastPadIdx = i;
              runner.boostTimer = 1.65;
              soundFx.playBoostPad();
              spawnDust(runner.x, runner.y, runner.z, 4);
              showCallout('⚡ ¡SPRINT JURÁSICO!', 900);
            }
          }
        }

        // Mushroom Bounce Springs
        for (let i = 0; i < world.springPads.length; i++) {
          const sp = world.springPads[i];
          const dx = Math.abs(runner.x - sp.x);
          const dz = Math.abs(runner.z - sp.z);
          if (dx < sp.radius && dz < sp.radius && Math.abs(runner.vy) < 12) {
            if (runner.lastSpringIdx !== i || sp.pressTimer <= 0) {
              runner.lastSpringIdx = i;
              sp.pressTimer = 0.25;
              triggerJump(runner, 17.4);
            }
          }
        }

        // Jungle Hazards
        if (runner.invulnTimer <= 0) {
          for (const h of world.hazards) {
            if (Math.abs(runner.z - h.z) < h.halfDepth) {
              if (h.kind === 'jump-hurdle') {
                if (runner.y < h.y + 0.65) {
                  applyHazardStumble(runner);
                  break;
                }
              } else if (h.kind === 'duck-gate') {
                if (runner.duckTimer <= 0 && runner.y < h.y + 2.15) {
                  applyHazardStumble(runner);
                  break;
                }
              } else if (h.kind === 'lane-blocker') {
                let hitLane = false;
                for (const bLane of h.lanes) {
                  if (Math.abs(runner.x - JURASSIC_LANE_X[bLane]) < 1.0 && runner.y < h.y + 2.45) {
                    hitLane = true;
                    break;
                  }
                }
                if (hitLane) {
                  applyHazardStumble(runner);
                  break;
                }
              }
            }
          }
        }

        // Amber Eggs collectible
        for (const egg of world.eggs) {
          if (egg.collectedByP1 || egg.collectedByP2) continue;
          const dx = runner.x - egg.x;
          const dy = runner.y + 0.85 - egg.y;
          const dz = runner.z - egg.z;
          if (dx * dx + dy * dy + dz * dz < 1.8) {
            if (runner.id === 1) egg.collectedByP1 = true;
            else egg.collectedByP2 = true;
            egg.mesh.visible = false;
            runner.eggs += 1;
            soundFx.playCoinCollect();
            spawnDust(egg.x, egg.y - 0.3, egg.z, 3);
          }
        }

        // Finish Temple Sanctuary check
        if (runner.z <= world.finishZ) {
          runner.finished = true;
          soundFx.playRoundFinish();
          spawnDust(runner.x, runner.y + 0.8, runner.z, 8);
        }
      } else if (phaseRef.current === 'READY' || phaseRef.current === 'COUNTDOWN') {
        runner.runCycle += dt * 4.5;
      } else if (phaseRef.current === 'FINISHED') {
        runner.runCycle += dt * 5.5;
      }

      // Sync 3D Character Rig
      rig.root.position.set(runner.x, runner.y, runner.z);

      const groundNow = findGroundUnder(world, runner.x, runner.z, runner.y + 0.5);
      if (groundNow !== null) {
        const heightAbove = Math.max(0, runner.y - groundNow);
        rig.shadow.visible = true;
        rig.shadow.position.y = groundNow - runner.y + 0.03;
        const s = Math.max(0.42, 1.0 - heightAbove * 0.12);
        rig.shadow.scale.setScalar(s);
      } else {
        rig.shadow.visible = false;
      }

      const targetScaleY =
        runner.duckTimer > 0
          ? 0.52
          : !runner.grounded
            ? 1.12
            : 1.0 + Math.abs(Math.sin(runner.runCycle)) * 0.05;
      const targetScaleXZ = runner.duckTimer > 0 ? 1.26 : !runner.grounded ? 0.92 : 1.0;

      rig.bodyGroup.scale.y = THREE.MathUtils.damp(rig.bodyGroup.scale.y, targetScaleY, 16, dt);
      rig.bodyGroup.scale.x = THREE.MathUtils.damp(rig.bodyGroup.scale.x, targetScaleXZ, 16, dt);
      rig.bodyGroup.scale.z = THREE.MathUtils.damp(rig.bodyGroup.scale.z, targetScaleXZ, 16, dt);

      // IMPORTANT: Character ALWAYS faces forward down the jungle path (-Z, rotation.y = Math.PI)
      // in the exact direction of escape—never backwards!
      const laneTilt = (runner.x - targetX) * 0.2;
      const desiredRotY =
        phaseRef.current === 'READY' || phaseRef.current === 'COUNTDOWN'
          ? Math.PI + Math.sin(elapsedSec * 2.5) * 0.08
          : Math.PI - laneTilt;

      rig.bodyGroup.rotation.y = THREE.MathUtils.damp(
        rig.bodyGroup.rotation.y,
        desiredRotY,
        12,
        dt,
      );
      rig.bodyGroup.rotation.x =
        runner.bonkTimer > 0 ? -0.35 : phaseRef.current === 'PLAYING' ? 0.18 : 0.06;
      rig.bodyGroup.position.y =
        (runner.duckTimer > 0 ? 0.54 : 0.96) +
        (phaseRef.current === 'FINISHED'
          ? Math.abs(Math.sin(elapsedSec * 6)) * 0.45
          : Math.abs(Math.sin(runner.runCycle)) * 0.09);

      rig.bodyGroup.visible =
        runner.invulnTimer <= 0 || Math.floor(runner.invulnTimer * 18) % 2 === 0;

      const swing =
        phaseRef.current === 'PLAYING' && runner.grounded
          ? Math.sin(runner.runCycle) * 0.9
          : Math.sin(runner.runCycle) * 0.22;
      rig.leftLeg.rotation.x = swing;
      rig.rightLeg.rotation.x = -swing;
      rig.leftArm.rotation.z =
        !runner.grounded || phaseRef.current === 'FINISHED'
          ? -0.85
          : Math.sin(runner.runCycle) * 0.48;
      rig.rightArm.rotation.z =
        !runner.grounded || phaseRef.current === 'FINISHED'
          ? 0.85
          : -Math.sin(runner.runCycle) * 0.48;
    };

    const tick = () => {
      if (disposed) return;

      const now = performance.now();
      const frameMs = now - prevPerf;
      scaler.recordFrame(frameMs);
      const dt = Math.min(0.05, Math.max(0.001, frameMs / 1000));
      prevPerf = now;
      const elapsedSec = now / 1000;

      const [r1, r2] = runnersRef.current;
      const isSolo = playerCountRef.current === 1;
      const dino = dinoStateRef.current;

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
          soundFx.playDinoRoar();
          showCallout('🦖 ¡CORRE! ¡TE PERSIGUE EL T-REX!', 1200);
        }
      }

      if (phaseRef.current === 'PLAYING') {
        applyPlayerInputs(r1, r2, dt);
      }

      stepRunnerPhysics(r1, isSolo ? null : r2, blueRig, dt, elapsedSec);
      if (isSolo) {
        redRig.root.visible = false;
      } else {
        redRig.root.visible = true;
        stepRunnerPhysics(r2, r1, redRig, dt, elapsedSec);

        // Keep trailing kid near leader in 2P chase
        if (phaseRef.current === 'PLAYING' && !r1.finished && !r2.finished) {
          const leader = r1.z <= r2.z ? r1 : r2;
          const trailer = r1.z <= r2.z ? r2 : r1;
          if (trailer.z - leader.z > 9.5) {
            trailer.z = leader.z + 6.0;
            const safeFloor = findGroundUnder(world, trailer.x, trailer.z, 6);
            if (safeFloor !== null) {
              trailer.y = safeFloor;
              trailer.vy = 0;
              trailer.grounded = true;
            }
            trailer.invulnTimer = Math.max(trailer.invulnTimer, 0.9);
            spawnDust(trailer.x, trailer.y + 0.4, trailer.z, 3);
          }
        }
      }

      // Chasing T-Rex Simulation (ALWAYS behind lead runner along +Z, facing & running toward -Z)
      const leadZ = isSolo ? r1.z : Math.min(r1.z, r2.z);
      const avgX = isSolo ? r1.x : (r1.x + r2.x) * 0.5;
      dino.roarCooldown = Math.max(0, dino.roarCooldown - dt);
      dino.shakeTimer = Math.max(0, dino.shakeTimer - dt);

      if (phaseRef.current === 'PLAYING') {
        const anyBoosted = r1.boostTimer > 0 || (!isSolo && r2.boostTimer > 0);
        const anyBonked = r1.bonkTimer > 0 || (!isSolo && r2.bonkTimer > 0);

        // Compute runner lead speed vs T-Rex pursuit speed
        const runnerEffectiveSpeed = anyBonked
          ? 1.5
          : anyBoosted
            ? world.levelConfig.boostSpeed
            : world.levelConfig.baseSpeed;
        let dinoPursuitSpeed = world.levelConfig.dinoBaseSpeed;
        // Subtle fair rubber-banding so chase always stays exciting
        if (dino.gap > 11.2 && !anyBoosted) dinoPursuitSpeed += 0.45;
        if (dino.gap < 3.0 && !anyBonked) dinoPursuitSpeed -= 0.35;

        dino.gap += (runnerEffectiveSpeed - dinoPursuitSpeed) * dt;
        dino.gap = Math.max(0.85, Math.min(MAX_DINO_GAP, dino.gap));
        dino.z = leadZ + dino.gap;
        dino.cycle += dt * 10.5;

        // Heavy footstep thud + micro-shake when T-Rex is close
        const prevStep = Math.floor(dino.stompStep);
        dino.stompStep = dino.cycle / Math.PI;
        if (Math.floor(dino.stompStep) > prevStep) {
          spawnDust(dino.x, dino.y, dino.z + 0.5, 2, 1.35);
          if (dino.gap < 5.2) {
            soundFx.playDinoStomp();
            dino.shakeTimer = Math.max(dino.shakeTimer, 0.14);
          }
        }

        // Caught by T-Rex check!
        if (dino.gap <= CATCH_GAP_THRESHOLD) {
          const finalMs = now - raceStartPerfRef.current;
          phaseRef.current = 'FINISHED';
          setPhase('FINISHED');
          setOutcome('caught');
          setFinishElapsedMs(finalMs);
          setHudElapsedSec(Math.floor(finalMs / 1000));
          if (timerTextRef.current) {
            timerTextRef.current.textContent = formatChaseTime(finalMs);
          }
          setCueP1(null);
          setCueP2(null);
          soundFx.playDinoRoar();
          dino.shakeTimer = 0.55;

          if (!recordedFinishRef.current) {
            recordedFinishRef.current = true;
            const totalEggs = isSolo ? r1.eggs : Math.max(r1.eggs, r2.eggs);
            const res = recordMokoGameResult({
              game: 'huida-jurasica',
              score: totalEggs,
              playerCount: playerCountRef.current,
            });
            setUnlockedBadge(res.newlyUnlocked[0]?.title ?? null);
          }
        } else if (r1.finished || (!isSolo && r2.finished)) {
          // Escaped to Templo Seguro!
          const finalMs = now - raceStartPerfRef.current;
          phaseRef.current = 'FINISHED';
          setPhase('FINISHED');
          setOutcome('escaped');
          setFinishElapsedMs(finalMs);
          setHudElapsedSec(Math.floor(finalMs / 1000));
          if (timerTextRef.current) {
            timerTextRef.current.textContent = formatChaseTime(finalMs);
          }
          setCueP1(null);
          setCueP2(null);

          if (!recordedFinishRef.current) {
            recordedFinishRef.current = true;
            const totalScore = (isSolo ? r1.eggs : Math.max(r1.eggs, r2.eggs)) + 10;
            const res = recordMokoGameResult({
              game: 'huida-jurasica',
              score: totalScore,
              playerCount: playerCountRef.current,
            });
            setUnlockedBadge(res.newlyUnlocked[0]?.title ?? null);
          }
        }
      } else {
        dino.z = leadZ + dino.gap;
        dino.cycle += dt * 4.5;
      }

      // Position T-Rex slightly offset toward -1.15 on X so it never hides the runner directly in front
      const targetDinoX = THREE.MathUtils.clamp(avgX * 0.45 - 1.15, -2.9, 2.9);
      dino.x = THREE.MathUtils.damp(dino.x, targetDinoX, 5.5, dt);
      const dinoFloor = findGroundUnder(world, dino.x, dino.z, 6);
      dino.y = THREE.MathUtils.damp(dino.y, dinoFloor ?? 0, 10, dt);

      trexRig.root.position.set(dino.x, dino.y, dino.z);
      // T-Rex always faces down-track (-Z) with subtle menacing stomp lean
      trexRig.root.rotation.y = Math.PI + Math.sin(dino.cycle * 0.5) * 0.05;

      const stompWave = Math.sin(dino.cycle);
      trexRig.bodyGroup.position.y = 1.85 + Math.abs(stompWave) * 0.24;
      trexRig.bodyGroup.rotation.z = Math.cos(dino.cycle) * 0.05;
      trexRig.leftLeg.rotation.x = stompWave * 0.72;
      trexRig.rightLeg.rotation.x = -stompWave * 0.72;
      trexRig.tailGroup.rotation.y = Math.sin(dino.cycle) * 0.24;
      trexRig.leftArm.rotation.x = Math.sin(elapsedSec * 7) * 0.25;
      trexRig.rightArm.rotation.x = -Math.sin(elapsedSec * 7) * 0.25;
      trexRig.headGroup.rotation.x =
        phaseRef.current === 'COUNTDOWN' ? -0.25 : Math.sin(dino.cycle * 2) * 0.06;

      // Jaw snaps wider as the T-Rex gets closer!
      const dangerRatio = 1 - Math.min(1, (dino.gap - CATCH_GAP_THRESHOLD) / 8.0);
      const jawChomp =
        phaseRef.current === 'FINISHED' && dino.gap <= CATCH_GAP_THRESHOLD + 0.1
          ? 0.08 + Math.abs(Math.sin(elapsedSec * 14)) * 0.42
          : 0.16 + dangerRatio * 0.28 + Math.abs(Math.sin(elapsedSec * 7.5)) * 0.22;
      trexRig.lowerJaw.rotation.x = jawChomp;
      trexRig.update(dino.cycle, elapsedSec, dangerRatio);

      // Distance-cull & animate world props
      const trailCullZ = Math.max(dino.z, isSolo ? r1.z : Math.max(r1.z, r2.z));
      const minVisZ = leadZ - 170;
      const maxVisZ = trailCullZ + 18;

      for (const h of world.hazards) {
        const inRange = h.z <= maxVisZ && h.z >= minVisZ;
        if (h.mesh.visible !== inRange) h.mesh.visible = inRange;
        if (inRange && h.spinnerMesh) {
          h.spinnerMesh.rotation.x -= dt * 3.8;
        }
      }
      for (const egg of world.eggs) {
        const collected = egg.collectedByP1 || egg.collectedByP2;
        const inRange = !collected && egg.z <= maxVisZ && egg.z >= minVisZ;
        if (egg.mesh.visible !== inRange) egg.mesh.visible = inRange;
        if (inRange) {
          egg.mesh.rotation.y = elapsedSec * 2.6 + egg.z * 0.1;
          egg.mesh.position.y = egg.y + Math.sin(elapsedSec * 3.5 + egg.z) * 0.12;
        }
      }
      for (const sp of world.springPads) {
        if (sp.pressTimer > 0) {
          sp.pressTimer = Math.max(0, sp.pressTimer - dt);
          sp.capMesh.position.y = sp.pressTimer > 0.12 ? 0.24 : 0.62;
        } else {
          sp.capMesh.position.y = THREE.MathUtils.damp(sp.capMesh.position.y, 0.42, 14, dt);
        }
      }
      world.finishIdol.rotation.y = elapsedSec * 1.8;

      // Update Dust pool
      for (const p of dustPool) {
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
        p.mesh.scale.setScalar(0.55 + t * 1.1);
      }

      // Elevated 3/4 Angled Chase Camera:
      // Frames the giant T-Rex stomping behind on the left/rear, the Moko runner(s) ahead,
      // and upcoming jungle obstacles in front—never obscured!
      const leadY = Math.max(0, Math.min(4.2, isSolo ? r1.y : (r1.y + r2.y) * 0.5));
      const shakeAmp = dino.shakeTimer > 0 ? 0.18 * (dino.shakeTimer / 0.45) : 0;
      const shakeX = shakeAmp > 0 ? Math.sin(elapsedSec * 55) * shakeAmp : 0;
      const shakeY = shakeAmp > 0 ? Math.cos(elapsedSec * 48) * shakeAmp : 0;

      const camBackZ = Math.max(leadZ + 11.2, dino.z + 5.8);
      _camDesiredPos.set(
        avgX * 0.42 + 4.8 + shakeX,
        leadY + 5.4 + shakeY,
        camBackZ,
      );
      camera.position.lerp(_camDesiredPos, 1 - Math.exp(-6.2 * dt));

      _camTarget.set(avgX * 0.28, leadY + 1.35, leadZ - 9.2);
      _camLookSmooth.lerp(_camTarget, 1 - Math.exp(-7.5 * dt));
      camera.lookAt(_camLookSmooth);

      const baseFov = currentAspect < 1 ? 66 : 55;
      const targetFov =
        r1.boostTimer > 0 || (!isSolo && r2.boostTimer > 0) ? baseFov + 6.5 : baseFov;
      if (Math.abs(camera.fov - targetFov) > 0.1) {
        camera.fov = THREE.MathUtils.damp(camera.fov, targetFov, 7, dt);
        camera.updateProjectionMatrix();
      }

      if (cfg.shadows) {
        sunLight.position.set(avgX + 16, leadY + 28, leadZ + 14);
        sunLight.target.position.set(avgX, leadY, leadZ - 8);
      }

      // Throttled HUD & Cue sync (~12Hz)
      if (now - lastHudPushPerf > 85) {
        lastHudPushPerf = now;
        setHudEggsP1((prev) => (prev === r1.eggs ? prev : r1.eggs));
        setHudEggsP2((prev) => (prev === r2.eggs ? prev : r2.eggs));
        const boosted = r1.boostTimer > 0 || r2.boostTimer > 0;
        setIsSpeedBoosted((prev) => (prev === boosted ? prev : boosted));

        const roundedGap = Math.round(dino.gap * 10) / 10;
        setHudDinoGap((prev) => (Math.abs(prev - roundedGap) < 0.2 ? prev : roundedGap));

        if (calloutMsgRef.current && now > calloutUntilPerfRef.current) {
          calloutMsgRef.current = null;
          setCalloutText(null);
        }

        if (phaseRef.current === 'PLAYING') {
          const raceElapsedMs = now - raceStartPerfRef.current;
          if (timerTextRef.current) {
            timerTextRef.current.textContent = formatChaseTime(raceElapsedMs);
          }
          const secInt = Math.floor(raceElapsedMs / 1000);
          setHudElapsedSec((prev) => (prev === secInt ? prev : secInt));
          const pct = Math.round(
            Math.max(0, Math.min(100, (-leadZ / Math.abs(world.finishZ)) * 100)),
          );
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
      if (
        typeof WebGL2RenderingContext !== 'undefined' &&
        glCtx instanceof WebGL2RenderingContext
      ) {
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
      trexRig.dispose();
      world.dispose();
      dustGeo.dispose();
      dustMat.dispose();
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

  const dinoDanger = hudDinoGap <= 4.0;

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

      {/* Top HUD Overlay (Zero backdrop-blur over WebGL; right clearance for TV top-right controls) */}
      <div
        className={`pointer-events-none absolute top-3 inset-x-3 sm:top-4 sm:inset-x-5 z-10 flex items-start justify-between gap-2 ${
          fullscreenLayout ? 'pr-40 sm:pr-44' : ''
        }`}
      >
        {/* Top-Left: Eggs & T-Rex Danger Distance */}
        <div className="flex flex-wrap items-center gap-2 sm:gap-2.5">
          <div className="flex items-center gap-2 bg-[#0055FF] border-4 border-white rounded-2xl px-2.5 py-1.5 shadow-[0_5px_0_rgba(15,23,42,0.35)]">
            <div className="scale-75 -my-2 -mx-1.5">
              <BlueHudHead />
            </div>
            <span className="font-display font-mono tabular-nums text-2xl sm:text-3xl font-extrabold text-white pr-1">
              {hudEggsP1} 🥚
            </span>
          </div>

          {playerCount === 2 && (
            <div className="flex items-center gap-2 bg-[#F03A17] border-4 border-white rounded-2xl px-2.5 py-1.5 shadow-[0_5px_0_rgba(15,23,42,0.35)]">
              <div className="scale-75 -my-2 -mx-1.5">
                <RedHudHead />
              </div>
              <span className="font-display font-mono tabular-nums text-2xl sm:text-3xl font-extrabold text-white pr-1">
                {hudEggsP2} 🥚
              </span>
            </div>
          )}

          {/* T-Rex Proximity Meter */}
          <div
            className={`flex items-center gap-1.5 border-4 border-white rounded-2xl px-3 py-1.5 shadow-[0_5px_0_rgba(15,23,42,0.35)] transition-colors ${
              dinoDanger ? 'bg-red-600 animate-pulse' : 'bg-emerald-700'
            }`}
          >
            <span className="text-xl leading-none" aria-hidden="true">
              🦖
            </span>
            <span className="font-display font-mono tabular-nums text-sm sm:text-base font-extrabold text-white">
              {hudDinoGap.toFixed(1)}m
            </span>
          </div>
        </div>

        {/* Top-Center: Level + Stopwatch */}
        <div className="flex items-center gap-2 bg-[#14532d] border-4 border-white rounded-full px-4 py-1.5 shadow-[0_5px_0_rgba(15,23,42,0.35)]">
          <span className="font-display text-xs sm:text-sm font-black uppercase tracking-wider text-amber-300">
            N{level}
          </span>
          <span
            ref={timerTextRef}
            className="font-display font-mono tabular-nums text-xl sm:text-2xl font-extrabold text-white tracking-wider"
          >
            00:00.00
          </span>
        </div>

        {/* Top-Right: Sanctuary Progress Bar */}
        <div className="hidden sm:flex items-center gap-1.5 bg-[#14532d] border-4 border-white rounded-full p-1.5 shadow-[0_5px_0_rgba(15,23,42,0.35)]">
          <div className="w-28 md:w-40 h-5 rounded-full bg-[#0f172a] overflow-hidden p-0.5">
            <div
              className="h-full rounded-full bg-gradient-to-r from-amber-300 to-emerald-400 transition-[width] duration-75"
              style={{ width: `${Math.max(4, Math.round(hudProgressPct))}%` }}
            />
          </div>
          <span className="text-lg pr-1" aria-hidden="true">
            🏛️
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

      {/* Brief Callout Banner */}
      {phase === 'PLAYING' && calloutText && !cueP1 && !cueP2 && (
        <div className="pointer-events-none absolute top-24 left-1/2 -translate-x-1/2 z-15">
          <div
            className={`px-6 py-2.5 rounded-2xl border-4 border-white font-display text-xl sm:text-2xl font-black shadow-[0_6px_0_rgba(15,23,42,0.35)] ${
              dinoDanger
                ? 'bg-red-600 text-white'
                : isSpeedBoosted
                  ? 'bg-amber-400 text-slate-950'
                  : 'bg-emerald-500 text-slate-950'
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

      {/* Non-TV Touch / Click Controls */}
      {!fullscreenLayout && (
        <div className="pointer-events-none absolute bottom-3 left-3 sm:bottom-4 sm:left-5 z-10 flex items-center gap-2">
          <div
            className={`flex items-center gap-2 border-4 border-white rounded-2xl px-3.5 py-1.5 shadow-[0_5px_0_rgba(15,23,42,0.35)] transition-transform duration-150 ${
              isSpeedBoosted ? 'bg-amber-500 scale-110' : 'bg-[#14532d]/95 scale-100'
            }`}
          >
            <span className="text-xl leading-none" aria-hidden="true">
              🦖
            </span>
            <div className="leading-tight">
              <div className="font-display text-xs sm:text-sm font-black italic tracking-wider text-white">
                HUIDA JURÁSICA
              </div>
              <div className="text-[10px] font-bold text-amber-300">
                {isSpeedBoosted ? '¡SPRINT JURÁSICO!' : 'Corre en el sitio · Salta · Esquiva'}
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
          <button
            type="button"
            onClick={() => manualActionQueueRef.current.push({ player: 1, action: 'BOOST' })}
            className="h-9 px-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 border-2 border-white text-slate-950 text-xs font-extrabold cursor-pointer"
          >
            ⚡
          </button>
        </div>
      )}

      {/* Start Overlay */}
      {phase === 'READY' && (
        <div className="absolute inset-0 z-20 bg-slate-950/65 flex items-center justify-center p-4">
          <div className="bg-[#FFF8E7] border-4 border-white rounded-3xl p-5 sm:p-7 max-w-lg w-full text-center space-y-4 shadow-[0_12px_0_rgba(15,23,42,0.35)]">
            <div className="inline-block px-3 py-1 rounded-xl bg-emerald-700 text-white text-xs font-extrabold tracking-wide">
              PERSECUCIÓN JURÁSICA 3D · 3 NIVELES
            </div>
            <h2 className="font-display text-2xl sm:text-3xl font-extrabold text-slate-900 leading-tight">
              🦕 ¡Huida Jurásica del T-Rex!
            </h2>
            <p className="text-xs sm:text-sm text-slate-700 font-medium leading-relaxed">
              {JURASSIC_LEVELS[level].subtitle}
            </p>

            {/* Level Selector */}
            <div className="grid grid-cols-3 gap-2 p-1.5 bg-emerald-100 border-2 border-emerald-400 rounded-2xl">
              {([1, 2, 3] as const).map((lvl) => (
                <button
                  key={lvl}
                  type="button"
                  onClick={() => handleSelectLevel(lvl)}
                  className={`py-2 px-1.5 rounded-xl text-xs sm:text-sm font-extrabold transition-colors cursor-pointer ${
                    level === lvl
                      ? 'bg-emerald-700 text-white shadow'
                      : 'text-slate-700 hover:bg-white/80'
                  }`}
                >
                  <div>Nivel {lvl}</div>
                  <div className="text-[10px] opacity-85 font-bold">
                    {lvl === 1 ? 'Selva' : lvl === 2 ? 'Ruinas' : 'Volcán'}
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
                2 Niños (Equipo)
              </button>
            </div>

            <button
              type="button"
              onClick={() => startChase()}
              className="w-full h-14 rounded-2xl bg-emerald-500 hover:bg-emerald-400 active:translate-y-0.5 text-slate-950 font-display text-lg font-extrabold border-4 border-white shadow-[0_5px_0_#065f46] transition-all cursor-pointer"
            >
              ¡HUIR DEL T-REX! 🦖💨
            </button>
          </div>
        </div>
      )}

      {/* Finish Overlay (Escaped vs Caught) */}
      {phase === 'FINISHED' && !onGameStateChange && (
        <div className="absolute inset-0 z-20 bg-slate-950/70 flex items-center justify-center p-4">
          <div className="bg-[#FFF8E7] border-4 border-white rounded-3xl p-6 sm:p-8 max-w-md w-full text-center space-y-4 shadow-[0_12px_0_rgba(15,23,42,0.4)]">
            <div className="text-4xl">{outcome === 'caught' ? '🦖' : '🏛️'}</div>
            <h2 className="font-display text-2xl sm:text-3xl font-extrabold text-slate-900">
              {outcome === 'caught'
                ? '¡Ñam! ¡El T-Rex te alcanzó!'
                : `¡Escapaste del Nivel ${level}!`}
            </h2>
            <p className="font-mono tabular-nums text-sm font-bold text-slate-600">
              Nivel {level} · Tiempo: {formatChaseTime(finishElapsedMs)}
            </p>

            {unlockedBadge && (
              <div className="bg-amber-400/25 border-2 border-amber-500 rounded-2xl px-3 py-2 text-xs font-extrabold text-amber-900">
                🏅 ¡Nuevo logro desbloqueado: {unlockedBadge}!
              </div>
            )}

            {playerCount === 1 ? (
              <div className="bg-[#0055FF] text-white rounded-2xl p-4 border-2 border-white">
                <div className="text-xs font-bold opacity-90">🔵 Chispa Azul · Huevos Ámbar</div>
                <div className="font-mono tabular-nums text-4xl font-extrabold">
                  {hudEggsP1} 🥚
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-3 pt-1">
                <div className="bg-[#0055FF] text-white rounded-2xl p-3 border-2 border-white">
                  <div className="text-xs font-bold opacity-90">🔵 Chispa Azul</div>
                  <div className="font-mono tabular-nums text-3xl font-extrabold">
                    {hudEggsP1} 🥚
                  </div>
                </div>
                <div className="bg-[#F03A17] text-white rounded-2xl p-3 border-2 border-white">
                  <div className="text-xs font-bold opacity-90">🔴 Nube Roja</div>
                  <div className="font-mono tabular-nums text-3xl font-extrabold">
                    {hudEggsP2} 🥚
                  </div>
                </div>
              </div>
            )}

            <div className="flex flex-col gap-2.5">
              {outcome === 'escaped' && level < 3 && (
                <button
                  type="button"
                  onClick={() => startChase((level + 1) as JurassicLevel)}
                  className="w-full h-14 rounded-2xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-display text-lg font-extrabold border-4 border-white shadow-[0_5px_0_#065f46] transition-all cursor-pointer"
                >
                  ¡SIGUIENTE: NIVEL {level + 1}! 🌋
                </button>
              )}
              <button
                type="button"
                onClick={() => startChase(level)}
                className="w-full h-12 rounded-2xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-display text-base font-extrabold border-4 border-white shadow-[0_5px_0_#92400e] transition-all cursor-pointer"
              >
                {outcome === 'caught' ? '¡Intentarlo de nuevo! 🔄' : `Repetir Nivel ${level} 🔄`}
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
