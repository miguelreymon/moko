import { useCallback, useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Camera } from 'lucide-react';
import { soundFx } from '../audio/soundEffects';
import { BlueHudHead, RedHudHead } from '../assets/jumpContest';
import {
  createBlueSpiky3D,
  createRedCloud3D,
  type Character3DRig,
} from '../three/speedRun/characters3d';
import { createSpeedRunMaterials } from '../three/speedRun/materials';
import {
  createStylizedDesertSkyDome,
  createWildWestMaterials,
  loadWildWestAssetLibrary,
  updateTinyCowboyPose,
  type WildWestAssetLibrary,
} from '../three/wildWestRun/wildWestAssets';
import {
  buildWildWestCourseWorld,
  WEST_LANE_X,
  WILD_WEST_LEVELS,
  type WildWestCourseWorld,
  type WildWestLevel,
} from '../three/wildWestRun/wildWestCourse3d';
import type { GameStateSnapshot, TelemetryPacket } from '../types/game';
import { useRemoteGameCommands } from '../hooks/useRemoteGameCommands';
import { registerMemoryCleanup } from '../utils/memoryCleanup';
import { recordMokoGameResult } from '../utils/mokoProgress';
import { liveTelemetryBus } from '../utils/telemetryBus';
import {
  AdaptiveResolutionScaler,
  computeCappedRenderSize,
  createSafeWebGLRenderer,
  getThreeRenderConfig,
} from '../utils/tvPerformance';

interface WildWestRun3DGameProps {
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
  x: number;
  y: number;
  z: number;
  vy: number;
  laneIdx: number;
  grounded: boolean;
  stars: number;
  boostTimer: number;
  duckTimer: number;
  bonkTimer: number;
  invulnTimer: number;
  finished: boolean;
  finishTimeMs: number | null;
  runCycle: number;
  lastPadIdx: number;
  lastCheckpointZ: number;
  laneCooldown: number;
  jumpEdgeCooldown: number;
  dustSpawnAccum: number;
}

interface DustPuffParticle {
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
  return {
    id,
    x: WEST_LANE_X[laneIdx],
    y: 0,
    z: id === 1 ? -1.0 : -1.4,
    vy: 0,
    laneIdx,
    grounded: true,
    stars: 0,
    boostTimer: 0,
    duckTimer: 0,
    bonkTimer: 0,
    invulnTimer: 0,
    finished: false,
    finishTimeMs: null,
    runCycle: id === 1 ? 0 : Math.PI * 0.7,
    lastPadIdx: -1,
    lastCheckpointZ: -1,
    laneCooldown: 0,
    jumpEdgeCooldown: 0,
    dustSpawnAccum: 0,
  };
}

/** Adds a lightweight stylized cowboy hat on top of the Moko character rig */
function attachCowboyHat(
  rig: Character3DRig,
  hatColor: number,
  bandColor: number,
  isSmartTv: boolean,
): () => void {
  const brimGeo = new THREE.CylinderGeometry(0.68, 0.72, 0.08, 12);
  const crownGeo = new THREE.CylinderGeometry(0.32, 0.42, 0.38, 10);
  const bandGeo = new THREE.CylinderGeometry(0.425, 0.43, 0.09, 10);

  const hatMat = isSmartTv
    ? new THREE.MeshLambertMaterial({ color: hatColor })
    : new THREE.MeshStandardMaterial({ color: hatColor, roughness: 0.78 });
  const bandMat = isSmartTv
    ? new THREE.MeshLambertMaterial({ color: bandColor })
    : new THREE.MeshStandardMaterial({ color: bandColor, roughness: 0.45 });

  const hatGroup = new THREE.Group();
  hatGroup.position.set(0, 0.72, 0);
  hatGroup.rotation.x = -0.1;

  const brim = new THREE.Mesh(brimGeo, hatMat);
  brim.scale.set(1.05, 1.0, 1.25);
  hatGroup.add(brim);

  const crown = new THREE.Mesh(crownGeo, hatMat);
  crown.position.y = 0.21;
  hatGroup.add(crown);

  const band = new THREE.Mesh(bandGeo, bandMat);
  band.position.y = 0.08;
  hatGroup.add(band);

  rig.bodyGroup.add(hatGroup);

  return () => {
    rig.bodyGroup.remove(hatGroup);
    brimGeo.dispose();
    crownGeo.dispose();
    bandGeo.dispose();
    hatMat.dispose();
    bandMat.dispose();
  };
}

