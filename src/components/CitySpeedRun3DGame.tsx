import { useCallback, useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp } from 'lucide-react';
import { soundFx } from '../audio/soundEffects';
import { BlueHudHead, RedHudHead } from '../assets/jumpContest';
import { useRemoteGameCommands } from '../hooks/useRemoteGameCommands';
import {
  loadCityAssetLibrary,
  type CityAssetLibrary,
} from '../three/citySpeedRun/cityAssets';
import {
  buildCityCourseWorld,
  CITY_LANE_X,
  CITY_SPEED_RUN_LEVELS,
  lerpAngle,
  sampleCityPathFrame,
  type CityCourseWorld,
  type SampledCameraRig,
} from '../three/citySpeedRun/cityCourse3d';
import {
  loadCityPedestrianLibrary,
  type CityPedestrianLibrary,
} from '../three/citySpeedRun/cityPedestrians';
import {
  createBlueSpiky3D,
  createRedCloud3D,
  type Character3DRig,
} from '../three/speedRun/characters3d';
import type { SpeedRunLevel } from '../three/speedRun/course3d';
import { createSpeedRunMaterials } from '../three/speedRun/materials';
import type { GameStateSnapshot, TelemetryPacket } from '../types/game';
import { registerMemoryCleanup } from '../utils/memoryCleanup';
import { recordMokoGameResult } from '../utils/mokoProgress';
import { liveTelemetryBus } from '../utils/telemetryBus';
import {
  AdaptiveResolutionScaler,
  computeCappedRenderSize,
  createSafeWebGLRenderer,
  getThreeRenderConfig,
} from '../utils/tvPerformance';

interface CitySpeedRun3DGameProps {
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
  s: number;
  laneOffset: number;
  y: number;
  vy: number;
  wx: number;
  wz: number;
  facingYaw: number;
  segIdx: number;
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
  lastCheckpointS: number;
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

function createInitialRacer(id: 1 | 2, playerCount: 1 | 2): RacerRuntime {
  const laneIdx = id === 1 ? (playerCount === 1 ? 1 : 0) : 2;
  const laneOffset = CITY_LANE_X[laneIdx];
  return {
    id,
    s: id === 1 ? 1.0 : 1.4,
    laneOffset,
    y: 0,
    vy: 0,
    wx: laneOffset,
    wz: id === 1 ? -1.0 : -1.4,
    facingYaw: Math.PI,
    segIdx: 0,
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
    lastCheckpointS: 0,
    laneCooldown: 0,
    jumpEdgeCooldown: 0,
    smokeSpawnAccum: 0,
  };
}

function computeUpcomingCue(world: CityCourseWorld, racer: RacerRuntime): ActionCue | null {
  if (racer.finished) return null;

  let bestDist = Infinity;
  let bestCue: ActionCue | null = null;

  for (const h of world.trackHazards) {
    const dist = h.s - racer.s;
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
    }
  }

