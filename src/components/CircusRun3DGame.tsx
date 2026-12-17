import { useCallback, useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Eye,
  Flag,
  Flame,
  Hand,
  Monitor,
  MoveHorizontal,
  Play,
  RotateCcw,
  Sparkles,
  Target,
  Trees,
  Tv,
  Video,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { soundFx } from '../audio/soundEffects';
import { BlueHudHead } from '../assets/jumpContest';
import { useRemoteGameCommands } from '../hooks/useRemoteGameCommands';
import {
  loadBizarreCircusEnvironment,
  type BizarreCircusEnvRig,
} from '../three/circusRun/bizarreCircusLoader';
import { CircusAudioEngine } from '../three/circusRun/circusAudio';
import {
  buildCircusOutdoorExtensions,
  type CircusOutdoorExtensions,
} from '../three/circusRun/circusOutdoor3d';
import {
  buildCircusWorld,
  type CircusObstacleKind,
  type CircusWorld,
} from '../three/circusRun/circusWorld3d';
import {
  buildCanTossBoothRig,
  type CanTossBoothRig,
} from '../three/circusRun/canTossBooth3d';
import {
  loadFruzerCircusEnvironment,
  type FruzerCircusEnvRig,
} from '../three/circusRun/fruzerCircusLoader';
import {
  loadKnifeThrowShowAssets,
  type KnifeThrowShowRig,
} from '../three/circusRun/knifeThrowShowLoader';
import {
  loadPomniBossModel,
  type PomniBossRig,
} from '../three/circusRun/pomniLoader';
import {
  loadSkyDomeEnvironment,
  type SkyDomeRig,
} from '../three/circusRun/skyDomeLoader';
import type { GameStateSnapshot, TelemetryPacket } from '../types/game';
import { StabilizedHandChannel } from '../utils/handSkeleton';
import { registerMemoryCleanup } from '../utils/memoryCleanup';
import { recordMokoGameResult } from '../utils/mokoProgress';
import { liveTelemetryBus } from '../utils/telemetryBus';
import {
  computeCappedRenderSize,
  createSafeWebGLRenderer,
  getGraphicsQuality,
  getMaxTextureAnisotropy,
  getThreeRenderConfig,
  isSmartTvBrowser,
  setGraphicsQuality,
  type GraphicsQualityMode,
} from '../utils/tvPerformance';

export type CircusVariant = 'classic' | 'bizarre-corridor';

interface CircusRun3DGameProps {
  telemetryP1: TelemetryPacket | null;
  telemetryP2?: TelemetryPacket | null;
  playerCount: 1 | 2;
  onPlayerCountChange: (count: 1 | 2) => void;
  onGameStateChange?: (snapshot: GameStateSnapshot) => void;
  initialCircusVariant?: CircusVariant;
  externalPaused?: boolean;
  fullscreenLayout?: boolean;
}

type CircusPhase = 'READY' | 'COUNTDOWN' | 'PLAYING' | 'FINISHED';
type PlayMode = 'interactive' | 'youtube-auto';

export type CircusAct =
  | 'TENT_RUN'
  | 'BOSS_PIE_BATTLE'
  | 'BOSS_EXPLODE'
  | 'CANNON_LOAD'
  | 'CANNON_FLY'
  | 'OUTDOOR_MENAGERIE'
  | 'TRAMPOLINE_LAUNCH'
  | 'SKY_TIGHTROPE'
  | 'CLOWN_PUSH_FALL'
  | 'BIZARRE_CIRCUS_360';

type CircusCue =
  | 'NONE'
  | 'JUMP'
  | 'DUCK'
  | 'LEFT'
  | 'RIGHT'
  | 'LOOK_BACK'
  | 'PIE_BATTLE'
  | 'CANNON_LOAD'
  | 'CANNON_FLY'
  | 'ANIMAL_GLANCE'
  | 'CAN_TOSS'
  | 'TRAMPOLINE'
  | 'SKY_TIGHTROPE'
  | 'CLOWN_PUSH_FALL'
  | 'BIZARRE_360';

const CIRCUS_TOTAL_METERS = 1000;
const LANE_X = [-2.5, 0, 2.5] as const;

// Act durations (seconds)
const ACT_DURATIONS: Record<CircusAct, number> = {
  TENT_RUN: 45.2, // Punchy Act 1: clown chase -> ball chase -> more obstacles -> Giant Boss!
  BOSS_PIE_BATTLE: 28.0, // Ends immediately when Pomni HP reaches 0!
  BOSS_EXPLODE: 4.2,
  CANNON_LOAD: 4.2,
  CANNON_FLY: 10.6, // Extended aerial sky-ring flight!
  OUTDOOR_MENAGERIE: 79.5,
  TRAMPOLINE_LAUNCH: 35.0, // Completes early as soon as multi-jump bar hits 100% + mega-leap!
  SKY_TIGHTROPE: 18.0,
  CLOWN_PUSH_FALL: 3.4,
  BIZARRE_CIRCUS_360: 12.5,
};

const ACT_PROGRESS_BANDS: Record<CircusAct, [number, number]> = {
  TENT_RUN: [0, 390],
  BOSS_PIE_BATTLE: [390, 470],
  BOSS_EXPLODE: [470, 490],
  CANNON_LOAD: [490, 510],
  CANNON_FLY: [510, 585],
  OUTDOOR_MENAGERIE: [585, 765],
  TRAMPOLINE_LAUNCH: [765, 815],
  SKY_TIGHTROPE: [815, 920],
  CLOWN_PUSH_FALL: [920, 940],
  BIZARRE_CIRCUS_360: [940, 1000],
};

const ACT_LABELS: Record<CircusAct, string> = {
  TENT_RUN: 'Acto 1 · Gran Carpa',
  BOSS_PIE_BATTLE: 'Acto 2 · Batalla de Tartas',
  BOSS_EXPLODE: 'Acto 2 · ¡Pomni Derrotada!',
  CANNON_LOAD: 'Acto 3 · Cañón Humano',
  CANNON_FLY: 'Acto 3 · Salida de la Carpa',
  OUTDOOR_MENAGERIE: 'Acto 4 · Jaulas de Animales',
  TRAMPOLINE_LAUNCH: 'Acto 5 · Colchoneta Gigante',
  SKY_TIGHTROPE: 'Acto 6 · Cuerda en las Nubes',
  CLOWN_PUSH_FALL: 'Acto 7 · ¡Emboscada del Payaso!',
  BIZARRE_CIRCUS_360: 'Acto 7 · El Circo Bizarro 360°',
};

const REAR_LOOK_EVENTS = [
  {
    id: 'rear-clown-1',
    startSec: 11.5,
    endSec: 15.0,
    kind: 'clown' as const,
    banner: '¡MIRA ATRÁS! · ¡PAYASO EN MONOCICLO!',
    voice: '¡Ojo! ¡Mira atrás! ¡Un payaso en monociclo te persigue!',
  },
  {
    id: 'rear-ball-1',
    startSec: 24.0,
    endSec: 27.5,
    kind: 'cannonball' as const,
    banner: '¡MIRA ATRÁS! · ¡BOLA GIGANTE DE CIRCO!',
    voice: '¡Cuidado atrás! ¡Viene una bola gigante de circo rodando!',
  },
];

const FRUZER_TOUR_HIGHLIGHTS: Array<{
  id: string;
  startSec: number;
  endSec: number;
  banner: string;
  voice: string;
}> = [
  {
    id: 'fruzer-central-entry',
    startSec: 2.0,
    endSec: 6.2,
    banner: '🎪 ¡GRAN AVENIDA DE LA FERIA DEL CIRCO!',
    voice: '¡Recorremos la gran avenida entre el tren y el castillo inflable!',
  },
  {
    id: 'fruzer-east-plaza',
    startSec: 9.0,
    endSec: 13.0,
    banner: '☕ ¡PLAZA DEL ESTE!',
    voice: '¡Giramos por la plaza del este!',
  },
  {
    id: 'fruzer-stalls-ferris',
    startSec: 36.0,
    endSec: 40.5,
    banner: '🎡 ¡PUESTOS DE FERIA Y GRAN NORIA!',
    voice: '¡Mira qué ambiente entre los puestos de feria y la gran noria!',
  },
  {
    id: 'fruzer-swinging-chairs',
    startSec: 45.0,
    endSec: 50.5,
    banner: '🎠 ¡CALLE DE LAS SILLAS VOLADORAS!',
    voice: '¡Paseamos por la calle exterior junto a las sillas voladoras iluminadas!',
  },
  {
    id: 'fruzer-approach-booth',
    startSec: 53.5,
    endSec: 57.5,
    banner: '🎯 ¡HACIA EL PUESTO DE CHAMBOULE TOUT!',
    voice: '¡Allí delante está la caseta fija para lanzar pelotas a las tazas!',
  },
];

const KNIFE_THROW_SEQUENCE: Array<{
  cmd: 'LEFT' | 'RIGHT' | 'DUCK';
  aimWorldX: number;
  aimWorldY: number;
  banner: string;
  voice: string;
}> = [
  {
    cmd: 'LEFT',
    aimWorldX: -0.35,
    aimWorldY: 1.48,
    banner: '🗡️ ¡CUCHILLO! · ¡IZQUIERDA!',
    voice: '¡Izquierda!',
  },
  {
    cmd: 'RIGHT',
    aimWorldX: 0.35,
    aimWorldY: 1.48,
    banner: '🗡️ ¡CUCHILLO! · ¡DERECHA!',
    voice: '¡Derecha!',
  },
  {
    cmd: 'LEFT',
    aimWorldX: -0.32,
    aimWorldY: 1.48,
    banner: '🗡️ ¡CUCHILLO! · ¡IZQUIERDA!',
    voice: '¡Izquierda!',
  },
  {
    cmd: 'DUCK',
    aimWorldX: 0,
    aimWorldY: 1.62,
    banner: '🗡️ ¡CUCHILLO ALTO! · ¡AGÁCHATE!',
    voice: '¡Agáchate!',
  },
  {
    cmd: 'RIGHT',
    aimWorldX: 0.32,
    aimWorldY: 1.48,
    banner: '🗡️ ¡ÚLTIMO CUCHILLO! · ¡DERECHA!',
    voice: '¡Derecha!',
  },
];

/**
 * Detects real T-pose ("brazos en cruz") from the 11-point compact mobile pose skeleton:
 * [0:nose, 1:lShoulder, 2:rShoulder, 3:lElbow, 4:rElbow, 5:lWrist, 6:rWrist, ...]
 */
function detectArmsCrossPose(pkt: TelemetryPacket | null): boolean {
  if (!pkt) return false;
  const actions = pkt.activeActions ?? [];
  if (actions.includes('HANDS_UP') || actions.includes('FREEZE')) return true;
  const sk = pkt.skeleton;
  if (!sk || sk.length < 7) return false;

  const lSh = sk[1];
  const rSh = sk[2];
  const lWr = sk[5];
  const rWr = sk[6];
  if (!lSh || !rSh || !lWr || !rWr) return false;
  if (lSh.v < 0.3 || rSh.v < 0.3 || lWr.v < 0.3 || rWr.v < 0.3) return false;

  const shoulderSpan = Math.max(0.08, Math.abs(lSh.x - rSh.x));
  const wristSpan = Math.abs(lWr.x - rWr.x);
  const avgShY = (lSh.y + rSh.y) * 0.5;
  const lLevel = Math.abs(lWr.y - avgShY) < shoulderSpan * 0.95;
  const rLevel = Math.abs(rWr.y - avgShY) < shoulderSpan * 0.95;

  return wristSpan > shoulderSpan * 1.75 && lLevel && rLevel;
}

export function CircusRun3DGame({
  telemetryP1,
  onGameStateChange,
  initialCircusVariant = 'classic',
  externalPaused = false,
  fullscreenLayout = false,
}: CircusRun3DGameProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);

  const [phase, setPhase] = useState<CircusPhase>('READY');
  const [playMode, setPlayMode] = useState<PlayMode>('youtube-auto');
  const [circusVariant, setCircusVariant] = useState<CircusVariant>(initialCircusVariant);
  const [graphicsQuality, setGraphicsQualityState] = useState<GraphicsQualityMode>(() =>
    getGraphicsQuality(),
  );
  const [voiceEnabled, setVoiceEnabled] = useState(true);
  const [countdownNum, setCountdownNum] = useState(3);
  const [pomniReady, setPomniReady] = useState(false);
  const [bizarreReady, setBizarreReady] = useState(false);
  const [fruzerReady, setFruzerReady] = useState(false);
  const [bizarreDeg, setBizarreDeg] = useState(0);
  const isAutoTvDevice = isSmartTvBrowser();

  const [currentAct, setCurrentAct] = useState<CircusAct>('TENT_RUN');
  const [meters, setMeters] = useState(0);
  const [dodges, setDodges] = useState(0);
  const [totalObstacles, setTotalObstacles] = useState(0);
  const [combo, setCombo] = useState(0);
  const [bossHp, setBossHp] = useState(100);
  const [piesHit, setPiesHit] = useState(0);
  const [canBallsUsed, setCanBallsUsed] = useState(0);
  const [trampolineChargePct, setTrampolineChargePct] = useState(0);
  const [trampolineJumps, setTrampolineJumps] = useState(0);
  const [altitudeM, setAltitudeM] = useState(0);
  const [activeCue, setActiveCue] = useState<CircusCue>('NONE');
  const [specialBanner, setSpecialBanner] = useState<string | null>(null);
  const [balanceMeter, setBalanceMeter] = useState(0);
  const [armsCrossOk, setArmsCrossOk] = useState(false);
  const [cannonCountdown, setCannonCountdown] = useState<number | null>(null);
  const [flashKind, setFlashKind] = useState<'none' | 'good' | 'bonk' | 'boom' | 'cream'>('none');
  const [contextLost, setContextLost] = useState(false);
  const [webglError, setWebglError] = useState<string | null>(null);

  const phaseRef = useRef<CircusPhase>('READY');
  const playModeRef = useRef<PlayMode>(playMode);
  const circusVariantRef = useRef<CircusVariant>(circusVariant);
  const externalPausedRef = useRef(externalPaused);
  const telemetryP1Ref = useRef<TelemetryPacket | null>(
    telemetryP1 ?? liveTelemetryBus.getLatest(1),
  );
  const onGameStateRef = useRef(onGameStateChange);
  const audioRef = useRef<CircusAudioEngine | null>(null);

  // Act state-machine refs
  const actRef = useRef<CircusAct>('TENT_RUN');
  const actTimeRef = useRef(0);
  const pendingStartActRef = useRef<CircusAct>('TENT_RUN');
  const pendingStartTimeRef = useRef(0);
  const actJustEnteredRef = useRef(true);

  const bossHpRef = useRef(100);
  const piesHitRef = useRef(0);
  const countdownStartRef = useRef(0);
  const lastCountdownBeepRef = useRef(4);
  const dodgesRef = useRef(0);
  const totalObsRef = useRef(0);
  const comboRef = useRef(0);
  const recordedFinishRef = useRef(false);
  const manualQueueRef = useRef<Array<'JUMP' | 'DUCK' | 'LEFT' | 'RIGHT' | 'THROW_PIE'>>([]);
  const keysHeldRef = useRef<{ left: boolean; right: boolean }>({ left: false, right: false });
  const pointerPosRef = useRef<{ x: number; y: number; active: boolean }>({
    x: 0,
    y: 1.75,
    active: false,
  });
  const lastJumpSeqRef = useRef<number | null>(null);
  const triggeredEventsRef = useRef<Set<string>>(new Set());
  const handChannelRef = useRef(new StabilizedHandChannel());

  phaseRef.current = phase;
  playModeRef.current = playMode;
  circusVariantRef.current = circusVariant;
  externalPausedRef.current = externalPaused;
  if (telemetryP1) telemetryP1Ref.current = telemetryP1;
  onGameStateRef.current = onGameStateChange;

  useEffect(() => {
    setCircusVariant(initialCircusVariant);
  }, [initialCircusVariant]);

  const handleSelectQuality = useCallback((mode: GraphicsQualityMode) => {
    setGraphicsQuality(mode);
    setGraphicsQualityState(mode);
  }, []);

  useEffect(() => {
    if (!specialBanner) return;
    const timerId = window.setTimeout(() => {
      setSpecialBanner(null);
    }, 1600);
    return () => window.clearTimeout(timerId);
  }, [specialBanner]);

  const triggerFlash = useCallback(
    (kind: 'good' | 'bonk' | 'boom' | 'cream', ms = 220) => {
      setFlashKind(kind);
      window.setTimeout(() => {
        setFlashKind((cur) => (cur === kind ? 'none' : cur));
      }, ms);
    },
    [],
  );

  useEffect(() => {
    const engine = new CircusAudioEngine();
    engine.setMuted(soundFx.isMuted());
    engine.setVoiceEnabled(voiceEnabled);
    audioRef.current = engine;
    const unsubMute = soundFx.onMuteChange((m) => engine.setMuted(m));
    return () => {
      unsubMute();
      engine.dispose();
      audioRef.current = null;
    };
  }, []);

  useEffect(() => {
    audioRef.current?.setVoiceEnabled(voiceEnabled);
  }, [voiceEnabled]);

  useEffect(() => {
    if (externalPaused) {
      audioRef.current?.stopMusic();
    } else if (phase === 'PLAYING') {
      audioRef.current?.startMusic();
    }
  }, [externalPaused, phase]);

  // Subscribe to live mobile motion telemetry
  useEffect(() => {
    return liveTelemetryBus.subscribeTelemetry((pkt) => {
      if (pkt.playerSlot === 2) return;
      telemetryP1Ref.current = pkt;
      if (typeof pkt.jumpSeq === 'number') {
        if (
          !externalPausedRef.current &&
          lastJumpSeqRef.current !== null &&
          pkt.jumpSeq > lastJumpSeqRef.current &&
          phaseRef.current === 'PLAYING'
        ) {
          manualQueueRef.current.push('JUMP');
        }
        lastJumpSeqRef.current = pkt.jumpSeq;
      }
    });
  }, []);

  const startCircusRun = useCallback((startAct: CircusAct = 'TENT_RUN', startSec = 0) => {
    audioRef.current?.unlock();
    pendingStartActRef.current = startAct;
    pendingStartTimeRef.current = startSec;
    actRef.current = startAct;
    actTimeRef.current = startSec;
    actJustEnteredRef.current = true;
    handChannelRef.current.reset();

    bossHpRef.current = 100;
    piesHitRef.current = 0;
    dodgesRef.current = 0;
    totalObsRef.current = 0;
    comboRef.current = 0;
    recordedFinishRef.current = false;
    manualQueueRef.current = [];
    triggeredEventsRef.current = new Set();

    setCurrentAct(startAct);
    setMeters(ACT_PROGRESS_BANDS[startAct][0]);
    setBossHp(100);
    setPiesHit(0);
    setCanBallsUsed(0);
    setTrampolineChargePct(0);
    setTrampolineJumps(0);
    setBizarreDeg(0);
    setAltitudeM(startAct === 'SKY_TIGHTROPE' || startAct === 'CLOWN_PUSH_FALL' ? 36 : 0);
    setDodges(0);
    setTotalObstacles(0);
    setCombo(0);
    setActiveCue('NONE');
    setSpecialBanner(null);
    setBalanceMeter(0);
    setArmsCrossOk(false);
    setCannonCountdown(null);

    countdownStartRef.current = performance.now();
    lastCountdownBeepRef.current = 4;
    setCountdownNum(3);
    phaseRef.current = 'COUNTDOWN';
    setPhase('COUNTDOWN');
    audioRef.current?.speak(
      circusVariantRef.current === 'bizarre-corridor'
        ? '¡Bienvenidos al Circo Bizarro! Tres, dos, uno.'
        : '¡Bienvenidos al Gran Circo Loco! Tres, dos, uno.',
      true,
    );
  }, []);

  useRemoteGameCommands({
    onStartGame: () => {
      if (phaseRef.current === 'READY' || phaseRef.current === 'FINISHED') {
        startCircusRun('TENT_RUN', 0);
      }
    },
  });

  // Keyboard controls for PC testing & interactive play
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'ArrowLeft' || e.code === 'KeyA') keysHeldRef.current.left = true;
      if (e.code === 'ArrowRight' || e.code === 'KeyD') keysHeldRef.current.right = true;
      if (e.repeat) return;

      if (e.code === 'Enter' && (phaseRef.current === 'READY' || phaseRef.current === 'FINISHED')) {
        e.preventDefault();
        startCircusRun('TENT_RUN', 0);
        return;
      }
      if (phaseRef.current !== 'PLAYING' || externalPausedRef.current) return;
      if (e.code === 'Space' || e.code === 'ArrowUp' || e.code === 'KeyW') {
        e.preventDefault();
        if (actRef.current === 'BOSS_PIE_BATTLE' || actRef.current === 'OUTDOOR_MENAGERIE') {
          manualQueueRef.current.push('THROW_PIE');
        } else {
          manualQueueRef.current.push('JUMP');
        }
      } else if (e.code === 'ArrowDown' || e.code === 'KeyS') {
        e.preventDefault();
        manualQueueRef.current.push('DUCK');
      } else if (e.code === 'ArrowLeft' || e.code === 'KeyA') {
        e.preventDefault();
        manualQueueRef.current.push('LEFT');
      } else if (e.code === 'ArrowRight' || e.code === 'KeyD') {
        e.preventDefault();
        manualQueueRef.current.push('RIGHT');
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'ArrowLeft' || e.code === 'KeyA') keysHeldRef.current.left = false;
      if (e.code === 'ArrowRight' || e.code === 'KeyD') keysHeldRef.current.right = false;
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [startCircusRun]);

  // Publish state snapshot to TV & Mobile controller
  useEffect(() => {
    onGameStateRef.current?.({
      game: circusVariant === 'bizarre-corridor' ? 'circus-bizarre-3d' : 'circus-run-3d',
      status: phase,
      countdownSec: phase === 'COUNTDOWN' ? countdownNum : undefined,
      jumps: dodges,
      remainingSec: Math.max(0, Math.round((1 - meters / CIRCUS_TOTAL_METERS) * 180)),
      durationSec: 180,
      playerCount: 1,
      playMode,
    });
  }, [phase, countdownNum, dodges, meters, circusVariant, playMode]);

  // ---------------------------------------------------------------------------
  // Main Three.js 6-Act Circus Engine
  // ---------------------------------------------------------------------------
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const cfg = getThreeRenderConfig();
    const lowMemoryTv = cfg.isTv || cfg.isSoftwareGl || cfg.tier === 'tv-low';
    const isUltra4k = !lowMemoryTv && cfg.tier === 'high';

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = createSafeWebGLRenderer({
        alpha: false,
        stencil: false,
        antialias: cfg.antialias,
        powerPreference: lowMemoryTv ? 'low-power' : 'high-performance',
      });
    } catch {
      setWebglError('Tu navegador o Smart TV no soporta gráficos 3D WebGL.');
      return;
    }

    renderer.setPixelRatio(cfg.pixelRatio);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = isUltra4k ? THREE.ACESFilmicToneMapping : THREE.NoToneMapping;
    renderer.toneMappingExposure = isUltra4k ? 0.82 : 1.0;
    renderer.shadowMap.enabled = false;

    const rawW = Math.max(container.clientWidth, 320);
    const rawH = Math.max(container.clientHeight, 240);
    const sized = computeCappedRenderSize(rawW, rawH, cfg.maxInternalWidth, cfg.maxInternalHeight);
    renderer.setSize(sized.width, sized.height, false);
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.display = 'block';
    container.appendChild(renderer.domElement);

    const onContextLost = (ev: Event) => {
      ev.preventDefault();
      setContextLost(true);
    };
    const onContextRestored = () => setContextLost(false);
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', onContextRestored);

    const scene = new THREE.Scene();
    const tentBgColor = new THREE.Color(0x38bdf8);
    const outdoorSkyColor = new THREE.Color(0x60a5fa);
    const fruzerSkyColor = new THREE.Color(0x74b9f7);
    const bizarreSkyColor = new THREE.Color(0x2e1065);
    const corridorSkyColor = new THREE.Color(0x5b21b6);
    const tentFogColor = new THREE.Color(0xfef3c7);
    const outdoorFogColor = new THREE.Color(0xbae6fd);
    const fruzerFogColor = new THREE.Color(0xa8d8fc);
    const bizarreFogColor = new THREE.Color(0x4c1d95);
    const corridorFogColor = new THREE.Color(0x7c3aed);
    scene.background = tentBgColor.clone();
    const sceneFog = new THREE.Fog(tentFogColor.getHex(), 52, 165);
    scene.fog = sceneFog;

    let envTexture: THREE.Texture | null = null;
    if (isUltra4k && cfg.useEnvMap) {
      const pmrem = new THREE.PMREMGenerator(renderer);
      envTexture = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
      scene.environment = envTexture;
      scene.environmentIntensity = 0.16;
      pmrem.dispose();
    }

    const camera = new THREE.PerspectiveCamera(rawW / rawH < 1 ? 76 : 66, rawW / rawH, 0.12, 560);
    camera.position.set(0, 1.72, 0);

    const hemiLight = new THREE.HemisphereLight(0xfffbeb, 0xf59e0b, isUltra4k ? 0.88 : 1.35);
    scene.add(hemiLight);

    const sunLight = new THREE.DirectionalLight(0xffffff, isUltra4k ? 1.12 : 1.65);
    sunLight.position.set(14, 34, 16);
    scene.add(sunLight);

    const fillLight = new THREE.DirectionalLight(0xe0f2fe, 0);
    fillLight.position.set(-32, 26, -24);
    scene.add(fillLight);

    // Optional Post-Processing Composer (MSAA + UnrealBloomPass + ACES OutputPass) in YouTube Ultra 4K
    // High bloom threshold (>1.05) ensures ONLY stage bulbs & neons bloom, never obstacles or main characters.
    let composer: EffectComposer | null = null;
    let bloomPass: UnrealBloomPass | null = null;
    let composerTarget: THREE.WebGLRenderTarget | null = null;
    if (isUltra4k && cfg.bloom) {
      const samples = renderer.capabilities.isWebGL2 ? cfg.msaaSamples : 0;
      composerTarget = new THREE.WebGLRenderTarget(
        Math.max(1, Math.round(sized.width * cfg.pixelRatio)),
        Math.max(1, Math.round(sized.height * cfg.pixelRatio)),
        {
          type: THREE.HalfFloatType,
          samples,
        },
      );
      composer = new EffectComposer(renderer, composerTarget);
      composer.setPixelRatio(cfg.pixelRatio);
      composer.setSize(sized.width, sized.height);
      composer.addPass(new RenderPass(scene, camera));
      bloomPass = new UnrealBloomPass(
        new THREE.Vector2(sized.width, sized.height),
        0.24,
        0.32,
        1.08,
      );
      composer.addPass(bloomPass);
      composer.addPass(new OutputPass());
    }

    const world: CircusWorld = buildCircusWorld(lowMemoryTv);
    const outdoor: CircusOutdoorExtensions = buildCircusOutdoorExtensions(lowMemoryTv);
    scene.add(world.root);
    scene.add(outdoor.pieBattle.root);
    scene.add(outdoor.outdoorRoot);

    // Load public/pomni.glb, public/bizzare_circus_environment.glb & public/chicken-gun-fruzer-circus/source/circus.fbx
    const assetsAbort = new AbortController();
    const maxAnisotropy = getMaxTextureAnisotropy(renderer);
    let pomniRig: PomniBossRig | null = null;
    let bizarreRig: BizarreCircusEnvRig | null = null;
    let fruzerRig: FruzerCircusEnvRig | null = null;
    let skyDomeRig: SkyDomeRig | null = null;
    let knifeShowRig: KnifeThrowShowRig | null = null;
    const canBoothRig: CanTossBoothRig = buildCanTossBoothRig({
      lowMemoryMode: lowMemoryTv,
      anisotropy: maxAnisotropy,
    });
    scene.add(canBoothRig.root);

    setPomniReady(false);
    setBizarreReady(false);
    setFruzerReady(false);

    void loadKnifeThrowShowAssets({
      lowMemoryMode: lowMemoryTv,
      anisotropy: maxAnisotropy,
      signal: assetsAbort.signal,
    })
      .then((rig) => {
        if (disposed || assetsAbort.signal.aborted) {
          rig.dispose();
          return;
        }
        knifeShowRig = rig;
        scene.add(knifeShowRig.throwerStage);
        scene.add(knifeShowRig.wheelStage);
      })
      .catch(() => {
        // Graceful fallback if knife-show GLBs fail
      });

    void loadPomniBossModel({
      lowMemoryMode: lowMemoryTv,
      targetHeight: 11.8,
      anisotropy: maxAnisotropy,
      signal: assetsAbort.signal,
    })
      .then((rig) => {
        if (disposed || assetsAbort.signal.aborted) {
          rig.dispose();
          return;
        }
        pomniRig = rig;
        pomniRig.root.position.set(0, 0, -38);
        pomniRig.root.visible = false;
        world.root.add(pomniRig.root);
        world.frontBossClown.root.visible = false;
        setPomniReady(true);
      })
      .catch(() => {
        // Keep procedural fallback if pomni.glb fails
      });

    void loadBizarreCircusEnvironment({
      lowMemoryMode: lowMemoryTv,
      targetArenaSpan: 68,
      anisotropy: maxAnisotropy,
      signal: assetsAbort.signal,
    })
      .then((env) => {
        if (disposed || assetsAbort.signal.aborted) {
          env.dispose();
          return;
        }
        bizarreRig = env;
        scene.add(bizarreRig.root);
        scene.add(bizarreRig.corridor.root);
        if (actRef.current === 'BIZARRE_CIRCUS_360') {
          bizarreRig.root.visible = true;
        }
        setBizarreReady(true);
      })
      .catch(() => {
        // Graceful fallback if bizarre GLB fails
      });

    void loadFruzerCircusEnvironment({
      lowMemoryMode: lowMemoryTv,
      anisotropy: maxAnisotropy,
      signal: assetsAbort.signal,
    })
      .then((env) => {
        if (disposed || assetsAbort.signal.aborted) {
          env.dispose();
          return;
        }
        fruzerRig = env;
        scene.add(fruzerRig.root);
        // Pre-upload all textures & compile GPU shaders ahead of time so Act 3 -> Act 4 transition never stalls/blacks out!
        const prevBg = scene.background;
        const prevFogNear = sceneFog.near;
        const prevFogFar = sceneFog.far;
        fruzerRig.root.traverse((obj) => {
          if (obj instanceof THREE.Mesh) {
            const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
            for (const m of mats) {
              const mapTex = (m as THREE.MeshLambertMaterial).map;
              if (mapTex) renderer.initTexture(mapTex);
            }
          }
        });
        fruzerRig.root.visible = true;
        fruzerRig.root.position.set(0, 0, 0);
        try {
          renderer.compile(scene, camera);
        } catch {
          // Ignore compile warning on older WebGL drivers
        }
        if (currentEnvMode === 'outdoor') {
          setEnvironmentMode('outdoor');
        } else {
          fruzerRig.root.visible = false;
          scene.background = prevBg;
          sceneFog.near = prevFogNear;
          sceneFog.far = prevFogFar;
        }
        setFruzerReady(true);
      })
      .catch(() => {
        // Graceful procedural fallback if Fruzer FBX fails
      });

    void loadSkyDomeEnvironment({
      lowMemoryMode: lowMemoryTv,
      anisotropy: maxAnisotropy,
      signal: assetsAbort.signal,
    })
      .then((sky) => {
        if (disposed || assetsAbort.signal.aborted) {
          sky.dispose();
          return;
        }
        skyDomeRig = sky;
        scene.add(skyDomeRig.root);
        skyDomeRig.root.traverse((obj) => {
          if (obj instanceof THREE.Mesh) {
            const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
            for (const m of mats) {
              const mapTex = (m as THREE.MeshBasicMaterial).map;
              if (mapTex) renderer.initTexture(mapTex);
            }
          }
        });
        skyDomeRig.root.visible = currentEnvMode === 'outdoor' && Boolean(fruzerRig);
      })
      .catch(() => {
        // Keep solid sky color fallback if sky GLB fails
      });

    const applyResize = (w: number, h: number) => {
      const sw = Math.max(w, 320);
      const sh = Math.max(h, 240);
      camera.aspect = sw / sh;
      camera.updateProjectionMatrix();
      const s = computeCappedRenderSize(sw, sh, cfg.maxInternalWidth, cfg.maxInternalHeight);
      renderer.setSize(s.width, s.height, false);
      if (composer) {
        composer.setPixelRatio(cfg.pixelRatio);
        composer.setSize(s.width, s.height);
      }
      if (bloomPass) {
        bloomPass.resolution.set(s.width, s.height);
      }
    };

    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver((entries) => {
        for (const e of entries) applyResize(e.contentRect.width, e.contentRect.height);
      });
      resizeObserver.observe(container);
    }

    // Runtime loop state
    let disposed = false;
    let rafId = 0;
    let prevPerf = performance.now();
    let lastHudPushPerf = 0;

    let laneIdx: 0 | 1 | 2 = 1;
    let laneX = 0;
    let jumpY = 0;
    let jumpVy = 0;
    let duckTimer = 0;
    let laneCooldown = 0;
    let cameraShake = 0;
    let runCycle = 0;
    let currentCamYaw = 0;
    let currentCamRoll = 0;

    // Obstacles & boss animation
    let throwTimer = 1.4;
    let throwWaveIdx = 0;
    let bossThrowAnimL = 0;
    let bossThrowAnimR = 0;
    let bossHitRecoil = 0;
    let lastSpokenObsId = -1;

    // Pie Battle (Act 2) runtime state
    let pieSpawnTimer = 0.6;
    let pieWaveIdx = 0;
    let autoPieTimer = 1.1;
    let leftGlovePos = { x: -1.1, y: 1.4 };
    let rightGlovePos = { x: 1.1, y: 1.4 };

    // Cannon countdown state
    let lastCannonBeep = 4;

    // Chamboule Tout Booth (Act 4) runtime state
    let canBoothDoneAtSec = -1;
    let canAutoShotTimer = 1.15;

    // Trampoline multi-jump climb (Act 5) runtime state
    let trampPhase: 'approach' | 'jumping' | 'mega_launch' = 'approach';
    let trampCharge = 0; // 0 .. 1
    let trampJumps = 0;
    let trampBounceT = 0; // 0 = crouched on mat, (0..1) = airborne arc
    let trampBounceDur = 0.64;
    let trampPeakY = 4.2;
    let trampPadSquash = 0;
    let trampJumpBuffer = 0;
    let trampPoseCd = 0;
    let trampMegaT = 0;
    let trampAutoWait = 0;

    // Sky tightrope state (Act 6)
    let balanceVal = 0;
    let balanceTickAccum = 0;
    let skyWalkZ = 0;

    // Pre-allocated math helpers (zero GC inside render loop)
    const _lookDir = new THREE.Vector3();
    const _lookTarget = new THREE.Vector3();
    const _customLookTarget = new THREE.Vector3();
    const _trampLookSmooth = new THREE.Vector3(0, 2.2, -14);
    const _boothScenePos = new THREE.Vector3();
    const _tmpLauncherWorld = new THREE.Vector3();
    const _tmpHitWorld = new THREE.Vector3();
    const _poleOffset = new THREE.Vector3();

    const clearTentObstacles = () => {
      for (const o of world.obstacles) {
        o.active = false;
        o.root.visible = false;
      }
    };

    const clearOutdoorObstacles = () => {
      for (const o of outdoor.outdoorObstacles) {
        o.active = false;
        o.root.visible = false;
      }
    };

    const clearPieBattleObjects = () => {
      for (const cp of outdoor.pieBattle.catchPies) {
        cp.active = false;
        cp.root.visible = false;
      }
      for (const tp of outdoor.pieBattle.thrownPies) {
        tp.active = false;
        tp.root.visible = false;
      }
      outdoor.pieBattle.leftGlove.visible = false;
      outdoor.pieBattle.rightGlove.visible = false;
      outdoor.pieBattle.explosion.root.visible = false;
      outdoor.pieBattle.root.visible = false;
    };

    let currentEnvMode: 'tent' | 'bizarre-corridor' | 'outdoor' | 'bizarre' = 'tent';

    const renderFrame = () => {
      if (skyDomeRig && skyDomeRig.root.visible) {
        skyDomeRig.update(camera.position, performance.now() / 1000);
      }
      if (composer) {
        if (bloomPass) {
          const isBizarreEnv =
            currentEnvMode === 'bizarre-corridor' || currentEnvMode === 'bizarre';
          const isFruzerEnv = currentEnvMode === 'outdoor' && Boolean(fruzerRig);
          bloomPass.strength = isBizarreEnv ? 0.38 : isFruzerEnv ? 0.44 : 0.22;
          bloomPass.threshold = isBizarreEnv ? 1.04 : isFruzerEnv ? 1.18 : 1.08;
          bloomPass.radius = isFruzerEnv ? 0.42 : 0.35;
        }
        composer.render();
      } else {
        renderer.render(scene, camera);
      }
    };

    const setEnvironmentMode = (mode: 'tent' | 'bizarre-corridor' | 'outdoor' | 'bizarre') => {
      currentEnvMode = mode;
      const useCorridor = mode === 'bizarre-corridor' && Boolean(bizarreRig);
      const showTent = mode === 'tent' || (mode === 'bizarre-corridor' && !bizarreRig);
      const showOutdoor = mode === 'outdoor';
      const useFruzerOutdoor = showOutdoor && Boolean(fruzerRig);
      const showBizarre = mode === 'bizarre';

      for (const chunk of world.tentChunks) {
        chunk.visible = showTent;
      }
      outdoor.outdoorRoot.visible = showOutdoor;
      outdoor.setProceduralSceneryVisible(showOutdoor && !useFruzerOutdoor);
      if (fruzerRig) {
        fruzerRig.root.visible = useFruzerOutdoor;
      }
      if (skyDomeRig) {
        skyDomeRig.root.visible = useFruzerOutdoor;
      }
      if (bizarreRig) {
        bizarreRig.root.visible = showBizarre;
        bizarreRig.corridor.root.visible = useCorridor;
      }

      if (useFruzerOutdoor) {
        hemiLight.color.setHex(0xe0f2fe);
        hemiLight.groundColor.setHex(0xffdda6);
        hemiLight.intensity = isUltra4k ? 1.58 : 1.92;
        sunLight.color.setHex(0xfff6e0);
        sunLight.intensity = isUltra4k ? 1.65 : 2.15;
        sunLight.position.set(28, 48, 30);
        fillLight.color.setHex(0xe0f2fe);
        fillLight.intensity = isUltra4k ? 0.72 : 0.85;
      } else if (useCorridor) {
        hemiLight.color.setHex(0xfffbeb);
        hemiLight.groundColor.setHex(0xfde68a);
        hemiLight.intensity = isUltra4k ? 1.25 : 1.55;
        sunLight.color.setHex(0xffffff);
        sunLight.intensity = isUltra4k ? 1.35 : 1.75;
        sunLight.position.set(14, 34, 16);
        fillLight.intensity = 0;
      } else {
        hemiLight.color.setHex(0xfffbeb);
        hemiLight.groundColor.setHex(0xf59e0b);
        hemiLight.intensity = isUltra4k ? 0.88 : 1.35;
        sunLight.color.setHex(0xffffff);
        sunLight.intensity = isUltra4k ? 1.12 : 1.65;
        sunLight.position.set(14, 34, 16);
        fillLight.intensity = 0;
      }

      if (useCorridor) {
        (scene.background as THREE.Color).copy(corridorSkyColor);
        sceneFog.color.copy(corridorFogColor);
        sceneFog.near = 75;
        sceneFog.far = 195;
      } else if (showTent) {
        (scene.background as THREE.Color).copy(tentBgColor);
        sceneFog.color.copy(tentFogColor);
        sceneFog.near = 48;
        sceneFog.far = 135;
      } else if (useFruzerOutdoor) {
        (scene.background as THREE.Color).copy(fruzerSkyColor);
        sceneFog.color.copy(fruzerFogColor);
        sceneFog.near = 155;
        sceneFog.far = 420;
      } else if (showOutdoor) {
        (scene.background as THREE.Color).copy(outdoorSkyColor);
        sceneFog.color.copy(outdoorFogColor);
        sceneFog.near = 62;
        sceneFog.far = 195;
      } else {
        (scene.background as THREE.Color).copy(bizarreSkyColor);
        sceneFog.color.copy(bizarreFogColor);
        sceneFog.near = 125;
        sceneFog.far = 320;
      }
    };

    const resetAllStages = () => {
      clearTentObstacles();
      clearOutdoorObstacles();
      clearPieBattleObjects();
      if (pomniRig) pomniRig.root.visible = false;
      world.frontBossClown.root.visible = false;
      world.tightropeStage.root.visible = false;
      world.tightropeStage.balancePole.visible = false;
      world.humanCannon.root.visible = false;
      world.humanCannon.blastFlash.visible = false;
      world.rearChaser.root.visible = false;
      world.finishArch.visible = false;
      outdoor.trampoline.root.visible = false;
      outdoor.skyTightrope.root.visible = false;
      outdoor.skyTightrope.ambushClown.root.visible = false;
      if (knifeShowRig) {
        knifeShowRig.throwerStage.visible = false;
        knifeShowRig.wheelStage.visible = false;
        for (const k of knifeShowRig.flyingKnives) k.visible = false;
      }
      canBoothRig.root.visible = false;
      canBoothRig.reset();
      if (fruzerRig) {
        fruzerRig.root.visible = false;
      }
      if (bizarreRig) {
        bizarreRig.root.visible = false;
        bizarreRig.corridor.root.visible = false;
      }
      for (const r of world.skyRings) {
        r.active = false;
        r.collected = false;
        r.root.visible = false;
      }
    };

    const transitionToAct = (next: CircusAct, startTime = 0) => {
      actRef.current = next;
      actTimeRef.current = startTime;
      actJustEnteredRef.current = true;
      setCurrentAct(next);
    };

    const registerResult = (good: boolean, ox: number, oy: number, oz = -1.8) => {
      totalObsRef.current += 1;
      if (good) {
        dodgesRef.current += 1;
        comboRef.current += 1;
        audioRef.current?.playDodgeSparkle();
        world.spawnConfetti(ox, oy + 0.8, oz, 14);
        triggerFlash('good', 180);
      } else {
        comboRef.current = 0;
        cameraShake = 0.32;
        audioRef.current?.playBonkSplat();
        triggerFlash('bonk', 240);
      }
    };

    const launchThrownPie = (sx: number, sy: number, sz: number) => {
      const slot = outdoor.pieBattle.thrownPies.find((p) => !p.active);
      if (!slot) return;
      slot.active = true;
      slot.t = 0;
      slot.duration = 0.48;
      slot.startX = sx;
      slot.startY = sy;
      slot.startZ = sz;
      slot.targetX = (Math.random() - 0.5) * 1.4;
      slot.targetY = 6.2 + (Math.random() - 0.5) * 1.6;
      slot.targetZ = -19.5;
      slot.root.position.set(sx, sy, sz);
      slot.root.visible = true;
      audioRef.current?.playPieThrow();
    };

    const animateFrontBoss = (
      t: number,
      visible: boolean,
      bossZ: number,
      scaleMult = 1,
      extraSpinY = 0,
    ) => {
      const bobY = Math.abs(Math.sin(t * 4.2)) * 0.45;
      const swayX = Math.sin(t * 1.35) * 1.45 + Math.sin(t * 26) * bossHitRecoil * 0.75;
      const recoilZ = bossHitRecoil * 1.5;

      if (pomniRig) {
        world.frontBossClown.root.visible = false;
        pomniRig.root.visible = visible;
        pomniRig.root.position.set(swayX, bobY, bossZ - recoilZ);
        pomniRig.root.scale.setScalar(scaleMult);
        pomniRig.root.rotation.y = Math.sin(t * 1.5) * 0.16 + extraSpinY;
        pomniRig.root.rotation.x = -bossHitRecoil * 0.25;

        if (pomniRig.spineBone) {
          const rest = pomniRig.restRotations.get(pomniRig.spineBone)!;
          pomniRig.spineBone.rotation.z = rest.z + Math.sin(t * 3.1) * 0.08;
        }
        if (pomniRig.chestBone) {
          const rest = pomniRig.restRotations.get(pomniRig.chestBone)!;
          pomniRig.chestBone.rotation.y = rest.y + Math.sin(t * 2.2) * 0.14;
          pomniRig.chestBone.rotation.x = rest.x + Math.sin(t * 4.2) * 0.05;
        }
        if (pomniRig.leftUpperArm) {
          const rest = pomniRig.restRotations.get(pomniRig.leftUpperArm)!;
          pomniRig.leftUpperArm.rotation.z =
            rest.z - 0.55 + bossThrowAnimL * 1.35 + bossHitRecoil * 0.9 + Math.sin(t * 3.8) * 0.16;
          pomniRig.leftUpperArm.rotation.x = rest.x - bossThrowAnimL * 0.85;
        }
        if (pomniRig.rightUpperArm) {
          const rest = pomniRig.restRotations.get(pomniRig.rightUpperArm)!;
          pomniRig.rightUpperArm.rotation.z =
            rest.z + 0.55 - bossThrowAnimR * 1.35 - bossHitRecoil * 0.9 - Math.sin(t * 3.8) * 0.16;
          pomniRig.rightUpperArm.rotation.x = rest.x - bossThrowAnimR * 0.85;
        }
      } else {
        world.frontBossClown.root.visible = visible;
        world.frontBossClown.root.position.set(swayX, bobY, bossZ - recoilZ);
        world.frontBossClown.root.scale.setScalar(scaleMult);
        world.frontBossClown.root.rotation.y = extraSpinY;
        world.frontBossClown.head.rotation.z = Math.sin(t * 3.1) * 0.14;
        world.frontBossClown.leftArm.rotation.x = -bossThrowAnimL * 1.65 + Math.sin(t * 4) * 0.25;
        world.frontBossClown.rightArm.rotation.x = -bossThrowAnimR * 1.65 - Math.sin(t * 4) * 0.25;
      }
    };

    const tick = () => {
      if (disposed) return;

      const now = performance.now();
      const dt = Math.min(Math.max((now - prevPerf) / 1000, 0.001), 0.05);
      prevPerf = now;

      // Countdown tick
      if (phaseRef.current === 'COUNTDOWN' && !externalPausedRef.current) {
        const cdElapsed = (now - countdownStartRef.current) / 1000;
        const remain = Math.ceil(3 - cdElapsed);
        if (remain <= 0) {
          phaseRef.current = 'PLAYING';
          setPhase('PLAYING');
          resetAllStages();
          laneIdx = 1;
          laneX = 0;
          jumpY = 0;
          jumpVy = 0;
          duckTimer = 0;
          balanceVal = 0;
          currentCamYaw = 0;
          currentCamRoll = 0;
          throwTimer = 1.1;
          lastCannonBeep = 4;
          skyWalkZ = 0;
          transitionToAct(pendingStartActRef.current, pendingStartTimeRef.current);
          audioRef.current?.startMusic();
          audioRef.current?.playClownHonk();
        } else if (remain < lastCountdownBeepRef.current) {
          lastCountdownBeepRef.current = remain;
          setCountdownNum(remain);
          soundFx.playUpcoming();
        }
      }

      // Idle preview before starting
      if (phaseRef.current !== 'PLAYING') {
        const previewBizarre = circusVariantRef.current === 'bizarre-corridor';
        setEnvironmentMode(previewBizarre ? 'bizarre-corridor' : 'tent');
        runCycle += dt * 2.8;
        if (previewBizarre && bizarreRig) {
          const totalSpan = bizarreRig.corridor.chunks.length * bizarreRig.corridor.chunkLength;
          for (const chunk of bizarreRig.corridor.chunks) {
            chunk.position.z += 8.5 * dt;
            if (chunk.position.z > bizarreRig.corridor.chunkLength) chunk.position.z -= totalSpan;
          }
          bizarreRig.updateBulbs(runCycle * 0.6);
        } else {
          const totalSpan = world.tentChunks.length * world.chunkLength;
          for (const chunk of world.tentChunks) {
            chunk.position.z += 8.5 * dt;
            if (chunk.position.z > world.chunkLength) chunk.position.z -= totalSpan;
          }
        }
        animateFrontBoss(runCycle, false, -38);
        camera.position.set(Math.sin(runCycle * 0.5) * 0.4, 1.9, 0);
        camera.lookAt(0, 2.2, -35);
        renderFrame();
        rafId = requestAnimationFrame(tick);
        return;
      }

      if (externalPausedRef.current) {
        renderFrame();
        rafId = requestAnimationFrame(tick);
        return;
      }

      // Advance act clock
      actTimeRef.current += dt;
      const act = actRef.current;
      const actT = actTimeRef.current;
      const justEntered = actJustEnteredRef.current;
      actJustEnteredRef.current = false;

      const isAuto = playModeRef.current === 'youtube-auto';
      const pkt = telemetryP1Ref.current;

      // Process player movement inputs
      laneCooldown = Math.max(0, laneCooldown - dt);
      trampJumpBuffer = Math.max(0, trampJumpBuffer - dt);
      trampPoseCd = Math.max(0, trampPoseCd - dt);
      let manualThrowRequested = false;
      while (manualQueueRef.current.length > 0) {
        const cmd = manualQueueRef.current.shift()!;
        if (cmd === 'THROW_PIE') {
          manualThrowRequested = true;
        } else if (cmd === 'JUMP' && act === 'TRAMPOLINE_LAUNCH') {
          trampJumpBuffer = 0.42;
        } else if (cmd === 'JUMP' && jumpY <= 0.06 && (act === 'TENT_RUN' || act === 'OUTDOOR_MENAGERIE')) {
          jumpVy = 11.4;
          audioRef.current?.playJumpBoing();
        } else if (cmd === 'DUCK' && (act === 'TENT_RUN' || act === 'OUTDOOR_MENAGERIE')) {
          duckTimer = 0.85;
        } else if (cmd === 'LEFT') {
          laneIdx = Math.max(0, laneIdx - 1) as 0 | 1 | 2;
        } else if (cmd === 'RIGHT') {
          laneIdx = Math.min(2, laneIdx + 1) as 0 | 1 | 2;
        }
      }

      const armsCrossNow = isAuto ? true : detectArmsCrossPose(pkt);

      if (!isAuto && pkt && pkt.activeActions && act !== 'BOSS_PIE_BATTLE') {
        if (act === 'TRAMPOLINE_LAUNCH' && pkt.activeActions.includes('JUMP') && trampPoseCd <= 0) {
          trampJumpBuffer = 0.42;
          trampPoseCd = 0.48;
        }
        if (pkt.lane) {
          laneIdx = pkt.lane === 'MOVE_LEFT' ? 0 : pkt.lane === 'MOVE_RIGHT' ? 2 : 1;
        } else if (laneCooldown <= 0) {
          if (pkt.activeActions.includes('MOVE_LEFT')) {
            laneIdx = Math.max(0, laneIdx - 1) as 0 | 1 | 2;
            laneCooldown = 0.34;
          } else if (pkt.activeActions.includes('MOVE_RIGHT')) {
            laneIdx = Math.min(2, laneIdx + 1) as 0 | 1 | 2;
            laneCooldown = 0.34;
          }
        }
        if (pkt.activeActions.includes('DUCK') && (act === 'TENT_RUN' || act === 'OUTDOOR_MENAGERIE')) {
          duckTimer = Math.max(duckTimer, 0.55);
        }
      }

      // Common physics & timers
      if (jumpY > 0 || jumpVy > 0) {
        jumpVy -= 28 * dt;
        jumpY = Math.max(0, jumpY + jumpVy * dt);
        if (jumpY === 0) jumpVy = 0;
      }
      duckTimer = Math.max(0, duckTimer - dt);
      cameraShake = Math.max(0, cameraShake - dt * 1.6);
      bossThrowAnimL = Math.max(0, bossThrowAnimL - dt * 2.5);
      bossThrowAnimR = Math.max(0, bossThrowAnimR - dt * 2.5);
      bossHitRecoil = Math.max(0, bossHitRecoil - dt * 2.6);
      laneX = THREE.MathUtils.damp(laneX, LANE_X[laneIdx], 11, dt);

      // Default camera targets
      let nextCue: CircusCue = 'NONE';
      let targetFov = camera.aspect < 1 ? 76 : 66;
      let camTargetX = laneX;
      let camTargetY = duckTimer > 0 ? 0.72 : 1.72 + jumpY + Math.abs(Math.sin(runCycle)) * 0.1;
      let camTargetZ = 0;
      let lookPitchY = 2.6;
      let camRoll = -(laneX - LANE_X[laneIdx]) * 0.055;
      let wantCamYaw = 0;
      let curAltitudeM = Math.round(jumpY);
      let customLookTarget: THREE.Vector3 | null = null;

      // =========================================================================
      // ACT 1: BIG TOP TENT / BIZARRE CORRIDOR RUN (~90s) + 3 REAR 180° SURPRISES
      // =========================================================================
      if (act === 'TENT_RUN') {
        const useBizarreCorridor = circusVariantRef.current === 'bizarre-corridor';
        if (justEntered) {
          resetAllStages();
          setEnvironmentMode(useBizarreCorridor ? 'bizarre-corridor' : 'tent');
          setSpecialBanner(null);
          audioRef.current?.speak(
            useBizarreCorridor
              ? '¡Corre por el Circo Bizarro y esquiva todos los obstáculos!'
              : '¡Corre por la carpa y esquiva todos los obstáculos!',
            true,
          );
        } else if (useBizarreCorridor && bizarreRig && !bizarreRig.corridor.root.visible) {
          setEnvironmentMode('bizarre-corridor');
        }

        const tentSpeed = actT > 42.8 ? THREE.MathUtils.lerp(22, 0, (actT - 42.8) / 2.4) : actT > 27.5 ? 24 : 21.0;
        runCycle += dt * (tentSpeed > 2 ? 11.5 : 3);
        if (useBizarreCorridor && bizarreRig) {
          const totalSpan = bizarreRig.corridor.chunks.length * bizarreRig.corridor.chunkLength;
          for (const chunk of bizarreRig.corridor.chunks) {
            chunk.position.z += tentSpeed * dt;
            if (chunk.position.z > bizarreRig.corridor.chunkLength) chunk.position.z -= totalSpan;
          }
          bizarreRig.updateBulbs(actT);
        } else {
          const totalSpan = world.tentChunks.length * world.chunkLength;
          for (const chunk of world.tentChunks) {
            chunk.position.z += tentSpeed * dt;
            if (chunk.position.z > world.chunkLength) chunk.position.z -= totalSpan;
          }
        }

        // Keep boss clown completely hidden across the entire initial run until pie battle starts
        animateFrontBoss(actT, false, -38);

        if (actT >= 42.8 && !triggeredEventsRef.current.has('boss-approach')) {
          triggeredEventsRef.current.add('boss-approach');
          clearTentObstacles();
          laneIdx = 1;
          setSpecialBanner('🛑 ¡ALTO! · ¡PREPÁRATE PARA LA BATALLA!');
          audioRef.current?.speak('¡Alto! ¡Prepárate!', true);
        }

        const activeRearEv = REAR_LOOK_EVENTS.find((ev) => actT >= ev.startSec && actT <= ev.endSec);
        const suppressObs =
          actT >= 40.8 ||
          REAR_LOOK_EVENTS.some((ev) => actT >= ev.startSec - 2.1 && actT <= ev.endSec + 0.5);

        if (activeRearEv) {
          if (!triggeredEventsRef.current.has(activeRearEv.id)) {
            triggeredEventsRef.current.add(activeRearEv.id);
            clearTentObstacles();
            laneIdx = 1;
            audioRef.current?.playCameraWhip();
            audioRef.current?.playClownHonk();
            audioRef.current?.speak(activeRearEv.voice, true);
            setSpecialBanner(activeRearEv.banner);
          }
          wantCamYaw = Math.PI;
          world.rearChaser.root.visible = true;
          const localT = (actT - activeRearEv.startSec) / (activeRearEv.endSec - activeRearEv.startSec);
          const isBall = activeRearEv.kind === 'cannonball';
          world.rearChaser.clownGroup.visible = !isBall;
          world.rearChaser.cannonballGroup.visible = isBall;

          const chaserZ = 7.4 - Math.sin(localT * Math.PI) * 3.1;
          world.rearChaser.root.position.set(Math.sin(actT * 6) * 0.45, 0, chaserZ);
          if (isBall) {
            world.rearChaser.cannonballGroup.rotation.x -= dt * 9.5;
            cameraShake = Math.max(cameraShake, 0.08);
          } else {
            world.rearChaser.unicycleWheel.rotation.x -= dt * 13;
            world.rearChaser.clownGroup.position.y = Math.abs(Math.sin(actT * 10)) * 0.22;
          }
        } else {
          world.rearChaser.root.visible = false;
          if (actT < 42.8) setSpecialBanner((c) => (c ? null : c));
        }

        // Spawn circus obstacles
        throwTimer -= dt;
        if (!suppressObs && throwTimer <= 0) {
          throwTimer = actT > 27.5 ? 1.95 : 2.35;
          const seq: CircusObstacleKind[] = [
            'fire-ring',
            'circus-ball',
            'trapeze-bar',
            'cream-pie',
            'fire-ring',
            'cream-pie',
            'trapeze-bar',
            'circus-ball',
          ];
          const kind = seq[throwWaveIdx % seq.length];
          const slot = world.obstacles.find((o) => !o.active && o.kind === kind);
          throwWaveIdx += 1;
          if (slot) {
            slot.active = true;
            slot.resolved = false;
            slot.z = -36;
            slot.startZ = -36;
            slot.speed = actT > 27.5 ? 25.5 : 22.0;
            if (kind === 'circus-ball' || kind === 'cream-pie') {
              const lanes: Array<-1 | 0 | 1> = [0, 1, -1, 0];
              slot.lane = lanes[throwWaveIdx % lanes.length];
              slot.root.position.set(LANE_X[slot.lane + 1], 0, slot.z);
            } else {
              slot.lane = 0;
              slot.root.position.set(0, 0, slot.z);
            }
            slot.root.visible = true;
            if (throwWaveIdx % 2 === 0) bossThrowAnimL = 1;
            else bossThrowAnimR = 1;
            audioRef.current?.playThrowWhoosh();
          }
        }

        // Update active tent obstacles
        let closestObs: (typeof world.obstacles)[number] | null = null;
        for (const o of world.obstacles) {
          if (!o.active) continue;
          o.z += o.speed * dt;
          o.root.position.z = o.z;

          if (o.kind === 'fire-ring') o.spinPart.rotation.x += dt * 7.5;
          else if (o.kind === 'circus-ball') {
            o.spinPart.rotation.x += dt * 6.5;
            o.spinPart.position.y = 1.18 + Math.abs(Math.sin(o.z * 0.24)) * 0.7;
          } else if (o.kind === 'cream-pie') {
            o.spinPart.rotation.z += dt * 8;
          }

          if (!o.resolved && o.z > -28 && o.z < 1.2) {
            if (!closestObs || o.z > closestObs.z) closestObs = o;
          }

          if (isAuto && !o.resolved && o.z > -7.2 && o.z < -2.2) {
            if (o.kind === 'fire-ring' && jumpY <= 0.05) {
              jumpVy = 11.4;
              audioRef.current?.playJumpBoing();
            } else if (o.kind === 'trapeze-bar') {
              duckTimer = Math.max(duckTimer, 0.78);
            } else if (o.kind === 'circus-ball' || o.kind === 'cream-pie') {
              laneIdx = o.lane === 0 ? 0 : o.lane === 1 ? 0 : 2;
            }
          }

          if (!o.resolved && o.z >= -0.6) {
            o.resolved = true;
            if (o.kind === 'fire-ring') registerResult(jumpY > 0.3 || isAuto, laneX, 1.0);
            else if (o.kind === 'trapeze-bar') registerResult(duckTimer > 0 || isAuto, laneX, 1.4);
            else {
              const obsX = LANE_X[o.lane + 1];
              registerResult(Math.abs(laneX - obsX) > 1.35 || isAuto, laneX, 1.2);
            }
          }

          if (o.z > 8) {
            o.active = false;
            o.root.visible = false;
          }
        }

        if (activeRearEv) {
          nextCue = 'LOOK_BACK';
        } else if (closestObs) {
          if (closestObs.kind === 'fire-ring') nextCue = 'JUMP';
          else if (closestObs.kind === 'trapeze-bar') nextCue = 'DUCK';
          else nextCue = closestObs.lane >= 0 ? 'LEFT' : 'RIGHT';

          const obsUid = Math.round(closestObs.startZ * 100 + throwWaveIdx);
          if (closestObs.z > -20 && closestObs.z < -12 && lastSpokenObsId !== obsUid) {
            lastSpokenObsId = obsUid;
            if (nextCue === 'JUMP') audioRef.current?.speak('¡Salta!', false);
            else if (nextCue === 'DUCK') audioRef.current?.speak('¡Agáchate!', false);
            else if (nextCue === 'LEFT') audioRef.current?.speak('¡Izquierda!', false);
            else if (nextCue === 'RIGHT') audioRef.current?.speak('¡Derecha!', false);
          }
        }

        if (actT >= ACT_DURATIONS.TENT_RUN) {
          transitionToAct('BOSS_PIE_BATTLE', 0);
        }
      }

      // =========================================================================
      // ACT 2: BOSS PIE BATTLE (SUPER PORTERO DUAL-GLOVE CATCH & THROW!)
      // =========================================================================
      else if (act === 'BOSS_PIE_BATTLE') {
        const useBizarreCorridor = circusVariantRef.current === 'bizarre-corridor';
        if (justEntered) {
          clearTentObstacles();
          world.rearChaser.root.visible = false;
          setEnvironmentMode(useBizarreCorridor ? 'bizarre-corridor' : 'tent');
          outdoor.pieBattle.root.visible = true;
          outdoor.pieBattle.leftGlove.visible = true;
          outdoor.pieBattle.rightGlove.visible = true;
          outdoor.pieBattle.explosion.root.visible = false;
          bossHpRef.current = 100;
          piesHitRef.current = 0;
          setBossHp(100);
          setPiesHit(0);
          pieSpawnTimer = 0.25;
          autoPieTimer = 1.0;
          laneIdx = 1;
          cameraShake = 0.28;
          audioRef.current?.playClownHonk();
          world.spawnConfetti(0, 5.5, -18, 38);
          setSpecialBanner('🤡 ¡APARECE POMNI GIGANTE! · ¡ATRAPALAS Y LÁNZALE TARTAS!');
          audioRef.current?.speak(
            '¡Cuidado! ¡Ha aparecido Pomni gigante! ¡Toca las tartas con tus manos para lanzárselas!',
            true,
          );
        }
        if (useBizarreCorridor) bizarreRig?.updateBulbs(actT);

        // Pomni Gigante pops onto stage right as the pie battle begins at z = -20!
        const popT = Math.min(1, actT / 0.65);
        const bossEntranceScale =
          popT < 0.72
            ? THREE.MathUtils.lerp(0.06, 1.12, popT / 0.72)
            : THREE.MathUtils.lerp(1.12, 1.0, (popT - 0.72) / 0.28);

        camTargetX = 0;
        camTargetY = 1.85;
        camTargetZ = 0;
        lookPitchY = 4.6;
        camRoll = 0;
        nextCue = 'PIE_BATTLE';
        animateFrontBoss(actT, true, -20, bossEntranceScale);

        // Spawn catchable floating cream pies on the SuperPortero glove plane (z = -2.8)
        pieSpawnTimer -= dt;
        const activeCatchCount = outdoor.pieBattle.catchPies.filter((p) => p.active).length;
        if (pieSpawnTimer <= 0 && activeCatchCount < 2) {
          pieSpawnTimer = 1.15;
          const slot = outdoor.pieBattle.catchPies.find((p) => !p.active);
          if (slot) {
            const presetSpots: Array<[number, number]> = [
              [-1.45, 2.05],
              [1.45, 1.95],
              [-1.15, 1.35],
              [1.2, 2.25],
              [0.0, 2.15],
              [-1.55, 1.75],
              [1.55, 1.45],
            ];
            const [px, py] = presetSpots[pieWaveIdx % presetSpots.length];
            pieWaveIdx += 1;
            slot.active = true;
            slot.age = 0;
            slot.x = px;
            slot.y = py;
            slot.z = -2.8;
            slot.root.position.set(px, py, slot.z);
            slot.root.scale.setScalar(0.1);
            slot.root.visible = true;
          }
        }

        // Compute Left & Right Goalkeeper Glove coordinates (SuperPortero skeleton + mouse + auto-pilot!)
        let targetLX = -1.15;
        let targetLY = 1.35 + Math.sin(actT * 3) * 0.1;
        let targetRX = 1.15;
        let targetRY = 1.35 + Math.cos(actT * 3) * 0.1;

        const firstActivePie = outdoor.pieBattle.catchPies.find((p) => p.active);

        if (isAuto && firstActivePie) {
          autoPieTimer -= dt;
          if (firstActivePie.x < 0) {
            targetLX = firstActivePie.x;
            targetLY = firstActivePie.y;
          } else {
            targetRX = firstActivePie.x;
            targetRY = firstActivePie.y;
          }
        } else if (pkt?.skeleton && pkt.skeleton.length >= 7) {
          // Exact same SuperPortero StabilizedHandChannel mapping!
          const frame = handChannelRef.current.extractRaw(pkt.skeleton, now);
          if (frame.left) {
            const relX = (frame.left.x - frame.shCenterX) * 1.38 + (frame.shCenterX - 0.5) * 0.85;
            targetLX = THREE.MathUtils.clamp(relX * 5.2, -2.0, 2.0);
            targetLY = THREE.MathUtils.clamp(1.65 + (frame.shCenterY - frame.left.y) * 3.4, 0.9, 2.75);
          }
          if (frame.right) {
            const relX = (frame.right.x - frame.shCenterX) * 1.38 + (frame.shCenterX - 0.5) * 0.85;
            targetRX = THREE.MathUtils.clamp(relX * 5.2, -2.0, 2.0);
            targetRY = THREE.MathUtils.clamp(1.65 + (frame.shCenterY - frame.right.y) * 3.4, 0.9, 2.75);
          }
        } else if (pointerPosRef.current.active) {
          // Responsive mouse/touch aiming on PC!
          const px = pointerPosRef.current.x;
          const py = pointerPosRef.current.y;
          if (px < 0) {
            targetLX = px;
            targetLY = py;
          } else {
            targetRX = px;
            targetRY = py;
          }
        }

        leftGlovePos.x = THREE.MathUtils.damp(leftGlovePos.x, targetLX, 14, dt);
        leftGlovePos.y = THREE.MathUtils.damp(leftGlovePos.y, targetLY, 14, dt);
        rightGlovePos.x = THREE.MathUtils.damp(rightGlovePos.x, targetRX, 14, dt);
        rightGlovePos.y = THREE.MathUtils.damp(rightGlovePos.y, targetRY, 14, dt);

        outdoor.pieBattle.leftGlove.position.set(leftGlovePos.x, leftGlovePos.y, -2.65);
        outdoor.pieBattle.rightGlove.position.set(rightGlovePos.x, rightGlovePos.y, -2.65);

        // Animate catchable pies & check glove contact / manual Space / auto throw!
        for (const cp of outdoor.pieBattle.catchPies) {
          if (!cp.active) continue;
          cp.age += dt;
          const popScale = Math.min(1, cp.age * 5.5);
          cp.root.scale.setScalar(popScale);
          cp.ring.rotation.z += dt * 3.2;
          cp.pieBody.position.y = Math.sin(actT * 5 + cp.x) * 0.08;

          const distL = Math.hypot(leftGlovePos.x - cp.x, leftGlovePos.y - cp.y);
          const distR = Math.hypot(rightGlovePos.x - cp.x, rightGlovePos.y - cp.y);
          const touched = distL < 0.72 || distR < 0.72;
          const autoFire = isAuto && cp.age > 0.72 && autoPieTimer <= 0;

          if ((touched && cp.age > 0.22) || manualThrowRequested || autoFire) {
            manualThrowRequested = false;
            autoPieTimer = 1.05;
            cp.active = false;
            cp.root.visible = false;
            launchThrownPie(cp.x, cp.y, cp.z);
          } else if (cp.age > 6.5) {
            cp.active = false;
            cp.root.visible = false;
          }
        }

        // Update flying pies arcing straight into Giant Pomni!
        for (const tp of outdoor.pieBattle.thrownPies) {
          if (!tp.active) continue;
          tp.t += dt;
          const u = Math.min(1, tp.t / tp.duration);
          const arcLift = Math.sin(u * Math.PI) * 3.2;
          tp.root.position.set(
            THREE.MathUtils.lerp(tp.startX, tp.targetX, u),
            THREE.MathUtils.lerp(tp.startY, tp.targetY, u) + arcLift,
            THREE.MathUtils.lerp(tp.startZ, tp.targetZ, u),
          );
          tp.root.rotation.x += dt * 14;
          tp.root.rotation.z += dt * 10;

          if (u >= 1) {
            tp.active = false;
            tp.root.visible = false;
            // SPLAT! Direct hit on Pomni Gigante!
            bossHitRecoil = 1.0;
            cameraShake = 0.25;
            piesHitRef.current += 1;
            dodgesRef.current += 1;
            totalObsRef.current += 1;
            comboRef.current += 1;
            bossHpRef.current = Math.max(0, bossHpRef.current - 13);
            setBossHp(bossHpRef.current);
            setPiesHit(piesHitRef.current);
            audioRef.current?.playPieSplat();
            world.spawnConfetti(tp.targetX, tp.targetY, tp.targetZ + 1.5, 22);
            triggerFlash('cream', 190);

            if (bossHpRef.current <= 0) {
              transitionToAct('BOSS_EXPLODE', 0);
              break;
            }
          }
        }

        // Safety timer so nobody ever gets stuck on TV
        if (actT >= ACT_DURATIONS.BOSS_PIE_BATTLE && bossHpRef.current > 0) {
          bossHpRef.current = 0;
          setBossHp(0);
          transitionToAct('BOSS_EXPLODE', 0);
        }
      }

      // =========================================================================
      // ACT 2B: POMNI BOSS MEGA-EXPLOSION!
      // =========================================================================
      else if (act === 'BOSS_EXPLODE') {
        const useBizarreCorridor = circusVariantRef.current === 'bizarre-corridor';
        if (useBizarreCorridor) bizarreRig?.updateBulbs(actT);
        if (justEntered) {
          setEnvironmentMode(useBizarreCorridor ? 'bizarre-corridor' : 'tent');
          for (const cp of outdoor.pieBattle.catchPies) {
            cp.active = false;
            cp.root.visible = false;
          }
          for (const tp of outdoor.pieBattle.thrownPies) {
            tp.active = false;
            tp.root.visible = false;
          }
          outdoor.pieBattle.leftGlove.visible = false;
          outdoor.pieBattle.rightGlove.visible = false;
          setSpecialBanner('💥 ¡POMNI DERROTADA! · ¡MEGA EXPLOSIÓN DE CONFETI!');
          audioRef.current?.speak('¡Toma ya! ¡Has derrotado a Pomni gigante!', true);
        }

        camTargetX = 0;
        camTargetY = 1.9;
        camTargetZ = 0;
        lookPitchY = 5.2;
        camRoll = 0;

        if (actT < 1.25) {
          // Pre-explosion spin & comical wobble/swell!
          const swell = 1 + (actT / 1.25) * 0.35;
          animateFrontBoss(actT, true, -20, swell, actT * actT * 14);
          cameraShake = 0.16 + (actT / 1.25) * 0.25;
        } else {
          // DETONATE!
          if (!triggeredEventsRef.current.has('boss-boom-detonated')) {
            triggeredEventsRef.current.add('boss-boom-detonated');
            audioRef.current?.playBossExplosion();
            triggerFlash('boom', 420);
            cameraShake = 0.72;
            outdoor.pieBattle.explosion.root.visible = true;
            outdoor.pieBattle.explosion.root.position.set(0, 5.8, -20);
            world.spawnConfetti(0, 6.5, -17, 55);
            world.spawnConfetti(-3, 5.5, -14, 30);
            world.spawnConfetti(3, 5.5, -14, 30);
          }

          // Hide defeated Pomni & expand dramatic 3D cartoon explosion shockwave + flying stars!
          animateFrontBoss(actT, false, -20, 1);
          const boomT = actT - 1.25;
          const boomFrac = Math.min(1, boomT / 2.6);
          const exp = outdoor.pieBattle.explosion;
          exp.shockRing.scale.setScalar(0.8 + boomFrac * 8.5);
          exp.shockRing.rotation.z += dt * 4;
          exp.creamCore.scale.setScalar(Math.max(0.01, (1 - boomFrac) * 4.5));
          exp.creamCore.visible = boomFrac < 0.85;
          exp.stars.forEach((st, idx) => {
            const ang = (idx / exp.stars.length) * Math.PI * 2;
            const r = 1.5 + boomFrac * 18;
            st.position.set(
              Math.cos(ang) * r,
              Math.sin(ang) * r * 0.85 + Math.sin(boomFrac * Math.PI) * 3,
              Math.sin(idx * 2.1) * boomFrac * 8,
            );
            st.rotation.x += dt * 9;
            st.rotation.y += dt * 11;
            st.scale.setScalar(Math.max(0.05, 1.3 - boomFrac * 1.1));
          });
        }

        if (actT >= ACT_DURATIONS.BOSS_EXPLODE) {
          clearPieBattleObjects();
          transitionToAct('CANNON_LOAD', 0);
        }
      }

      // =========================================================================
      // ACT 3A: HUMAN CANNON ROLLS UP & IGNITES FUSE (3-2-1!)
      // =========================================================================
      else if (act === 'CANNON_LOAD') {
        const useBizarreCorridor = circusVariantRef.current === 'bizarre-corridor';
        if (useBizarreCorridor) bizarreRig?.updateBulbs(actT);
        if (justEntered) {
          setEnvironmentMode(useBizarreCorridor ? 'bizarre-corridor' : 'tent');
          animateFrontBoss(actT, false, -38);
          world.rearChaser.root.visible = false;
          world.humanCannon.root.visible = true;
          world.humanCannon.blastFlash.visible = false;
          lastCannonBeep = 4;
          laneIdx = 1;
          setSpecialBanner('💥 ¡AL CAÑÓN HUMANO! · ¡SALIMOS DE LA CARPA!');
          audioRef.current?.playClownHonk();
          audioRef.current?.speak('¡Ahora al cañón humano! ¡Vamos a salir volando fuera de la carpa!', true);
        }

        const frac = Math.min(1, actT / ACT_DURATIONS.CANNON_LOAD);
        const cannonZ = THREE.MathUtils.lerp(-20, -1.2, Math.min(1, frac * 1.55));
        world.humanCannon.root.position.set(0, 0, cannonZ);
        world.humanCannon.fuseSpark.rotation.y += dt * 16;
        world.humanCannon.fuseSpark.scale.setScalar(0.85 + Math.sin(actT * 32) * 0.35);

        if (Math.random() < dt * 14) {
          audioRef.current?.playCannonFuse();
          world.spawnConfetti(0, 3.6, cannonZ + 2.0, 2);
        }
        const rem = Math.ceil(ACT_DURATIONS.CANNON_LOAD - actT);
        if (rem >= 1 && rem <= 3 && rem < lastCannonBeep) {
          lastCannonBeep = rem;
          setCannonCountdown(rem);
          soundFx.playUpcoming();
        }

        const climb = THREE.MathUtils.smoothstep(frac, 0.42, 1.0);
        camTargetX = 0;
        camTargetY = THREE.MathUtils.lerp(1.75, 4.3, climb);
        camTargetZ = THREE.MathUtils.lerp(0, -2.5, climb);
        lookPitchY = THREE.MathUtils.lerp(2.6, 8.8, climb);
        camRoll = 0;
        cameraShake = climb * 0.14;
        targetFov = THREE.MathUtils.lerp(68, 56, climb);
        nextCue = 'CANNON_LOAD';

        if (actT >= ACT_DURATIONS.CANNON_LOAD) {
          transitionToAct('CANNON_FLY', 0);
        }
      }

      // =========================================================================
      // ACT 3B: BLAST OFF THROUGH GOLDEN SKY-RINGS & EXIT OUT OF THE TENT!
      // =========================================================================
      else if (act === 'CANNON_FLY') {
        const frac = Math.min(1, actT / ACT_DURATIONS.CANNON_FLY);

        if (justEntered) {
          setCannonCountdown(null);
          audioRef.current?.playCannonBoom();
          audioRef.current?.speak('¡BUUUM! ¡Atraviesa los aros dorados y sal de la carpa!', true);
          triggerFlash('boom', 350);
          cameraShake = 0.58;
          world.spawnConfetti(0, 5.5, -6, 36);
          setSpecialBanner('🚀 ¡VOLANDO POR LOS AROS FUERA DE LA CARPA!');

          const ringLanes: Array<-1 | 0 | 1> = [0, -1, 1, 0, -1, 0, 1, -1, 1, 0];
          world.skyRings.forEach((ring, idx) => {
            ring.active = true;
            ring.collected = false;
            ring.lane = ringLanes[idx % ringLanes.length];
            ring.z = -28 - idx * 32;
            // Exact height of the parabolic cannon trajectory when this ring reaches z = 0
            const crossFrac = Math.min(1, (-ring.z / 35) / ACT_DURATIONS.CANNON_FLY);
            ring.y = 2.0 + Math.sin(crossFrac * Math.PI) * 6.8;
            ring.root.position.set(LANE_X[ring.lane + 1], ring.y, ring.z);
            ring.root.visible = true;
          });
        }

        // At frac >= 0.82 (~8.7s), burst OUT OF THE TENT directly into the open plaza in front of the Carnival Gate (zero blocking hills!)
        const useBizarreCorridor = circusVariantRef.current === 'bizarre-corridor';
        if (frac < 0.82) {
          setEnvironmentMode(useBizarreCorridor ? 'bizarre-corridor' : 'tent');
          if (useBizarreCorridor && bizarreRig) {
            const totalSpan = bizarreRig.corridor.chunks.length * bizarreRig.corridor.chunkLength;
            for (const chunk of bizarreRig.corridor.chunks) {
              chunk.position.z += 40 * dt;
              if (chunk.position.z > bizarreRig.corridor.chunkLength) chunk.position.z -= totalSpan;
            }
            bizarreRig.updateBulbs(actT);
          } else {
            const totalSpan = world.tentChunks.length * world.chunkLength;
            for (const chunk of world.tentChunks) {
              chunk.position.z += 40 * dt;
              if (chunk.position.z > world.chunkLength) chunk.position.z -= totalSpan;
            }
          }
        } else {
          if (!triggeredEventsRef.current.has('exited-tent-sky')) {
            triggeredEventsRef.current.add('exited-tent-sky');
            setEnvironmentMode('outdoor');
            triggerFlash('good', 220);
            world.spawnConfetti(0, 8, -4, 30);
            setSpecialBanner(
              fruzerRig
                ? '🎪 ¡SALISTE A LA FERIA DEL CIRCO!'
                : '☀️ ¡SALISTE DE LA CARPA! · ¡ZONA EXTERIOR!',
            );
            audioRef.current?.speak(
              fruzerRig
                ? '¡Guau! ¡Salimos fuera directo a la gran feria del circo!'
                : '¡Guau! ¡Salimos fuera de la carpa al cielo abierto!',
              true,
            );
          }
          if (fruzerRig) {
            const swoopU = Math.min(1, (frac - 0.82) / 0.18);
            fruzerRig.applyTourProgress(0);
            fruzerRig.root.rotation.y = 0;
            // Starts at -37m in front of the Carnival Gate (in clear sky ahead of hills/cards at +39.6m) -> smooth entry!
            fruzerRig.root.position.set(0, 0, THREE.MathUtils.lerp(-37, 0, swoopU));
            fruzerRig.updateAnimations(actT);
          } else {
            const outSpan = outdoor.outdoorChunks.length * outdoor.outdoorChunkLength;
            for (const chunk of outdoor.outdoorChunks) {
              chunk.position.z += 36 * dt;
              if (chunk.position.z > outdoor.outdoorChunkLength) chunk.position.z -= outSpan;
            }
          }
        }

        world.humanCannon.root.visible = actT < 1.1;
        world.humanCannon.root.position.z += 38 * dt;
        world.humanCannon.blastFlash.visible = actT < 0.3;

        // Parabolic flight arc lowered cleanly so camera passes directly through the center of every golden sky-ring!
        const arcY = 2.0 + Math.sin(frac * Math.PI) * 6.8;
        camTargetX = laneX;
        camTargetY = arcY;
        lookPitchY = arcY - 0.12;
        targetFov = 84;
        camRoll = -(laneX - LANE_X[laneIdx]) * 0.095;
        curAltitudeM = Math.round(arcY);

        let nextRing: (typeof world.skyRings)[number] | null = null;
        for (const r of world.skyRings) {
          if (!r.active) continue;
          r.z += 35 * dt;
          r.root.position.set(LANE_X[r.lane + 1], r.y, r.z);
          r.root.rotation.z += dt * 2.8;

          if (!r.collected && r.z > -32 && r.z < 1.0) {
            if (!nextRing || r.z > nextRing.z) nextRing = r;
          }
          if (isAuto && !r.collected && r.z > -16 && r.z < -2) {
            laneIdx = (r.lane + 1) as 0 | 1 | 2;
          }
          if (!r.collected && r.z >= -0.8) {
            r.collected = true;
            const ringX = LANE_X[r.lane + 1];
            if (Math.abs(laneX - ringX) < 2.3 || isAuto) {
              dodgesRef.current += 1;
              totalObsRef.current += 1;
              comboRef.current += 1;
              audioRef.current?.playSkyRingChime();
              world.spawnConfetti(laneX, arcY, -2, 22);
              triggerFlash('good', 200);
            }
          }
          if (r.z > 8) {
            r.active = false;
            r.root.visible = false;
          }
        }

        if (nextRing) {
          if (nextRing.lane < 0) nextCue = 'LEFT';
          else if (nextRing.lane > 0) nextCue = 'RIGHT';
          else nextCue = 'CANNON_FLY';
        } else {
          nextCue = 'CANNON_FLY';
        }

        if (actT >= ACT_DURATIONS.CANNON_FLY) {
          for (const r of world.skyRings) {
            r.active = false;
            r.root.visible = false;
          }
          world.humanCannon.root.visible = false;
          transitionToAct('OUTDOOR_MENAGERIE', 0);
        }
      }

      // =========================================================================
      // ACT 4: OUTDOOR FAIRGROUND TOUR + 1ST-PERSON KNIFE DUEL (~7s EARLIER IN EAST PLAZA)
      //        + FAIRGROUND RUN + FIXED CHAMBOULE TOUT BOOTH -> TRAMPOLINE
      // =========================================================================
      else if (act === 'OUTDOOR_MENAGERIE') {
        const T_SPIN1_START = 15.5;
        const T_KNIVES_START = 16.7;
        const KNIFE_SLOT_SEC = 2.2;
        const T_SPIN2_START = T_KNIVES_START + KNIFE_THROW_SEQUENCE.length * KNIFE_SLOT_SEC; // 27.7s
        const T_WHEEL_REVEAL = 28.85;
        const T_WHEEL_EXIT = 32.65;
        const T_CAM_RESUME = 33.95;
        const T_BOOTH_START = 58.95; // 25.0s fairground cruise through Teacup Ave, Stalls & Swinging Chairs!
        const RUN3_DURATION_SEC = 5.6;
        const STOP_KNIFE_FRAC = 0.23; // Spacious East Plaza (clr ~6.1m all around, heading ~0°)
        const EXIT_ADVANCE_FRAC = 0.015;
        const STOP_BOOTH_FRAC = 0.87; // Spacious 12m x 8m Open Plaza right before Clown Mouth!
        const BOOTH_WORLD_X = -2.6;
        const BOOTH_WORLD_Z = -171.5;
        const BOOTH_WORLD_YAW = 0;

        if (justEntered) {
          setEnvironmentMode('outdoor');
          animateFrontBoss(actT, false, -40);
          outdoor.trampoline.root.visible = false;
          outdoor.trampoline.root.position.set(0, 0, 0);
          outdoor.trampoline.padGroup.position.y = 1.1;
          outdoor.skyTightrope.root.visible = false;
          clearOutdoorObstacles();
          if (knifeShowRig) {
            knifeShowRig.throwerStage.visible = false;
            knifeShowRig.wheelStage.visible = false;
            for (const k of knifeShowRig.flyingKnives) k.visible = false;
          }
          canBoothRig.root.visible = false;
          canBoothRig.reset();
          canBoothDoneAtSec = -1;
          canAutoShotTimer = 1.15;
          setCanBallsUsed(0);
          laneIdx = 1;
          if (fruzerRig) {
            fruzerRig.root.position.set(0, 0, 0);
            fruzerRig.applyTourProgress(0);
            fruzerRig.root.rotation.y = 0;
            setSpecialBanner('🎪 ¡PASEO POR LA FERIA DEL CIRCO!');
            audioRef.current?.speak('¡Aterrizaje perfecto! ¡Disfruta del paseo por la feria del circo!', true);
          } else {
            setSpecialBanner('🎪 ¡FERIA DEL CIRCO! · ¡A CORRER!');
            audioRef.current?.speak('¡Aterrizaje perfecto! ¡Recorre la feria del circo!', true);
          }
        }

        const isRunningPart1 = actT < T_SPIN1_START;
        const isSpin1 = actT >= T_SPIN1_START && actT < T_KNIVES_START;
        const isKnifeDuel = actT >= T_KNIVES_START && actT < T_SPIN2_START;
        const isSpin2 = actT >= T_SPIN2_START && actT < T_WHEEL_REVEAL;
        const isWheelReveal = actT >= T_WHEEL_REVEAL && actT < T_WHEEL_EXIT;
        const isWheelExit = actT >= T_WHEEL_EXIT && actT < T_CAM_RESUME;
        const isRunningPart2 = actT >= T_CAM_RESUME && actT < T_BOOTH_START;
        const isBoothReady = actT >= T_BOOTH_START;
        const isRunningPart3 =
          isBoothReady && canBoothDoneAtSec > 0 && actT >= canBoothDoneAtSec;
        const isBoothActive = isBoothReady && !isRunningPart3;

        // Compute fairground travel progress cleanly (freezes during Knife Duel, Wheel & Booth!)
        let travelFrac = STOP_KNIFE_FRAC;
        if (isRunningPart1) {
          const u1 = THREE.MathUtils.clamp(actT / T_SPIN1_START, 0, 1);
          const smoothEnd =
            u1 > 0.88 ? 0.88 + THREE.MathUtils.smoothstep(u1, 0.88, 1.0) * 0.12 : u1;
          travelFrac = STOP_KNIFE_FRAC * THREE.MathUtils.clamp(smoothEnd, 0, 1);
        } else if (isWheelExit) {
          const ex = THREE.MathUtils.clamp(
            (actT - T_WHEEL_EXIT) / (T_CAM_RESUME - T_WHEEL_EXIT),
            0,
            1,
          );
          const smoothEx = ex * ex * (3 - 2 * ex);
          travelFrac = STOP_KNIFE_FRAC + smoothEx * EXIT_ADVANCE_FRAC;
        } else if (isRunningPart2) {
          const u2 = THREE.MathUtils.clamp(
            (actT - T_CAM_RESUME) / (T_BOOTH_START - T_CAM_RESUME),
            0,
            1,
          );
          const eased = u2 < 0.08 ? u2 * u2 * 12.5 : 0.08 + (u2 - 0.08);
          travelFrac = THREE.MathUtils.lerp(
            STOP_KNIFE_FRAC + EXIT_ADVANCE_FRAC,
            STOP_BOOTH_FRAC,
            THREE.MathUtils.clamp(eased, 0, 1),
          );
        } else if (isBoothActive) {
          travelFrac = STOP_BOOTH_FRAC;
        } else if (isRunningPart3) {
          const u3 = THREE.MathUtils.clamp(
            (actT - canBoothDoneAtSec) / RUN3_DURATION_SEC,
            0,
            1,
          );
          travelFrac = THREE.MathUtils.lerp(STOP_BOOTH_FRAC, 1.0, u3);
        }

        const isAnyRunning = isRunningPart1 || isRunningPart2 || isRunningPart3;
        if (isAnyRunning || isWheelExit) {
          runCycle += dt * (isWheelExit ? 6.5 : 11.4);
        }

        let fruzerCurvature = 0;
        let fruzerDistRemaining = 999;
        let curDistMeters = 0;
        if (fruzerRig) {
          fruzerRig.root.position.set(0, 0, 0);
          const pose = fruzerRig.applyTourProgress(travelFrac);
          fruzerCurvature = pose.curvature;
          curDistMeters = pose.distMeters;
          fruzerRig.updateAnimations(actT);
          fruzerDistRemaining = Math.max(0, fruzerRig.tourLengthMeters - pose.distMeters);
        } else {
          if (isAnyRunning) {
            const outSpan = outdoor.outdoorChunks.length * outdoor.outdoorChunkLength;
            for (const chunk of outdoor.outdoorChunks) {
              chunk.position.z += 20.0 * dt;
              if (chunk.position.z > outdoor.outdoorChunkLength) chunk.position.z -= outSpan;
            }
          }
          for (let i = 0; i < outdoor.animalCages.length; i++) {
            const cage = outdoor.animalCages[i];
            const phaseOffset = i * 1.4;
            if (cage.animalKind === 'monkey') {
              cage.animalGroup.position.y = 1.28 + Math.abs(Math.sin(actT * 6.5 + phaseOffset)) * 0.45;
            } else {
              cage.animalGroup.position.y = 1.28 + Math.abs(Math.sin(actT * 3.2 + phaseOffset)) * 0.14;
              cage.animalGroup.rotation.z = Math.sin(actT * 2.8 + phaseOffset) * 0.08;
            }
          }
        }

        // Helper: Keep Chamboule Tout booth 100% bolted to its fixed spacious fairground plaza spot!
        const tourLen = fruzerRig?.tourLengthMeters ?? 433;
        const distToBooth = (STOP_BOOTH_FRAC - travelFrac) * tourLen;
        const distPastBooth = (travelFrac - STOP_BOOTH_FRAC) * tourLen;
        let boothCamYaw = 0;

        if (
          (isRunningPart2 && distToBooth < 30) ||
          isBoothActive ||
          (isRunningPart3 && distPastBooth < 16)
        ) {
          canBoothRig.root.visible = true;
          if (fruzerRig) {
            const sceneBoothYaw = fruzerRig.worldToCameraSpace(
              BOOTH_WORLD_X,
              BOOTH_WORLD_Z,
              BOOTH_WORLD_YAW,
              _boothScenePos,
            );
            canBoothRig.root.position.copy(_boothScenePos);
            canBoothRig.root.rotation.set(0, sceneBoothYaw, 0);
            canBoothRig.boothGroup.position.set(0, 0, 0);
            canBoothRig.root.updateMatrixWorld(true);
            boothCamYaw = Math.atan2(_boothScenePos.x, -_boothScenePos.z);
          } else {
            canBoothRig.root.position.set(-0.35, 0, isBoothActive ? -6.5 : isRunningPart2 ? -6.5 - distToBooth : -6.5 + distPastBooth);
            canBoothRig.root.rotation.set(0, 0, 0);
            canBoothRig.boothGroup.position.set(0, 0, 0);
            canBoothRig.root.updateMatrixWorld(true);
            boothCamYaw = 0;
          }
        } else {
          canBoothRig.root.visible = false;
        }

        // Running Phases (Part 1 -> Knife Duel | Part 2 -> Chamboule Tout | Part 3 -> Trampoline)
        if (isAnyRunning) {
          if (isRunningPart2 && !triggeredEventsRef.current.has('fruzer-resume-cam')) {
            triggeredEventsRef.current.add('fruzer-resume-cam');
            if (currentCamYaw > Math.PI * 1.5) {
              currentCamYaw -= Math.PI * 2;
            }
            laneIdx = 1;
            duckTimer = 0;
            audioRef.current?.playCameraWhip();
            setSpecialBanner('🏃 ¡CAMBIO DE CÁMARA! · ¡SEGUIMOS POR LA FERIA!');
            audioRef.current?.speak('¡Cambio de cámara! ¡Seguimos recorriendo la feria!', true);
          }

          if (isRunningPart3 && !triggeredEventsRef.current.has('fruzer-final-march')) {
            triggeredEventsRef.current.add('fruzer-final-march');
            laneIdx = 1;
            duckTimer = 0;
            audioRef.current?.playCameraWhip();
            setSpecialBanner('🤡 ¡ÚLTIMA RECTA! · ¡CRUZA EL PAYASO HACIA LA COLCHONETA!');
            audioRef.current?.speak('¡Genial! ¡Seguimos la marcha directo hacia la colchoneta gigante!', true);
          }

          if (fruzerRig) {
            const scaledLaneX = laneX * 0.44;
            camTargetX =
              fruzerDistRemaining <= 40
                ? THREE.MathUtils.lerp(
                    scaledLaneX,
                    0,
                    THREE.MathUtils.smoothstep(40 - fruzerDistRemaining, 0, 12),
                  )
                : scaledLaneX;

            if (fruzerDistRemaining <= 9.5 && fruzerDistRemaining >= 4.2) {
              const hopFrac = (9.5 - fruzerDistRemaining) / 5.3;
              camTargetY += Math.sin(hopFrac * Math.PI) * 1.15;
            }

            if (fruzerDistRemaining <= 36) {
              outdoor.trampoline.root.visible = true;
              outdoor.trampoline.root.position.set(0, 0, -fruzerDistRemaining);
              outdoor.trampoline.root.rotation.y = 0;
              outdoor.trampoline.padGroup.position.y = 1.1;
              outdoor.trampoline.starMesh.rotation.y += dt * 3.5;
            } else {
              outdoor.trampoline.root.visible = false;
            }

            if (Math.abs(fruzerCurvature) > 0.005) {
              camRoll += THREE.MathUtils.clamp(-fruzerCurvature * 0.42, -0.055, 0.055);
              wantCamYaw = THREE.MathUtils.clamp(fruzerCurvature * 0.32, -0.045, 0.045);
            }
          }

          // Keep circus_wheel.glb anchored in its exact East Plaza spot while sliding cleanly behind camera in Part 2
          if (knifeShowRig) {
            knifeShowRig.throwerStage.visible = false;
            if (isRunningPart2 && knifeShowRig.wheelStage.visible) {
              const distPast = (travelFrac - STOP_KNIFE_FRAC) * tourLen;
              knifeShowRig.wheelStage.position.set(0, 0, -0.5 + distPast);
              knifeShowRig.wheelStage.rotation.y = 0;
              if (distPast > 14) {
                knifeShowRig.wheelStage.visible = false;
              }
            } else {
              knifeShowRig.wheelStage.visible = false;
            }
          }

          // Tuck launcher below floor during approach/exit while fixed booth sits grounded ahead/beside
          if (canBoothRig.root.visible) {
            canBoothRig.launcherGroup.position.set(0, -1.8, 4.7);
            canBoothRig.update(dt, actT);
          }

          targetFov =
            (isRunningPart2 && actT < T_CAM_RESUME + 0.9) ||
            (isRunningPart3 && canBoothDoneAtSec > 0 && actT < canBoothDoneAtSec + 0.8)
              ? 76
              : camera.aspect < 1
                ? 76
                : 66;
          lookPitchY = 3.0;

          const activeFruzerHighlight = fruzerRig
            ? FRUZER_TOUR_HIGHLIGHTS.find((h) => actT >= h.startSec && actT <= h.endSec)
            : undefined;
          if (activeFruzerHighlight) {
            if (!triggeredEventsRef.current.has(activeFruzerHighlight.id)) {
              triggeredEventsRef.current.add(activeFruzerHighlight.id);
              audioRef.current?.playClownHonk();
              audioRef.current?.speak(activeFruzerHighlight.voice, true);
              setSpecialBanner(activeFruzerHighlight.banner);
            }
          } else if (isRunningPart1 && actT > 2.4 && actT < T_SPIN1_START) {
            setSpecialBanner((c) => (c ? null : c));
          } else if (isRunningPart2 && actT > T_CAM_RESUME + 2.4) {
            setSpecialBanner((c) => (c ? null : c));
          }
        }
        // Phase 2A: Camera Spin 1 (180° whip turn onto the First-Person Knife Thrower in East Plaza!)
        else if (isSpin1) {
          if (!triggeredEventsRef.current.has('fruzer-spin1')) {
            triggeredEventsRef.current.add('fruzer-spin1');
            laneIdx = 1;
            duckTimer = 0;
            audioRef.current?.playCameraWhip();
            setSpecialBanner(null);
            audioRef.current?.speak('¡Cuidado! ¡Gira la cámara! ¡Alguien va a lanzarte cuchillos!', true);
          }

          if (knifeShowRig) {
            knifeShowRig.throwerStage.visible = true;
            knifeShowRig.throwerStage.position.set(0, 0, 10.8);
            knifeShowRig.throwerStage.rotation.y = Math.PI;
            for (const k of knifeShowRig.flyingKnives) k.visible = false;
            knifeShowRig.animateThrower(actT, -1, false);
            knifeShowRig.wheelStage.visible = false;
          }

          const spinFrac = THREE.MathUtils.smoothstep(actT, T_SPIN1_START, T_KNIVES_START);
          wantCamYaw = Math.PI * spinFrac;
          camTargetX = 0;
          camTargetY = 1.68;
          camTargetZ = 0;
          lookPitchY = 1.65;
          camRoll = Math.sin(spinFrac * Math.PI) * 0.08;
          targetFov = 64;
        }
        // Phase 2B: First-Person 5-Knife Dodge Sequence (IZQUIERDA, DERECHA, IZQUIERDA, AGÁCHATE, DERECHA)
        else if (isKnifeDuel) {
          const duelElapsed = actT - T_KNIVES_START;
          const kIdx = Math.min(
            KNIFE_THROW_SEQUENCE.length - 1,
            Math.floor(duelElapsed / KNIFE_SLOT_SEC),
          );
          const slotT = duelElapsed - kIdx * KNIFE_SLOT_SEC;
          const slotFrac = THREE.MathUtils.clamp(slotT / KNIFE_SLOT_SEC, 0, 1);
          const step = KNIFE_THROW_SEQUENCE[kIdx];

          const cueEventId = `knife-cue-${kIdx}`;
          if (!triggeredEventsRef.current.has(cueEventId)) {
            triggeredEventsRef.current.add(cueEventId);
            laneIdx = 1;
            duckTimer = 0;
            setSpecialBanner(null);
            audioRef.current?.speak(step.voice, true);
          }

          if (isAuto && slotFrac >= 0.16 && slotFrac < 0.84) {
            if (step.cmd === 'LEFT') {
              laneIdx = 0;
            } else if (step.cmd === 'RIGHT') {
              laneIdx = 2;
            } else {
              laneIdx = 1;
              duckTimer = Math.max(duckTimer, 0.95);
            }
          } else if (isAuto && slotFrac >= 0.86) {
            laneIdx = 1;
            duckTimer = 0;
          }

          const throwStarted = slotFrac >= 0.36;
          if (throwStarted) {
            const throwSfxId = `knife-throw-${kIdx}`;
            if (!triggeredEventsRef.current.has(throwSfxId)) {
              triggeredEventsRef.current.add(throwSfxId);
              audioRef.current?.playKnifeThrow();
            }
          }

          const firstPersonX = -laneX * 0.72;
          const firstPersonY = duckTimer > 0 ? 0.76 : 1.66;

          if (knifeShowRig) {
            knifeShowRig.throwerStage.visible = true;
            knifeShowRig.throwerStage.position.set(0, 0, 10.8);
            knifeShowRig.throwerStage.rotation.y = Math.PI;
            knifeShowRig.animateThrower(actT, slotFrac, throwStarted && slotFrac < 0.86);

            for (let i = 0; i < knifeShowRig.flyingKnives.length; i++) {
              const kMesh = knifeShowRig.flyingKnives[i];
              if (i === kIdx && slotFrac >= 0.36 && slotFrac < 0.86) {
                const flightFrac = THREE.MathUtils.clamp((slotFrac - 0.36) / 0.5, 0, 1);
                kMesh.visible = true;
                const lx = THREE.MathUtils.lerp(-0.35, -step.aimWorldX, flightFrac);
                const ly = THREE.MathUtils.lerp(1.62, step.aimWorldY, flightFrac) + Math.sin(flightFrac * Math.PI) * 0.16;
                const lz = THREE.MathUtils.lerp(0.6, 15.8, flightFrac);
                kMesh.position.set(lx, ly, lz);
                kMesh.rotation.set(actT * 20, 0, 0);

                if (flightFrac >= 0.65) {
                  const resId = `knife-res-${kIdx}`;
                  if (!triggeredEventsRef.current.has(resId)) {
                    triggeredEventsRef.current.add(resId);
                    const dodged =
                      isAuto ||
                      (step.cmd === 'LEFT'
                        ? laneIdx === 0
                        : step.cmd === 'RIGHT'
                          ? laneIdx === 2
                          : duckTimer > 0);
                    registerResult(dodged, firstPersonX, firstPersonY, 0);
                  }
                }
              } else {
                kMesh.visible = false;
              }
            }
          }

          wantCamYaw = Math.PI;
          camTargetX = firstPersonX;
          camTargetY = firstPersonY;
          camTargetZ = 0;
          lookPitchY = 1.62;
          camRoll = (firstPersonX - -LANE_X[laneIdx] * 0.72) * 0.06;
          targetFov = 62;
          nextCue = step.cmd;
        }
        // Phase 3A: Camera orbits smoothly around to frame the Wheel at the character's exact center spot!
        else if (isSpin2) {
          if (!triggeredEventsRef.current.has('fruzer-spin2')) {
            triggeredEventsRef.current.add('fruzer-spin2');
            laneIdx = 1;
            duckTimer = 0;
            audioRef.current?.playCameraWhip();
            setSpecialBanner(null);
          }

          const spinFrac = THREE.MathUtils.smoothstep(actT, T_SPIN2_START, T_WHEEL_REVEAL);
          const orbitTheta = spinFrac * Math.PI;
          wantCamYaw = Math.PI * (1 + spinFrac);
          currentCamYaw = wantCamYaw;
          camTargetX = Math.sin(orbitTheta) * 3.4;
          camTargetY = THREE.MathUtils.lerp(1.66, 1.88, spinFrac);
          camTargetZ = THREE.MathUtils.lerp(0, 5.1, spinFrac);
          lookPitchY = 1.72;
          camRoll = Math.sin(orbitTheta) * -0.04;
          targetFov = THREE.MathUtils.lerp(62, 58, spinFrac);

          const lookSweep = THREE.MathUtils.smoothstep(spinFrac, 0.08, 0.88);
          _customLookTarget.set(
            0,
            THREE.MathUtils.lerp(1.64, 1.72, lookSweep),
            THREE.MathUtils.lerp(10.8, -0.5, lookSweep),
          );
          customLookTarget = _customLookTarget;

          if (knifeShowRig) {
            knifeShowRig.throwerStage.visible = spinFrac < 0.45;
            knifeShowRig.wheelStage.visible = true;
            knifeShowRig.wheelStage.position.set(0, 0, -0.5);
            knifeShowRig.wheelStage.rotation.y = 0;
            knifeShowRig.animateWheel(actT, 0);
          }
        }
        // Phase 3B: Circus Wheel Reveal — Blue Protagonist centered in place in Cross Pose + 5 Knives Pinned!
        else if (isWheelReveal) {
          if (!triggeredEventsRef.current.has('fruzer-wheel-reveal')) {
            triggeredEventsRef.current.add('fruzer-wheel-reveal');
            audioRef.current?.playWheelReveal();
            world.spawnConfetti(0, 2.5, -0.3, 28);
            triggerFlash('good', 240);
            setSpecialBanner('🎯 ¡NUESTRO HÉROE EN CRUZ CON LOS CUCHILLOS SIN TOCARLO!');
            audioRef.current?.speak(
              '¡Increíble! ¡Nuestro personaje azul en posición de cruz con todos los cuchillos clavados sin tocarlo!',
              true,
            );
          }

          const revealT = actT - T_WHEEL_REVEAL;
          wantCamYaw = Math.PI * 2;
          currentCamYaw = wantCamYaw;
          camTargetX = Math.sin(revealT * 0.75) * 0.48;
          camTargetY = 1.88;
          camTargetZ = 5.1;
          lookPitchY = 1.72;
          camRoll = 0;
          targetFov = 58;
          _customLookTarget.set(0, 1.72, -0.5);
          customLookTarget = _customLookTarget;

          if (knifeShowRig) {
            knifeShowRig.throwerStage.visible = false;
            knifeShowRig.wheelStage.visible = true;
            knifeShowRig.wheelStage.position.set(0, 0, -0.5);
            knifeShowRig.wheelStage.rotation.y = 0;
            knifeShowRig.animateWheel(actT, revealT);
          }
        }
        // Phase 3C: Realistic Camera Bypass — turns away & takes an alternate left path without passing through the character!
        else if (isWheelExit) {
          if (!triggeredEventsRef.current.has('fruzer-wheel-exit')) {
            triggeredEventsRef.current.add('fruzer-wheel-exit');
            audioRef.current?.playCameraWhip();
          }

          const exitFrac = THREE.MathUtils.smoothstep(actT, T_WHEEL_EXIT, T_CAM_RESUME);
          const distPast = (travelFrac - STOP_KNIFE_FRAC) * tourLen;
          wantCamYaw = Math.PI * 2;
          currentCamYaw = wantCamYaw;
          camTargetX = -Math.sin(exitFrac * Math.PI) * 3.8;
          camTargetY = THREE.MathUtils.lerp(1.88, 1.74, exitFrac) + Math.abs(Math.sin(runCycle)) * 0.06;
          camTargetZ = THREE.MathUtils.lerp(5.1, 0, exitFrac);
          lookPitchY = THREE.MathUtils.lerp(1.72, 2.9, exitFrac);
          camRoll = Math.sin(exitFrac * Math.PI) * 0.06;
          targetFov = THREE.MathUtils.lerp(58, camera.aspect < 1 ? 76 : 68, exitFrac);

          _customLookTarget.set(
            -Math.sin(exitFrac * Math.PI) * 4.0,
            THREE.MathUtils.lerp(1.72, 2.9, exitFrac),
            THREE.MathUtils.lerp(-0.5, -24.0, THREE.MathUtils.smoothstep(exitFrac, 0.12, 1.0)),
          );
          customLookTarget = _customLookTarget;

          if (knifeShowRig) {
            knifeShowRig.throwerStage.visible = false;
            knifeShowRig.wheelStage.visible = true;
            knifeShowRig.wheelStage.position.set(0, 0, -0.5 + distPast);
            knifeShowRig.wheelStage.rotation.y = 0;
            knifeShowRig.animateWheel(actT, actT - T_WHEEL_REVEAL);
          }
        }
        // Phase 4: Chamboule Tout Ball-Launcher Booth FIXED in Open Pre-Clown Fairground Plaza!
        else if (isBoothActive) {
          const boothT = actT - T_BOOTH_START;
          if (!triggeredEventsRef.current.has('fruzer-booth-enter')) {
            triggeredEventsRef.current.add('fruzer-booth-enter');
            canBoothRig.root.visible = true;
            canBoothRig.reset();
            canAutoShotTimer = 1.15;
            canBoothDoneAtSec = -1;
            setCanBallsUsed(0);
            audioRef.current?.playClownHonk();
            setSpecialBanner('🎯 ¡CHAMBOULE TOUT! · ¡LANZA 3 BOLAS A LAS TAZAS!');
            audioRef.current?.speak(
              '¡Mira el puesto de Chamboule Tout! ¡Lanza tres bolas con la máquina para derribar todas las tazas!',
              true,
            );
          }

          // Smoothly align camera straight onto the fixed plaza booth and mount launcher 1.78m ahead of camera
          const aimBlend = THREE.MathUtils.smoothstep(boothT, 0, 0.45);
          const curAimYaw = boothCamYaw * aimBlend;
          const riseY = THREE.MathUtils.lerp(-0.4, 0.84, Math.min(1, boothT * 3.5));
          _tmpLauncherWorld.set(
            Math.sin(curAimYaw) * 1.78,
            riseY,
            -Math.cos(curAimYaw) * 1.78,
          );
          canBoothRig.root.worldToLocal(_tmpLauncherWorld);
          canBoothRig.launcherGroup.position.copy(_tmpLauncherWorld);

          // Aiming via mouse pointer, skeleton hand, lane arrows, or smooth YouTube auto-aim
          if (isAuto) {
            const pTarget = Math.min(2, canBoothRig.ballsFired);
            const targetNormX = (pTarget - 1) * 0.72;
            canBoothRig.setAimTarget(targetNormX, 0.45);
            canAutoShotTimer -= dt;
            if (canAutoShotTimer <= 0 && canBoothRig.ballsFired < 3) {
              if (canBoothRig.fireBall(canBoothRig.ballsFired)) {
                canAutoShotTimer = 2.4;
                setCanBallsUsed(canBoothRig.ballsFired);
                audioRef.current?.playBallLaunch();
                setSpecialBanner(`⚾ ¡BOLA ${canBoothRig.ballsFired} DE 3! · ¡A LAS TAZAS!`);
              }
            }
          } else {
            if (pkt?.skeleton && pkt.skeleton.length >= 7) {
              const frame = handChannelRef.current.extractRaw(pkt.skeleton, now);
              const activeHand = frame.right ?? frame.left;
              if (activeHand) {
                const relX = THREE.MathUtils.clamp((activeHand.x - frame.shCenterX) * 2.4, -1, 1);
                canBoothRig.setAimTarget(relX, activeHand.y);
              }
            } else if (pointerPosRef.current.active) {
              canBoothRig.setAimTarget(pointerPosRef.current.x / 2.1, 0.45);
            } else {
              canBoothRig.setAimTarget((laneIdx - 1) * 0.72, 0.45);
            }

            if (manualThrowRequested && canBoothRig.ballsFired < 3) {
              manualThrowRequested = false;
              if (canBoothRig.fireBall()) {
                setCanBallsUsed(canBoothRig.ballsFired);
                audioRef.current?.playBallLaunch();
                setSpecialBanner(`⚾ ¡BOLA ${canBoothRig.ballsFired} DE 3!`);
              }
            }
          }

          const hitEv = canBoothRig.update(dt, actT);
          if (hitEv) {
            audioRef.current?.playCansCrash();
            cameraShake = 0.34;
            dodgesRef.current += 1;
            totalObsRef.current += 1;
            comboRef.current += 1;
            _tmpHitWorld
              .set(hitEv.impactX, hitEv.impactY + 0.3, hitEv.impactZ + 0.4)
              .applyMatrix4(canBoothRig.root.matrixWorld);
            world.spawnConfetti(_tmpHitWorld.x, _tmpHitWorld.y, _tmpHitWorld.z, 26);
            triggerFlash('good', 200);

            if (hitEv.ballIdx === 2) {
              setSpecialBanner('💥 ¡TODAS LAS TAZAS DERRIBADAS! · ¡SEGUIMOS LA MARCHA!');
              audioRef.current?.speak('¡Pleno! ¡Todas las tazas al suelo! ¡Seguimos la marcha!', true);
              if (canBoothDoneAtSec < 0) {
                canBoothDoneAtSec = actT + 1.45;
              }
            }
          }

          // Safety timer if interactive player hasn't thrown all 3 balls within 11.5s
          if (boothT >= 11.5 && canBoothRig.ballsFired < 3) {
            if (canBoothRig.fireBall(canBoothRig.ballsFired)) {
              setCanBallsUsed(canBoothRig.ballsFired);
              audioRef.current?.playBallLaunch();
            }
          }
          if (boothT >= 13.0 && canBoothDoneAtSec < 0) {
            canBoothDoneAtSec = actT + 0.6;
          }

          wantCamYaw = curAimYaw;
          camTargetX = 0;
          camTargetY = 1.72;
          camTargetZ = 0;
          _customLookTarget.set(_boothScenePos.x, 1.66, _boothScenePos.z);
          customLookTarget = _customLookTarget;
          lookPitchY = 1.66;
          camRoll = 0;
          targetFov = 58;
          nextCue = 'CAN_TOSS';
        }

        if (
          (canBoothDoneAtSec > 0 && actT >= canBoothDoneAtSec + RUN3_DURATION_SEC) ||
          (curDistMeters > 0 && fruzerDistRemaining <= 0.6)
        ) {
          clearOutdoorObstacles();
          canBoothRig.root.visible = false;
          if (knifeShowRig) {
            knifeShowRig.throwerStage.visible = false;
            knifeShowRig.wheelStage.visible = false;
          }
          transitionToAct('TRAMPOLINE_LAUNCH', 0);
        }
      }

      // =========================================================================
      // ACT 5: GIANT TRAMPOLINE MULTI-JUMP CLIMB SCENE -> MEGA-LEAP TO TOWER!
      // =========================================================================
      else if (act === 'TRAMPOLINE_LAUNCH') {
        const TRAMP_TOTAL_JUMPS = 9;
        if (justEntered) {
          setEnvironmentMode('outdoor');
          animateFrontBoss(actT, false, -40);
          clearOutdoorObstacles();
          outdoor.trampoline.root.visible = true;
          outdoor.trampoline.padGroup.position.y = 1.1;
          outdoor.trampoline.root.position.set(0, 0, fruzerRig ? 0 : -24);
          outdoor.trampoline.root.rotation.y = 0;
          outdoor.skyTightrope.root.visible = true;
          outdoor.skyTightrope.root.position.set(0, 0, 0);
          outdoor.skyTightrope.root.rotation.y = fruzerRig ? Math.PI : 0;
          if (fruzerRig) {
            fruzerRig.root.position.set(0, 0, 0);
            fruzerRig.applyTourProgress(1.0);
            fruzerRig.root.rotation.y = 0;
          }
          laneIdx = 1;
          trampPhase = 'approach';
          trampCharge = 0;
          trampJumps = 0;
          trampBounceT = 0;
          trampBounceDur = 0.62;
          trampPeakY = 4.2;
          trampPadSquash = 0;
          trampJumpBuffer = 0;
          trampPoseCd = 0;
          trampMegaT = 0;
          trampAutoWait = 0.1;
          _trampLookSmooth.set(0, 2.4, -14);
          setTrampolineChargePct(0);
          setTrampolineJumps(0);
          setSpecialBanner('🦘 ¡COLCHONETA GIGANTE! · ¡SALTA SIN PARAR!');
          audioRef.current?.speak('¡Encima de la colchoneta! ¡Salta sin parar hasta llenar la barra!', true);
        }
        fruzerRig?.updateAnimations(actT);
        outdoor.trampoline.starMesh.rotation.y += dt * 4.2;
        trampPadSquash = Math.max(0, trampPadSquash - dt * 3.8);

        const runInEnd = fruzerRig ? 0.55 : 1.55;
        nextCue = 'TRAMPOLINE';

        if (trampPhase === 'approach') {
          const u = Math.min(1, actT / runInEnd);
          if (fruzerRig) {
            outdoor.trampoline.root.position.set(0, 0, 0);
            outdoor.trampoline.root.rotation.y = 0;
            outdoor.trampoline.padGroup.position.y = 1.1 - Math.sin(u * Math.PI * 0.5) * 0.44;
            camTargetY = THREE.MathUtils.lerp(1.75, 1.38, u);
          } else {
            outdoor.trampoline.root.position.set(0, 0, THREE.MathUtils.lerp(-24, 0, u));
            camTargetY = 1.72 + Math.abs(Math.sin(runCycle)) * 0.14;
          }
          runCycle += dt * 12;
          camTargetX = 0;
          camTargetZ = 0;
          lookPitchY = 2.0;
          curAltitudeM = 0;
          if (actT >= runInEnd) {
            trampPhase = 'jumping';
            trampPadSquash = 0.65;
            if (isAuto) {
              trampJumpBuffer = 0.35;
            }
          }
        } else if (trampPhase === 'jumping') {
          // 1. Advance airborne jump cycle
          if (trampBounceT > 0) {
            trampBounceT += dt / trampBounceDur;
            if (trampBounceT >= 1) {
              trampBounceT = 0;
              trampPadSquash = 1.0;
              trampAutoWait = 0.06;
              cameraShake = Math.max(cameraShake, 0.28 + trampCharge * 0.45);
              audioRef.current?.playJumpBoing();
              world.spawnConfetti(0, 1.5, 0, 10 + Math.round(trampCharge * 12));
            }
          } else if (isAuto) {
            trampAutoWait -= dt;
            if (trampAutoWait <= 0) {
              trampJumpBuffer = 0.25;
            }
          }

          // Safety auto-complete if completely idle too long in interactive mode (>32s)
          if (!isAuto && actT >= 32.0 && trampBounceT === 0) {
            trampJumpBuffer = 0.25;
          }

          // 2. Accept jump impulse whenever grounded on pad (or buffered right before landing)
          if ((trampBounceT === 0 || trampBounceT >= 0.92) && trampJumpBuffer > 0) {
            trampJumpBuffer = 0;
            trampJumps += 1;
            trampCharge = Math.min(1, trampJumps / TRAMP_TOTAL_JUMPS);
            setTrampolineJumps(trampJumps);
            setTrampolineChargePct(Math.round(trampCharge * 100));
            dodgesRef.current += 1;
            totalObsRef.current += 1;
            comboRef.current += 1;

            if (trampCharge >= 1) {
              // BAR 100% FILLED -> LAUNCH MEGA JUMP TO SKY TOWER!
              trampPhase = 'mega_launch';
              trampMegaT = 0;
              trampBounceT = 0;
              trampPadSquash = 1.0;
              audioRef.current?.playMegaTrampolineBoing();
              triggerFlash('boom', 320);
              cameraShake = 0.85;
              world.spawnConfetti(0, 2.2, -1, 45);
            } else {
              trampBounceT = 0.001;
              trampPadSquash = 1.0;
              trampBounceDur = THREE.MathUtils.lerp(0.62, 0.95, trampCharge);
              trampPeakY = THREE.MathUtils.lerp(4.4, 24.5, Math.pow(trampCharge, 1.06));
              cameraShake = Math.max(cameraShake, 0.26 + trampCharge * 0.44);
              audioRef.current?.playJumpBoing();
              triggerFlash('good', 160);
              world.spawnConfetti(0, 1.8, 0, 14 + Math.round(trampCharge * 14));
            }
          }

          // 3. Elastic trampoline pad + dynamic climbing height + vibrating/moving/up-down camera!
          if (trampPhase === 'jumping') {
            outdoor.trampoline.root.position.set(0, 0, 0);
            outdoor.trampoline.root.rotation.y = 0;

            const arc = trampBounceT > 0 ? Math.sin(trampBounceT * Math.PI) : 0;
            const curY =
              trampBounceT > 0
                ? 1.48 + arc * (trampPeakY - 1.48)
                : 1.46 + Math.sin(actT * 5.2) * 0.14;

            const idleDepress = trampBounceT === 0 ? Math.max(0, -Math.sin(actT * 5.2)) * 0.18 : 0;
            outdoor.trampoline.padGroup.position.y = 1.1 - trampPadSquash * 0.62 - idleDepress;

            // Dynamic camera movement, escalating vibration & FOV pulse
            const shakeLevel = 0.12 + trampCharge * 0.34 + arc * 0.16;
            cameraShake = Math.max(cameraShake, shakeLevel);
            camTargetX = Math.sin(actT * 3.1) * (0.35 + trampCharge * 0.9);
            camTargetY = curY;
            camTargetZ = Math.cos(actT * 2.4) * (0.28 + trampCharge * 0.65);
            camRoll = Math.sin(actT * 3.8) * (0.04 + trampCharge * 0.085);
            targetFov = 70 + arc * 10 + trampCharge * 8;
            curAltitudeM = Math.max(0, Math.round(curY - 1.5));

            // Camera looks UP while shooting upward toward apex, then looks DOWN at the trampoline as you plummet!
            let aimX = 0;
            let aimY = curY + 6;
            let aimZ = -8;
            if (trampBounceT > 0) {
              if (trampBounceT < 0.45) {
                // Rising -> Look UP high into sky/tent roof!
                aimX = Math.sin(actT * 2.0) * 1.6;
                aimY = curY + THREE.MathUtils.lerp(8.5, 22.0, trampCharge);
                aimZ = -12.0;
              } else {
                // Crest & Falling -> Look DOWN steeply onto the star trampoline pad below!
                aimX = 0;
                aimY = 0.75;
                aimZ = -2.8;
              }
            } else {
              // Ready on mat -> quick upward-downward tease
              const upWave = Math.sin(actT * 3.6);
              aimX = 0;
              aimY = upWave > 0 ? curY + 9.0 : 0.75;
              aimZ = upWave > 0 ? -11.0 : -4.2;
            }
            const dampRate = trampBounceT > 0 ? 7.5 : 5.5;
            _trampLookSmooth.x = THREE.MathUtils.damp(_trampLookSmooth.x, aimX, dampRate, dt);
            _trampLookSmooth.y = THREE.MathUtils.damp(_trampLookSmooth.y, aimY, dampRate, dt);
            _trampLookSmooth.z = THREE.MathUtils.damp(_trampLookSmooth.z, aimZ, dampRate, dt);
            _customLookTarget.copy(_trampLookSmooth);
            customLookTarget = _customLookTarget;
          }
        }

        if (trampPhase === 'mega_launch') {
          trampMegaT += dt;
          const megaDur = 2.25;
          const jumpFrac = Math.min(1, trampMegaT / megaDur);
          const bounceSquash = Math.sin(Math.min(1, trampMegaT * 4.5) * Math.PI);
          outdoor.trampoline.padGroup.position.y = 1.1 - bounceSquash * 0.58;
          if (fruzerRig) {
            outdoor.trampoline.root.position.set(0, 0, 0);
            outdoor.trampoline.root.rotation.y = 0;
            fruzerRig.root.rotation.y = 0;
            wantCamYaw = Math.PI * THREE.MathUtils.smoothstep(jumpFrac, 0.22, 0.78);
            camTargetZ = THREE.MathUtils.lerp(0, -1.5, jumpFrac);
          } else {
            outdoor.trampoline.root.position.set(0, 0, jumpFrac * 4);
            camTargetZ = THREE.MathUtils.lerp(0, 1.5, jumpFrac);
          }

          const towerEyeY = outdoor.skyTightrope.heightY + 1.85;
          const baseClimb = THREE.MathUtils.lerp(
            1.8,
            towerEyeY,
            THREE.MathUtils.smoothstep(jumpFrac, 0, 0.85),
          );
          const extraApex = Math.sin(jumpFrac * Math.PI) * 11.5;
          const curY = baseClimb + extraApex;

          camTargetX = 0;
          camTargetY = curY;
          lookPitchY =
            jumpFrac < 0.35
              ? curY + 8.5
              : jumpFrac < 0.72
                ? curY - 14.0
                : outdoor.skyTightrope.heightY - 4.5;
          targetFov = 82;
          camRoll = 0;
          curAltitudeM = Math.max(0, Math.round(curY - 1.8));

          if (trampMegaT >= megaDur) {
            outdoor.trampoline.root.visible = false;
            transitionToAct('SKY_TIGHTROPE', 0);
          }
        }
      }

      // =========================================================================
      // ACT 6: SKY-HIGH TOWER-TO-TOWER TIGHTROPE (36M HIGH BACK OVER ALL THE CIRCUS!)
      // =========================================================================
      else if (act === 'SKY_TIGHTROPE') {
        if (justEntered) {
          setEnvironmentMode('outdoor');
          animateFrontBoss(actT, false, -40);
          outdoor.trampoline.root.visible = false;
          outdoor.skyTightrope.root.visible = true;
          outdoor.skyTightrope.root.position.set(0, 0, 0);
          outdoor.skyTightrope.root.rotation.y = fruzerRig ? Math.PI : 0;
          world.tightropeStage.root.visible = false;
          world.tightropeStage.balancePole.visible = true;
          if (fruzerRig) {
            fruzerRig.root.position.set(0, 0, 0);
            fruzerRig.applyTourProgress(1.0);
            fruzerRig.root.rotation.y = 0;
          }
          balanceVal = 0;
          balanceTickAccum = 0;
          skyWalkZ = 1.5;
          setSpecialBanner('🎪 ¡CUERDA FLOJA SOBRE TODO EL CIRCO! · 36M · ¡BRAZOS EN CRUZ!');
          audioRef.current?.playCameraWhip();
          audioRef.current?.speak(
            '¡Estás sobre todo el circo iluminado! ¡Abre los brazos en cruz y cruza la cuerda hasta el final!',
            true,
          );
        }
        fruzerRig?.updateAnimations(actT);

        const frac = Math.min(1, actT / ACT_DURATIONS.SKY_TIGHTROPE);
        const hY = outdoor.skyTightrope.heightY;
        const farZ = outdoor.skyTightrope.farTowerZ;

        // Walk progressively across the fixed sky chasm toward the far tower!
        skyWalkZ = THREE.MathUtils.lerp(1.5, farZ + 6.2, frac);
        runCycle += dt * 6.2;

        // Surprise Ambush Clown pops up on the far tower just as you near the finish!
        if (frac >= 0.72) {
          const ac = outdoor.skyTightrope.ambushClown;
          if (!ac.root.visible) {
            ac.root.visible = true;
            audioRef.current?.playClownHonk();
            setSpecialBanner('🤡 ¡UN PAYASO SORPRESA EN LA META!');
            audioRef.current?.speak('¡Cuidado! ¡Hay un payaso escondido al final de la cuerda!', true);
          }
          const popFrac = Math.min(1, (frac - 0.72) / 0.14);
          ac.root.position.set(0, hY - (1 - popFrac) * 2.2, farZ + 3.0);
          ac.head.rotation.z = Math.sin(actT * 10) * 0.2;
          ac.leftArm.position.z = 0.15 + Math.sin(actT * 12) * 0.25;
          ac.rightArm.position.z = 0.15 - Math.sin(actT * 12) * 0.25;
        } else {
          outdoor.skyTightrope.ambushClown.root.visible = false;
        }

        // Drift clouds gently below the wire!
        for (let i = 0; i < outdoor.skyTightrope.clouds.length; i++) {
          const cl = outdoor.skyTightrope.clouds[i];
          cl.position.x += Math.sin(actT * 0.4 + i) * dt * 0.85;
        }

        // High-altitude wind gusts! Holding "brazos en cruz" stabilizes you cleanly in the center
        const gust = Math.sin(actT * 2.5) * 0.62 + Math.cos(actT * 4.3) * 0.28;
        if (isAuto || armsCrossNow) {
          balanceVal = THREE.MathUtils.damp(balanceVal, gust * 0.16, 6.5, dt);
        } else {
          balanceVal += gust * dt * 1.15;
          if (keysHeldRef.current.left) balanceVal -= dt * 1.95;
          if (keysHeldRef.current.right) balanceVal += dt * 1.95;
          balanceVal = THREE.MathUtils.clamp(balanceVal, -1, 1);
        }

        const worldWalkZ = fruzerRig ? -skyWalkZ : skyWalkZ;
        balanceTickAccum += dt;
        if (balanceTickAccum >= 2.4) {
          balanceTickAccum = 0;
          const centered = Math.abs(balanceVal) < 0.55 || armsCrossNow || isAuto;
          registerResult(centered, 0, hY + 1.2, fruzerRig ? worldWalkZ + 2 : worldWalkZ - 2);
        }

        wantCamYaw = fruzerRig ? Math.PI : 0;
        camTargetX = balanceVal * 0.45;
        camTargetY = hY + 1.85 + Math.abs(Math.sin(runCycle)) * 0.05;
        camTargetZ = worldWalkZ;
        lookPitchY = hY - 6.8;
        camRoll = -balanceVal * 0.23;
        targetFov = 72;
        curAltitudeM = hY;
        nextCue = 'SKY_TIGHTROPE';

        if (actT >= ACT_DURATIONS.SKY_TIGHTROPE) {
          transitionToAct('CLOWN_PUSH_FALL', 0);
        }
      }

      // =========================================================================
      // ACT 7A: AMBUSH CLOWN SHOVES YOU OFF THE TIGHTROPE -> DRAMATIC FALL!
      // =========================================================================
      else if (act === 'CLOWN_PUSH_FALL') {
        const hY = outdoor.skyTightrope.heightY;
        const farZ = outdoor.skyTightrope.farTowerZ;
        const ac = outdoor.skyTightrope.ambushClown;

        if (justEntered) {
          setEnvironmentMode('outdoor');
          outdoor.skyTightrope.root.visible = true;
          outdoor.skyTightrope.root.position.set(0, 0, 0);
          outdoor.skyTightrope.root.rotation.y = fruzerRig ? Math.PI : 0;
          if (fruzerRig) {
            fruzerRig.root.position.set(0, 0, 0);
            fruzerRig.applyTourProgress(1.0);
            fruzerRig.root.rotation.y = 0;
          }
          ac.root.visible = true;
          ac.root.position.set(0, hY, farZ + 3.4);
          skyWalkZ = farZ + 6.2;
          setSpecialBanner('🤡 ¡EL PAYASO TE EMPUJA DE LA CUERDA!');
          audioRef.current?.playClownHonk();
          audioRef.current?.speak('¡Oh no! ¡El payaso te ha empujado! ¡Te caes!', true);
        }
        fruzerRig?.updateAnimations(actT);

        wantCamYaw = fruzerRig ? Math.PI : 0;
        nextCue = 'CLOWN_PUSH_FALL';
        const pushPhaseEnd = 0.92;

        if (actT < pushPhaseEnd) {
          // Clown lunges right up to your face and shoves BOTH giant white gloves forward!
          const u = actT / pushPhaseEnd;
          const lunge = THREE.MathUtils.smoothstep(u, 0.15, 0.85);
          ac.root.position.set(0, hY + Math.sin(u * Math.PI) * 0.45, THREE.MathUtils.lerp(farZ + 3.4, farZ + 4.9, lunge));
          ac.leftArm.position.z = 0.15 + lunge * 1.15;
          ac.rightArm.position.z = 0.15 + lunge * 1.15;
          ac.head.rotation.z = Math.sin(actT * 18) * 0.28;

          if (u > 0.6 && !triggeredEventsRef.current.has('clown-shove-impact')) {
            triggeredEventsRef.current.add('clown-shove-impact');
            cameraShake = 0.72;
            triggerFlash('bonk', 280);
            audioRef.current?.playBonkSplat();
          }

          camTargetX = 0;
          camTargetY = hY + 1.85;
          camTargetZ = fruzerRig ? -(skyWalkZ + lunge * 0.8) : skyWalkZ + lunge * 0.8;
          lookPitchY = hY + 1.95; // Look right at the cheeky clown shoving you!
          camRoll = lunge * 0.24;
          targetFov = 74;
          curAltitudeM = hY;
        } else {
          // PLUMMETING DOWN FROM 28M INTO THE BIZARRE CIRCUS!
          if (!triggeredEventsRef.current.has('clown-fall-whistle')) {
            triggeredEventsRef.current.add('clown-fall-whistle');
            world.tightropeStage.balancePole.visible = false;
            audioRef.current?.playCartoonFallWhistle();
            setSpecialBanner('😱 ¡CAYENDO AL VACÍO!');
          }

          const fallFrac = Math.min(1, (actT - pushPhaseEnd) / (ACT_DURATIONS.CLOWN_PUSH_FALL - pushPhaseEnd));
          const accel = fallFrac * fallFrac;
          const curY = THREE.MathUtils.lerp(hY + 1.85, 1.8, accel);

          camTargetX = Math.sin(fallFrac * Math.PI * 2) * 0.85;
          camTargetY = curY;
          camTargetZ = fruzerRig
            ? -(skyWalkZ + 1.2 + fallFrac * 4.5)
            : skyWalkZ + 1.2 + fallFrac * 4.5;
          lookPitchY = curY - 11.5; // Looking downward as the ground rushes up!
          camRoll = Math.sin(fallFrac * Math.PI * 2.5) * 0.45;
          targetFov = THREE.MathUtils.lerp(74, 92, accel);
          curAltitudeM = Math.max(0, Math.round(curY));

          if (fallFrac >= 0.86 && !triggeredEventsRef.current.has('bizarre-portal-flash')) {
            triggeredEventsRef.current.add('bizarre-portal-flash');
            triggerFlash('cream', 360);
          }
        }

        if (actT >= ACT_DURATIONS.CLOWN_PUSH_FALL) {
          world.tightropeStage.balancePole.visible = false;
          ac.root.visible = false;
          transitionToAct('BIZARRE_CIRCUS_360', 0);
        }
      }

      // =========================================================================
      // ACT 7B: LAND INSIDE public/bizzare_circus_environment.glb + SLOW 360° TOUR!
      // =========================================================================
      else if (act === 'BIZARRE_CIRCUS_360') {
        const eyeY = bizarreRig?.eyeHeight ?? 4.2;

        if (justEntered) {
          setEnvironmentMode('bizarre');
          animateFrontBoss(actT, false, -40);
          world.tightropeStage.balancePole.visible = false;
          world.humanCannon.root.visible = false;
          world.rearChaser.root.visible = false;
          outdoor.skyTightrope.root.visible = false;
          outdoor.skyTightrope.root.rotation.y = 0;
          outdoor.trampoline.root.visible = false;
          currentCamYaw = 0;
          currentCamRoll = 0;
          camera.position.set(0, eyeY + 1.6, 0);
          setBizarreDeg(0);
          setSpecialBanner('🌀 ¡EL CIRCO BIZARRO! · GIRANDO 360°');
          audioRef.current?.playBizarreLanding();
          audioRef.current?.speak('¡Guau! ¡Has caído en el Circo Bizarro! Mira todo a tu alrededor.', true);
          cameraShake = 0.35;
        }

        if (bizarreRig && !bizarreRig.root.visible) {
          bizarreRig.root.visible = true;
        }
        bizarreRig?.updateBulbs(actT);

        // Gentle soft landing cushion in first 0.7s, then slow majestic 360° panoramic turn!
        const landBounce = actT < 0.7 ? Math.sin((1 - actT / 0.7) * Math.PI) * 1.1 : 0;
        const spinFrac = THREE.MathUtils.clamp((actT - 0.5) / (ACT_DURATIONS.BIZARRE_CIRCUS_360 - 0.9), 0, 1);
        const smoothSpin = THREE.MathUtils.smootherstep(spinFrac, 0, 1);
        const targetAngle = smoothSpin * Math.PI * 2;

        camTargetX = 0;
        camTargetY = eyeY + landBounce;
        camTargetZ = 0;
        wantCamYaw = targetAngle;
        currentCamYaw = targetAngle; // Exact linear/smooth full 360° rotation with zero lag!
        lookPitchY = eyeY + 1.5 + Math.sin(smoothSpin * Math.PI * 2) * 2.1;
        camRoll = 0;
        targetFov = 72;
        curAltitudeM = 0;
        nextCue = 'BIZARRE_360';

        if (actT >= ACT_DURATIONS.BIZARRE_CIRCUS_360) {
          phaseRef.current = 'FINISHED';
          setPhase('FINISHED');
          setActiveCue('NONE');
          setSpecialBanner(null);
          setBizarreDeg(360);
          setMeters(CIRCUS_TOTAL_METERS);
          audioRef.current?.stopMusic();
          audioRef.current?.playVictoryFanfare();
          audioRef.current?.speak('¡ENHORABUENA! ¡Has completado todo el Gran Circo Loco!', true);
          world.spawnConfetti(0, eyeY + 2.0, -5, 55);
          if (!recordedFinishRef.current) {
            recordedFinishRef.current = true;
            recordMokoGameResult({
              game:
                circusVariantRef.current === 'bizarre-corridor'
                  ? 'circus-bizarre-3d'
                  : 'circus-run-3d',
              score: dodgesRef.current * 25 + piesHitRef.current * 40,
              playerCount: 1,
            });
          }
          renderFrame();
          rafId = requestAnimationFrame(tick);
          return;
        }
      }

      // Smoothly apply camera position, yaw (rear 180°, side glances, or exact 360° Bizarre spin!), pitch, roll & FOV
      if (act !== 'BIZARRE_CIRCUS_360') {
        currentCamYaw = THREE.MathUtils.damp(currentCamYaw, wantCamYaw, 8.5, dt);
      }
      camera.position.x = THREE.MathUtils.damp(camera.position.x, camTargetX, 10, dt);
      camera.position.y = THREE.MathUtils.damp(camera.position.y, camTargetY, 10, dt);
      camera.position.z = THREE.MathUtils.damp(camera.position.z, camTargetZ, 10, dt);

      if (cameraShake > 0.005) {
        camera.position.x += (Math.random() - 0.5) * cameraShake * 0.35;
        camera.position.y += (Math.random() - 0.5) * cameraShake * 0.35;
      }

      if (customLookTarget) {
        _lookTarget.copy(customLookTarget);
      } else {
        _lookDir.set(Math.sin(currentCamYaw), 0, -Math.cos(currentCamYaw));
        _lookTarget.set(
          camera.position.x * 0.45 + _lookDir.x * 24,
          lookPitchY,
          camera.position.z + _lookDir.z * 24,
        );
      }
      camera.lookAt(_lookTarget);

      currentCamRoll = THREE.MathUtils.damp(currentCamRoll, camRoll, 10, dt);
      if (Math.abs(currentCamRoll) > 0.0005) {
        camera.rotateZ(currentCamRoll);
      }

      if (Math.abs(camera.fov - targetFov) > 0.15) {
        camera.fov = THREE.MathUtils.damp(camera.fov, targetFov, 7, dt);
        camera.updateProjectionMatrix();
      }

      // Keep 1st-person Circus Balancing Pole cleanly mounted in front of camera on Sky Tightrope
      if (world.tightropeStage.balancePole.visible) {
        _poleOffset.set(0, -0.44, -1.18).applyQuaternion(camera.quaternion);
        world.tightropeStage.balancePole.position.copy(camera.position).add(_poleOffset);
        world.tightropeStage.balancePole.quaternion.copy(camera.quaternion);
        world.tightropeStage.balancePole.rotateZ(-balanceVal * 0.38);
      }

      // Update confetti pool
      for (const c of world.confetti) {
        if (!c.active) continue;
        c.age += dt;
        if (c.age >= c.life) {
          c.active = false;
          c.mesh.visible = false;
          continue;
        }
        c.vy -= 9.5 * dt;
        c.mesh.position.x += c.vx * dt;
        c.mesh.position.y += c.vy * dt;
        c.mesh.position.z += c.vz * dt;
        c.mesh.rotation.x += c.rx * dt;
        c.mesh.rotation.y += c.ry * dt;
      }

      // Push React HUD updates at ~12Hz
      if (now - lastHudPushPerf > 85) {
        lastHudPushPerf = now;
        const [bandStart, bandEnd] = ACT_PROGRESS_BANDS[actRef.current];
        const actFrac =
          actRef.current === 'BOSS_PIE_BATTLE'
            ? (100 - bossHpRef.current) / 100
            : actRef.current === 'TRAMPOLINE_LAUNCH'
              ? Math.min(1, trampCharge * 0.85 + Math.min(1, trampMegaT / 2.25) * 0.15)
              : Math.min(1, actTimeRef.current / ACT_DURATIONS[actRef.current]);
        const mNow = Math.min(
          CIRCUS_TOTAL_METERS,
          Math.round(THREE.MathUtils.lerp(bandStart, bandEnd, actFrac)),
        );
        setMeters((p) => (p === mNow ? p : mNow));
        setDodges((p) => (p === dodgesRef.current ? p : dodgesRef.current));
        setTotalObstacles((p) => (p === totalObsRef.current ? p : totalObsRef.current));
        setCombo((p) => (p === comboRef.current ? p : comboRef.current));
        setAltitudeM((p) => (p === curAltitudeM ? p : curAltitudeM));
        setActiveCue((p) => (p === nextCue ? p : nextCue));
        if (actRef.current === 'SKY_TIGHTROPE') {
          setBalanceMeter(Math.round(balanceVal * 100) / 100);
          setArmsCrossOk(armsCrossNow);
        }
        if (actRef.current === 'BIZARRE_CIRCUS_360') {
          const deg = Math.min(360, Math.round((currentCamYaw / (Math.PI * 2)) * 360));
          setBizarreDeg((p) => (p === deg ? p : deg));
        }
      }

      renderFrame();
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);

    const disposeAll = () => {
      if (disposed) return;
      disposed = true;
      assetsAbort.abort();
      cancelAnimationFrame(rafId);
      resizeObserver?.disconnect();
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', onContextRestored);
      composer?.dispose();
      composerTarget?.dispose();
      envTexture?.dispose();
      pomniRig?.dispose();
      bizarreRig?.dispose();
      fruzerRig?.dispose();
      skyDomeRig?.dispose();
      knifeShowRig?.dispose();
      canBoothRig.dispose();
      outdoor.dispose();
      world.dispose();
      renderer.dispose();
      try {
        renderer.forceContextLoss();
      } catch {
        // Ignore
      }
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };

    const unreg = registerMemoryCleanup(disposeAll);
    return () => {
      unreg();
      disposeAll();
    };
  }, [triggerFlash, graphicsQuality]);

  // Pointer handler for PC mouse/touch glove control during Pie Boss Battle & Chamboule Tout Booth
  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (
      (actRef.current !== 'BOSS_PIE_BATTLE' && actRef.current !== 'OUTDOOR_MENAGERIE') ||
      phaseRef.current !== 'PLAYING'
    ) {
      return;
    }
    const rect = e.currentTarget.getBoundingClientRect();
    const nx = (e.clientX - rect.left) / Math.max(1, rect.width);
    const ny = (e.clientY - rect.top) / Math.max(1, rect.height);
    pointerPosRef.current = {
      x: (nx - 0.5) * 4.2,
      y: THREE.MathUtils.clamp(2.85 - ny * 2.1, 0.9, 2.75),
      active: true,
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    handlePointerMove(e);
    if (phaseRef.current !== 'PLAYING') return;
    if (actRef.current === 'BOSS_PIE_BATTLE' || actRef.current === 'OUTDOOR_MENAGERIE') {
      manualQueueRef.current.push('THROW_PIE');
    } else if (actRef.current === 'TRAMPOLINE_LAUNCH') {
      manualQueueRef.current.push('JUMP');
    }
  };

  const progressPct = Math.min(100, (meters / CIRCUS_TOTAL_METERS) * 100);
  const accuracyPct = totalObstacles > 0 ? Math.round((dodges / totalObstacles) * 100) : 100;

  return (
    <div
      onPointerMove={handlePointerMove}
      onPointerDown={handlePointerDown}
      className={`relative w-full ${
        fullscreenLayout ? 'h-full' : 'h-[72vh] min-h-[460px] rounded-2xl'
      } overflow-hidden bg-sky-400 text-white select-none`}
    >
      {/* 3D WebGL Viewport */}
      <div ref={mountRef} className="absolute inset-0 w-full h-full" />

      {/* Speed lines around edges during fast running, falling & cannon flight */}
      {phase === 'PLAYING' &&
        activeCue !== 'SKY_TIGHTROPE' &&
        activeCue !== 'PIE_BATTLE' &&
        activeCue !== 'BIZARRE_360' && (
          <div
            aria-hidden="true"
            className={`pointer-events-none absolute inset-0 z-10 ${
              activeCue === 'CANNON_FLY' ||
              activeCue === 'TRAMPOLINE' ||
              activeCue === 'CLOWN_PUSH_FALL'
                ? 'opacity-55'
                : 'opacity-26'
            }`}
            style={{
              background:
                'repeating-conic-gradient(from 0deg at 50% 50%, rgba(255,255,255,0.45) 0deg 1.1deg, transparent 1.1deg 13deg)',
              maskImage: 'radial-gradient(circle at center, transparent 54%, black 92%)',
              WebkitMaskImage: 'radial-gradient(circle at center, transparent 54%, black 92%)',
            }}
          />
        )}

      {/* Subtle feedback vignette / cream splat / explosion flash */}
      {flashKind !== 'none' && (
        <div
          aria-hidden="true"
          className={`pointer-events-none absolute inset-0 z-20 ${
            flashKind === 'boom'
              ? 'bg-amber-300/45 shadow-[inset_0_0_160px_rgba(249,115,22,0.95)]'
              : flashKind === 'cream'
                ? 'bg-white/25 shadow-[inset_0_0_120px_rgba(255,255,255,0.85)]'
                : flashKind === 'bonk'
                  ? 'shadow-[inset_0_0_120px_rgba(239,68,68,0.8)]'
                  : 'shadow-[inset_0_0_90px_rgba(250,204,21,0.55)]'
          }`}
        />
      )}

      {/* TOP PROGRESS BAR + DISTANCE METER + CLEAN ACT TEXT */}
      {phase === 'PLAYING' && (
        <div className="pointer-events-none absolute inset-x-0 top-0 z-20 px-4 sm:px-8 pt-4 sm:pt-5">
          <div className="max-w-4xl mx-auto space-y-1.5">
            <div className="flex items-center gap-4">
              <div className="relative flex-1 h-5 sm:h-6 rounded-full bg-slate-900/75 border-[3px] border-blue-600 shadow-lg overflow-visible">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-yellow-300 via-amber-400 to-yellow-300 transition-[width] duration-150"
                  style={{ width: `${progressPct}%` }}
                />
                <div
                  className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 transition-[left] duration-150 drop-shadow-[0_3px_0_rgba(15,23,42,0.75)]"
                  style={{ left: `${progressPct}%` }}
                >
                  <BlueHudHead className="w-12 h-10 sm:w-14 sm:h-12" />
                </div>
                <div className="absolute -right-2 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full bg-blue-600 border-2 border-yellow-300 flex items-center justify-center shadow-lg">
                  <Flag className="w-4 h-4 text-yellow-300 fill-yellow-300" />
                </div>
              </div>

              <div className="font-mono tabular-nums text-2xl sm:text-4xl font-black text-yellow-300 drop-shadow-[0_3px_0_rgba(15,23,42,0.95)] shrink-0">
                {meters}M
              </div>
            </div>

            <div className="flex items-center justify-between text-xs sm:text-sm font-bold text-white drop-shadow-[0_2px_2px_rgba(15,23,42,0.95)] px-1">
              <span>
                {currentAct === 'TENT_RUN' && circusVariant === 'bizarre-corridor'
                  ? 'Acto 1 · Circo Bizarro Recorrido'
                  : currentAct === 'OUTDOOR_MENAGERIE' && fruzerReady
                    ? 'Acto 4 · Feria del Circo'
                    : ACT_LABELS[currentAct]}
              </span>
              {altitudeM >= 5 && (
                <span className="font-mono tabular-nums text-yellow-300">
                  ALTURA: {altitudeM}M
                </span>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ACT 2: GIANT POMNI BOSS HP BAR (PIE BATTLE!) */}
      {phase === 'PLAYING' && currentAct === 'BOSS_PIE_BATTLE' && (
        <>
          <div className="pointer-events-none absolute inset-x-0 top-20 sm:top-24 z-30 flex justify-center px-4">
            <div className="w-full max-w-xl rounded-2xl bg-slate-950/90 border-2 border-rose-400 px-5 py-3 shadow-2xl">
              <div className="flex items-center justify-between mb-1.5">
                <span className="font-display text-base sm:text-xl font-black text-rose-300">
                  POMNI GIGANTE · ENERGÍA
                </span>
                <span className="font-mono tabular-nums text-base sm:text-xl font-black text-yellow-300">
                  {bossHp}%
                </span>
              </div>
              <div className="w-full h-5 rounded-full bg-slate-800 border-2 border-white/20 overflow-hidden">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-red-600 via-rose-500 to-amber-400 transition-[width] duration-150"
                  style={{ width: `${bossHp}%` }}
                />
              </div>
            </div>
          </div>

          <div className="pointer-events-none absolute inset-x-0 bottom-8 sm:bottom-10 z-20 flex justify-center px-4">
            <div className="flex items-center gap-3 px-6 py-3 rounded-2xl bg-slate-950/90 border-2 border-yellow-300 shadow-2xl">
              <Hand className="w-7 h-7 text-yellow-300 shrink-0" />
              <div>
                <div className="font-display text-lg sm:text-2xl font-black text-yellow-300 leading-none">
                  ¡ATRÁPALAS CON TUS MANOS Y LANZA TARTAZOS!
                </div>
                <div className="text-xs sm:text-sm text-slate-200 mt-1">
                  Mueve tus manos (o ratón / Espacio) hacia cada tarta brillante · Tartazos: {piesHit}
                </div>
              </div>
            </div>
          </div>
        </>
      )}

      {/* Red top special banners intentionally hidden */}

      {/* ACT 6: SKY-HIGH TIGHTROPE LIVE BALANCE HUD (28M HEIGHT · BRAZOS EN CRUZ) */}
      {phase === 'PLAYING' && activeCue === 'SKY_TIGHTROPE' && (
        <div className="pointer-events-none absolute inset-x-0 bottom-8 sm:bottom-10 z-20 flex flex-col items-center gap-3 px-4">
          <div className="flex items-center gap-3 px-6 py-3 rounded-2xl bg-slate-950/90 border-2 border-yellow-300 shadow-2xl">
            <MoveHorizontal className="w-8 h-8 text-yellow-300 shrink-0" />
            <div>
              <div className="font-display text-xl sm:text-2xl font-black text-yellow-300 leading-none">
                ¡BRAZOS EN CRUZ · 36M SOBRE EL CIRCO!
              </div>
              <div className="text-xs sm:text-sm text-slate-200 mt-1">
                {armsCrossOk
                  ? '¡Equilibrio perfecto sobre las nubes!'
                  : 'Abre bien los brazos a los lados (o usa ← / →)'}
              </div>
            </div>
          </div>

          <div className="w-72 sm:w-96 h-4 rounded-full bg-slate-900/90 border-2 border-white/25 relative overflow-hidden">
            <div className="absolute inset-y-0 left-[30%] right-[30%] bg-emerald-500/55" />
            <div
              className="absolute top-0 bottom-0 w-4 -ml-2 rounded-full bg-yellow-300 border-2 border-slate-950 shadow transition-[left] duration-75"
              style={{ left: `${50 + balanceMeter * 46}%` }}
            />
          </div>
        </div>
      )}

      {/* HUMAN CANNON IGNITION COUNTDOWN */}
      {phase === 'PLAYING' && activeCue === 'CANNON_LOAD' && (
        <div className="pointer-events-none absolute inset-0 z-30 flex flex-col items-center justify-center">
          {cannonCountdown !== null && (
            <div className="font-mono tabular-nums text-8xl sm:text-9xl font-black text-yellow-300 drop-shadow-[0_8px_0_#991b1b]">
              {cannonCountdown}
            </div>
          )}
          <div className="mt-2 px-5 py-2 rounded-xl bg-slate-950/90 border-2 border-amber-400 text-amber-300 font-display text-xl sm:text-2xl font-black">
            ¡ENCENDIENDO MECHA DEL CAÑÓN!
          </div>
        </div>
      )}

      {/* HUMAN CANNON FLIGHT PROMPT */}
      {phase === 'PLAYING' && activeCue === 'CANNON_FLY' && (
        <div className="pointer-events-none absolute inset-x-0 bottom-8 z-20 flex justify-center px-4">
          <div className="flex items-center gap-3 px-6 py-3 rounded-2xl bg-slate-950/90 border-2 border-amber-400">
            <Flame className="w-7 h-7 text-amber-400" />
            <div className="font-display text-xl sm:text-2xl font-black text-amber-300">
              ¡VUELA POR LOS AROS FUERA DE LA CARPA!
            </div>
          </div>
        </div>
      )}

      {/* CHAMBOULE TOUT BALL LAUNCHER HUD */}
      {phase === 'PLAYING' && activeCue === 'CAN_TOSS' && (
        <div className="pointer-events-none absolute inset-x-0 bottom-8 z-20 flex justify-center px-4">
          <div className="flex items-center gap-3 px-6 py-3 rounded-2xl bg-slate-950/90 border-2 border-yellow-300 shadow-2xl">
            <Target className="w-7 h-7 text-yellow-300 shrink-0" />
            <div>
              <div className="font-display text-lg sm:text-2xl font-black text-yellow-300 leading-none">
                CHAMBOULE TOUT · BOLAS RESTANTES: {Math.max(0, 3 - canBallsUsed)} / 3
              </div>
              <div className="text-xs sm:text-sm text-slate-200 mt-1">
                Apunta con ← / → o ratón y dispara con Espacio o clic para derribar las tazas
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ACT 5: TRAMPOLINE MULTI-JUMP CHARGE PROGRESS BAR */}
      {phase === 'PLAYING' && currentAct === 'TRAMPOLINE_LAUNCH' && (
        <div className="pointer-events-none absolute inset-x-0 bottom-8 sm:bottom-10 z-20 flex flex-col items-center gap-2.5 px-4">
          <div className="w-full max-w-md rounded-2xl bg-slate-950/90 border-2 border-cyan-300 px-5 py-3.5 shadow-2xl">
            <div className="flex items-center justify-between gap-3 mb-2">
              <div className="flex items-center gap-2.5">
                <ArrowUp className="w-6 h-6 text-yellow-300 shrink-0 animate-bounce" />
                <span className="font-display text-base sm:text-xl font-black text-yellow-300 leading-none">
                  {trampolineChargePct >= 100
                    ? '¡IMPULSO MÁXIMO AL CIELO!'
                    : '¡SALTA SIN PARAR!'}
                </span>
              </div>
              <span className="font-mono tabular-nums text-base sm:text-xl font-black text-cyan-300">
                {trampolineChargePct}%
              </span>
            </div>
            <div className="w-full h-5 rounded-full bg-slate-800 border-2 border-white/25 overflow-hidden">
              <div
                className="h-full rounded-full bg-gradient-to-r from-cyan-400 via-yellow-300 to-fuchsia-400 transition-[width] duration-150"
                style={{ width: `${Math.min(100, trampolineChargePct)}%` }}
              />
            </div>
            <div className="flex items-center justify-between text-xs sm:text-sm text-slate-200 mt-1.5">
              <span>Salta (↑ / Espacio / clic) para subir más alto</span>
              <span className="font-mono tabular-nums font-bold text-yellow-300">
                Saltos: {trampolineJumps} / 9
              </span>
            </div>
          </div>
        </div>
      )}

      {/* ACT 7B: BIZARRE CIRCUS 360° PANORAMIC VIEW HUD */}
      {phase === 'PLAYING' && activeCue === 'BIZARRE_360' && (
        <div className="pointer-events-none absolute inset-x-0 bottom-8 z-20 flex justify-center px-4">
          <div className="flex items-center gap-4 px-6 py-3 rounded-2xl bg-slate-950/90 border-2 border-fuchsia-400 shadow-2xl">
            <Eye className="w-7 h-7 text-fuchsia-300 shrink-0" />
            <div>
              <div className="font-display text-lg sm:text-2xl font-black text-fuchsia-200 leading-none">
                EXPLORANDO EL CIRCO BIZARRO · {bizarreDeg}° / 360°
              </div>
              <div className="w-56 sm:w-72 h-2.5 mt-2 rounded-full bg-slate-800 overflow-hidden">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-fuchsia-400 via-yellow-300 to-cyan-300 transition-[width] duration-100"
                  style={{ width: `${Math.min(100, (bizarreDeg / 360) * 100)}%` }}
                />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* GIANT ACTION SIGN (JUMP / DUCK / LEFT / RIGHT) */}
      {phase === 'PLAYING' &&
        (activeCue === 'JUMP' ||
          activeCue === 'DUCK' ||
          activeCue === 'LEFT' ||
          activeCue === 'RIGHT') && (
          <div className="pointer-events-none absolute inset-x-0 top-24 sm:top-28 z-20 flex justify-center px-4">
            <div
              className={`flex flex-col items-center justify-center px-7 py-3.5 rounded-2xl border-4 shadow-2xl ${
                activeCue === 'JUMP'
                  ? 'bg-sky-950/90 border-cyan-300 text-cyan-300'
                  : activeCue === 'DUCK'
                    ? 'bg-amber-950/90 border-yellow-300 text-yellow-300'
                    : 'bg-purple-950/90 border-fuchsia-300 text-fuchsia-200'
              }`}
            >
              {activeCue === 'JUMP' && <ArrowUp className="w-11 h-11 stroke-[3.5]" />}
              {activeCue === 'DUCK' && <ArrowDown className="w-11 h-11 stroke-[3.5]" />}
              {activeCue === 'LEFT' && <ArrowLeft className="w-11 h-11 stroke-[3.5]" />}
              {activeCue === 'RIGHT' && <ArrowRight className="w-11 h-11 stroke-[3.5]" />}
              <div className="font-display text-2xl sm:text-3xl font-black tracking-tight mt-0.5 drop-shadow">
                {activeCue === 'JUMP'
                  ? '¡SALTA!'
                  : activeCue === 'DUCK'
                    ? '¡AGÁCHATE!'
                    : activeCue === 'LEFT'
                      ? '¡IZQUIERDA!'
                      : '¡DERECHA!'}
              </div>
            </div>
          </div>
        )}

      {/* COUNTDOWN OVERLAY */}
      {phase === 'COUNTDOWN' && (
        <div className="pointer-events-none absolute inset-0 z-30 flex flex-col items-center justify-center bg-slate-950/45">
          <div className="font-mono tabular-nums text-8xl sm:text-9xl font-black text-yellow-300 drop-shadow-[0_8px_0_#b91c1c]">
            {countdownNum}
          </div>
          <p className="mt-3 text-lg sm:text-2xl font-extrabold text-white drop-shadow">
            ¡El Gran Circo Loco está a punto de empezar!
          </p>
        </div>
      )}

      {/* PRE-GAME BRIEFING OVERLAY */}
      {phase === 'READY' && (
        <div className="absolute inset-0 z-30 flex items-center justify-center p-3 sm:p-6 bg-slate-950/75 overflow-y-auto">
          <div className="w-full max-w-2xl rounded-3xl bg-slate-900 border-2 border-yellow-400/55 p-5 sm:p-7 shadow-2xl space-y-4 my-auto">
            <div className="space-y-1.5">
              <div className="text-xs font-semibold text-yellow-300 flex flex-wrap items-center gap-2">
                <span>7 Actos · 1.000 Metros</span>
                <span aria-hidden="true">·</span>
                <span>{pomniReady ? 'Pomni 3D listo' : 'Cargando Pomni...'}</span>
                <span aria-hidden="true">·</span>
                <span>{bizarreReady ? 'Circo Bizarro 3D listo' : 'Cargando Circo Bizarro...'}</span>
                <span aria-hidden="true">·</span>
                <span>{fruzerReady ? 'Feria 3D lista' : 'Cargando Feria 3D...'}</span>
              </div>
              <h1 className="font-display text-2xl sm:text-4xl font-black text-white [text-wrap:balance]">
                {circusVariant === 'bizarre-corridor'
                  ? 'Circo Bizarro 3D · Recorrido'
                  : 'El Gran Circo Loco 3D'}
              </h1>
              <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
                {circusVariant === 'bizarre-corridor'
                  ? 'Corre 1:30 por dentro del Circo Bizarro clonado con bombillas parpadeantes, arcos de transición y alfombra de 3 carriles con giros 180°, derrota a Pomni gigante a tartazos y sal disparado del cañón hacia el exterior de animales, colchoneta y cuerda.'
                  : 'Corre 1:30 por la carpa con giros 180°, derrota a Pomni gigante a tartazos estilo portero hasta hacerla explotar, sal disparado del cañón a la zona exterior de animales en jaulas, rebota en la colchoneta gigante y cruza la cuerda floja a 28 metros de altura.'}
              </p>
            </div>

            {/* Scenario Variant Selector: Carpa Clásica vs Circo Bizarro Recorrido */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setCircusVariant('classic')}
                className={`flex items-center gap-3 px-3.5 py-2.5 rounded-xl border text-left transition-colors cursor-pointer ${
                  circusVariant === 'classic'
                    ? 'bg-red-500/20 border-red-400 text-white'
                    : 'bg-slate-950/70 border-white/10 text-slate-300 hover:border-white/25'
                }`}
              >
                <Sparkles className="w-5 h-5 text-red-400 shrink-0" />
                <div className="min-w-0">
                  <div className="text-sm font-bold whitespace-nowrap">🎪 Carpa Clásica</div>
                  <div className="text-[11px] text-slate-400 truncate">Gran Carpa roja y crema original</div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => setCircusVariant('bizarre-corridor')}
                className={`flex items-center gap-3 px-3.5 py-2.5 rounded-xl border text-left transition-colors cursor-pointer ${
                  circusVariant === 'bizarre-corridor'
                    ? 'bg-fuchsia-500/20 border-fuchsia-400 text-white'
                    : 'bg-slate-950/70 border-white/10 text-slate-300 hover:border-white/25'
                }`}
              >
                <Eye className="w-5 h-5 text-fuchsia-400 shrink-0" />
                <div className="min-w-0">
                  <div className="text-sm font-bold whitespace-nowrap">🌀 Circo Bizarro · Recorrido</div>
                  <div className="text-[11px] text-slate-400 truncate">Pasillo clonado con bombillas y arcos</div>
                </div>
              </button>
            </div>

            {/* Dual Quality Mode Selector: YouTube Ultra 4K vs Smart TV Ligero */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => handleSelectQuality('ultra-pbr')}
                className={`flex items-center gap-3 px-3.5 py-2.5 rounded-xl border text-left transition-colors cursor-pointer ${
                  graphicsQuality === 'ultra-pbr'
                    ? 'bg-emerald-500/20 border-emerald-400 text-white'
                    : 'bg-slate-950/70 border-white/10 text-slate-300 hover:border-white/25'
                }`}
              >
                <Monitor className="w-5 h-5 text-emerald-400 shrink-0" />
                <div className="min-w-0">
                  <div className="text-xs sm:text-sm font-bold whitespace-nowrap">
                    🎬 Calidad YouTube Ultra 4K {!isAutoTvDevice ? '(Auto PC)' : ''}
                  </div>
                  <div className="text-[11px] text-slate-400 truncate">
                    MSAA 2x, texturas 100%, 16x, ACES + Bloom
                  </div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => handleSelectQuality('toon-ink')}
                className={`flex items-center gap-3 px-3.5 py-2.5 rounded-xl border text-left transition-colors cursor-pointer ${
                  graphicsQuality === 'toon-ink'
                    ? 'bg-amber-500/20 border-amber-400 text-white'
                    : 'bg-slate-950/70 border-white/10 text-slate-300 hover:border-white/25'
                }`}
              >
                <Tv className="w-5 h-5 text-amber-400 shrink-0" />
                <div className="min-w-0">
                  <div className="text-xs sm:text-sm font-bold whitespace-nowrap">
                    📺 Modo Smart TV (Ligero) {isAutoTvDevice ? '(Auto TV)' : ''}
                  </div>
                  <div className="text-[11px] text-slate-400 truncate">
                    Fluido con todas las texturas nítidas · 1x
                  </div>
                </div>
              </button>
            </div>

            {/* Interactive vs YouTube Video Auto-Pilot Mode */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setPlayMode('youtube-auto')}
                className={`flex items-center gap-3 px-3.5 py-2.5 rounded-xl border text-left transition-colors cursor-pointer ${
                  playMode === 'youtube-auto'
                    ? 'bg-yellow-400/15 border-yellow-300 text-white'
                    : 'bg-slate-950/70 border-white/10 text-slate-300 hover:border-white/25'
                }`}
              >
                <Video className="w-5 h-5 text-yellow-300 shrink-0" />
                <div className="min-w-0">
                  <div className="text-sm font-bold whitespace-nowrap">Modo Vídeo / YouTube</div>
                  <div className="text-[11px] text-slate-400 truncate">Piloto automático completo los 7 actos</div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => setPlayMode('interactive')}
                className={`flex items-center gap-3 px-3.5 py-2.5 rounded-xl border text-left transition-colors cursor-pointer ${
                  playMode === 'interactive'
                    ? 'bg-cyan-500/15 border-cyan-400 text-white'
                    : 'bg-slate-950/70 border-white/10 text-slate-300 hover:border-white/25'
                }`}
              >
                <Sparkles className="w-5 h-5 text-cyan-400 shrink-0" />
                <div className="min-w-0">
                  <div className="text-sm font-bold whitespace-nowrap">Interactivo (Cámara/Teclado)</div>
                  <div className="text-[11px] text-slate-400 truncate">Esquiva, lanza tartas y brazos en cruz</div>
                </div>
              </button>
            </div>

            {/* Voice toggle + Direct Act Jump Buttons */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-white/10">
              <button
                type="button"
                onClick={() => setVoiceEnabled((v) => !v)}
                className="inline-flex items-center gap-2 px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-slate-200 cursor-pointer whitespace-nowrap"
              >
                {voiceEnabled ? (
                  <Volume2 className="w-4 h-4 text-emerald-400" />
                ) : (
                  <VolumeX className="w-4 h-4 text-slate-400" />
                )}
                <span>{voiceEnabled ? 'Voz ON' : 'Voz OFF'}</span>
              </button>

              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => startCircusRun('BOSS_PIE_BATTLE', 0)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-bold text-rose-300 cursor-pointer whitespace-nowrap"
                >
                  <Target className="w-3.5 h-3.5" />
                  <span>Batalla Tartas</span>
                </button>
                <button
                  type="button"
                  onClick={() => startCircusRun('CANNON_LOAD', 0)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-bold text-amber-300 cursor-pointer whitespace-nowrap"
                >
                  <Flame className="w-3.5 h-3.5" />
                  <span>Cañón Exterior</span>
                </button>
                <button
                  type="button"
                  onClick={() => startCircusRun('OUTDOOR_MENAGERIE', 0)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-bold text-emerald-300 cursor-pointer whitespace-nowrap"
                >
                  <Trees className="w-3.5 h-3.5" />
                  <span>{fruzerReady ? 'Feria del Circo' : 'Feria / Animales'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => startCircusRun('TRAMPOLINE_LAUNCH', 0)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-bold text-yellow-300 cursor-pointer whitespace-nowrap"
                >
                  <MoveHorizontal className="w-3.5 h-3.5" />
                  <span>Colchoneta + Cuerda</span>
                </button>
                <button
                  type="button"
                  onClick={() => startCircusRun('SKY_TIGHTROPE', 14.5)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-bold text-fuchsia-300 cursor-pointer whitespace-nowrap"
                >
                  <Eye className="w-3.5 h-3.5" />
                  <span>Empujón + Circo Bizarro 360°</span>
                </button>
              </div>
            </div>

            <button
              type="button"
              onClick={() => startCircusRun('TENT_RUN', 0)}
              className="w-full py-4 px-6 rounded-2xl bg-yellow-400 hover:bg-yellow-300 text-slate-950 font-display text-lg font-black flex items-center justify-center gap-2.5 transition-colors cursor-pointer shadow-lg"
            >
              <Play className="w-5 h-5 fill-current" />
              <span>¡Empezar Aventura Completa (1.000M)!</span>
            </button>
          </div>
        </div>
      )}

      {/* FINISH SCREEN */}
      {phase === 'FINISHED' && (
        <div className="absolute inset-0 z-30 flex items-center justify-center p-4 bg-slate-950/85">
          <div className="w-full max-w-md rounded-3xl bg-slate-900 border-2 border-yellow-400/60 p-6 sm:p-8 shadow-2xl space-y-6 text-center">
            <div className="space-y-1">
              <div className="text-xs font-semibold text-yellow-300">¡Los 6 Actos Completados!</div>
              <h2 className="font-display text-3xl sm:text-4xl font-black text-white">
                ¡Gran Circo Superado!
              </h2>
            </div>

            <div className="grid grid-cols-3 gap-3 py-4 border-y border-white/10">
              <div>
                <div className="text-xs text-slate-400">Tartazos</div>
                <div className="font-mono tabular-nums text-2xl sm:text-3xl font-bold text-rose-400 mt-1">
                  {piesHit}
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-400">Precisión</div>
                <div className="font-mono tabular-nums text-2xl sm:text-3xl font-bold text-cyan-400 mt-1">
                  {accuracyPct}%
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-400">Combo</div>
                <div className="font-mono tabular-nums text-2xl sm:text-3xl font-bold text-yellow-300 mt-1">
                  x{combo}
                </div>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row gap-3">
              <button
                type="button"
                onClick={() => startCircusRun('TENT_RUN', 0)}
                className="flex-1 py-3.5 px-5 rounded-xl bg-yellow-400 hover:bg-yellow-300 text-slate-950 font-display font-black flex items-center justify-center gap-2 cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" />
                <span>Jugar Otra Vez</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  phaseRef.current = 'READY';
                  setPhase('READY');
                }}
                className="py-3.5 px-5 rounded-xl bg-slate-800 hover:bg-slate-700 text-white font-semibold cursor-pointer"
              >
                Elegir Acto
              </button>
            </div>
          </div>
        </div>
      )}

      {/* WEBGL ERROR / CONTEXT LOST */}
      {(webglError || contextLost) && (
        <div className="absolute inset-0 z-40 flex items-center justify-center p-6 bg-slate-950/90 text-center">
          <div className="max-w-md space-y-2">
            <h3 className="text-xl font-bold text-white">Gráficos 3D interrumpidos</h3>
            <p className="text-sm text-slate-300">
              {webglError ?? 'Se perdió el contexto WebGL. Recarga para continuar.'}
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