function computeUpcomingCue(world: WildWestCourseWorld, racer: RacerRuntime): ActionCue | null {
  if (racer.finished) return null;

  let bestDist = Infinity;
  let bestCue: ActionCue | null = null;

  for (const h of world.hazards) {
    const dist = racer.z - h.z;
    if (dist <= 0.5 || dist > 23.0) continue;

    if (h.kind === 'cactus-jump' || h.kind === 'tnt-jump') {
      if (racer.grounded && dist < bestDist) {
        bestDist = dist;
        bestCue = 'JUMP';
      }
    } else if (h.kind === 'saloon-duck') {
      if (racer.duckTimer <= 0 && dist < bestDist) {
        bestDist = dist;
        bestCue = 'DUCK';
      }
    } else if (h.kind === 'wagon-dodge') {
      if (h.lanes.includes(racer.laneIdx) && dist < bestDist) {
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

  // Rolling tumbleweed close to the player's current X lane -> suggest JUMP!
  for (const tw of world.tumbleweeds) {
    const dist = racer.z - tw.z;
    if (dist <= 0.4 || dist > 14.0) continue;
    if (Math.abs(tw.mesh.position.x - racer.x) < 1.75 && racer.grounded && dist < bestDist) {
      bestDist = dist;
      bestCue = 'JUMP';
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
              bg: 'bg-sky-400',
              shadow: 'shadow-[0_8px_0_#075985]',
              text: 'text-slate-950',
              label: '¡IZQUIERDA!',
              Icon: ArrowLeft,
            }
          : {
              bg: 'bg-sky-400',
              shadow: 'shadow-[0_8px_0_#075985]',
              text: 'text-slate-950',
              label: '¡DERECHA!',
              Icon: ArrowRight,
            };

  const Icon = config.Icon;
  return (
    <div
      className={`flex flex-col items-center justify-center rounded-3xl border-[5px] border-white ${config.bg} ${config.shadow} ${config.text} ${
        compact ? 'px-5 py-2.5' : 'px-8 py-3.5'
      }`}
    >
      {playerLabel && (
        <span className="text-[11px] font-black uppercase tracking-wider opacity-85 mb-0.5">
          {playerLabel}
        </span>
      )}
      <div className="flex items-center gap-2.5">
        <Icon className={compact ? 'w-8 h-8 stroke-[3.5]' : 'w-11 h-11 stroke-[3.5]'} />
        <span
          className={`font-display font-black tracking-wide ${
            compact ? 'text-xl sm:text-2xl' : 'text-2xl sm:text-4xl'
          }`}
        >
          {config.label}
        </span>
      </div>
    </div>
  );
}

export function WildWestRun3DGame({
  telemetryP1,
  telemetryP2 = null,
  playerCount,
  onPlayerCountChange,
  onGameStateChange,
  externalPaused = false,
  fullscreenLayout = false,
}: WildWestRun3DGameProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const timerTextRef = useRef<HTMLSpanElement | null>(null);

  const [level, setLevel] = useState<WildWestLevel>(1);
  const [phase, setPhase] = useState<RacePhase>('READY');
  const [cameraMode, setCameraMode] = useState<'third-person' | 'first-person'>('third-person');
  const [assetsReady, setAssetsReady] = useState(false);
  const [countdownNum, setCountdownNum] = useState(3);
  const [hudStarsP1, setHudStarsP1] = useState(0);
  const [hudStarsP2, setHudStarsP2] = useState(0);
  const [hudProgressPct, setHudProgressPct] = useState(0);
  const [hudElapsedSec, setHudElapsedSec] = useState(0);
  const [isSpeedBoosted, setIsSpeedBoosted] = useState(false);
  const [cueP1, setCueP1] = useState<ActionCue | null>(null);
  const [cueP2, setCueP2] = useState<ActionCue | null>(null);
  const [calloutText, setCalloutText] = useState<string | null>(null);
  const [finishElapsedMs, setFinishElapsedMs] = useState(0);
  const [winnerId, setWinnerId] = useState<1 | 2>(1);
  const [unlockedBadge, setUnlockedBadge] = useState<string | null>(null);
  const [contextLost, setContextLost] = useState(false);
  const [webglError, setWebglError] = useState<string | null>(null);

  const levelRef = useRef<WildWestLevel>(1);
  const phaseRef = useRef<RacePhase>('READY');
  const cameraModeRef = useRef<'third-person' | 'first-person'>('third-person');
  const playerCountRef = useRef<1 | 2>(playerCount);
  const externalPausedRef = useRef(externalPaused);
  const telemetryP1Ref = useRef<TelemetryPacket | null>(telemetryP1);
  const telemetryP2Ref = useRef<TelemetryPacket | null>(telemetryP2);

  const racersRef = useRef<[RacerRuntime, RacerRuntime]>([
    createInitialRacer(1, playerCount),
    createInitialRacer(2, playerCount),
  ]);
  const manualActionQueueRef = useRef<Array<{ player: 1 | 2; action: ActionCue }>>([]);
  const worldRef = useRef<WildWestCourseWorld | null>(null);
  const rebuildCourseRef = useRef<((nextLevel: WildWestLevel) => void) | null>(null);

  const raceStartPerfRef = useRef(0);
  const countdownStartPerfRef = useRef(0);
  const lastCountdownBeepRef = useRef(-1);
  const lastJumpSeqP1Ref = useRef<number | null>(null);
  const lastJumpSeqP2Ref = useRef<number | null>(null);
  const recordedFinishRef = useRef(false);
  const calloutUntilPerfRef = useRef(0);
  const calloutMsgRef = useRef<string | null>(null);

  useEffect(() => {
    playerCountRef.current = playerCount;
  }, [playerCount]);

  useEffect(() => {
    externalPausedRef.current = externalPaused;
  }, [externalPaused]);

  useEffect(() => {
    if (telemetryP1) telemetryP1Ref.current = telemetryP1;
  }, [telemetryP1]);

  useEffect(() => {
    if (telemetryP2) telemetryP2Ref.current = telemetryP2;
  }, [telemetryP2]);

  // Subscribe directly to live telemetry bus for instant pose response (zero React render lag)
  useEffect(() => {
    return liveTelemetryBus.subscribeTelemetry((packet) => {
      if (packet.playerSlot === 2) {
        telemetryP2Ref.current = packet;
        if (typeof packet.jumpSeq === 'number') {
          if (
            !externalPausedRef.current &&
            lastJumpSeqP2Ref.current !== null &&
            packet.jumpSeq > lastJumpSeqP2Ref.current &&
            phaseRef.current === 'PLAYING'
          ) {
            manualActionQueueRef.current.push({ player: 2, action: 'JUMP' });
          }
          lastJumpSeqP2Ref.current = packet.jumpSeq;
        }
      } else {
        telemetryP1Ref.current = packet;
        if (typeof packet.jumpSeq === 'number') {
          if (
            !externalPausedRef.current &&
            lastJumpSeqP1Ref.current !== null &&
            packet.jumpSeq > lastJumpSeqP1Ref.current &&
            phaseRef.current === 'PLAYING'
          ) {
            manualActionQueueRef.current.push({ player: 1, action: 'JUMP' });
          }
          lastJumpSeqP1Ref.current = packet.jumpSeq;
        }
        if (packet.p2 && typeof packet.p2.jumpSeq === 'number' && playerCountRef.current === 2) {
          if (
            !externalPausedRef.current &&
            lastJumpSeqP2Ref.current !== null &&
            packet.p2.jumpSeq > lastJumpSeqP2Ref.current &&
            phaseRef.current === 'PLAYING'
          ) {
            manualActionQueueRef.current.push({ player: 2, action: 'JUMP' });
          }
          lastJumpSeqP2Ref.current = packet.p2.jumpSeq;
        }
      }
    });
  }, []);

  const showCallout = useCallback((msg: string, durationMs = 950) => {
    calloutMsgRef.current = msg;
    calloutUntilPerfRef.current = performance.now() + durationMs;
    setCalloutText(msg);
  }, []);

  const resetRaceState = useCallback(
    (nextLevel: WildWestLevel, nextPhase: RacePhase) => {
      levelRef.current = nextLevel;
      setLevel(nextLevel);
      rebuildCourseRef.current?.(nextLevel);

      const pc = playerCountRef.current;
      racersRef.current = [createInitialRacer(1, pc), createInitialRacer(2, pc)];
      manualActionQueueRef.current = [];
      recordedFinishRef.current = false;
      setHudStarsP1(0);
      setHudStarsP2(0);
      setHudProgressPct(0);
      setHudElapsedSec(0);
      setIsSpeedBoosted(false);
      setCueP1(null);
      setCueP2(null);
      setUnlockedBadge(null);
      if (timerTextRef.current) {
        timerTextRef.current.textContent = '00:00.00';
      }

      phaseRef.current = nextPhase;
      setPhase(nextPhase);

      if (nextPhase === 'COUNTDOWN') {
        countdownStartPerfRef.current = performance.now();
        lastCountdownBeepRef.current = -1;
        setCountdownNum(3);
      }
    },
    [],
  );

  const startRace = useCallback(
    (targetLevel?: WildWestLevel) => {
      resetRaceState(targetLevel ?? levelRef.current, 'COUNTDOWN');
      soundFx.playCountdownTick();
    },
    [resetRaceState],
  );

  const handleSelectLevel = useCallback(
    (lvl: WildWestLevel) => {
      soundFx.playCountdownTick();
      resetRaceState(lvl, 'READY');
    },
    [resetRaceState],
  );

  const handleSelectCameraMode = useCallback((mode: 'third-person' | 'first-person') => {
    cameraModeRef.current = mode;
    setCameraMode(mode);
    soundFx.playCountdownTick();
  }, []);

  const toggleCameraMode = useCallback(() => {
    handleSelectCameraMode(
      cameraModeRef.current === 'third-person' ? 'first-person' : 'third-person',
    );
  }, [handleSelectCameraMode]);

  // Keyboard controls (1P + 2P + V for camera toggle + Enter to start)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat) return;
      if (e.code === 'KeyV') {
        e.preventDefault();
        toggleCameraMode();
        return;
      }
      if (phaseRef.current === 'READY' && (e.code === 'Enter' || e.code === 'Space')) {
        e.preventDefault();
        startRace();
        return;
      }
      if (phaseRef.current !== 'PLAYING' || externalPausedRef.current) return;

      if (e.code === 'ArrowLeft' || e.code === 'KeyA') {
        e.preventDefault();
        manualActionQueueRef.current.push({ player: 1, action: 'LEFT' });
      } else if (e.code === 'ArrowRight' || e.code === 'KeyD') {
        e.preventDefault();
        manualActionQueueRef.current.push({ player: 1, action: 'RIGHT' });
      } else if (e.code === 'ArrowUp' || e.code === 'Space' || e.code === 'KeyW') {
        e.preventDefault();
        manualActionQueueRef.current.push({ player: 1, action: 'JUMP' });
      } else if (e.code === 'ArrowDown' || e.code === 'KeyS') {
        e.preventDefault();
        manualActionQueueRef.current.push({ player: 1, action: 'DUCK' });
      } else if (playerCountRef.current === 2) {
        if (e.code === 'KeyJ') manualActionQueueRef.current.push({ player: 2, action: 'LEFT' });
        else if (e.code === 'KeyL')
          manualActionQueueRef.current.push({ player: 2, action: 'RIGHT' });
        else if (e.code === 'KeyI')
          manualActionQueueRef.current.push({ player: 2, action: 'JUMP' });
        else if (e.code === 'KeyK')
          manualActionQueueRef.current.push({ player: 2, action: 'DUCK' });
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [startRace, toggleCameraMode]);

  // Remote TV & mobile controller commands
  useRemoteGameCommands({
    onStartGame: () => {
      if (phaseRef.current === 'READY' || phaseRef.current === 'FINISHED') {
        startRace();
      }
    },
    onSetLevel: (lvl) => {
      const clamped = (Math.max(1, Math.min(3, Math.round(lvl))) as WildWestLevel);
      if (phaseRef.current === 'READY') {
        handleSelectLevel(clamped);
      } else {
        startRace(clamped);
      }
    },
  });

  // Push GameStateSnapshot to TvScreenMode / MobileControllerMode
  useEffect(() => {
    if (!onGameStateChange) return;
    onGameStateChange({
      game: 'wild-west-run-3d',
      status: phase,
      paused: externalPaused,
      countdownSec: phase === 'COUNTDOWN' ? countdownNum : undefined,
      jumps: hudStarsP1,
      jumpsP2: playerCount === 2 ? hudStarsP2 : undefined,
      remainingSec: Math.max(0, 60 - hudElapsedSec),
      durationSec: 60,
      playerCount,
      level,
      supportsLevels: true,
      levelLabels: ['Forastero', 'Vaquero', 'Sheriff'],
    });
  }, [
    onGameStateChange,
    phase,
    externalPaused,
    countdownNum,
    hudStarsP1,
    hudStarsP2,
    hudElapsedSec,
    playerCount,
    level,
  ]);

  // Main Three.js WebGL lifecycle
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const cfg = getThreeRenderConfig();
    const isSoftwareGl = cfg.isSoftwareGl;
    const isSmartTv = cfg.isTv || cfg.tier === 'tv-low';

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = createSafeWebGLRenderer({
        alpha: false,
        stencil: false,
        antialias: cfg.antialias,
        powerPreference: cfg.tier === 'tv-low' ? 'low-power' : 'high-performance',
      });
    } catch {
      setWebglError('No se pudo iniciar WebGL 3D en este navegador.');
      return;
    }

    renderer.setPixelRatio(cfg.pixelRatio);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = cfg.useACES ? THREE.ACESFilmicToneMapping : THREE.NoToneMapping;
    if (cfg.useACES) {
      renderer.toneMappingExposure = 1.12;
    }
    renderer.shadowMap.enabled = cfg.shadows;
    if (cfg.shadows) {
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    }

    const initialW = Math.max(container.clientWidth, 320);
    const initialH = Math.max(container.clientHeight, 240);
    const initialSized = computeCappedRenderSize(
      initialW,
      initialH,
      cfg.maxInternalWidth,
      cfg.maxInternalHeight,
    );
    renderer.setSize(initialSized.width, initialSized.height, false);
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.display = 'block';
    container.appendChild(renderer.domElement);

    const onContextLost = (e: Event) => {
      e.preventDefault();
      setContextLost(true);
    };
    const onContextRestored = () => setContextLost(false);
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', onContextRestored);

    const scaler = new AdaptiveResolutionScaler(
      renderer,
      cfg.pixelRatio,
      cfg.isSoftwareGl || cfg.isTv ? 0.6 : 0.75,
    );

    const scene = new THREE.Scene();
    // Sunlit desert horizon color matching the razor-sharp GLSL sky dome
    scene.background = new THREE.Color(0xffdca3);
    const fogNear = isSmartTv ? 74 : 104;
    const fogFar = isSmartTv ? 185 : 245;
    scene.fog = new THREE.Fog(0xffdca3, fogNear, fogFar);

    let currentAspect = initialW / initialH;
    const cameraFar = isSmartTv ? 205 : 275;
    const camera = new THREE.PerspectiveCamera(56, currentAspect, 0.25, cameraFar);
    camera.position.set(0, 4.1, 7.2);

    // Environment reflections (Desktop/standard GPUs; skip PMREM on Smart TV for instant boot)
    let pmremGenerator: THREE.PMREMGenerator | null = null;
    let envTarget: THREE.WebGLRenderTarget | null = null;
    if (cfg.useEnvMap) {
      try {
        pmremGenerator = new THREE.PMREMGenerator(renderer);
        envTarget = pmremGenerator.fromScene(new RoomEnvironment(), 0.04);
        scene.environment = envTarget.texture;
      } catch {
        // Non-fatal on restricted WebGL drivers
      }
    }

    // Bright stylized Wild West lighting rig so red/blue/yellow facades pop cleanly with zero muddiness
    const hemiLight = new THREE.HemisphereLight(0xffe6f2, 0xf5bc68, 1.35);
    scene.add(hemiLight);

    const sunLight = new THREE.DirectionalLight(0xfff8e4, 1.85);
    sunLight.position.set(24, 38, 22);
    if (cfg.shadows) {
      sunLight.castShadow = true;
      sunLight.shadow.mapSize.set(1024, 1024);
      sunLight.shadow.camera.near = 2;
      sunLight.shadow.camera.far = 90;
      sunLight.shadow.camera.left = -22;
      sunLight.shadow.camera.right = 22;
      sunLight.shadow.camera.top = 22;
      sunLight.shadow.camera.bottom = -22;
      sunLight.shadow.bias = -0.0005;
      sunLight.shadow.normalBias = 0.02;
    }
    scene.add(sunLight);
    scene.add(sunLight.target);

    // Materials & Characters (Chispa Azul & Nube Roja with Cowboy Hats!)
    const westMats = createWildWestMaterials(isSmartTv);
    const charMats = createSpeedRunMaterials();
    const blueRig = createBlueSpiky3D(charMats);
    const redRig = createRedCloud3D(charMats);
    const disposeBlueHat = attachCowboyHat(blueRig, 0x7c3f18, 0xfacc15, isSmartTv);
    const disposeRedHat = attachCowboyHat(redRig, 0x451a03, 0xef4444, isSmartTv);
    scene.add(blueRig.root);
    scene.add(redRig.root);

    // Pooled Desert Dust Puff Particles (zero GC in loop)
    const dustGeo = new THREE.DodecahedronGeometry(0.22, 0);
    const dustPool: DustPuffParticle[] = [];
    const dustCount = isSmartTv ? 18 : 30;
    for (let i = 0; i < dustCount; i++) {
      const mesh = new THREE.Mesh(dustGeo, westMats.dustPuff);
      mesh.visible = false;
      scene.add(mesh);
      dustPool.push({ mesh, active: false, age: 0, life: 0.45, vx: 0, vy: 0, vz: 0 });
    }

    const spawnDust = (x: number, y: number, z: number, count: number, burst = false) => {
      let spawned = 0;
      for (const p of dustPool) {
        if (!p.active) {
          p.active = true;
          p.age = 0;
          p.life = burst ? 0.55 + Math.random() * 0.25 : 0.34 + Math.random() * 0.16;
          p.vx = (Math.random() - 0.5) * (burst ? 5.2 : 1.8);
          p.vy = (burst ? 2.4 : 0.8) + Math.random() * (burst ? 2.8 : 1.1);
          p.vz = (Math.random() - 0.5) * (burst ? 4.0 : 1.5);
          p.mesh.position.set(x, y + 0.25, z);
          p.mesh.scale.setScalar(burst ? 0.95 : 0.5);
          p.mesh.visible = true;
          spawned++;
          if (spawned >= count) break;
        }
      }
    };

    // Razor-sharp infinite-resolution stylized desert sky dome + 3D cartoon clouds (instant on Frame 1!)
    const skyRadius = isSmartTv ? 155 : 210;
    const skyRig = createStylizedDesertSkyDome(skyRadius, isSmartTv);
    scene.add(skyRig.group);

    let loadedAssets: WildWestAssetLibrary = {
      buildings: {},
      cityPortal: null,
      partyDecora: null,
      cacti: [],
      barrel: null,
      buggy: null,
      wheel: null,
      mineBuggy: null,
      woodBox: null,
      rocks: [],
      tree: null,
      cowboyTemplate: null,
      isLoaded: false,
    };

    // Build initial world immediately (procedural fallback), then hot-swap with real .3ds once loaded!
    let world = buildWildWestCourseWorld(levelRef.current, loadedAssets, westMats, isSmartTv);
    scene.add(world.group);
    worldRef.current = world;

    const rebuildCourse = (nextLevel: WildWestLevel) => {
      if (worldRef.current) {
        scene.remove(worldRef.current.group);
        worldRef.current.dispose();
      }
      world = buildWildWestCourseWorld(nextLevel, loadedAssets, westMats, isSmartTv);
      scene.add(world.group);
      worldRef.current = world;
    };
    rebuildCourseRef.current = rebuildCourse;

    let disposed = false;

    // Async load public/oeste/Wild+West.3ds
    loadWildWestAssetLibrary().then((lib) => {
      if (disposed) return;
      loadedAssets = lib;

      rebuildCourse(levelRef.current);
      setAssetsReady(true);

      if (!isSoftwareGl) {
        try {
          renderer.compile(scene, camera);
        } catch {
          // Non-fatal on restricted TV drivers
        }
      }
    });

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
      if (container) applyResize(container.clientWidth, container.clientHeight);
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

    const _camDesiredPos = new THREE.Vector3();
    const _camTarget = new THREE.Vector3();
    const _camLookSmooth = new THREE.Vector3(0, 1.4, -14);

    let lastHudPushPerf = 0;
    let rafId = 0;
    let syncTimerId = 0;
    let prevPerf = performance.now();

    const triggerJump = (racer: RacerRuntime) => {
      if (!racer.grounded) return;
      racer.vy = 11.8;
      racer.grounded = false;
      racer.duckTimer = 0;
      spawnDust(racer.x, racer.y, racer.z, 3);
      if (racer.id === 1) soundFx.playFunnyJumpP1();
      else soundFx.playFunnyJumpP2();
    };

    const applyObstacleBonk = (racer: RacerRuntime, isTnt = false) => {
      racer.bonkTimer = 0.38;
      racer.invulnTimer = 1.2;
      racer.vy = isTnt ? 7.6 : 6.0;
      racer.grounded = false;
      racer.stars = Math.max(0, racer.stars - 1);
      soundFx.playObstacleBonk();
      spawnDust(racer.x, racer.y + 0.6, racer.z, isTnt ? 9 : 5, isTnt);
      if (isTnt) {
        showCallout('💥 ¡BOOM DINAMITA!', 850);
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
          target.jumpEdgeCooldown = 0.34;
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
          racer.jumpEdgeCooldown = 0.34;
        }

        if (actions.includes('DUCK') && racer.grounded) {
          racer.duckTimer = Math.max(racer.duckTimer, 0.58);
        }

        if (actions.includes('RUN_IN_PLACE')) {
          racer.boostTimer = Math.max(racer.boostTimer, 0.32);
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
      const targetX = WEST_LANE_X[racer.laneIdx] + sameLaneOffset;
      racer.x = THREE.MathUtils.damp(racer.x, targetX, 11, dt);

      if (phaseRef.current === 'PLAYING' && !racer.finished) {
        let forwardSpeed = world.levelConfig.baseSpeed;
        if (racer.boostTimer > 0) forwardSpeed = world.levelConfig.boostSpeed;
        if (racer.bonkTimer > 0) forwardSpeed = -2.4;

        racer.z -= forwardSpeed * dt;
        racer.runCycle += dt * (racer.boostTimer > 0 ? 18 : 13);

        if (racer.grounded) {
          racer.dustSpawnAccum += dt * (racer.boostTimer > 0 ? 11 : 4.2);
          if (racer.dustSpawnAccum >= 1) {
            racer.dustSpawnAccum = 0;
            spawnDust(racer.x, racer.y, racer.z, 1);
          }
        }

        // Gravity & flat desert road floor
        racer.vy -= 27.5 * dt;
        racer.y += racer.vy * dt;
        if (racer.y <= 0) {
          racer.y = 0;
          racer.vy = 0;
          racer.grounded = true;
        }

        // Frontier Checkpoints
        for (const cp of world.checkpoints) {
          if (racer.z <= cp.z && cp.z < racer.lastCheckpointZ) {
            racer.lastCheckpointZ = cp.z;
            soundFx.playBoostPad();
            showCallout(cp.label, 1100);
          }
        }

        // Horseshoe Turbo Pads
        for (let i = 0; i < world.boostPads.length; i++) {
          const pad = world.boostPads[i];
          if (
            Math.abs(racer.x - pad.x) < pad.radius &&
            Math.abs(racer.z - pad.z) < pad.radius &&
            racer.grounded
          ) {
            if (racer.lastPadIdx !== i || racer.boostTimer < 0.8) {
              racer.lastPadIdx = i;
              racer.boostTimer = 1.65;
              soundFx.playBoostPad();
              spawnDust(racer.x, racer.y, racer.z, 4);
              showCallout('⚡ ¡GALOPE TURBO!', 900);
            }
          }
        }

        // Obstacles Collision (Cactus, TNT Barrels, Saloon Signs, Wagons/Mine Carts)
        if (racer.invulnTimer <= 0) {
          for (const h of world.hazards) {
            if (Math.abs(racer.z - h.z) < h.halfDepth) {
              if (h.kind === 'cactus-jump') {
                if (racer.y < 0.68) {
                  applyObstacleBonk(racer, false);
                  break;
                }
              } else if (h.kind === 'tnt-jump') {
                if (racer.y < 0.72) {
                  applyObstacleBonk(racer, true);
                  break;
                }
              } else if (h.kind === 'saloon-duck') {
                if (racer.duckTimer <= 0 && racer.y < 2.2) {
                  applyObstacleBonk(racer, false);
                  break;
                }
              } else if (h.kind === 'wagon-dodge') {
                let hitLane = false;
                for (const bLane of h.lanes) {
                  if (Math.abs(racer.x - WEST_LANE_X[bLane]) < 1.05 && racer.y < 2.4) {
                    hitLane = true;
                    break;
                  }
                }
                if (hitLane) {
                  applyObstacleBonk(racer, false);
                  break;
                }
              }
            }
          }
        }

        // Rolling Tumbleweeds Collision
        if (racer.invulnTimer <= 0) {
          for (const tw of world.tumbleweeds) {
            const dz = Math.abs(racer.z - tw.z);
            const dx = Math.abs(racer.x - tw.mesh.position.x);
            if (dz < 0.72 && dx < 0.82 && racer.y < 0.62) {
              applyObstacleBonk(racer, false);
              break;
            }
          }
        }

        // Collectible Golden Sheriff Stars
        for (const st of world.stars) {
          if (st.collectedByP1 || st.collectedByP2) continue;
          const dx = racer.x - st.x;
          const dy = racer.y + 0.9 - st.y;
          const dz = racer.z - st.z;
          if (dx * dx + dy * dy + dz * dz < 1.85) {
            if (racer.id === 1) st.collectedByP1 = true;
            else st.collectedByP2 = true;
            st.mesh.visible = false;
            racer.stars += 1;
            soundFx.playCoinCollect();
            spawnDust(st.x, st.y - 0.3, st.z, 2);
          }
        }

        // Finish Archway Check
        if (racer.z <= world.finishZ) {
          racer.finished = true;
          racer.finishTimeMs = performance.now() - raceStartPerfRef.current;
          soundFx.playRoundFinish();
          spawnDust(racer.x, racer.y + 0.8, racer.z, 8, true);
        }
      } else if (phaseRef.current === 'READY' || phaseRef.current === 'COUNTDOWN') {
        racer.runCycle += dt * 4.5;
      } else if (phaseRef.current === 'FINISHED') {
        racer.runCycle += dt * 6;
      }

      // Sync 3D Character Rig
      rig.root.position.set(racer.x, racer.y, racer.z);
      rig.shadow.visible = true;
      rig.shadow.position.y = -racer.y + 0.03;
      rig.shadow.scale.setScalar(Math.max(0.42, 1.0 - racer.y * 0.12));

      const targetScaleY =
        racer.duckTimer > 0
          ? 0.5
          : !racer.grounded
            ? 1.12
            : 1.0 + Math.abs(Math.sin(racer.runCycle)) * 0.05;
      const targetScaleXZ = racer.duckTimer > 0 ? 1.28 : !racer.grounded ? 0.92 : 1.0;

      rig.bodyGroup.scale.y = THREE.MathUtils.damp(rig.bodyGroup.scale.y, targetScaleY, 16, dt);
      rig.bodyGroup.scale.x = THREE.MathUtils.damp(rig.bodyGroup.scale.x, targetScaleXZ, 16, dt);
      rig.bodyGroup.scale.z = THREE.MathUtils.damp(rig.bodyGroup.scale.z, targetScaleXZ, 16, dt);

      const desiredRotY =
        phaseRef.current === 'READY' || phaseRef.current === 'FINISHED'
          ? Math.sin(elapsedSec * 3.2) * 0.22
          : Math.PI - (racer.x - targetX) * 0.18;

      rig.bodyGroup.rotation.y = THREE.MathUtils.damp(rig.bodyGroup.rotation.y, desiredRotY, 11, dt);
      rig.bodyGroup.rotation.x =
        racer.bonkTimer > 0 ? -0.45 : phaseRef.current === 'PLAYING' ? 0.14 : 0;
      rig.bodyGroup.position.y =
        (racer.duckTimer > 0 ? 0.52 : 0.96) +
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
          showCallout('🤠 ¡ARRE VAQUERO!', 950);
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

        // Rubber-band safety so 2nd player stays cleanly in frame
        if (phaseRef.current === 'PLAYING' && !r1.finished && !r2.finished) {
          const leader = r1.z <= r2.z ? r1 : r2;
          const trailer = r1.z <= r2.z ? r2 : r1;
          if (trailer.z - leader.z > 14.5) {
            trailer.z = leader.z + 9.0;
            trailer.invulnTimer = Math.max(trailer.invulnTimer, 0.9);
            spawnDust(trailer.x, trailer.y + 0.4, trailer.z, 3);
          }
        }
      }

      // Distance culling & obstacle animations (tight frustum window on Smart TV!)
      const cullZ = isSolo ? r1.z : Math.min(r1.z, r2.z);
      const trailCullZ = isSolo ? r1.z : Math.max(r1.z, r2.z);
      const minVisZ = cullZ - (isSmartTv ? 135 : 185);
      const maxVisZ = trailCullZ + 16;

      for (const prop of world.sceneryProps) {
        const inRange = prop.z <= maxVisZ + 14 && prop.z >= minVisZ - 14;
        if (prop.obj.visible !== inRange) prop.obj.visible = inRange;
      }

      // Animate rigged Tiny Cowboys only when inside visible camera range (zero off-screen CPU cost on TV!)
      const cowboyMaxZ = maxVisZ + 18;
      const cowboyMinZ = minVisZ - 18;
      for (const cb of world.cowboys) {
        const inRange = cb.z <= cowboyMaxZ && cb.z >= cowboyMinZ;
        if (cb.pose !== 'driver' && cb.root.visible !== inRange) {
          cb.root.visible = inRange;
        }
        if (inRange) {
          updateTinyCowboyPose(cb, elapsedSec);
        }
      }

      for (const h of world.hazards) {
        // Slowly roll dynamic wagons forward once player approaches within 52m
        if (
          phaseRef.current === 'PLAYING' &&
          h.moveSpeed &&
          h.moveSpeed > 0 &&
          cullZ - h.z < 52 &&
          h.z < h.baseZ + 18
        ) {
          h.z += h.moveSpeed * dt;
          h.mesh.position.z = h.z;
          if (h.wheels) {
            for (const w of h.wheels) {
              w.rotation.x += h.moveSpeed * dt * 1.9;
            }
          }
        }

        const inRange = h.z <= maxVisZ && h.z >= minVisZ;
        if (h.mesh.visible !== inRange) h.mesh.visible = inRange;

        if (inRange) {
          if (h.sparks) {
            const flicker = 0.75 + Math.abs(Math.sin(elapsedSec * 22 + h.baseZ)) * 0.65;
            for (const sp of h.sparks) {
              sp.scale.setScalar(flicker);
              sp.rotation.y = elapsedSec * 7;
            }
          }
          if (h.swingBoard) {
            h.swingBoard.rotation.x = Math.sin(elapsedSec * 2.4 + h.baseZ * 0.2) * 0.08;
          }
        }
      }

      for (const tw of world.tumbleweeds) {
        const inRange = tw.z <= maxVisZ && tw.z >= minVisZ;
        if (tw.mesh.visible !== inRange) tw.mesh.visible = inRange;
        if (inRange) {
          const prevX = tw.mesh.position.x;
          const nextX = tw.baseX + Math.sin(elapsedSec * tw.speed + tw.phase) * tw.amplitude;
          tw.mesh.position.x = nextX;
          tw.mesh.position.y = Math.abs(Math.sin(elapsedSec * tw.speed * 2.2 + tw.phase)) * 0.22;
          tw.mesh.rotation.z -= (nextX - prevX) * 1.65;
          tw.mesh.rotation.x += dt * 1.4;
        }
      }

      for (const st of world.stars) {
        const collected = st.collectedByP1 || st.collectedByP2;
        const inRange = !collected && st.z <= maxVisZ && st.z >= minVisZ;
        if (st.mesh.visible !== inRange) st.mesh.visible = inRange;
        if (inRange) {
          st.mesh.rotation.y = elapsedSec * 2.8 + st.z * 0.12;
          st.mesh.position.y = st.y + Math.sin(elapsedSec * 3.6 + st.z) * 0.12;
        }
      }

      for (const pad of world.boostPads) {
        const inRange = pad.z <= maxVisZ && pad.z >= minVisZ;
        if (pad.mesh.visible !== inRange) pad.mesh.visible = inRange;
      }

      world.finishStar.rotation.y = elapsedSec * 1.9;

      // Update dust particles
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
        p.mesh.scale.setScalar(0.55 + t * 1.2);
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
          setWinnerId(r1.stars >= r2.stars ? 1 : 2);
        } else {
          setWinnerId(r1.finished ? 1 : 2);
        }

        if (!recordedFinishRef.current) {
          recordedFinishRef.current = true;
          const totalScore = isSolo ? r1.stars + 15 : Math.max(r1.stars, r2.stars) + 15;
          const res = recordMokoGameResult({
            game: 'wild-west-run-3d',
            score: totalScore,
            playerCount: playerCountRef.current,
          });
          setUnlockedBadge(res.newlyUnlocked[0]?.title ?? null);
        }
      }

      // Camera Rig: 3rd-person chase OR immersive 1st-person eye-level straight down Main Street
      const isFirstPerson = cameraModeRef.current === 'first-person';
      const hideSoloAvatar = isFirstPerson && isSolo && phaseRef.current !== 'FINISHED';
      blueRig.root.visible = !hideSoloAvatar;

      const leadZ = isSolo ? r1.z : Math.min(r1.z, r2.z);
      const trailZ = isSolo ? r1.z : Math.max(r1.z, r2.z);
      const zGap = Math.max(0, trailZ - leadZ);
      const extraBack = isSolo ? 0 : Math.min(4.8, zGap * 0.46);
      const avgX = isSolo ? r1.x : (r1.x + r2.x) * 0.5;
      const leadY = Math.max(0, Math.min(4.2, isSolo ? r1.y : (r1.y + r2.y) * 0.5));

      let targetFov: number;
      if (isFirstPerson && phaseRef.current !== 'FINISHED') {
        if (isSolo) {
          const headBob =
            phaseRef.current === 'PLAYING' && r1.grounded && r1.duckTimer <= 0
              ? Math.abs(Math.sin(r1.runCycle)) * 0.08
              : 0;
          const eyeHeight = (r1.duckTimer > 0 ? 0.72 : 1.54) + headBob;
          const eyeY = r1.y + eyeHeight;
          _camDesiredPos.set(r1.x, eyeY, r1.z - 0.18);
          camera.position.lerp(_camDesiredPos, 1 - Math.exp(-15.0 * dt));

          _camTarget.set(r1.x * 0.92, eyeY - 0.14, r1.z - 24.0);
          _camLookSmooth.lerp(_camTarget, 1 - Math.exp(-16.0 * dt));
        } else {
          const avgDuck = r1.duckTimer > 0 && r2.duckTimer > 0 ? 0.9 : 1.72;
          const eyeY = leadY + avgDuck;
          _camDesiredPos.set(avgX * 0.7, eyeY, leadZ + 2.2 + extraBack * 0.55);
          camera.position.lerp(_camDesiredPos, 1 - Math.exp(-11.0 * dt));

          _camTarget.set(avgX * 0.5, eyeY - 0.12, leadZ - 24.0);
          _camLookSmooth.lerp(_camTarget, 1 - Math.exp(-12.0 * dt));
        }
        camera.lookAt(_camLookSmooth);

        const fpBaseFov = currentAspect < 1 ? 80 : 72;
        targetFov =
          r1.boostTimer > 0 || (!isSolo && r2.boostTimer > 0) ? fpBaseFov + 10 : fpBaseFov;
      } else {
        _camDesiredPos.set(avgX * 0.48, leadY + 4.15 + extraBack * 0.2, leadZ + 8.1 + extraBack);
        camera.position.lerp(_camDesiredPos, 1 - Math.exp(-6.2 * dt));

        _camTarget.set(avgX * 0.35, leadY + 1.45, leadZ - 16.0);
        _camLookSmooth.lerp(_camTarget, 1 - Math.exp(-7.8 * dt));
        camera.lookAt(_camLookSmooth);

        const baseFov = currentAspect < 1 ? 66 : 55;
        targetFov = r1.boostTimer > 0 || (!isSolo && r2.boostTimer > 0) ? baseFov + 7 : baseFov;
      }

      if (Math.abs(camera.fov - targetFov) > 0.1) {
        camera.fov = THREE.MathUtils.damp(camera.fov, targetFov, 7, dt);
        camera.updateProjectionMatrix();
      }

      // Keep stylized desert sky dome centered on camera & gently drift 3D cartoon clouds
      skyRig.group.position.copy(camera.position);
      skyRig.clouds.rotation.y += dt * 0.008;

      if (cfg.shadows) {
        sunLight.position.set(avgX + 18, leadY + 28, leadZ + 16);
        sunLight.target.position.set(avgX, leadY, leadZ - 12);
      }

      // Throttled HUD sync (~12Hz)
      if (now - lastHudPushPerf > 85) {
        lastHudPushPerf = now;
        setHudStarsP1((prev) => (prev === r1.stars ? prev : r1.stars));
        setHudStarsP2((prev) => (prev === r2.stars ? prev : r2.stars));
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

      if (isSoftwareGl) afterDraw(tick);
      else rafId = requestAnimationFrame(tick);
    };

    if (isSoftwareGl) tick();
    else rafId = requestAnimationFrame(tick);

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
      disposeBlueHat();
      disposeRedHat();
      blueRig.dispose();
      redRig.dispose();
      world.dispose();
      skyRig.dispose();
      dustGeo.dispose();
      westMats.dispose();
      charMats.dispose();
      envTarget?.dispose();
      pmremGenerator?.dispose();
      renderer.dispose();
      try {
        renderer.forceContextLoss();
      } catch {
        // Ignore if already lost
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
          ? 'relative w-full h-full overflow-hidden bg-[#d98a4a] select-none'
          : 'relative w-full aspect-video min-h-[380px] max-h-[78vh] rounded-3xl overflow-hidden border-4 border-amber-200/40 bg-[#d98a4a] shadow-2xl select-none'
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
        {/* Top-Left: Sheriff Star Counters */}
        <div className="flex items-center gap-2 sm:gap-3">
          <div className="flex items-center gap-2 bg-[#7c2d12] border-4 border-amber-300 rounded-2xl px-2.5 py-1.5 shadow-[0_5px_0_rgba(15,23,42,0.4)]">
            <div className="scale-75 -my-2 -mx-1.5">
              <BlueHudHead />
            </div>
            <span className="font-display font-mono tabular-nums text-2xl sm:text-3xl font-extrabold text-amber-200 pr-1">
              {hudStarsP1}
            </span>
          </div>

          {playerCount === 2 && (
            <div className="flex items-center gap-2 bg-[#991b1b] border-4 border-amber-300 rounded-2xl px-2.5 py-1.5 shadow-[0_5px_0_rgba(15,23,42,0.4)]">
              <div className="scale-75 -my-2 -mx-1.5">
                <RedHudHead />
              </div>
              <span className="font-display font-mono tabular-nums text-2xl sm:text-3xl font-extrabold text-amber-200 pr-1">
                {hudStarsP2}
              </span>
            </div>
          )}
        </div>

        {/* Top-Center: Level + Stopwatch + Live 1P/3P Camera Switch */}
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-2.5 bg-[#451a03] border-4 border-amber-300 rounded-full px-4 py-1.5 shadow-[0_5px_0_rgba(15,23,42,0.4)]">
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

          {phase === 'PLAYING' && (
            <button
              type="button"
              onClick={toggleCameraMode}
              title="Cambiar cámara 1ª / 3ª persona (tecla V)"
              className="pointer-events-auto flex items-center gap-1.5 bg-[#78350f] hover:bg-[#92400e] border-4 border-amber-300 rounded-full px-3 py-1.5 text-xs sm:text-sm font-extrabold text-amber-100 shadow-[0_5px_0_rgba(15,23,42,0.4)] cursor-pointer whitespace-nowrap"
            >
              <Camera className="w-4 h-4 shrink-0" />
              <span>{cameraMode === 'first-person' ? '1ª Pers' : '3ª Pers'}</span>
            </button>
          )}
        </div>

        {/* Top-Right: Course Progress Bar to Western Town Finish */}
        <div className="hidden sm:flex items-center gap-1.5 bg-[#451a03] border-4 border-amber-300 rounded-full p-1.5 shadow-[0_5px_0_rgba(15,23,42,0.4)]">
          <div className="w-32 md:w-44 h-5 rounded-full bg-slate-950 overflow-hidden p-0.5">
            <div
              className="h-full rounded-full bg-gradient-to-r from-amber-300 to-orange-500 transition-[width] duration-75"
              style={{ width: `${Math.max(4, Math.round(hudProgressPct))}%` }}
            />
          </div>
          <span className="text-lg pr-1" aria-hidden="true">
            🏁
          </span>
        </div>
      </div>

      {/* Big On-Screen Obstacle Cue Cards */}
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

      {/* Brief Boost / Checkpoint / TNT Callout */}
      {phase === 'PLAYING' && calloutText && !cueP1 && !cueP2 && (
        <div className="pointer-events-none absolute top-24 left-1/2 -translate-x-1/2 z-15">
          <div
            className={`px-6 py-2.5 rounded-2xl border-4 border-white font-display text-xl sm:text-2xl font-black shadow-[0_6px_0_rgba(15,23,42,0.35)] ${
              isSpeedBoosted ? 'bg-amber-500 text-slate-950' : 'bg-[#7c2d12] text-amber-100'
            }`}
          >
            {calloutText}
          </div>
        </div>
      )}

      {/* 3-2-1 Countdown Overlay */}
      {phase === 'COUNTDOWN' && (
        <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center">
          <div className="px-10 py-6 rounded-[36px] bg-amber-400 border-[6px] border-white shadow-[0_12px_0_#78350f] text-slate-950 font-display text-7xl sm:text-8xl font-black">
            {countdownNum}
          </div>
        </div>
      )}

      {/* Bottom Controls only in non-TV embedded mode */}
      {!fullscreenLayout && (
        <div className="pointer-events-none absolute bottom-3 left-3 sm:bottom-4 sm:left-5 z-10 flex items-center gap-2">
          <div
            className={`flex items-center gap-2 border-4 border-amber-300 rounded-2xl px-3.5 py-1.5 shadow-[0_5px_0_rgba(15,23,42,0.4)] transition-transform duration-150 ${
              isSpeedBoosted ? 'bg-amber-500 scale-110 text-slate-950' : 'bg-[#451a03]/95 text-white'
            }`}
          >
            <span className="text-xl leading-none" aria-hidden="true">
              🤠
            </span>
            <div className="leading-tight">
              <div className="font-display text-xs sm:text-sm font-black tracking-wider">
                LEJANO OESTE 3D
              </div>
              <div className="text-[10px] font-bold text-amber-300">
                {isSpeedBoosted ? '¡GALOPE TURBO!' : 'Cactus · TNT · Saloon · Carretas'}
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
            className="h-9 px-2.5 rounded-xl bg-violet-600 hover:bg-violet-500 border-2 border-white text-white text-xs font-extrabold cursor-pointer"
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

      {/* Start Overlay (Opaque solid Western card, zero backdrop-blur) */}
      {phase === 'READY' && (
        <div className="absolute inset-0 z-20 bg-slate-950/65 flex items-center justify-center p-4">
          <div className="bg-[#FFF6E5] border-4 border-amber-400 rounded-3xl p-5 sm:p-7 max-w-lg w-full text-center space-y-4 shadow-[0_12px_0_rgba(69,26,3,0.65)]">
            <div className="text-xs font-extrabold tracking-wide text-amber-900">
              {cameraMode === 'first-person'
                ? '1ª Persona · Línea Recta · ~1 Minuto'
                : '3ª Persona · Línea Recta · ~1 Minuto'}
              {!assetsReady && ' · Cargando decorado 3D…'}
            </div>
            <h2 className="font-display text-2xl sm:text-3xl font-extrabold text-amber-950 leading-tight">
              🤠 Speed Run · Lejano Oeste 3D
            </h2>
            <p className="text-xs sm:text-sm text-amber-900/90 font-medium leading-relaxed">
              {WILD_WEST_LEVELS[level].subtitle}
            </p>

            {/* Level selector */}
            <div className="grid grid-cols-3 gap-2 p-1.5 bg-amber-100 border-2 border-amber-300 rounded-2xl">
              {([1, 2, 3] as const).map((lvl) => (
                <button
                  key={lvl}
                  type="button"
                  onClick={() => handleSelectLevel(lvl)}
                  className={`py-2 px-1.5 rounded-xl text-xs sm:text-sm font-extrabold transition-colors cursor-pointer ${
                    level === lvl
                      ? 'bg-[#b45309] text-white shadow'
                      : 'text-amber-950 hover:bg-white/80'
                  }`}
                >
                  <div>Nivel {lvl}</div>
                  <div className="text-[10px] opacity-85 font-bold">
                    {lvl === 1 ? 'Forastero' : lvl === 2 ? 'Vaquero' : 'Sheriff'}
                  </div>
                </button>
              ))}
            </div>

            {/* 1 or 2 Players Switch */}
            <div className="grid grid-cols-2 gap-2 p-1.5 bg-orange-100 border-2 border-orange-300 rounded-2xl">
              <button
                type="button"
                onClick={() => onPlayerCountChange(1)}
                className={`py-2.5 rounded-xl text-xs sm:text-sm font-extrabold transition-colors cursor-pointer ${
                  playerCount === 1
                    ? 'bg-[#0055FF] text-white shadow'
                    : 'text-slate-700 hover:bg-white/75'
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
                    : 'text-slate-700 hover:bg-white/75'
                }`}
              >
                2 Niños (Azul vs Rojo)
              </button>
            </div>

            {/* Camera perspective selector (1st & 3rd person) */}
            <div className="grid grid-cols-2 gap-2 p-1.5 bg-stone-200 border-2 border-stone-300 rounded-2xl">
              <button
                type="button"
                onClick={() => handleSelectCameraMode('third-person')}
                className={`py-2.5 px-2 rounded-xl text-xs sm:text-sm font-extrabold transition-colors cursor-pointer ${
                  cameraMode === 'third-person'
                    ? 'bg-[#451a03] text-amber-200 shadow'
                    : 'text-stone-700 hover:bg-white/75'
                }`}
              >
                🎥 3ª Persona
              </button>
              <button
                type="button"
                onClick={() => handleSelectCameraMode('first-person')}
                className={`py-2.5 px-2 rounded-xl text-xs sm:text-sm font-extrabold transition-colors cursor-pointer ${
                  cameraMode === 'first-person'
                    ? 'bg-amber-600 text-white shadow'
                    : 'text-stone-700 hover:bg-white/75'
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
              ¡EMPEZAR EN EL OESTE! 🤠
            </button>
          </div>
        </div>
      )}

      {/* Finish Podium Overlay (standalone mode) */}
      {phase === 'FINISHED' && !onGameStateChange && (
        <div className="absolute inset-0 z-20 bg-slate-950/70 flex items-center justify-center p-4">
          <div className="bg-[#FFF6E5] border-4 border-amber-400 rounded-3xl p-6 sm:p-8 max-w-md w-full text-center space-y-4 shadow-[0_12px_0_rgba(69,26,3,0.65)]">
            <div className="text-4xl">🤠🏆</div>
            <h2 className="font-display text-2xl sm:text-3xl font-extrabold text-amber-950">
              {playerCount === 1
                ? `¡Pueblo del Oeste superado!`
                : winnerId === 1
                  ? '¡Sheriff Azul gana el duelo!'
                  : '¡Sheriff Rojo gana el duelo!'}
            </h2>
            <p className="font-mono tabular-nums text-sm font-bold text-amber-900">
              Nivel {level} · Tiempo: {formatRaceTime(finishElapsedMs)}
            </p>

            {unlockedBadge && (
              <div className="bg-amber-400/25 border-2 border-amber-500 rounded-2xl px-3 py-2 text-xs font-extrabold text-amber-900">
                🏅 ¡Nuevo logro desbloqueado: {unlockedBadge}!
              </div>
            )}

            {playerCount === 1 ? (
              <div className="bg-[#7c2d12] text-amber-100 rounded-2xl p-4 border-2 border-amber-300">
                <div className="text-xs font-bold opacity-90">Estrellas de Sheriff</div>
                <div className="font-mono tabular-nums text-4xl font-extrabold">
                  {hudStarsP1} ⭐
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-3 pt-1">
                <div className="bg-[#0055FF] text-white rounded-2xl p-3 border-2 border-white">
                  <div className="text-xs font-bold opacity-90">🔵 Azul</div>
                  <div className="font-mono tabular-nums text-3xl font-extrabold">
                    {hudStarsP1} ⭐
                  </div>
                </div>
                <div className="bg-[#F03A17] text-white rounded-2xl p-3 border-2 border-white">
                  <div className="text-xs font-bold opacity-90">🔴 Rojo</div>
                  <div className="font-mono tabular-nums text-3xl font-extrabold">
                    {hudStarsP2} ⭐
                  </div>
                </div>
              </div>
            )}

            <div className="flex flex-col gap-2.5">
              {level < 3 && (
                <button
                  type="button"
                  onClick={() => startRace((level + 1) as WildWestLevel)}
                  className="w-full h-14 rounded-2xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-display text-lg font-extrabold border-4 border-white shadow-[0_5px_0_#065f46] transition-all cursor-pointer"
                >
                  ¡SIGUIENTE: NIVEL {level + 1}! 🐎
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