  for (const car of world.movingCars) {
    if (Math.abs(car.segIdx - racer.segIdx) > 1) continue;
    const dist = car.s - racer.s;
    if (dist <= 0.5 || dist > 25.0) continue;
    if (car.laneIdx === racer.laneIdx && dist < bestDist) {
      let bestLane = -1;
      let bestLaneDist = Infinity;
      for (const candidate of [0, 1, 2]) {
        if (candidate === car.laneIdx) continue;
        const blockedNearby = world.movingCars.some(
          (other) =>
            other !== car &&
            other.laneIdx === candidate &&
            Math.abs(other.s - car.s) < 9.0,
        );
        if (!blockedNearby) {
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

  return bestCue;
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

export function CitySpeedRun3DGame({
  telemetryP1,
  telemetryP2,
  playerCount,
  onPlayerCountChange,
  onGameStateChange,
  externalPaused = false,
  fullscreenLayout = false,
}: CitySpeedRun3DGameProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);

  const [assetsReady, setAssetsReady] = useState(false);
  const [loadPct, setLoadPct] = useState(0);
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
  const [streetLabel, setStreetLabel] = useState('Gran Avenida');
  const [isSpeedBoosted, setIsSpeedBoosted] = useState(false);
  const [cueP1, setCueP1] = useState<ActionCue | null>(null);
  const [cueP2, setCueP2] = useState<ActionCue | null>(null);
  const [calloutText, setCalloutText] = useState<string | null>(null);
  const [winnerId, setWinnerId] = useState<1 | 2 | null>(null);
  const [unlockedBadge, setUnlockedBadge] = useState<string | null>(null);
  const [contextLost, setContextLost] = useState(false);
  const [webglError, setWebglError] = useState<string | null>(null);

  const timerTextRef = useRef<HTMLSpanElement | null>(null);

  const assetsReadyRef = useRef(false);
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
  const lastTurnCalloutSegRef = useRef<number>(-1);
  const lastStreetSegRef = useRef<number>(0);
  const recordedFinishRef = useRef<boolean>(false);
  const worldRef = useRef<CityCourseWorld | null>(null);
  const manualActionQueueRef = useRef<
    Array<{ player: 1 | 2; action: 'LEFT' | 'RIGHT' | 'JUMP' | 'DUCK' }>
  >([]);
  const lastJumpSeqP1Ref = useRef<number | null>(null);
  const lastJumpSeqP2Ref = useRef<number | null>(null);

  const showCallout = useCallback((msg: string, durationMs = 1150) => {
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
    racersRef.current = [createInitialRacer(1, count), createInitialRacer(2, count)];
    manualActionQueueRef.current = [];
    recordedFinishRef.current = false;
    lastTurnCalloutSegRef.current = -1;
    lastStreetSegRef.current = 0;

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
      for (const car of worldRef.current.movingCars) {
        car.s = car.initialS;
        const seg = worldRef.current.segments[car.segIdx];
        if (seg) {
          const localS = car.s - seg.startS;
          const lx = CITY_LANE_X[car.laneIdx];
          car.mesh.position.set(
            seg.startPos.x + seg.dir.x * localS + seg.right.x * lx,
            0.01,
            seg.startPos.z + seg.dir.z * localS + seg.right.z * lx,
          );
          car.mesh.visible = true;
        }
      }
      for (const ped of worldRef.current.pedestrians) {
        ped.s = ped.initialS;
        ped.speed = ped.initialSpeed;
        const seg = worldRef.current.segments[ped.segIdx];
        if (seg) {
          const localS = ped.s - seg.startS;
          const lat = ped.side * ped.lateralOffset;
          ped.facingYaw = ped.speed < 0 ? seg.yaw : seg.yaw + Math.PI;
          ped.rig.root.position.set(
            seg.startPos.x + seg.dir.x * localS + seg.right.x * lat,
            0.2,
            seg.startPos.z + seg.dir.z * localS + seg.right.z * lat,
          );
          ped.rig.root.rotation.y = ped.facingYaw;
        }
      }
      setStreetLabel(worldRef.current.segments[0]?.name ?? 'Gran Avenida');
    } else {
      setStreetLabel('Gran Avenida');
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
      if (!assetsReadyRef.current) return;
      resetRaceState('COUNTDOWN', overrideLevel);
      soundFx.playCountdownTick();
    },
    [resetRaceState],
  );

  useRemoteGameCommands({
    onStartGame: () => {
      if (!assetsReadyRef.current) return;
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

  useEffect(() => {
    onGameStateRef.current?.({
      game: 'speed-run-ciudad',
      status: phase,
      countdownSec: phase === 'COUNTDOWN' ? countdownNum : undefined,
      jumps: hudCoinsP1,
      jumpsP2: hudCoinsP2,
      remainingSec: hudElapsedSec,
      durationSec: 30,
      playerCount,
      level,
      supportsLevels: true,
      levelLabels: ['Nivel 1', 'Nivel 2', 'Nivel 3'],
    });
  }, [phase, countdownNum, hudCoinsP1, hudCoinsP2, hudElapsedSec, playerCount, level]);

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

      if (e.code === 'ArrowLeft') manualActionQueueRef.current.push({ player: 2, action: 'LEFT' });
      if (e.code === 'ArrowRight') manualActionQueueRef.current.push({ player: 2, action: 'RIGHT' });
      if (e.code === 'ArrowUp' || e.code === 'Enter') {
        manualActionQueueRef.current.push({ player: 2, action: 'JUMP' });
      }
      if (e.code === 'ArrowDown') manualActionQueueRef.current.push({ player: 2, action: 'DUCK' });
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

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
      setWebglError('Tu navegador o Smart TV no soporta gráficos 3D WebGL.');
      return;
    }

    renderer.setPixelRatio(cfg.pixelRatio);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = cfg.useACES ? THREE.ACESFilmicToneMapping : THREE.NoToneMapping;
    if (cfg.useACES) {
      renderer.toneMappingExposure = 1.08;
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
    scene.background = new THREE.Color(0x60a5fa);
    scene.fog = new THREE.Fog(0x93c5fd, 58, 178);

    let pmremGenerator: THREE.PMREMGenerator | null = null;
    let envTarget: THREE.WebGLRenderTarget | null = null;
    if (cfg.useEnvMap) {
      try {
        pmremGenerator = new THREE.PMREMGenerator(renderer);
        envTarget = pmremGenerator.fromScene(new RoomEnvironment(), 0.04);
        scene.environment = envTarget.texture;
        scene.environmentIntensity = 0.75;
      } catch {
        // Fallback cleanly
      }
    }

    let currentAspect = rawWidth / rawHeight;
    const camera = new THREE.PerspectiveCamera(currentAspect < 1 ? 66 : 54, currentAspect, 0.15, 280);
    camera.position.set(0, 4.1, 7.8);

    const hemiLight = new THREE.HemisphereLight(
      0xe0f2fe,
      0x475569,
      cfg.useEnvMap ? 1.1 : 1.45,
    );
    scene.add(hemiLight);

    const sunLight = new THREE.DirectionalLight(0xfffbeb, cfg.useEnvMap ? 1.9 : 2.15);
    sunLight.position.set(16, 30, 14);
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

    const mats = createSpeedRunMaterials();
    const blueRig: Character3DRig = createBlueSpiky3D(mats);
    const redRig: Character3DRig = createRedCloud3D(mats);
    scene.add(blueRig.root);
    scene.add(redRig.root);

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

    const spawnSmoke = (
      x: number,
      y: number,
      z: number,
      count: number,
      backX = 0,
      backZ = 1,
    ) => {
      let spawned = 0;
      for (const p of smokePool) {
        if (!p.active) {
          p.active = true;
          p.age = 0;
          p.life = 0.36 + Math.random() * 0.16;
          const speed = 1.2 + Math.random() * 1.3;
          p.vx = backX * speed + (Math.random() - 0.5) * 1.2;
          p.vy = 0.8 + Math.random() * 1.1;
          p.vz = backZ * speed + (Math.random() - 0.5) * 1.2;
          p.mesh.position.set(x + (Math.random() - 0.5) * 0.35, y + 0.2, z + (Math.random() - 0.5) * 0.35);
          p.mesh.scale.setScalar(0.55);
          p.mesh.visible = true;
          spawned++;
          if (spawned >= count) break;
        }
      }
    };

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

    // Zero-allocation scratch vectors & camera rig for 60fps loop
    const _racerPos = new THREE.Vector3();
    const _racerDir = new THREE.Vector3();
    const _racerRight = new THREE.Vector3();
    const _leadPos = new THREE.Vector3();
    const _leadDir = new THREE.Vector3();
    const _leadRight = new THREE.Vector3();
    const _camRig: SampledCameraRig = {
      back: 7.8,
      up: 4.1,
      side: 0,
      lookAhead: 14.0,
      fovOffset: 0,
    };
    const _camDesiredPos = new THREE.Vector3();
    const _camTarget = new THREE.Vector3();
    const _camLookSmooth = new THREE.Vector3(0, 1.4, -14);

    const abortController = new AbortController();
    let cityAssets: CityAssetLibrary | null = null;
    let pedestrianLib: CityPedestrianLibrary | null = null;
    let world: CityCourseWorld | null = null;

    let lastHudPushPerf = 0;
    let disposed = false;
    let rafId = 0;
    let syncTimerId = 0;
    let prevPerf = performance.now();

    const triggerJump = (racer: RacerRuntime, forceY = 11.6) => {
      if (!racer.grounded && forceY < 15) return;
      racer.vy = forceY;
      racer.grounded = false;
      spawnSmoke(racer.wx, racer.y, racer.wz, 3);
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
        if (target.finished) continue;
        if (ev.action === 'LEFT') target.laneIdx = Math.max(0, target.laneIdx - 1);
        if (ev.action === 'RIGHT') target.laneIdx = Math.min(2, target.laneIdx + 1);
        if (ev.action === 'JUMP') {
          triggerJump(target);
          target.jumpEdgeCooldown = 0.35;
        }
        if (ev.action === 'DUCK') target.duckTimer = 0.78;
      }

      const t1 = telemetryP1Ref.current;
      const t2 = telemetryP2Ref.current;

      const processMotion = (
        racer: RacerRuntime,
        actions: string[] | undefined,
        laneHint: 'MOVE_LEFT' | 'CENTER' | 'MOVE_RIGHT' | null,
        hasJumpSeq: boolean,
      ) => {
        if (!actions || racer.finished) return;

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
      spawnSmoke(racer.wx, racer.y + 0.6, racer.wz, 5);
    };

    const stepMovingCars = (
      activeWorld: CityCourseWorld,
      leadS: number,
      leadWx: number,
      leadWz: number,
      dt: number,
      elapsedSec: number,
    ) => {
      const isPlaying = phaseRef.current === 'PLAYING';
      for (const car of activeWorld.movingCars) {
        const seg = activeWorld.segments[car.segIdx];
        if (!seg) continue;

        if (isPlaying && leadS >= car.activateAtPlayerS) {
          car.s += car.speed * dt;
          // Let oncoming cars continue safely onto the 15m cross-avenue extension behind player
          if (car.speed < 0 && car.s < seg.startS - 14) {
            car.s = seg.endS + 8;
          } else if (car.speed > 0 && car.s > seg.endS + 10) {
            car.s = seg.startS - 4;
          }
        }

        const localS = car.s - seg.startS;
        const lx = CITY_LANE_X[car.laneIdx];
        const wx = seg.startPos.x + seg.dir.x * localS + seg.right.x * lx;
        const wz = seg.startPos.z + seg.dir.z * localS + seg.right.z * lx;
        const bob = isPlaying ? Math.abs(Math.sin(elapsedSec * 14 + car.s)) * 0.025 : 0;

        car.mesh.position.set(wx, 0.01 + bob, wz);
        car.beaconMesh.rotation.y = elapsedSec * 4.2;

        const dx = wx - leadWx;
        const dz = wz - leadWz;
        car.mesh.visible = dx * dx + dz * dz <= 165 * 165;
      }
    };

    const stepPedestrians = (
      activeWorld: CityCourseWorld,
      leadWx: number,
      leadWz: number,
      dt: number,
    ) => {
      if (!pedestrianLib || activeWorld.pedestrians.length === 0) return;
      for (const ped of activeWorld.pedestrians) {
        const seg = activeWorld.segments[ped.segIdx];
        if (!seg) continue;

        ped.s += ped.speed * dt;
        if (ped.s >= ped.maxS) {
          ped.s = ped.maxS;
          ped.speed = -Math.abs(ped.speed);
        } else if (ped.s <= ped.minS) {
          ped.s = ped.minS;
          ped.speed = Math.abs(ped.speed);
        }

        const localS = ped.s - seg.startS;
        const lat = ped.side * ped.lateralOffset;
        const wx = seg.startPos.x + seg.dir.x * localS + seg.right.x * lat;
        const wz = seg.startPos.z + seg.dir.z * localS + seg.right.z * lat;

        const dx = wx - leadWx;
        const dz = wz - leadWz;
        const visible = dx * dx + dz * dz <= 98 * 98;
        if (ped.rig.root.visible !== visible) {
          ped.rig.root.visible = visible;
        }
        if (!visible) continue;

        const targetYaw = ped.speed < 0 ? seg.yaw : seg.yaw + Math.PI;
        ped.facingYaw = lerpAngle(ped.facingYaw, targetYaw, 1 - Math.exp(-8 * dt));
        ped.rig.root.position.set(wx, 0.2, wz);
        ped.rig.root.rotation.y = ped.facingYaw;

        ped.walkPhase += Math.abs(ped.speed) * dt * 4.4;
        pedestrianLib.animateWalk(ped.rig, ped.walkPhase);
      }
    };

    const stepRacerPhysics = (
      activeWorld: CityCourseWorld,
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
            ? -0.52
            : 0.52
          : 0;
      const targetLaneOffset = CITY_LANE_X[racer.laneIdx] + sameLaneOffset;
      racer.laneOffset = THREE.MathUtils.damp(racer.laneOffset, targetLaneOffset, 11, dt);

      if (phaseRef.current === 'PLAYING' && !racer.finished) {
        let forwardSpeed = activeWorld.levelConfig.baseSpeed;
        if (racer.boostTimer > 0) forwardSpeed = activeWorld.levelConfig.boostSpeed;
        if (racer.bonkTimer > 0) forwardSpeed = -2.8;

        racer.s += forwardSpeed * dt;
        racer.runCycle += dt * (racer.boostTimer > 0 ? 18 : 13);

        // Gravity & road surface
        racer.vy -= 27 * dt;
        racer.y += racer.vy * dt;
        if (racer.y <= 0 && racer.vy <= 0) {
          racer.y = 0;
          racer.vy = 0;
          racer.grounded = true;
        } else if (racer.y > 0.04) {
          racer.grounded = false;
        }

        // Checkpoints
        for (const cp of activeWorld.checkpoints) {
          if (racer.s >= cp.s && cp.s > racer.lastCheckpointS) {
            racer.lastCheckpointS = cp.s;
          }
        }

        // Boost Pads
        for (let i = 0; i < activeWorld.boostPads.length; i++) {
          const pad = activeWorld.boostPads[i];
          if (
            Math.abs(racer.s - pad.s) < pad.radius &&
            Math.abs(racer.laneOffset - CITY_LANE_X[pad.laneIdx]) < pad.radius &&
            racer.grounded
          ) {
            if (racer.lastPadIdx !== i || racer.boostTimer < 0.8) {
              racer.lastPadIdx = i;
              racer.boostTimer = 1.5;
              soundFx.playBoostPad();
              spawnSmoke(racer.wx, racer.y, racer.wz, 4);
              showCallout('⚡ ¡TURBO URBANO!', 900);
            }
          }
        }

        // Spring Pads
        for (let i = 0; i < activeWorld.springPads.length; i++) {
          const sp = activeWorld.springPads[i];
          if (
            Math.abs(racer.s - sp.s) < sp.radius &&
            Math.abs(racer.laneOffset - CITY_LANE_X[sp.laneIdx]) < sp.radius &&
            Math.abs(racer.vy) < 12
          ) {
            if (racer.lastSpringIdx !== i || sp.pressTimer <= 0) {
              racer.lastSpringIdx = i;
              sp.pressTimer = 0.25;
              triggerJump(racer, 17.2);
            }
          }
        }

        // Track Hazards (dumpsters & overhead duck gates)
        if (racer.invulnTimer <= 0) {
          for (const h of activeWorld.trackHazards) {
            if (Math.abs(racer.s - h.s) < h.halfDepth) {
              if (h.kind === 'jump-hurdle') {
                if (racer.y < 0.68) {
                  applyObstacleBonk(racer);
                  break;
                }
              } else if (h.kind === 'duck-gate') {
                if (racer.duckTimer <= 0 && racer.y < 2.15) {
                  applyObstacleBonk(racer);
                  break;
                }
              }
            }
          }
        }

        // Moving Cars Collision!
        if (racer.invulnTimer <= 0) {
          for (const car of activeWorld.movingCars) {
            if (
              Math.abs(car.segIdx - racer.segIdx) <= 1 &&
              Math.abs(racer.s - car.s) < car.halfLength &&
              Math.abs(racer.laneOffset - CITY_LANE_X[car.laneIdx]) < 0.95 &&
              racer.y < 2.1
            ) {
              applyObstacleBonk(racer);
              break;
            }
          }
        }

        // Finish check
        if (racer.s >= activeWorld.finishS) {
          racer.finished = true;
          racer.finishTimeMs = performance.now() - raceStartPerfRef.current;
          soundFx.playRoundFinish();
          spawnSmoke(racer.wx, racer.y + 0.8, racer.wz, 8);
        }
      } else if (phaseRef.current === 'READY' || phaseRef.current === 'COUNTDOWN') {
        racer.runCycle += dt * 4.5;
      } else if (phaseRef.current === 'FINISHED') {
        racer.runCycle += dt * 6;
      }

      // Resolve 3D world position & corner-blended street orientation
      const frame = sampleCityPathFrame(
        activeWorld.segments,
        racer.s,
        _racerPos,
        _racerDir,
        _racerRight,
      );
      racer.segIdx = frame.segIdx;
      racer.wx = _racerPos.x + _racerRight.x * racer.laneOffset;
      racer.wz = _racerPos.z + _racerRight.z * racer.laneOffset;

      if (phaseRef.current === 'PLAYING' && racer.grounded) {
        racer.smokeSpawnAccum += dt * (racer.boostTimer > 0 ? 12 : 4.5);
        if (racer.smokeSpawnAccum >= 1) {
          racer.smokeSpawnAccum = 0;
          spawnSmoke(racer.wx, racer.y, racer.wz, 1, -_racerDir.x, -_racerDir.z);
        }
      }

      // World-space Coin Collection (needs exact updated wx/wz!)
      if (phaseRef.current === 'PLAYING' && !racer.finished) {
        for (const coin of activeWorld.coins) {
          if (coin.collectedByP1 || coin.collectedByP2) continue;
          const dx = racer.wx - coin.x;
          const dy = racer.y + 0.85 - coin.y;
          const dz = racer.wz - coin.z;
          if (dx * dx + dy * dy + dz * dz < 1.85) {
            if (racer.id === 1) coin.collectedByP1 = true;
            else coin.collectedByP2 = true;
            coin.mesh.visible = false;
            racer.coins += 1;
            soundFx.playCoinCollect();
            spawnSmoke(coin.x, coin.y - 0.3, coin.z, 3);
          }
        }
      }

      // Sync Character 3D Rig
      rig.root.position.set(racer.wx, racer.y, racer.wz);

      const heightAbove = Math.max(0, racer.y);
      rig.shadow.visible = true;
      rig.shadow.position.y = -racer.y + 0.025;
      rig.shadow.scale.setScalar(Math.max(0.42, 1.0 - heightAbove * 0.12));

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

      const desiredYaw =
        phaseRef.current === 'READY' || phaseRef.current === 'FINISHED'
          ? frame.yaw + Math.sin(elapsedSec * 3.5) * 0.2
          : frame.yaw + Math.PI - (racer.laneOffset - targetLaneOffset) * 0.18;

      racer.facingYaw = lerpAngle(racer.facingYaw, desiredYaw, 1 - Math.exp(-12 * dt));
      rig.bodyGroup.rotation.y = racer.facingYaw;
      rig.bodyGroup.rotation.x =
        racer.bonkTimer > 0 ? -0.45 : phaseRef.current === 'PLAYING' ? 0.14 : 0;
      rig.bodyGroup.position.y =
        (racer.duckTimer > 0 ? 0.54 : 0.96) +
        (phaseRef.current === 'FINISHED'
          ? Math.abs(Math.sin(elapsedSec * 6)) * 0.55
          : Math.abs(Math.sin(racer.runCycle)) * 0.09);

      rig.bodyGroup.visible =
        racer.invulnTimer <= 0 || Math.floor(racer.invulnTimer * 18) % 2 === 0;

      const swing =
        phaseRef.current === 'PLAYING' && racer.grounded ? Math.sin(racer.runCycle) * 0.85 : 0;
      rig.leftLeg.rotation.x = swing;
      rig.rightLeg.rotation.x = -swing;
      rig.leftArm.rotation.z =
        !racer.grounded || phaseRef.current === 'FINISHED'
          ? -0.85
          : Math.sin(racer.runCycle) * 0.45;
      rig.rightArm.rotation.z =
        !racer.grounded || phaseRef.current === 'FINISHED'
          ? 0.85
          : -Math.sin(racer.runCycle) * 0.45;
    };

    const glCtx = renderer.getContext();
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

    const tick = () => {
      if (disposed || !world) return;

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
        if (isSoftwareGl) afterDraw(tick);
        else rafId = requestAnimationFrame(tick);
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
          showCallout('🏙️ ¡A CORRER · CUIDADO AL TRÁFICO!', 1050);
        }
      }

      if (phaseRef.current === 'PLAYING') {
        applyPlayerInputs(r1, r2, dt);
      }

      stepRacerPhysics(world, r1, isSolo ? null : r2, blueRig, dt, elapsedSec);
      if (isSolo) {
        redRig.root.visible = false;
      } else {
        redRig.root.visible = true;
        stepRacerPhysics(world, r2, r1, redRig, dt, elapsedSec);

        if (phaseRef.current === 'PLAYING' && !r1.finished && !r2.finished) {
          const leader = r1.s >= r2.s ? r1 : r2;
          const trailer = r1.s >= r2.s ? r2 : r1;
          if (leader.s - trailer.s > 14.5) {
            trailer.s = leader.s - 9.0;
            trailer.y = 0;
            trailer.vy = 0;
            trailer.grounded = true;
            trailer.invulnTimer = Math.max(trailer.invulnTimer, 0.9);
            spawnSmoke(trailer.wx, trailer.y + 0.4, trailer.wz, 3);
          }
        }
      }

      // Compute lead runner frame for camera, moving traffic activation & culling
      const leadS = isSolo ? r1.s : Math.max(r1.s, r2.s);
      const trailS = isSolo ? r1.s : Math.min(r1.s, r2.s);
      const leadFrame = sampleCityPathFrame(
        world.segments,
        leadS,
        _leadPos,
        _leadDir,
        _leadRight,
        _camRig,
      );

      if (phaseRef.current === 'PLAYING') {
        if (leadFrame.turnCue && lastTurnCalloutSegRef.current !== leadFrame.segIdx) {
          lastTurnCalloutSegRef.current = leadFrame.segIdx;
          showCallout(
            leadFrame.turnCue === 'RIGHT'
              ? '↪️ ¡GIRO A LA DERECHA!'
              : '↩️ ¡GIRO A LA IZQUIERDA!',
            1350,
          );
        }
        if (leadFrame.segIdx !== lastStreetSegRef.current) {
          lastStreetSegRef.current = leadFrame.segIdx;
          const newStreet = world.segments[leadFrame.segIdx]?.name ?? 'Ciudad';
          setStreetLabel(newStreet);
          if (leadFrame.segIdx > 0) {
            showCallout(`🎥 ¡${newStreet.toUpperCase()}!`, 1250);
          }
        }
      }

      // Step moving city cars, vans & sidewalk walking pedestrians
      stepMovingCars(world, leadS, _leadPos.x, _leadPos.z, dt, elapsedSec);
      stepPedestrians(world, _leadPos.x, _leadPos.z, dt);

      // Distance-cull static blocks, hazards & coins around lead runner in XZ
      const cullSq = 172 * 172;
      for (const blk of world.cityBlocks) {
        const dx = blk.cx - _leadPos.x;
        const dz = blk.cz - _leadPos.z;
        const inRange = dx * dx + dz * dz <= cullSq;
        if (blk.group.visible !== inRange) blk.group.visible = inRange;
      }
      for (const h of world.trackHazards) {
        const inRange = h.s <= leadS + 160 && h.s >= trailS - 20;
        if (h.mesh.visible !== inRange) h.mesh.visible = inRange;
      }
      for (const coin of world.coins) {
        const collected = coin.collectedByP1 || coin.collectedByP2;
        const dx = coin.x - _leadPos.x;
        const dz = coin.z - _leadPos.z;
        const inRange = !collected && dx * dx + dz * dz <= cullSq;
        if (coin.mesh.visible !== inRange) coin.mesh.visible = inRange;
        if (inRange) {
          coin.mesh.rotation.y = elapsedSec * 2.8 + coin.s * 0.1;
          coin.mesh.position.y = coin.y + Math.sin(elapsedSec * 3.5 + coin.s) * 0.12;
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
      world.finishStar.rotation.y = elapsedSec * 1.8;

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
            game: 'speed-run-ciudad',
            score: totalScore,
            playerCount: playerCountRef.current,
          });
          setUnlockedBadge(res.newlyUnlocked[0]?.title ?? null);
        }
      }

      // Dynamic Turning Camera Rig: 3rd-person street chase OR immersive 1st-person eye-level view
      const isFirstPerson = cameraModeRef.current === 'first-person';
      const hideSoloAvatar = isFirstPerson && isSolo && phaseRef.current !== 'FINISHED';
      blueRig.root.visible = !hideSoloAvatar;

      const sGap = Math.max(0, leadS - trailS);
      const extraBack = isSolo ? 0 : Math.min(4.6, sGap * 0.45);
      const avgLane = isSolo ? r1.laneOffset : (r1.laneOffset + r2.laneOffset) * 0.5;
      const leadY = Math.max(0, Math.min(4.5, isSolo ? r1.y : (r1.y + r2.y) * 0.5));

      let targetFov: number;
      if (isFirstPerson && phaseRef.current !== 'FINISHED') {
        if (isSolo) {
          const headBob =
            phaseRef.current === 'PLAYING' && r1.grounded && r1.duckTimer <= 0
              ? Math.abs(Math.sin(r1.runCycle)) * 0.075
              : 0;
          const eyeHeight = (r1.duckTimer > 0 ? 0.78 : 1.52) + headBob;
          const eyeY = r1.y + eyeHeight;
          _camDesiredPos.set(
            r1.wx + _leadDir.x * 0.2,
            eyeY,
            r1.wz + _leadDir.z * 0.2,
          );
          camera.position.lerp(_camDesiredPos, 1 - Math.exp(-14.0 * dt));

          _camTarget.set(
            _leadPos.x + _leadDir.x * 22.0 + _leadRight.x * (r1.laneOffset * 0.85),
            eyeY - 0.16,
            _leadPos.z + _leadDir.z * 22.0 + _leadRight.z * (r1.laneOffset * 0.85),
          );
          _camLookSmooth.lerp(_camTarget, 1 - Math.exp(-12.0 * dt));
        } else {
          const avgDuck = r1.duckTimer > 0 && r2.duckTimer > 0 ? 0.95 : 1.72;
          const eyeY = leadY + avgDuck;
          const fpBack = 2.2 + extraBack * 0.55;
          _camDesiredPos.set(
            _leadPos.x - _leadDir.x * fpBack + _leadRight.x * (avgLane * 0.65),
            eyeY,
            _leadPos.z - _leadDir.z * fpBack + _leadRight.z * (avgLane * 0.65),
          );
          camera.position.lerp(_camDesiredPos, 1 - Math.exp(-10.5 * dt));

          _camTarget.set(
            _leadPos.x + _leadDir.x * 22.0 + _leadRight.x * (avgLane * 0.45),
            eyeY - 0.12,
            _leadPos.z + _leadDir.z * 22.0 + _leadRight.z * (avgLane * 0.45),
          );
          _camLookSmooth.lerp(_camTarget, 1 - Math.exp(-11.0 * dt));
        }
        camera.lookAt(_camLookSmooth);

        const fpBaseFov = currentAspect < 1 ? 80 : 72;
        targetFov = r1.boostTimer > 0 || (!isSolo && r2.boostTimer > 0) ? fpBaseFov + 9 : fpBaseFov;
      } else {
        _camDesiredPos.set(
          _leadPos.x -
            _leadDir.x * (_camRig.back + extraBack) +
            _leadRight.x * (_camRig.side + avgLane * 0.45),
          leadY + _camRig.up + extraBack * 0.18,
          _leadPos.z -
            _leadDir.z * (_camRig.back + extraBack) +
            _leadRight.z * (_camRig.side + avgLane * 0.45),
        );
        camera.position.lerp(_camDesiredPos, 1 - Math.exp(-5.6 * dt));

        _camTarget.set(
          _leadPos.x + _leadDir.x * _camRig.lookAhead + _leadRight.x * (avgLane * 0.3),
          leadY + 1.45,
          _leadPos.z + _leadDir.z * _camRig.lookAhead + _leadRight.z * (avgLane * 0.3),
        );
        _camLookSmooth.lerp(_camTarget, 1 - Math.exp(-6.8 * dt));
        camera.lookAt(_camLookSmooth);

        const baseFov = (currentAspect < 1 ? 66 : 54) + _camRig.fovOffset;
        targetFov = r1.boostTimer > 0 || (!isSolo && r2.boostTimer > 0) ? baseFov + 6 : baseFov;
      }

      if (Math.abs(camera.fov - targetFov) > 0.1) {
        camera.fov = THREE.MathUtils.damp(camera.fov, targetFov, 7, dt);
        camera.updateProjectionMatrix();
      }

      if (cfg.shadows) {
        sunLight.position.set(_leadPos.x + 16, leadY + 30, _leadPos.z + 14);
        sunLight.target.position.set(_leadPos.x, leadY, _leadPos.z);
      }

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
          const pct = Math.round(Math.max(0, Math.min(100, (leadS / world.finishS) * 100)));
          setHudProgressPct((prev) => (prev === pct ? prev : pct));

          const nextCue1 = computeUpcomingCue(world, r1);
          const nextCue2 = isSolo ? null : computeUpcomingCue(world, r2);
          setCueP1((prev) => (prev === nextCue1 ? prev : nextCue1));
          setCueP2((prev) => (prev === nextCue2 ? prev : nextCue2));
        }
      }

      renderer.render(scene, camera);

      if (isSoftwareGl) afterDraw(tick);
      else rafId = requestAnimationFrame(tick);
    };

    const lowMemoryTv = cfg.isTv || cfg.isSoftwareGl || cfg.tier === 'tv-low';

    void Promise.all([
      loadCityAssetLibrary({
        shadows: cfg.shadows,
        lowMemoryMode: lowMemoryTv,
        signal: abortController.signal,
        onProgress: (pct) => {
          if (!disposed) setLoadPct(pct);
        },
      }),
      lowMemoryTv
        ? Promise.resolve(null)
        : loadCityPedestrianLibrary({
            shadows: cfg.shadows,
            signal: abortController.signal,
          }),
    ]).then(([lib, pedLib]) => {
      if (disposed || abortController.signal.aborted) {
        lib.dispose();
        pedLib?.dispose();
        return;
      }
      cityAssets = lib;
      pedestrianLib = pedLib;
      world = buildCityCourseWorld(lib, mats, levelRef.current, pedLib);
      worldRef.current = world;
      scene.add(world.group);

      rebuildCourseRef.current = (nextLevel: SpeedRunLevel) => {
        if (!cityAssets) return;
        if (world) {
          scene.remove(world.group);
          world.dispose();
        }
        world = buildCityCourseWorld(cityAssets, mats, nextLevel, pedestrianLib);
        worldRef.current = world;
        scene.add(world.group);
      };

      if (!lowMemoryTv) {
        try {
          renderer.compile(scene, camera);
        } catch {
          // Ignore non-fatal GPU compile error
        }
      }

      assetsReadyRef.current = true;
      setLoadPct(100);
      setAssetsReady(true);
      prevPerf = performance.now();

      if (isSoftwareGl) tick();
      else rafId = requestAnimationFrame(tick);
    });

    const disposeAll = () => {
      if (disposed) return;
      disposed = true;
      assetsReadyRef.current = false;
      abortController.abort();
      cancelAnimationFrame(rafId);
      clearTimeout(syncTimerId);
      resizeObserver?.disconnect();
      window.removeEventListener('resize', onWindowResize);
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', onContextRestored);

      rebuildCourseRef.current = null;
      blueRig.dispose();
      redRig.dispose();
      world?.dispose();
      cityAssets?.dispose();
      pedestrianLib?.dispose();
      smokeGeo.dispose();
      mats.dispose();
      envTarget?.dispose();
      pmremGenerator?.dispose();
      renderer.dispose();
      try {
        renderer.forceContextLoss();
      } catch {
        // Ignore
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
          ? 'relative w-full h-full overflow-hidden bg-[#60a5fa] select-none'
          : 'relative w-full aspect-video min-h-[380px] max-h-[78vh] rounded-3xl overflow-hidden border-4 border-white/25 bg-[#60a5fa] shadow-2xl select-none'
      }
    >
      {/* Dedicated Three.js Canvas Mount */}
      <div ref={mountRef} className="absolute inset-0 w-full h-full" />

      {/* Top HUD */}
      <div
        className={`pointer-events-none absolute top-3 inset-x-3 sm:top-4 sm:inset-x-5 z-10 flex items-start justify-between gap-2 ${
          fullscreenLayout ? 'pr-40 sm:pr-44' : ''
        }`}
      >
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

        <div className="flex items-center gap-2.5 bg-[#0f172a] border-4 border-white rounded-full px-4 py-1.5 shadow-[0_5px_0_rgba(15,23,42,0.35)]">
          <span className="font-display text-xs sm:text-sm font-black uppercase tracking-wider text-amber-300">
            {streetLabel}
          </span>
          <span
            ref={timerTextRef}
            className="font-display font-mono tabular-nums text-xl sm:text-2xl font-extrabold text-white tracking-wider"
          >
            00:00.00
          </span>
          <span className="hidden md:inline text-[11px] font-black text-sky-300">/ 30s</span>
        </div>

        <div className="hidden sm:flex items-center gap-1.5 bg-[#0f172a] border-4 border-white rounded-full p-1.5 shadow-[0_5px_0_rgba(15,23,42,0.35)]">
          <div className="w-32 md:w-44 h-5 rounded-full bg-slate-800 overflow-hidden p-0.5">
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

      {/* Obstacle Action Cue Icons */}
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

      {/* Turn / Street / Boost Callout */}
      {phase === 'PLAYING' && calloutText && !cueP1 && !cueP2 && (
        <div className="pointer-events-none absolute top-24 left-1/2 -translate-x-1/2 z-15">
          <div
            className={`px-6 py-2.5 rounded-2xl border-4 border-white font-display text-xl sm:text-2xl font-black shadow-[0_6px_0_rgba(15,23,42,0.35)] ${
              isSpeedBoosted ? 'bg-[#0055FF] text-white' : 'bg-amber-400 text-slate-950'
            }`}
          >
            {calloutText}
          </div>
        </div>
      )}

      {/* 3-2-1 Countdown */}
      {phase === 'COUNTDOWN' && (
        <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center">
          <div className="px-10 py-6 rounded-[36px] bg-amber-400 border-[6px] border-white shadow-[0_12px_0_#92400e] text-slate-950 font-display text-7xl sm:text-8xl font-black">
            {countdownNum}
          </div>
        </div>
      )}

      {/* Embedded Quick Controls */}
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

      {/* Asset Loading Overlay */}
      {!assetsReady && !webglError && (
        <div className="absolute inset-0 z-30 bg-[#0b1933] flex items-center justify-center p-6">
          <div className="bg-[#FFF8E7] border-4 border-white rounded-3xl p-6 sm:p-8 max-w-sm w-full text-center space-y-4 shadow-[0_12px_0_rgba(15,23,42,0.45)]">
            <div className="text-4xl">🏙️</div>
            <h2 className="font-display text-xl sm:text-2xl font-extrabold text-slate-900">
              Cargando Ciudad 3D...
            </h2>
            <div className="w-full h-4 rounded-full bg-slate-200 overflow-hidden p-0.5 border border-slate-300">
              <div
                className="h-full rounded-full bg-[#0055FF] transition-[width] duration-150"
                style={{ width: `${Math.max(8, loadPct)}%` }}
              />
            </div>
            <p className="font-mono text-sm font-extrabold text-[#0055FF]">{loadPct}%</p>
          </div>
        </div>
      )}

      {/* Start Card */}
      {assetsReady && phase === 'READY' && (
        <div className="absolute inset-0 z-20 bg-slate-950/65 flex items-center justify-center p-4">
          <div className="bg-[#FFF8E7] border-4 border-white rounded-3xl p-5 sm:p-7 max-w-lg w-full text-center space-y-4 shadow-[0_12px_0_rgba(15,23,42,0.35)]">
            <div className="inline-block px-3 py-1 rounded-xl bg-[#0055FF] text-white text-xs font-extrabold tracking-wide">
              {cameraMode === 'first-person'
                ? '1ª PERSONA · GIROS POR CALLES'
                : 'TRÁFICO EN MOVIMIENTO · GIROS POR CALLES'}
            </div>
            <h2 className="font-display text-2xl sm:text-3xl font-extrabold text-slate-900 leading-tight">
              ¡Speed Run Ciudad 3D!
            </h2>
            <p className="text-xs sm:text-sm text-slate-700 font-medium leading-relaxed">
              {CITY_SPEED_RUN_LEVELS[level].subtitle}
            </p>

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
                    {lvl === 1 ? '3 Calles' : lvl === 2 ? '4 Calles' : 'Turbo 4 Calles'}
                  </div>
                </button>
              ))}
            </div>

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
              ¡CORRER POR LA CIUDAD! 🏙️
            </button>
          </div>
        </div>
      )}

      {/* Standalone Finish Podium */}
      {phase === 'FINISHED' && !onGameStateChange && (
        <div className="absolute inset-0 z-20 bg-slate-950/70 flex items-center justify-center p-4">
          <div className="bg-[#FFF8E7] border-4 border-white rounded-3xl p-6 sm:p-8 max-w-md w-full text-center space-y-4 shadow-[0_12px_0_rgba(15,23,42,0.4)]">
            <div className="text-4xl">🏆</div>
            <h2 className="font-display text-2xl sm:text-3xl font-extrabold text-slate-900">
              {playerCount === 1
                ? '¡Meta Urbana Superada!'
                : winnerId === 1
                  ? '¡Chispa Azul gana en la Ciudad!'
                  : '¡Nube Roja gana en la Ciudad!'}
            </h2>
            <p className="font-mono tabular-nums text-sm font-bold text-slate-600">
              Nivel {level} · Tiempo: {formatRaceTime(finishElapsedMs)}
            </p>

            {unlockedBadge && (
              <div className="bg-amber-400/25 border-2 border-amber-500 rounded-2xl px-3 py-2 text-xs font-extrabold text-amber-900">
                🏅 ¡Nuevo logro: {unlockedBadge}!
              </div>
            )}

            {playerCount === 1 ? (
              <div className="bg-[#0055FF] text-white rounded-2xl p-4 border-2 border-white">
                <div className="text-xs font-bold opacity-90">🔵 Chispa Azul · Estrellas</div>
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

            <button
              type="button"
              onClick={() => startRace(level)}
              className="w-full h-12 rounded-2xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-display text-base font-extrabold border-4 border-white shadow-[0_5px_0_#92400e] transition-all cursor-pointer"
            >
              Repetir Nivel {level} 🔄
            </button>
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
