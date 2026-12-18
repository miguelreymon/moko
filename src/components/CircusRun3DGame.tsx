import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import * as THREE from 'three';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Circle,
  Download,
  Eye,
  Flag,
  Flame,
  Hand,
  Monitor,
  MoveHorizontal,
  Play,
  RotateCcw,
  Sparkles,
  Square,
  Target,
  Trees,
  Tv,
  Video,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import type { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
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
  buildGiantClownBoss3D,
  type GiantClownBossRig,
} from '../three/circusRun/giantClownBoss3d';
import {
  loadRollerCoasterRig,
  type RollerCoasterRig,
} from '../three/circusRun/rollerCoasterLoader';
import {
  loadSkyDomeEnvironment,
  type SkyDomeRig,
} from '../three/circusRun/skyDomeLoader';
import { createBlueSpiky3D, type Character3DRig } from '../three/speedRun/characters3d';
import { createSpeedRunMaterials } from '../three/speedRun/materials';
import type { GameStateSnapshot, TelemetryPacket } from '../types/game';
import type {
  CircusHudSnapshot,
  CircusVideoCompositor,
} from '../utils/circusVideoCompositor';
import { StabilizedHandChannel } from '../utils/handSkeleton';
import { registerMemoryCleanup } from '../utils/memoryCleanup';
import { recordMokoGameResult } from '../utils/mokoProgress';
import { liveTelemetryBus } from '../utils/telemetryBus';
import {
  AdaptiveResolutionScaler,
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

type CircusPhase = 'READY' | 'INTRO_SHOWCASE' | 'INTRO_READY_Q' | 'COUNTDOWN' | 'PLAYING' | 'FINISHED';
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
  | 'ZIPLINE_FIREWORKS';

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
  | 'ZIPLINE'
  | 'PODIUM';

const CIRCUS_TOTAL_METERS = 1000;
const LANE_X = [-2.5, 0, 2.5] as const;

// Act durations (seconds)
const ACT_DURATIONS: Record<CircusAct, number> = {
  TENT_RUN: 45.2, // Punchy Act 1: clown chase -> ball chase -> more obstacles -> Giant Clown Boss!
  BOSS_PIE_BATTLE: 38.0, // Includes 3rd-hit Giant Counter-Pie dodge + ends immediately when Boss HP reaches 0!
  BOSS_EXPLODE: 3.2,
  CANNON_LOAD: 4.2,
  CANNON_FLY: 10.6, // Extended aerial sky-ring flight!
  OUTDOOR_MENAGERIE: 82.3, // Fairground tour + Knife Duel + Shooting Booth + Coaster Climb Birds -> Trampoline!
  TRAMPOLINE_LAUNCH: 35.0, // Completes early as soon as multi-jump bar hits 100% + mega-leap!
  SKY_TIGHTROPE: 16.5,
  ZIPLINE_FIREWORKS: 13.2,
};

const ACT_PROGRESS_BANDS: Record<CircusAct, [number, number]> = {
  TENT_RUN: [0, 390],
  BOSS_PIE_BATTLE: [390, 470],
  BOSS_EXPLODE: [470, 490],
  CANNON_LOAD: [490, 510],
  CANNON_FLY: [510, 585],
  OUTDOOR_MENAGERIE: [585, 765],
  TRAMPOLINE_LAUNCH: [765, 815],
  SKY_TIGHTROPE: [815, 910],
  ZIPLINE_FIREWORKS: [910, 1000],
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
    startSec: 1.0,
    endSec: 3.6,
    banner: '🎪 ¡GRAN AVENIDA DE LA FERIA DEL CIRCO!',
    voice: '¡Recorremos la gran avenida entre el tren y el castillo inflable!',
  },
  {
    id: 'fruzer-east-plaza',
    startSec: 5.2,
    endSec: 8.4,
    banner: '☕ ¡PLAZA DEL ESTE!',
    voice: '¡Giramos por la plaza del este!',
  },
  {
    id: 'fruzer-stalls-ferris',
    startSec: 30.7,
    endSec: 34.4,
    banner: '🎡 ¡PUESTOS DE FERIA Y GRAN NORIA!',
    voice: '¡Mira qué ambiente entre los puestos de feria y la gran noria!',
  },
  {
    id: 'fruzer-approach-booth',
    startSec: 34.8,
    endSec: 38.4,
    banner: '🎯 ¡HACIA EL PUESTO DE MOKO CIRCUS!',
    voice: '¡Allí delante está la caseta de Moko Circus para lanzar pelotas a las tazas!',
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

const COASTER_BIRD_SEQUENCE: Array<{
  cmd: 'LEFT' | 'DUCK' | 'RIGHT';
  banner: string;
  voice: string;
}> = [
  {
    cmd: 'LEFT',
    banner: '🐦 ¡BANDADA DE 3 PÁJAROS! · ¡IZQUIERDA!',
    voice: '¡Cuidado, bandada de pájaros! ¡Izquierda!',
  },
  {
    cmd: 'DUCK',
    banner: '🐦 ¡3 PÁJAROS BAJOS! · ¡AGÁCHATE!',
    voice: '¡Agáchate!',
  },
  {
    cmd: 'RIGHT',
    banner: '🐦 ¡OTRA BANDADA DE 3 PÁJAROS! · ¡DERECHA!',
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

  const isAutoTvDevice = isSmartTvBrowser();
  const [phase, setPhase] = useState<CircusPhase>('READY');
  const [playMode, setPlayMode] = useState<PlayMode>(() =>
    isAutoTvDevice ? 'interactive' : 'youtube-auto',
  );
  const [circusVariant, setCircusVariant] = useState<CircusVariant>(initialCircusVariant);
  const [graphicsQuality, setGraphicsQualityState] = useState<GraphicsQualityMode>(() =>
    getGraphicsQuality(),
  );
  const [voiceEnabled, setVoiceEnabled] = useState(true);
  const [countdownNum, setCountdownNum] = useState(3);
  const [bizarreReady, setBizarreReady] = useState(false);
  const [fruzerReady, setFruzerReady] = useState(false);
  const [allAssetsSettled, setAllAssetsSettled] = useState(false);
  const [isPreparingExport, setIsPreparingExport] = useState(false);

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
  const [flashKind, setFlashKind] = useState<'none' | 'good' | 'bonk' | 'boom' | 'cream' | 'light'>('none');
  const [contextLost, setContextLost] = useState(false);
  const [webglError, setWebglError] = useState<string | null>(null);
  const [isRecordingVideo, setIsRecordingVideo] = useState(false);
  const [recordingElapsedSec, setRecordingElapsedSec] = useState(0);
  const [exportedVideo, setExportedVideo] = useState<{
    url: string;
    filename: string;
    sizeMb: string;
  } | null>(null);
  const [recordingError, setRecordingError] = useState<string | null>(null);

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
  const introStartRef = useRef(0);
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
  const canvasElemRef = useRef<HTMLCanvasElement | null>(null);
  const compositorRef = useRef<CircusVideoCompositor | null>(null);
  const hudSnapshotRef = useRef<CircusHudSnapshot>({
    phase: 'READY',
    currentAct: 'TENT_RUN',
    activeCue: 'NONE',
    progressPct: 0,
    bossHp: 100,
    countdownNum: 3,
    cannonCountdown: null,
    canBallsUsed: 0,
    trampolineChargePct: 0,
    trampolineJumps: 0,
    balanceMeter: 0,
    armsCrossOk: false,
    flashKind: 'none',
    specialBanner: null,
    introElapsedSec: 0,
    timeSec: 0,
  });
  const pendingYoutubeRecordRef = useRef(false);
  const allAssetsSettledRef = useRef(false);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);
  const recordVideoStreamRef = useRef<MediaStream | null>(null);
  const recordTimerRef = useRef<number | null>(null);
  const recordStartMsRef = useRef(0);
  const autoExportTimeoutRef = useRef<number | null>(null);
  const autoExportOnFinishRef = useRef(false);
  const exportedVideoUrlRef = useRef<string | null>(null);
  const deferMusicForRecordRef = useRef(false);
  const tvStageHooksRef = useRef<{
    ensureBizarreLoaded: () => void;
    ensureOutdoorLoaded: () => void;
  } | null>(null);

  phaseRef.current = phase;
  playModeRef.current = playMode;
  circusVariantRef.current = circusVariant;
  externalPausedRef.current = externalPaused;
  allAssetsSettledRef.current = allAssetsSettled;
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
    (kind: 'good' | 'bonk' | 'boom' | 'cream' | 'light', ms = 220) => {
      hudSnapshotRef.current.flashKind = kind;
      setFlashKind(kind);
      window.setTimeout(() => {
        if (hudSnapshotRef.current.flashKind === kind) {
          hudSnapshotRef.current.flashKind = 'none';
        }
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
    } else if (
      !deferMusicForRecordRef.current &&
      (phase === 'PLAYING' ||
        phase === 'INTRO_SHOWCASE' ||
        phase === 'INTRO_READY_Q' ||
        (phase === 'COUNTDOWN' && playMode === 'youtube-auto'))
    ) {
      audioRef.current?.startMusic();
    }
  }, [externalPaused, phase, playMode]);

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

  const triggerBlobDownload = useCallback((url: string, filename: string) => {
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    window.setTimeout(() => {
      if (a.parentNode) a.parentNode.removeChild(a);
    }, 250);
  }, []);

  const stopAndExportRecording = useCallback(() => {
    if (autoExportTimeoutRef.current !== null) {
      window.clearTimeout(autoExportTimeoutRef.current);
      autoExportTimeoutRef.current = null;
    }
    autoExportOnFinishRef.current = false;
    if (recordTimerRef.current !== null) {
      window.clearInterval(recordTimerRef.current);
      recordTimerRef.current = null;
    }
    const recorder = mediaRecorderRef.current;
    if (recorder && recorder.state !== 'inactive') {
      try {
        recorder.stop();
      } catch {
        setIsRecordingVideo(false);
      }
    } else {
      setIsRecordingVideo(false);
    }
  }, []);

  const startYoutubeVideoRecording = useCallback(
    async (onPrepareScene?: () => void): Promise<boolean> => {
      if (isSmartTvBrowser()) {
        return false;
      }
      setRecordingError(null);
      const webglCanvas = canvasElemRef.current;
      if (!webglCanvas || typeof MediaRecorder === 'undefined') {
        setRecordingError('Tu navegador no soporta la grabación de vídeo desde WebGL.');
        return false;
      }

      // Stop any previous active recording without triggering stale export
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        try {
          mediaRecorderRef.current.onstop = null;
          mediaRecorderRef.current.stop();
        } catch {
          // Ignore
        }
      }
      if (recordVideoStreamRef.current) {
        recordVideoStreamRef.current.getTracks().forEach((t) => t.stop());
        recordVideoStreamRef.current = null;
      }
      if (compositorRef.current) {
        compositorRef.current.dispose();
        compositorRef.current = null;
      }
      if (recordTimerRef.current !== null) {
        window.clearInterval(recordTimerRef.current);
        recordTimerRef.current = null;
      }

      // Size the 2D HUD + 3D YouTube compositor to Full HD 1080p (matching WebGL aspect ratio)
      const srcW = Math.max(webglCanvas.width || 1920, 640);
      const srcH = Math.max(webglCanvas.height || 1080, 360);
      const aspect = srcW / srcH;
      let outW = Math.min(1920, Math.max(1280, srcW));
      let outH = Math.round(outW / aspect);
      if (outH > 1080) {
        outH = 1080;
        outW = Math.round(outH * aspect);
      }

      let compositor: CircusVideoCompositor;
      try {
        const { CircusVideoCompositor: CompositorCtor } = await import(
          '../utils/circusVideoCompositor'
        );
        compositor = new CompositorCtor(outW, outH);
      } catch {
        setRecordingError('No se pudo inicializar el compositor de vídeo HD.');
        return false;
      }

      // Stop any stale music & pre-warm Web Audio + decode MP3 into RAM before recording starts!
      audioRef.current?.stopMusic();
      const [audioStream] = await Promise.all([
        audioRef.current ? audioRef.current.prepareForRecording() : Promise.resolve(null),
        compositor.waitForAssets(),
      ]);

      if (typeof compositor.canvas.captureStream !== 'function') {
        compositor.dispose();
        setRecordingError('Tu navegador no soporta captureStream para exportar vídeo.');
        return false;
      }

      // Switch to INTRO_SHOWCASE & commit React layout BEFORE recorder.start() so there is zero frame-0 stutter
      if (onPrepareScene) {
        deferMusicForRecordRef.current = true;
        onPrepareScene();
        await new Promise<void>((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
        );
      }

      compositorRef.current = compositor;
      // Prime first frame immediately with the live INTRO_SHOWCASE frame so frame 0 is crystal clear
      compositor.compositeFrame(webglCanvas, hudSnapshotRef.current);

      const videoStream = compositor.canvas.captureStream(60);
      recordVideoStreamRef.current = videoStream;

      const combinedTracks: MediaStreamTrack[] = [...videoStream.getVideoTracks()];
      if (audioStream) {
        for (const aTrack of audioStream.getAudioTracks()) {
          combinedTracks.push(aTrack);
        }
      }
      const mixedStream = new MediaStream(combinedTracks);

      const mimeCandidates = [
        'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
        'video/mp4',
        'video/webm;codecs=vp9,opus',
        'video/webm;codecs=vp8,opus',
        'video/webm',
      ];
      const pickedMime =
        mimeCandidates.find((m) => {
          try {
            return MediaRecorder.isTypeSupported(m);
          } catch {
            return false;
          }
        }) ?? '';

      let recorder: MediaRecorder;
      try {
        recorder = pickedMime
          ? new MediaRecorder(mixedStream, {
              mimeType: pickedMime,
              videoBitsPerSecond: 20_000_000,
              audioBitsPerSecond: 192_000,
            })
          : new MediaRecorder(mixedStream, {
              videoBitsPerSecond: 16_000_000,
              audioBitsPerSecond: 192_000,
            });
      } catch {
        try {
          recorder = pickedMime
            ? new MediaRecorder(mixedStream, {
                mimeType: pickedMime,
                videoBitsPerSecond: 12_000_000,
              })
            : new MediaRecorder(mixedStream);
        } catch {
          deferMusicForRecordRef.current = false;
          videoStream.getTracks().forEach((t) => t.stop());
          recordVideoStreamRef.current = null;
          compositor.dispose();
          compositorRef.current = null;
          setRecordingError('No se pudo iniciar MediaRecorder en este navegador.');
          return false;
        }
      }

      recordedChunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          recordedChunksRef.current.push(ev.data);
        }
      };
      recorder.onstop = () => {
        if (recordVideoStreamRef.current) {
          recordVideoStreamRef.current.getTracks().forEach((t) => t.stop());
          recordVideoStreamRef.current = null;
        }
        if (compositorRef.current) {
          compositorRef.current.dispose();
          compositorRef.current = null;
        }
        if (recordTimerRef.current !== null) {
          window.clearInterval(recordTimerRef.current);
          recordTimerRef.current = null;
        }
        setIsRecordingVideo(false);

        const chunks = recordedChunksRef.current;
        recordedChunksRef.current = [];
        if (chunks.length === 0) return;

        const finalMime = recorder.mimeType || pickedMime || 'video/webm';
        const ext = finalMime.includes('mp4') ? 'mp4' : 'webm';
        const blob = new Blob(chunks, { type: finalMime });
        const nowDate = new Date();
        const stamp = `${nowDate.getFullYear()}${String(nowDate.getMonth() + 1).padStart(2, '0')}${String(
          nowDate.getDate(),
        ).padStart(2, '0')}-${String(nowDate.getHours()).padStart(2, '0')}${String(
          nowDate.getMinutes(),
        ).padStart(2, '0')}`;
        const filename = `moko-gran-circo-youtube-4k-${stamp}.${ext}`;
        const url = URL.createObjectURL(blob);
        if (exportedVideoUrlRef.current) {
          URL.revokeObjectURL(exportedVideoUrlRef.current);
        }
        exportedVideoUrlRef.current = url;
        const sizeMb = (blob.size / (1024 * 1024)).toFixed(1);
        setExportedVideo({ url, filename, sizeMb });
        triggerBlobDownload(url, filename);
      };

      mediaRecorderRef.current = recorder;
      recordStartMsRef.current = performance.now();
      introStartRef.current = recordStartMsRef.current;
      setRecordingElapsedSec(0);
      setIsRecordingVideo(true);
      autoExportOnFinishRef.current = true;

      // Start recorder & pre-decoded Web Audio music in lockstep with zero decode delay
      recorder.start(250);
      deferMusicForRecordRef.current = false;
      audioRef.current?.startMusic();

      recordTimerRef.current = window.setInterval(() => {
        setRecordingElapsedSec(Math.floor((performance.now() - recordStartMsRef.current) / 1000));
      }, 500);

      return true;
    },
    [triggerBlobDownload],
  );

  // Auto-stop and export the recorded YouTube video shortly after the victory finale finishes
  useEffect(() => {
    if (
      phase === 'FINISHED' &&
      autoExportOnFinishRef.current &&
      mediaRecorderRef.current &&
      mediaRecorderRef.current.state !== 'inactive'
    ) {
      if (autoExportTimeoutRef.current !== null) {
        window.clearTimeout(autoExportTimeoutRef.current);
      }
      autoExportTimeoutRef.current = window.setTimeout(() => {
        stopAndExportRecording();
      }, 2200);
    }
  }, [phase, stopAndExportRecording]);

  // Cleanup recorder, compositor and blob URL on unmount
  useEffect(() => {
    return () => {
      if (autoExportTimeoutRef.current !== null) {
        window.clearTimeout(autoExportTimeoutRef.current);
      }
      if (recordTimerRef.current !== null) {
        window.clearInterval(recordTimerRef.current);
      }
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        try {
          mediaRecorderRef.current.onstop = null;
          mediaRecorderRef.current.stop();
        } catch {
          // Ignore
        }
      }
      if (recordVideoStreamRef.current) {
        recordVideoStreamRef.current.getTracks().forEach((t) => t.stop());
      }
      if (compositorRef.current) {
        compositorRef.current.dispose();
        compositorRef.current = null;
      }
      if (exportedVideoUrlRef.current) {
        URL.revokeObjectURL(exportedVideoUrlRef.current);
        exportedVideoUrlRef.current = null;
      }
    };
  }, []);

  const startCircusRun = useCallback((startAct: CircusAct = 'TENT_RUN', startSec = 0) => {
    audioRef.current?.unlock();
    if (circusVariantRef.current === 'bizarre-corridor' && (startAct === 'TENT_RUN' || startAct === 'BOSS_PIE_BATTLE')) {
      tvStageHooksRef.current?.ensureBizarreLoaded();
    }
    // Kick off staged outdoor loading once the player actually starts playing (never during TV READY screen)
    tvStageHooksRef.current?.ensureOutdoorLoaded();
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
    setAltitudeM(startAct === 'SKY_TIGHTROPE' || startAct === 'ZIPLINE_FIREWORKS' ? 36 : 0);
    setDodges(0);
    setTotalObstacles(0);
    setCombo(0);
    setActiveCue('NONE');
    setSpecialBanner(null);
    setBalanceMeter(0);
    setArmsCrossOk(false);
    setCannonCountdown(null);

    if (playModeRef.current === 'youtube-auto' && startAct === 'TENT_RUN' && startSec === 0) {
      introStartRef.current = performance.now();
      lastCountdownBeepRef.current = 4;
      setCountdownNum(3);
      phaseRef.current = 'INTRO_SHOWCASE';
      setPhase('INTRO_SHOWCASE');
      if (!deferMusicForRecordRef.current) {
        audioRef.current?.startMusic();
      }
    } else {
      countdownStartRef.current = performance.now();
      lastCountdownBeepRef.current = 4;
      setCountdownNum(3);
      phaseRef.current = 'COUNTDOWN';
      setPhase('COUNTDOWN');
      audioRef.current?.speak(
        '¡Bienvenidos al Gran Circo Loco! Tres, dos, uno.',
        true,
      );
    }
  }, []);

  // Automatically launch Ultra 4K YouTube recording once quality is 'ultra-pbr' and all 3D textures finish loading
  useEffect(() => {
    if (!pendingYoutubeRecordRef.current) return;
    if (graphicsQuality !== 'ultra-pbr' || !allAssetsSettled) return;
    pendingYoutubeRecordRef.current = false;
    let cancelled = false;
    void (async () => {
      const ok = await startYoutubeVideoRecording(() => {
        setIsPreparingExport(false);
        startCircusRun('TENT_RUN', 0);
      });
      if (cancelled) return;
      if (!ok) {
        setIsPreparingExport(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [graphicsQuality, allAssetsSettled, startYoutubeVideoRecording, startCircusRun]);

  const startYoutubeRecordAndPlay = useCallback(() => {
    if (isAutoTvDevice) return;
    setRecordingError(null);
    playModeRef.current = 'youtube-auto';
    setPlayMode('youtube-auto');
    audioRef.current?.unlock();

    // Always force Ultra 4K PBR quality so exported YouTube video has 100% of textures, lighting, MSAA & Bloom
    if (graphicsQuality !== 'ultra-pbr') {
      pendingYoutubeRecordRef.current = true;
      setIsPreparingExport(true);
      setAllAssetsSettled(false);
      setGraphicsQuality('ultra-pbr');
      setGraphicsQualityState('ultra-pbr');
      return;
    }

    // If any 3D world textures are still loading, wait until 100% ready before starting the recording!
    if (!allAssetsSettledRef.current) {
      pendingYoutubeRecordRef.current = true;
      setIsPreparingExport(true);
      return;
    }

    setIsPreparingExport(true);
    void (async () => {
      const ok = await startYoutubeVideoRecording(() => {
        setIsPreparingExport(false);
        startCircusRun('TENT_RUN', 0);
      });
      if (!ok) {
        setIsPreparingExport(false);
      }
    })();
  }, [graphicsQuality, startYoutubeVideoRecording, startCircusRun]);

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
    const mappedStatus: GameStateSnapshot['status'] =
      phase === 'INTRO_SHOWCASE' || phase === 'INTRO_READY_Q' ? 'COUNTDOWN' : phase;
    onGameStateRef.current?.({
      game: circusVariant === 'bizarre-corridor' ? 'circus-bizarre-3d' : 'circus-run-3d',
      status: mappedStatus,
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
    canvasElemRef.current = renderer.domElement;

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
    const twilightSkyColor = new THREE.Color(0x0b1029);
    const bizarreSkyColor = new THREE.Color(0x60a5fa);
    const corridorSkyColor = new THREE.Color(0x74b9f7);
    const tentFogColor = new THREE.Color(0xbfe3ff);
    const outdoorFogColor = new THREE.Color(0xbae6fd);
    const fruzerFogColor = new THREE.Color(0xa8d8fc);
    const twilightFogColor = new THREE.Color(0x1e1b4b);
    const bizarreFogColor = new THREE.Color(0xa8d8fc);
    const corridorFogColor = new THREE.Color(0xc7e6ff);
    scene.background = tentBgColor.clone();
    const sceneFog = new THREE.Fog(tentFogColor.getHex(), 52, 165);
    scene.fog = sceneFog;

    const camera = new THREE.PerspectiveCamera(
      rawW / rawH < 1 ? 76 : 66,
      rawW / rawH,
      0.12,
      lowMemoryTv ? 195 : 560,
    );
    camera.position.set(0, 1.72, 0);

    const tvResScaler = new AdaptiveResolutionScaler(renderer, cfg.pixelRatio, 0.78);

    const hemiLight = new THREE.HemisphereLight(0xfffbeb, 0xf59e0b, isUltra4k ? 0.88 : 1.35);
    scene.add(hemiLight);

    const sunLight = new THREE.DirectionalLight(0xffffff, isUltra4k ? 1.12 : 1.65);
    sunLight.position.set(14, 34, 16);
    scene.add(sunLight);

    const fillLight = new THREE.DirectionalLight(0xe0f2fe, 0);
    fillLight.position.set(-32, 26, -24);
    scene.add(fillLight);

    // Dynamically load RoomEnvironment & Post-Processing Composer ONLY on Desktop Ultra 4K.
    // On Smart TVs none of these modules are downloaded, parsed, or allocated.
    let envTexture: THREE.Texture | null = null;
    let composer: EffectComposer | null = null;
    let bloomPass: UnrealBloomPass | null = null;
    let composerTarget: THREE.WebGLRenderTarget | null = null;
    if (isUltra4k && (cfg.useEnvMap || cfg.bloom)) {
      void Promise.all([
        cfg.useEnvMap
          ? import('three/addons/environments/RoomEnvironment.js')
          : Promise.resolve(null),
        cfg.bloom
          ? import('three/addons/postprocessing/EffectComposer.js')
          : Promise.resolve(null),
        cfg.bloom
          ? import('three/addons/postprocessing/RenderPass.js')
          : Promise.resolve(null),
        cfg.bloom
          ? import('three/addons/postprocessing/UnrealBloomPass.js')
          : Promise.resolve(null),
        cfg.bloom
          ? import('three/addons/postprocessing/OutputPass.js')
          : Promise.resolve(null),
      ])
        .then(([roomMod, compMod, renderMod, bloomMod, outMod]) => {
          if (disposed) return;
          if (roomMod && cfg.useEnvMap) {
            const pmrem = new THREE.PMREMGenerator(renderer);
            envTexture = pmrem.fromScene(new roomMod.RoomEnvironment(), 0.04).texture;
            scene.environment = envTexture;
            scene.environmentIntensity = 0.16;
            pmrem.dispose();
          }
          if (compMod && renderMod && bloomMod && outMod && cfg.bloom) {
            const curSize = renderer.getSize(new THREE.Vector2());
            const samples = renderer.capabilities.isWebGL2 ? cfg.msaaSamples : 0;
            composerTarget = new THREE.WebGLRenderTarget(
              Math.max(1, Math.round(curSize.x * cfg.pixelRatio)),
              Math.max(1, Math.round(curSize.y * cfg.pixelRatio)),
              {
                type: THREE.HalfFloatType,
                samples,
              },
            );
            composer = new compMod.EffectComposer(renderer, composerTarget);
            composer.setPixelRatio(cfg.pixelRatio);
            composer.setSize(curSize.x, curSize.y);
            composer.addPass(new renderMod.RenderPass(scene, camera));
            bloomPass = new bloomMod.UnrealBloomPass(
              new THREE.Vector2(curSize.x, curSize.y),
              0.24,
              0.32,
              1.08,
            );
            composer.addPass(bloomPass);
            composer.addPass(new outMod.OutputPass());
          }
        })
        .catch(() => {
          // Graceful fallback to direct renderer.render(scene, camera)
        });
    }

    const world: CircusWorld = buildCircusWorld(lowMemoryTv);
    const outdoor: CircusOutdoorExtensions = buildCircusOutdoorExtensions(lowMemoryTv);
    scene.add(world.root);
    scene.add(outdoor.pieBattle.root);
    scene.add(outdoor.outdoorRoot);

    // Playable Blue Spiky Hero character shown in 3rd-person intro (first 3s) and during giant rolling ball chase
    const runnerHeroMats = createSpeedRunMaterials();
    const runnerHeroRig: Character3DRig = createBlueSpiky3D(runnerHeroMats);
    runnerHeroRig.root.scale.setScalar(1.06);
    runnerHeroRig.root.visible = false;
    scene.add(runnerHeroRig.root);

    // Build custom procedural Giant Circus Clown Boss + load 3D world assets
    const assetsAbort = new AbortController();
    const maxAnisotropy = getMaxTextureAnisotropy(renderer);
    const giantClownRig: GiantClownBossRig = buildGiantClownBoss3D({
      lowMemoryMode: lowMemoryTv,
      anisotropy: maxAnisotropy,
    });
    giantClownRig.root.position.set(0, 0, -38);
    giantClownRig.root.visible = false;
    world.root.add(giantClownRig.root);
    world.frontBossClown.root.visible = false;

    let bizarreRig: BizarreCircusEnvRig | null = null;
    let fruzerRig: FruzerCircusEnvRig | null = null;
    let skyDomeRig: SkyDomeRig | null = null;
    let knifeShowRig: KnifeThrowShowRig | null = null;
    let rollerCoasterRig: RollerCoasterRig | null = null;
    const canBoothRig: CanTossBoothRig = buildCanTossBoothRig({
      lowMemoryMode: lowMemoryTv,
      anisotropy: maxAnisotropy,
    });
    scene.add(canBoothRig.root);

    setBizarreReady(false);
    setFruzerReady(false);
    setAllAssetsSettled(false);

    const initObjectTextures = (rootObj: THREE.Object3D) => {
      rootObj.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
          for (const m of mats) {
            const std = m as THREE.MeshStandardMaterial;
            if (std.map) renderer.initTexture(std.map);
            if (std.normalMap) renderer.initTexture(std.normalMap);
            if (std.roughnessMap) renderer.initTexture(std.roughnessMap);
            if (std.emissiveMap) renderer.initTexture(std.emissiveMap);
          }
        }
      });
    };

    let bizarreLoading = false;
    let outdoorLoading = false;

    const releaseBizarreVram = () => {
      if (!bizarreRig) return;
      scene.remove(bizarreRig.root);
      scene.remove(bizarreRig.corridor.root);
      bizarreRig.dispose();
      bizarreRig = null;
      bizarreLoading = false;
      setBizarreReady(false);
    };

    const loadBizarreStage = (): Promise<void> => {
      if (bizarreRig || bizarreLoading || disposed || assetsAbort.signal.aborted) {
        return Promise.resolve();
      }
      bizarreLoading = true;
      return loadBizarreCircusEnvironment({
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
          initObjectTextures(bizarreRig.root);
          initObjectTextures(bizarreRig.corridor.root);
          if (currentEnvMode === 'bizarre-corridor') {
            setEnvironmentMode('bizarre-corridor');
          }
          setBizarreReady(true);
        })
        .catch(() => {
          bizarreLoading = false;
          // Graceful fallback if bizarre GLB fails
        });
    };

    const loadCoasterStage = (): Promise<void> =>
      loadRollerCoasterRig(lowMemoryTv)
        .then((coaster) => {
          if (disposed || assetsAbort.signal.aborted) {
            coaster.dispose();
            return;
          }
          rollerCoasterRig = coaster;
          scene.add(rollerCoasterRig.root);
          initObjectTextures(rollerCoasterRig.root);
        })
        .catch(() => {
          // Skip roller coaster if GLB fails to load
        });

    const loadKnifeStage = (): Promise<void> =>
      loadKnifeThrowShowAssets({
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
          initObjectTextures(knifeShowRig.throwerStage);
          initObjectTextures(knifeShowRig.wheelStage);
        })
        .catch(() => {
          // Graceful fallback if knife-show GLBs fail
        });

    const loadSkyStage = (): Promise<void> =>
      loadSkyDomeEnvironment({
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
          initObjectTextures(skyDomeRig.root);
          skyDomeRig.root.visible =
            currentEnvMode === 'outdoor' ||
            currentEnvMode === 'bizarre-corridor' ||
            currentEnvMode === 'tent';
        })
        .catch(() => {
          // Keep solid sky color fallback if sky GLB fails
        });

    const loadFruzerStage = (): Promise<void> =>
      loadFruzerCircusEnvironment({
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
          const prevBg = scene.background;
          const prevFogNear = sceneFog.near;
          const prevFogFar = sceneFog.far;
          initObjectTextures(fruzerRig.root);
          fruzerRig.root.visible = true;
          fruzerRig.root.position.set(0, 0, 0);
          if (!lowMemoryTv) {
            try {
              renderer.compile(scene, camera);
            } catch {
              // Ignore compile warning on older WebGL drivers
            }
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

    const ensureOutdoorLoaded = () => {
      if (outdoorLoading || disposed || assetsAbort.signal.aborted) return;
      outdoorLoading = true;
      const pauseMs = (ms: number) =>
        new Promise<void>((res) => window.setTimeout(res, ms));
      void (async () => {
        if (!skyDomeRig) {
          await loadSkyStage();
          if (disposed || assetsAbort.signal.aborted) return;
          await pauseMs(160);
        }
        if (!knifeShowRig) {
          await loadKnifeStage();
          if (disposed || assetsAbort.signal.aborted) return;
          await pauseMs(220);
        }
        if (!rollerCoasterRig) {
          await loadCoasterStage();
          if (disposed || assetsAbort.signal.aborted) return;
          await pauseMs(240);
        }
        if (!fruzerRig) {
          await loadFruzerStage();
        }
      })();
    };

    tvStageHooksRef.current = {
      ensureBizarreLoaded: () => {
        void loadBizarreStage();
      },
      ensureOutdoorLoaded,
    };

    if (lowMemoryTv) {
      // Smart TV staged loading: never download 46MB of outdoor worlds at mount!
      // Only load Bizarre Corridor if selected; outdoor assets load sequentially in background once gameplay starts.
      if (circusVariantRef.current === 'bizarre-corridor') {
        void loadBizarreStage();
      }
      setAllAssetsSettled(true);
    } else {
      // Desktop / YouTube Ultra 4K: preload all 5 worlds in parallel for zero-stutter recording
      outdoorLoading = true;
      void Promise.allSettled([
        loadCoasterStage(),
        loadKnifeStage(),
        loadBizarreStage(),
        loadFruzerStage(),
        loadSkyStage(),
      ]).then(() => {
        if (disposed || assetsAbort.signal.aborted) return;
        initObjectTextures(giantClownRig.root);
        initObjectTextures(world.root);
        initObjectTextures(outdoor.pieBattle.root);
        initObjectTextures(outdoor.outdoorRoot);
        try {
          renderer.compile(scene, camera);
        } catch {
          // Ignore
        }
        setAllAssetsSettled(true);
      });
    }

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
    // Giant Counter-Pie Attack (triggered on the 3rd pie hit on Giant Clown Boss!)
    let giantPiePhase: 'idle' | 'windup' | 'flying' | 'done' = 'idle';
    let giantPieTimer = 0;
    let giantPieZ = -18.5;
    let giantPieResolved = false;
    let giantPieWindupVal = 0;
    let giantPieReleaseVal = 0;

    // Cannon countdown state
    let lastCannonBeep = 4;

    // Chamboule Tout Booth (Act 4) & Roller Coaster runtime state
    let canBoothDoneAtSec = -1;
    let canAutoShotTimer = 1.15;
    let coasterStartSec = -1;
    let coasterDoneAtSec = -1;
    let pieClownResolved = false;
    let pieClownFallbackZ = -44;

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

    // Sky tightrope & Zipline finale state (Acts 6 & 7)
    let balanceVal = 0;
    let balanceTickAccum = 0;
    let skyWalkZ = 0;
    let fwSpawnTimer = 0;
    let fwBurstCount = 0;
    let heroVictorySec = 0;
    let zipDodgeOffset = 0;

    // Pre-allocated math helpers (zero GC inside render loop)
    const _lookDir = new THREE.Vector3();
    const _lookTarget = new THREE.Vector3();
    const _pieClownPos = new THREE.Vector3();
    const _customLookTarget = new THREE.Vector3();
    const _trampLookSmooth = new THREE.Vector3(0, 2.2, -14);
    const _boothScenePos = new THREE.Vector3();
    const _coasterScenePos = new THREE.Vector3();
    const _coasterSeatLocal = new THREE.Vector3();
    const _coasterLookLocal = new THREE.Vector3();
    const _coasterUpLocal = new THREE.Vector3();
    const _coasterSeatWorld = new THREE.Vector3();
    const _coasterLookWorld = new THREE.Vector3();
    const _coasterUpWorld = new THREE.Vector3(0, 1, 0);
    const _worldUp = new THREE.Vector3(0, 1, 0);
    const _coasterBoardCamPos = new THREE.Vector3(0, 1.72, 0);
    const _coasterBoardLook = new THREE.Vector3(0, 2.2, -18);
    const _coasterExitLook = new THREE.Vector3(0, 2.5, -20);
    const _tmpLauncherWorld = new THREE.Vector3();
    const _tmpHitWorld = new THREE.Vector3();
    const _poleOffset = new THREE.Vector3();
    const _zipCamLocal = new THREE.Vector3();
    const _zipLookLocal = new THREE.Vector3();
    const _zipCamWorld = new THREE.Vector3();
    const _zipLookWorld = new THREE.Vector3();
    const _zipConfettiWorld = new THREE.Vector3();
    const _outdoorObsPos = new THREE.Vector3();

    let introObstaclesActive = false;

    const clearTentObstacles = () => {
      introObstaclesActive = false;
      for (const o of world.obstacles) {
        o.active = false;
        o.root.visible = false;
      }
    };

    const seedIntroObstacles = () => {
      clearTentObstacles();
      introObstaclesActive = true;
      const sampleKinds: Array<{ kind: CircusObstacleKind; z: number; lane: -1 | 0 | 1 }> = [
        { kind: 'cream-pie', z: -12, lane: 1 },
        { kind: 'fire-ring', z: -23, lane: 0 },
        { kind: 'circus-ball', z: -34, lane: -1 },
      ];
      for (const spec of sampleKinds) {
        const slot = world.obstacles.find((o) => !o.active && o.kind === spec.kind);
        if (!slot) continue;
        slot.active = true;
        slot.resolved = true;
        slot.z = spec.z;
        slot.startZ = -36;
        slot.speed = 23.0;
        slot.lane = spec.lane;
        slot.root.position.set(LANE_X[spec.lane + 1], 0, spec.z);
        slot.root.visible = true;
      }
    };

    const clearOutdoorObstacles = () => {
      for (const o of outdoor.outdoorObstacles) {
        o.active = false;
        o.resolved = false;
        o.root.visible = false;
      }
      outdoor.pieAmbushClown.root.visible = false;
      pieClownResolved = false;
      pieClownFallbackZ = -44;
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
      outdoor.pieBattle.giantBossPie.visible = false;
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
      // Composite live Ultra-4K WebGL frame + exact HUD icons/overlays synchronously for YouTube recording!
      if (compositorRef.current) {
        compositorRef.current.compositeFrame(renderer.domElement, hudSnapshotRef.current);
      }
    };

    const setEnvironmentMode = (mode: 'tent' | 'bizarre-corridor' | 'outdoor' | 'bizarre') => {
      currentEnvMode = mode;
      if (lowMemoryTv) {
        if (mode === 'bizarre-corridor' && !bizarreRig) {
          void loadBizarreStage();
        } else if (mode === 'outdoor') {
          ensureOutdoorLoaded();
          // Free Bizarre Circus GPU VRAM once we enter the outdoor fairground on Smart TV
          if (bizarreRig && fruzerRig) {
            releaseBizarreVram();
          }
        }
      }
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
        skyDomeRig.root.visible = useFruzerOutdoor || useCorridor || showTent;
        skyDomeRig.setNightBlend(0);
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
        hemiLight.groundColor.setHex(0xfde68a);
        hemiLight.intensity = isUltra4k ? 1.15 : 1.48;
        sunLight.color.setHex(0xffffff);
        sunLight.intensity = isUltra4k ? 1.25 : 1.7;
        sunLight.position.set(14, 34, 16);
        fillLight.color.setHex(0xfff3d6);
        fillLight.intensity = isUltra4k ? 0.65 : 0.75;
      }

      if (useCorridor) {
        (scene.background as THREE.Color).copy(corridorSkyColor);
        sceneFog.color.copy(corridorFogColor);
        sceneFog.near = lowMemoryTv ? 58 : 115;
        sceneFog.far = lowMemoryTv ? 132 : 290;
      } else if (showTent) {
        (scene.background as THREE.Color).copy(tentBgColor);
        sceneFog.color.copy(tentFogColor);
        sceneFog.near = lowMemoryTv ? 55 : 90;
        sceneFog.far = lowMemoryTv ? 135 : 240;
      } else if (useFruzerOutdoor) {
        (scene.background as THREE.Color).copy(fruzerSkyColor);
        sceneFog.color.copy(fruzerFogColor);
        sceneFog.near = lowMemoryTv ? 78 : 155;
        sceneFog.far = lowMemoryTv ? 185 : 420;
      } else if (showOutdoor) {
        (scene.background as THREE.Color).copy(outdoorSkyColor);
        sceneFog.color.copy(outdoorFogColor);
        sceneFog.near = lowMemoryTv ? 48 : 62;
        sceneFog.far = lowMemoryTv ? 155 : 195;
      } else {
        (scene.background as THREE.Color).copy(bizarreSkyColor);
        sceneFog.color.copy(bizarreFogColor);
        sceneFog.near = lowMemoryTv ? 62 : 125;
        sceneFog.far = lowMemoryTv ? 150 : 320;
      }
    };

    const resetAllStages = () => {
      clearTentObstacles();
      clearOutdoorObstacles();
      clearPieBattleObjects();
      giantClownRig.root.visible = false;
      world.frontBossClown.root.visible = false;
      world.tightropeStage.root.visible = false;
      world.tightropeStage.balancePole.visible = false;
      world.humanCannon.root.visible = false;
      world.humanCannon.blastFlash.visible = false;
      world.rearChaser.root.visible = false;
      runnerHeroRig.root.visible = false;
      world.finishArch.visible = false;
      outdoor.trampoline.root.visible = false;
      outdoor.skyTightrope.root.visible = false;
      outdoor.skyTightrope.ambushClown.root.visible = false;
      outdoor.ziplineFinale.reset();
      skyDomeRig?.setNightBlend(0);
      if (knifeShowRig) {
        knifeShowRig.throwerStage.visible = false;
        knifeShowRig.wheelStage.visible = false;
        for (const k of knifeShowRig.flyingKnives) k.visible = false;
      }
      canBoothRig.root.visible = false;
      canBoothRig.reset();
      if (rollerCoasterRig) {
        rollerCoasterRig.hideClimbBirds();
        rollerCoasterRig.root.visible = false;
      }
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
      const swayX =
        giantPiePhase === 'windup'
          ? Math.sin(t * 9) * 0.22
          : Math.sin(t * 1.35) * 1.35;
      world.frontBossClown.root.visible = false;
      giantClownRig.update(t, {
        visible,
        x: swayX,
        y: 0,
        z: bossZ,
        scaleMult,
        extraSpinY,
        throwAnimL: bossThrowAnimL,
        throwAnimR: bossThrowAnimR,
        hitRecoil: bossHitRecoil,
        windupGiantPie: giantPieWindupVal,
        giantThrowRelease: giantPieReleaseVal,
        piesHit: piesHitRef.current,
      });
    };

    const animateRunnerHero = (
      cycle: number,
      opts: {
        x: number;
        y: number;
        z: number;
        faceYaw: number;
        ducking: boolean;
        laneLean: number;
        panicSprint?: boolean;
        scale?: number;
      },
    ) => {
      const s = opts.scale ?? 1.06;
      runnerHeroRig.root.visible = true;
      runnerHeroRig.root.position.set(opts.x, opts.y, opts.z);
      runnerHeroRig.root.rotation.set(0, opts.faceYaw, 0);
      runnerHeroRig.root.scale.setScalar(s);

      const stride = Math.sin(cycle);
      const isAir = opts.y > 0.06;
      const bounce = isAir ? 0 : Math.abs(stride) * (opts.panicSprint ? 0.22 : 0.14);

      runnerHeroRig.bodyGroup.position.y = (opts.ducking ? 0.62 : 0.96) + bounce;
      runnerHeroRig.bodyGroup.scale.set(
        opts.ducking ? 1.18 : 1,
        opts.ducking ? 0.62 : 1,
        opts.ducking ? 1.16 : 1,
      );
      runnerHeroRig.bodyGroup.rotation.x = opts.ducking ? 0.36 : opts.panicSprint ? 0.24 : 0.14;
      runnerHeroRig.bodyGroup.rotation.y = opts.panicSprint ? Math.sin(cycle * 0.5) * 0.18 : 0;
      runnerHeroRig.bodyGroup.rotation.z = THREE.MathUtils.clamp(opts.laneLean, -0.32, 0.32);

      runnerHeroRig.leftLeg.rotation.x = isAir ? -0.58 : stride * (opts.panicSprint ? 1.08 : 0.85);
      runnerHeroRig.rightLeg.rotation.x = isAir ? 0.48 : -stride * (opts.panicSprint ? 1.08 : 0.85);
      runnerHeroRig.leftArm.rotation.x = isAir ? -1.1 : -stride * (opts.panicSprint ? 1.18 : 0.8);
      runnerHeroRig.rightArm.rotation.x = isAir ? -1.1 : stride * (opts.panicSprint ? 1.18 : 0.8);
      runnerHeroRig.leftArm.rotation.z = opts.panicSprint ? -0.45 + Math.sin(cycle * 2) * 0.24 : 0;
      runnerHeroRig.rightArm.rotation.z = opts.panicSprint ? 0.45 - Math.sin(cycle * 2) * 0.24 : 0;

      runnerHeroRig.shadow.position.y = Math.max(0.03, 0.03 - opts.y);
      runnerHeroRig.shadow.scale.setScalar(Math.max(0.45, 1 - opts.y * 0.22));
    };

    const tick = () => {
      if (disposed) return;

      const now = performance.now();
      const rawDtMs = now - prevPerf;
      const dt = Math.min(Math.max(rawDtMs / 1000, 0.001), 0.05);
      prevPerf = now;
      if (phaseRef.current === 'PLAYING' && !externalPausedRef.current) {
        tvResScaler.recordFrame(rawDtMs);
      }

      // YouTube intro sequence (2s MOKO showcase -> 2s "¿ESTÁS PREPARADO?!" -> Countdown)
      if (
        (phaseRef.current === 'INTRO_SHOWCASE' || phaseRef.current === 'INTRO_READY_Q') &&
        !externalPausedRef.current
      ) {
        const introElapsed = (now - introStartRef.current) / 1000;
        if (phaseRef.current === 'INTRO_SHOWCASE' && introElapsed >= 2.0) {
          phaseRef.current = 'INTRO_READY_Q';
          setPhase('INTRO_READY_Q');
          audioRef.current?.speak('¿Estás preparado?', true);
        } else if (phaseRef.current === 'INTRO_READY_Q' && introElapsed >= 4.0) {
          clearTentObstacles();
          countdownStartRef.current = now;
          lastCountdownBeepRef.current = 4;
          setCountdownNum(3);
          phaseRef.current = 'COUNTDOWN';
          setPhase('COUNTDOWN');
          audioRef.current?.speak('¡Tres, dos, uno!', true);
        }
      }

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

      // Idle preview / YouTube pre-game intro / Podium + Fireworks finale behind FINISHED overlay
      if (phaseRef.current !== 'PLAYING') {
        const snap = hudSnapshotRef.current;
        snap.phase = phaseRef.current;
        snap.currentAct = actRef.current;
        snap.timeSec = now / 1000;
        snap.introElapsedSec =
          phaseRef.current === 'INTRO_SHOWCASE'
            ? Math.max(0, (now - introStartRef.current) / 1000)
            : phaseRef.current === 'INTRO_READY_Q'
              ? Math.max(0, (now - introStartRef.current) / 1000 - 2.0)
              : 0;
        snap.countdownNum = Math.max(1, Math.min(3, lastCountdownBeepRef.current));
        if (phaseRef.current === 'FINISHED') {
          snap.activeCue = 'NONE';
          snap.progressPct = 100;
        }
        if (phaseRef.current === 'FINISHED' && actRef.current === 'ZIPLINE_FIREWORKS') {
          heroVictorySec += dt;
          fruzerRig?.updateAnimations(heroVictorySec + 10, 1);
          outdoor.ziplineFinale.updateHeroVictory(heroVictorySec + 8, 1);
          outdoor.ziplineFinale.updateFireworks(dt, heroVictorySec + 10);
          fwSpawnTimer -= dt;
          if (fwSpawnTimer <= 0) {
            fwSpawnTimer = 0.85;
            fwBurstCount += 1;
            const podPos = outdoor.ziplineFinale.podiumLocalPos;
            const spreadX = ((fwBurstCount % 5) - 2) * 14 + (Math.random() - 0.5) * 6;
            const burstY = 17 + (fwBurstCount % 3) * 6;
            const burstZ = podPos.z + 32 + (fwBurstCount % 3) * 18;
            outdoor.ziplineFinale.spawnFireworkBurst(spreadX, burstY, burstZ, fwBurstCount);
          }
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
          renderFrame();
          rafId = requestAnimationFrame(tick);
          return;
        }

        runnerHeroRig.root.visible = false;
        const isIntroActive =
          phaseRef.current === 'INTRO_SHOWCASE' || phaseRef.current === 'INTRO_READY_Q';
        const previewBizarre = circusVariantRef.current === 'bizarre-corridor';
        setEnvironmentMode(previewBizarre ? 'bizarre-corridor' : 'tent');

        if (isIntroActive) {
          if (!introObstaclesActive) {
            seedIntroObstacles();
          }
          const introSpeed = phaseRef.current === 'INTRO_READY_Q' ? 25.0 : 22.0;
          runCycle += dt * 11.5;
          if (previewBizarre && bizarreRig) {
            const totalSpan = bizarreRig.corridor.chunks.length * bizarreRig.corridor.chunkLength;
            for (const chunk of bizarreRig.corridor.chunks) {
              chunk.position.z += introSpeed * dt;
              if (chunk.position.z > bizarreRig.corridor.chunkLength) chunk.position.z -= totalSpan;
            }
            bizarreRig.updateBulbs(runCycle * 0.45);
          } else {
            const totalSpan = world.tentChunks.length * world.chunkLength;
            for (const chunk of world.tentChunks) {
              chunk.position.z += introSpeed * dt;
              if (chunk.position.z > world.chunkLength) chunk.position.z -= totalSpan;
            }
          }
          for (const o of world.obstacles) {
            if (!o.active) continue;
            o.z += introSpeed * dt;
            if (o.z > 2.5) o.z -= 38;
            o.root.position.z = o.z;
            if (o.kind === 'fire-ring') o.spinPart.rotation.x += dt * 7.5;
            else if (o.kind === 'circus-ball') {
              o.spinPart.rotation.x += dt * 6.5;
              o.spinPart.position.y = 1.18 + Math.abs(Math.sin(o.z * 0.24)) * 0.7;
            } else if (o.kind === 'cream-pie') {
              o.spinPart.rotation.z += dt * 8;
            }
          }
          animateFrontBoss(runCycle, false, -38);
          const wantIntroFov = phaseRef.current === 'INTRO_READY_Q' ? 75 : 70;
          if (Math.abs(camera.fov - wantIntroFov) > 0.05) {
            camera.fov = THREE.MathUtils.damp(camera.fov, wantIntroFov, 10, dt);
            camera.updateProjectionMatrix();
          }
          camera.position.set(
            Math.sin(runCycle * 0.16) * 0.48,
            1.78 + Math.abs(Math.sin(runCycle)) * 0.11,
            0,
          );
          camera.lookAt(0, 2.35, -35);
          camera.rotation.z = Math.sin(runCycle * 0.16) * -0.018;
        } else {
          if (introObstaclesActive) {
            clearTentObstacles();
          }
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
          if (Math.abs(camera.fov - 66) > 0.05) {
            camera.fov = THREE.MathUtils.damp(camera.fov, 66, 10, dt);
            camera.updateProjectionMatrix();
          }
          camera.position.set(Math.sin(runCycle * 0.5) * 0.4, 1.9, 0);
          camera.lookAt(0, 2.2, -35);
          camera.rotation.z = 0;
        }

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
        } else if (
          cmd === 'DUCK' &&
          (act === 'TENT_RUN' || act === 'OUTDOOR_MENAGERIE' || act === 'BOSS_PIE_BATTLE')
        ) {
          duckTimer = act === 'BOSS_PIE_BATTLE' ? 1.05 : 0.85;
        } else if (cmd === 'LEFT') {
          laneIdx = Math.max(0, laneIdx - 1) as 0 | 1 | 2;
        } else if (cmd === 'RIGHT') {
          laneIdx = Math.min(2, laneIdx + 1) as 0 | 1 | 2;
        }
      }

      const armsCrossNow = isAuto ? true : detectArmsCrossPose(pkt);

      if (!isAuto && pkt && pkt.activeActions) {
        if (act !== 'BOSS_PIE_BATTLE') {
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
        }
        if (
          pkt.activeActions.includes('DUCK') &&
          (act === 'TENT_RUN' || act === 'OUTDOOR_MENAGERIE' || act === 'BOSS_PIE_BATTLE')
        ) {
          duckTimer = Math.max(duckTimer, act === 'BOSS_PIE_BATTLE' ? 0.75 : 0.55);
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
      giantPieReleaseVal = Math.max(0, giantPieReleaseVal - dt * 1.9);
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
      let camPosDamp = 10;
      let camFovDamp = 7;
      let camYawDamp = 8.5;
      let curAltitudeM = Math.round(jumpY);
      let customLookTarget: THREE.Vector3 | null = null;
      let useCustomCamUp = false;
      let snapCamToTarget = false;

      // =========================================================================
      // ACT 1: BIG TOP TENT / CORRIDOR RUN + REAR 180° SURPRISES
      // =========================================================================
      if (act === 'TENT_RUN') {
        const useBizarreCorridor = circusVariantRef.current === 'bizarre-corridor';
        if (justEntered) {
          resetAllStages();
          setEnvironmentMode(useBizarreCorridor ? 'bizarre-corridor' : 'tent');
          setSpecialBanner(null);
          audioRef.current?.speak(
            '¡Corre por la carpa del circo y esquiva todos los obstáculos!',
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

        // Keep hero hidden by default during TENT_RUN unless in 3rd-person intro or rear-ball chase
        runnerHeroRig.root.visible = false;

        // Opening 3rd-person intro (3.0s) followed by smooth camera glide into 1st-person (3.0s -> 4.35s)
        const THIRD_PERSON_HOLD_SEC = 3.0;
        const THIRD_PERSON_TRANS_END_SEC = 4.35;
        if (actT < THIRD_PERSON_TRANS_END_SEC) {
          const fpBlend =
            actT <= THIRD_PERSON_HOLD_SEC
              ? 0
              : THREE.MathUtils.smoothstep(actT, THIRD_PERSON_HOLD_SEC, THIRD_PERSON_TRANS_END_SEC);
          const fpEyeY =
            duckTimer > 0 ? 0.72 : 1.72 + jumpY + Math.abs(Math.sin(runCycle)) * 0.1;
          const tpCamX = laneX * 0.82;
          const tpCamY = 2.68 + jumpY * 0.42 + Math.abs(Math.sin(runCycle)) * 0.04;
          const tpCamZ = 4.75;

          camTargetX = THREE.MathUtils.lerp(tpCamX, laneX, fpBlend);
          camTargetY = THREE.MathUtils.lerp(tpCamY, fpEyeY, fpBlend);
          camTargetZ = THREE.MathUtils.lerp(tpCamZ, 0, fpBlend);

          _customLookTarget.set(
            THREE.MathUtils.lerp(laneX * 0.65, laneX * 0.45, fpBlend),
            THREE.MathUtils.lerp(1.52 + jumpY * 0.35, 2.6, fpBlend),
            THREE.MathUtils.lerp(-18, -24, fpBlend),
          );
          customLookTarget = _customLookTarget;
          targetFov = THREE.MathUtils.lerp(
            (camera.aspect < 1 ? 74 : 64),
            camera.aspect < 1 ? 76 : 66,
            fpBlend,
          );
          camPosDamp = fpBlend > 0 ? 14 : 11;
          if (justEntered && actT < 0.15) {
            snapCamToTarget = true;
          }

          if (fpBlend < 0.82) {
            const heroScale =
              fpBlend > 0.68
                ? THREE.MathUtils.lerp(1.06, 0.25, (fpBlend - 0.68) / 0.14)
                : 1.06;
            animateRunnerHero(runCycle, {
              x: laneX,
              y: jumpY,
              z: 0,
              faceYaw: Math.PI,
              ducking: duckTimer > 0,
              laneLean: (laneX - LANE_X[laneIdx]) * 0.14,
              scale: heroScale,
            });
          }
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
          world.rearChaser.root.visible = true;
          const localT = (actT - activeRearEv.startSec) / (activeRearEv.endSec - activeRearEv.startSec);
          const isBall = activeRearEv.kind === 'cannonball';
          world.rearChaser.clownGroup.visible = !isBall;
          world.rearChaser.cannonballGroup.visible = isBall;

          if (isBall) {
            // Giant Circus Ball chase: camera swings in front looking back so we see our Blue Hero sprinting ahead of the giant rolling ball!
            const chaserZ = 6.6 - Math.sin(localT * Math.PI) * 3.0;
            world.rearChaser.root.position.set(Math.sin(actT * 5.2) * 0.4, 0, chaserZ);
            world.rearChaser.cannonballGroup.rotation.x -= dt * 10.5;
            cameraShake = Math.max(cameraShake, 0.08);

            const entryF = THREE.MathUtils.smoothstep(localT, 0.0, 0.18);
            const exitF = THREE.MathUtils.smoothstep(localT, 0.84, 1.0);
            const chaseWeight = entryF * (1 - exitF);
            const heroWeaveX = Math.sin(actT * 5.0) * 0.58;

            const chaseYaw =
              localT < 0.18
                ? Math.PI * entryF
                : localT > 0.84
                  ? Math.PI * (1 - exitF)
                  : Math.PI;
            wantCamYaw = chaseYaw;
            currentCamYaw = chaseYaw;

            const orbitSideX =
              localT < 0.18
                ? Math.sin(entryF * Math.PI) * 2.5
                : localT > 0.84
                  ? Math.sin(exitF * Math.PI) * 2.3
                  : 0;
            camTargetX = THREE.MathUtils.lerp(laneX, heroWeaveX * 0.35, chaseWeight) + orbitSideX;
            camTargetY = THREE.MathUtils.lerp(1.72, 1.98, chaseWeight);
            camTargetZ = THREE.MathUtils.lerp(0, -5.6, chaseWeight);
            lookPitchY = THREE.MathUtils.lerp(2.6, 1.85, chaseWeight);
            targetFov = THREE.MathUtils.lerp(camera.aspect < 1 ? 76 : 66, 72, chaseWeight);
            camPosDamp = 16;
            camRoll = Math.sin(actT * 4.5) * 0.025 * chaseWeight;

            if (localT >= 0.05 && localT <= 0.93) {
              const popScale =
                localT < 0.12
                  ? THREE.MathUtils.lerp(0.35, 1.08, (localT - 0.05) / 0.07)
                  : localT > 0.86
                    ? THREE.MathUtils.lerp(1.08, 0.35, (localT - 0.86) / 0.07)
                    : 1.08;
              animateRunnerHero(runCycle * 1.25, {
                x: heroWeaveX,
                y: 0,
                z: -1.55,
                faceYaw: Math.PI,
                ducking: false,
                laneLean: Math.cos(actT * 5.0) * 0.18,
                panicSprint: true,
                scale: popScale,
              });
            }
          } else {
            wantCamYaw = Math.PI;
            const chaserZ = 7.4 - Math.sin(localT * Math.PI) * 3.1;
            world.rearChaser.root.position.set(Math.sin(actT * 6) * 0.45, 0, chaserZ);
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
      // ACT 2: GIANT CLOWN BOSS PIE BATTLE (+ 3RD-HIT GIANT COUNTER-PIE DODGE!)
      // =========================================================================
      else if (act === 'BOSS_PIE_BATTLE') {
        const useBizarreCorridor = circusVariantRef.current === 'bizarre-corridor';
        if (justEntered) {
          clearTentObstacles();
          world.rearChaser.root.visible = false;
          runnerHeroRig.root.visible = false;
          setEnvironmentMode(useBizarreCorridor ? 'bizarre-corridor' : 'tent');
          outdoor.pieBattle.root.visible = true;
          outdoor.pieBattle.leftGlove.visible = true;
          outdoor.pieBattle.rightGlove.visible = true;
          outdoor.pieBattle.giantBossPie.visible = false;
          outdoor.pieBattle.explosion.root.visible = false;
          bossHpRef.current = 100;
          piesHitRef.current = 0;
          setBossHp(100);
          setPiesHit(0);
          pieSpawnTimer = 0.25;
          autoPieTimer = 1.0;
          giantPiePhase = 'idle';
          giantPieTimer = 0;
          giantPieZ = -18.5;
          giantPieResolved = false;
          giantPieWindupVal = 0;
          giantPieReleaseVal = 0;
          duckTimer = 0;
          laneIdx = 1;
          cameraShake = 0.28;
          audioRef.current?.playClownHonk();
          world.spawnConfetti(0, 5.5, -18, 38);
          setSpecialBanner('🤡 ¡APARECE EL PAYASO GIGANTE! · ¡LÁNZALE TARTAS!');
          audioRef.current?.speak(
            '¡Cuidado! ¡Ha aparecido el payaso gigante! ¡Toca las tartas con tus manos para lanzárselas!',
            true,
          );
        }
        if (useBizarreCorridor) bizarreRig?.updateBulbs(actT);

        // Giant Clown pops onto stage right as the pie battle begins at z = -20!
        const popT = Math.min(1, actT / 0.65);
        const bossEntranceScale =
          popT < 0.72
            ? THREE.MathUtils.lerp(0.06, 1.12, popT / 0.72)
            : THREE.MathUtils.lerp(1.12, 1.0, (popT - 0.72) / 0.28);

        const isGiantPieActive = giantPiePhase === 'windup' || giantPiePhase === 'flying';

        // Camera smoothly ducks low when dodging the Clown's Giant Counter-Pie!
        camTargetX = 0;
        camTargetY = duckTimer > 0 ? 0.68 : 1.85;
        camTargetZ = 0;
        lookPitchY = duckTimer > 0 ? 3.35 : 4.6;
        camRoll = 0;
        nextCue = 'PIE_BATTLE';

        // Update Giant Counter-Pie Attack (triggered after the 3rd pie hits the Giant Clown!)
        if (giantPiePhase === 'windup') {
          giantPieTimer += dt;
          giantPieWindupVal = Math.min(1, giantPieTimer / 1.15);
          nextCue = 'DUCK';
          const gp = outdoor.pieBattle.giantBossPie;
          gp.visible = true;
          const grow = THREE.MathUtils.lerp(0.18, 1.18, Math.min(1, giantPieTimer / 0.88));
          gp.scale.setScalar(grow);
          gp.position.set(
            Math.sin(actT * 9) * 0.22,
            11.4 + Math.sin(actT * 18) * 0.16,
            -18.1,
          );
          gp.rotation.set(0.22, Math.sin(actT * 8) * 0.18, actT * 4.5);

          if (giantPieTimer >= 1.15) {
            giantPiePhase = 'flying';
            giantPieTimer = 0;
            giantPieZ = -18.0;
            giantPieWindupVal = 0;
            giantPieReleaseVal = 1.0;
            audioRef.current?.playThrowWhoosh();
          }
        } else if (giantPiePhase === 'flying') {
          giantPieTimer += dt;
          giantPieZ += 16.5 * dt;
          const flightFrac = THREE.MathUtils.clamp((giantPieZ - -18.0) / 18.0, 0, 1);
          // Sweeps from the Clown's raised hands down to player head height (y = 2.02) so ducking clears right underneath!
          const pieY = THREE.MathUtils.lerp(11.4, 2.02, Math.pow(flightFrac, 0.58));
          const gp = outdoor.pieBattle.giantBossPie;
          gp.visible = true;
          gp.scale.setScalar(1.18 + flightFrac * 0.18);
          gp.position.set(0, pieY, giantPieZ);
          gp.rotation.z += dt * 7.5;
          gp.rotation.x = Math.sin(giantPieTimer * 10) * 0.14;

          if (giantPieZ < 0.25) {
            nextCue = 'DUCK';
          }

          // Auto-pilot smoothly ducks underneath the oncoming giant pie!
          if (isAuto && giantPieZ > -8.6 && giantPieZ < 1.0) {
            duckTimer = Math.max(duckTimer, 0.95);
          }

          if (!giantPieResolved && giantPieZ >= -0.6) {
            giantPieResolved = true;
            if (duckTimer > 0 || isAuto) {
              registerResult(true, 0, 1.4, -1.2);
              setSpecialBanner('✨ ¡ESQUIVADA! · ¡SIGUE LANZÁNDOLE TARTAS!');
              audioRef.current?.speak(
                '¡Bien esquivada! ¡Sigue lanzándole tartas hasta derrotarlo!',
                true,
              );
            } else {
              registerResult(false, 0, 1.6, -0.5);
              triggerFlash('cream', 420);
              cameraShake = 0.48;
              setSpecialBanner('🥧 ¡TARTAZO GIGANTE! · ¡SIGUE LANZÁNDOLE TARTAS!');
            }
          }

          if (giantPieZ > 4.6) {
            gp.visible = false;
            giantPiePhase = 'done';
            pieSpawnTimer = 0.22;
            autoPieTimer = 0.75;
          }
        } else {
          giantPieWindupVal = 0;
        }

        animateFrontBoss(actT, true, -20, bossEntranceScale);

        // Spawn catchable floating cream pies on the SuperPortero glove plane (paused during Giant Counter-Pie!)
        if (!isGiantPieActive) {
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
        }

        // Compute Left & Right Goalkeeper Glove coordinates (SuperPortero skeleton + mouse + auto-pilot!)
        const duckGloveDrop = duckTimer > 0 ? 0.72 : 0;
        let targetLX = -1.15;
        let targetLY = 1.35 + Math.sin(actT * 3) * 0.1 - duckGloveDrop;
        let targetRX = 1.15;
        let targetRY = 1.35 + Math.cos(actT * 3) * 0.1 - duckGloveDrop;

        const firstActivePie = !isGiantPieActive
          ? outdoor.pieBattle.catchPies.find((p) => p.active)
          : undefined;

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
            targetLY =
              THREE.MathUtils.clamp(1.65 + (frame.shCenterY - frame.left.y) * 3.4, 0.9, 2.75) -
              duckGloveDrop;
          }
          if (frame.right) {
            const relX = (frame.right.x - frame.shCenterX) * 1.38 + (frame.shCenterX - 0.5) * 0.85;
            targetRX = THREE.MathUtils.clamp(relX * 5.2, -2.0, 2.0);
            targetRY =
              THREE.MathUtils.clamp(1.65 + (frame.shCenterY - frame.right.y) * 3.4, 0.9, 2.75) -
              duckGloveDrop;
          }
        } else if (pointerPosRef.current.active && !isGiantPieActive) {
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

        // Update flying pies arcing straight into the Giant Clown Boss!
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
            // SPLAT! Direct hit on the Giant Clown Boss!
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

            // ON THE 3RD PIE HIT: Giant Clown winds up & hurls a GIANT COUNTER-PIE at us!
            if (piesHitRef.current === 3 && giantPiePhase === 'idle') {
              giantPiePhase = 'windup';
              giantPieTimer = 0;
              giantPieResolved = false;
              for (const cp of outdoor.pieBattle.catchPies) {
                cp.active = false;
                cp.root.visible = false;
              }
              audioRef.current?.playClownHonk();
              setSpecialBanner('🥧 ¡TARTA GIGANTE DEL PAYASO! · ¡AGÁCHATE!');
              audioRef.current?.speak(
                '¡Cuidado! ¡El payaso gigante te lanza una tarta enorme! ¡Agáchate!',
                true,
              );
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
      // ACT 2B: GIANT CLOWN BOSS DEFEAT -> FAST LIGHT FLASH + CONFETTI SHOWER!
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
          outdoor.pieBattle.giantBossPie.visible = false;
          outdoor.pieBattle.leftGlove.visible = false;
          outdoor.pieBattle.rightGlove.visible = false;
          outdoor.pieBattle.explosion.root.visible = false;
          setSpecialBanner('🎉 ¡PAYASO GIGANTE DERROTADO! · ¡LLUVIA DE CONFETI!');
          audioRef.current?.speak('¡Toma ya! ¡Has derrotado al payaso gigante!', true);
        }

        camTargetX = 0;
        camTargetY = 1.9;
        camTargetZ = 0;
        lookPitchY = 5.2;
        camRoll = 0;

        if (actT < 0.95) {
          // Brief spin before vanishing in a quick flash of light & confetti
          const swell = 1 + (actT / 0.95) * 0.25;
          animateFrontBoss(actT, true, -20, swell, actT * actT * 14);
          cameraShake = 0.14 + (actT / 0.95) * 0.18;
        } else {
          // Fast flash of light + heavy confetti shower (no explosion ball or shock ring!)
          if (!triggeredEventsRef.current.has('boss-boom-detonated')) {
            triggeredEventsRef.current.add('boss-boom-detonated');
            audioRef.current?.playBossExplosion();
            triggerFlash('light', 150);
            cameraShake = 0.32;
            outdoor.pieBattle.explosion.root.visible = false;
            world.spawnConfetti(0, 6.2, -16, 70);
            world.spawnConfetti(-3.4, 5.6, -13, 45);
            world.spawnConfetti(3.4, 5.6, -13, 45);
          } else if (actT >= 1.35 && !triggeredEventsRef.current.has('boss-confetti-wave-2')) {
            triggeredEventsRef.current.add('boss-confetti-wave-2');
            world.spawnConfetti(0, 6.8, -14, 65);
          }

          animateFrontBoss(actT, false, -20, 1);
          outdoor.pieBattle.explosion.root.visible = false;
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

          if (!r.collected && r.z > -22 && r.z < -4.5) {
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
      // ACT 4: OUTDOOR FAIRGROUND TOUR + KNIFE DUEL + BOOTH + ROLLER COASTER -> TRAMPOLINE
      // =========================================================================
      else if (act === 'OUTDOOR_MENAGERIE') {
        const T_SPIN1_START = 9.9;
        const T_CLOSEUP_START = 10.65;
        const T_KNIVES_START = 11.9;
        const KNIFE_SLOT_SEC = 2.2;
        const T_SPIN2_START = T_KNIVES_START + KNIFE_THROW_SEQUENCE.length * KNIFE_SLOT_SEC; // 22.9s
        const T_WHEEL_REVEAL = 24.05;
        const T_WHEEL_EXIT = 27.85;
        const T_CAM_RESUME = 29.15;
        const T_BOOTH_START = 39.65; // Approach South-Central Plaza!
        const RUN_TO_COASTER_SEC = 8.2; // South-Central Booth -> Rear of Coaster Station (~94m)
        const COASTER_RIDE_SEC = 17.6; // 1 full rail-locked circuit: 6.6s climb + 3 birds, crest, 1.0x real plunge, hill & station return
        const RUN_TO_TRAMP_SEC = 9.8; // Exit beside Coaster -> Clown Mouth -> Trampoline (~120m)
        const STOP_KNIFE_FRAC = 0.2305; // East Plaza (heading ~0°, total route 423.82m)
        const EXIT_ADVANCE_FRAC = 0.0139;
        const STOP_BOOTH_FRAC = 0.4949; // South-Central plaza at Moko Circus Booth (-2, -145)
        const STOP_COASTER_FRAC = 0.7175; // Dead-center 2.46m behind Coaster Cart (51.75, -144.62) facing North (-Z)
        const BOOTH_WORLD_X = -2.0;
        const BOOTH_WORLD_Z = -149.5;
        const BOOTH_WORLD_YAW = 0;
        const COASTER_WORLD_X = 54.25;
        const COASTER_WORLD_Z = -163.5;
        const COASTER_WORLD_YAW = 0;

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
          if (rollerCoasterRig) {
            rollerCoasterRig.root.visible = false;
            rollerCoasterRig.setRideAnimTime(8.85);
          }
          canBoothRig.root.visible = false;
          canBoothRig.reset();
          canBoothDoneAtSec = -1;
          canAutoShotTimer = 1.15;
          coasterStartSec = -1;
          coasterDoneAtSec = -1;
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
        const isSpin1 = actT >= T_SPIN1_START && actT < T_CLOSEUP_START;
        const isKnifeCloseup = actT >= T_CLOSEUP_START && actT < T_KNIVES_START;
        const isKnifeDuel = actT >= T_KNIVES_START && actT < T_SPIN2_START;
        const isSpin2 = actT >= T_SPIN2_START && actT < T_WHEEL_REVEAL;
        const isWheelReveal = actT >= T_WHEEL_REVEAL && actT < T_WHEEL_EXIT;
        const isWheelExit = actT >= T_WHEEL_EXIT && actT < T_CAM_RESUME;
        const isRunningPart2 = actT >= T_CAM_RESUME && actT < T_BOOTH_START;
        const isBoothReady = actT >= T_BOOTH_START;
        const isPostBooth = isBoothReady && canBoothDoneAtSec > 0 && actT >= canBoothDoneAtSec;
        const isBoothActive = isBoothReady && !isPostBooth;

        // Latch Coaster start & end once character reaches Coaster Station after Booth
        const coasterTriggerTime = canBoothDoneAtSec > 0 ? canBoothDoneAtSec + RUN_TO_COASTER_SEC : -1;
        if (isPostBooth && coasterStartSec < 0 && actT >= coasterTriggerTime) {
          coasterStartSec = actT;
          coasterDoneAtSec = rollerCoasterRig && fruzerRig ? actT + COASTER_RIDE_SEC : actT;
        }

        const isRunningToCoaster = isPostBooth && coasterStartSec < 0;
        const isCoasterRide =
          isPostBooth && coasterStartSec >= 0 && coasterDoneAtSec > coasterStartSec && actT < coasterDoneAtSec;
        const isRunningToTrampoline =
          isPostBooth && coasterDoneAtSec > 0 && actT >= coasterDoneAtSec;

        // Compute fairground travel progress cleanly (freezes during Knife Duel, Wheel, Booth & Coaster Ride!)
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
        } else if (isRunningToCoaster) {
          const uC = THREE.MathUtils.clamp(
            (actT - canBoothDoneAtSec) / RUN_TO_COASTER_SEC,
            0,
            1,
          );
          travelFrac = THREE.MathUtils.lerp(STOP_BOOTH_FRAC, STOP_COASTER_FRAC, uC);
        } else if (isCoasterRide) {
          travelFrac = STOP_COASTER_FRAC;
        } else if (isRunningToTrampoline) {
          const uT = THREE.MathUtils.clamp(
            (actT - coasterDoneAtSec) / RUN_TO_TRAMP_SEC,
            0,
            1,
          );
          travelFrac = THREE.MathUtils.lerp(STOP_COASTER_FRAC, 1.0, uT);
        }

        const isAnyRunning =
          isRunningPart1 || isRunningPart2 || isRunningToCoaster || isRunningToTrampoline;
        if (isAnyRunning || isWheelExit) {
          runCycle += dt * (isWheelExit ? 6.5 : isRunningPart1 ? 17.1 : 11.4);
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

        // Anchor the 3D Roller Coaster cleanly in the East Coaster Plaza whenever in Fruzer outdoor mode
        if (rollerCoasterRig) {
          if (fruzerRig && (travelFrac >= 0.40 || isCoasterRide)) {
            const sceneCoasterYaw = fruzerRig.worldToCameraSpace(
              COASTER_WORLD_X,
              COASTER_WORLD_Z,
              COASTER_WORLD_YAW,
              _coasterScenePos,
            );
            rollerCoasterRig.root.visible = true;
            rollerCoasterRig.root.position.copy(_coasterScenePos);
            rollerCoasterRig.root.rotation.set(0, sceneCoasterYaw, 0);
            if (!isCoasterRide) {
              rollerCoasterRig.hideClimbBirds();
              rollerCoasterRig.setRideAnimTime(8.85);
            }
          } else {
            rollerCoasterRig.hideClimbBirds();
            rollerCoasterRig.root.visible = false;
          }
        }

        // Helper: Keep Chamboule Tout booth 100% bolted to its fixed spacious fairground plaza spot!
        const tourLen = fruzerRig?.tourLengthMeters ?? 424.03;
        const distToBooth = (STOP_BOOTH_FRAC - travelFrac) * tourLen;
        const distPastBooth = (travelFrac - STOP_BOOTH_FRAC) * tourLen;
        let boothCamYaw = 0;

        if (
          (isRunningPart2 && distToBooth < 30) ||
          isBoothActive ||
          (isRunningToCoaster && distPastBooth < 18)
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
            canBoothRig.root.position.set(
              -0.35,
              0,
              isBoothActive ? -6.5 : isRunningPart2 ? -6.5 - distToBooth : -6.5 + distPastBooth,
            );
            canBoothRig.root.rotation.set(0, 0, 0);
            canBoothRig.boothGroup.position.set(0, 0, 0);
            canBoothRig.root.updateMatrixWorld(true);
            boothCamYaw = 0;
          }
        } else {
          canBoothRig.root.visible = false;
        }

        // Running Phases (Part 1 -> Knife Duel | Part 2 -> Chamboule Tout | Coaster Approach | Trampoline Approach)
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

          if (isRunningToCoaster && !triggeredEventsRef.current.has('fruzer-to-coaster')) {
            triggeredEventsRef.current.add('fruzer-to-coaster');
            laneIdx = 1;
            duckTimer = 0;
            audioRef.current?.playCameraWhip();
            setSpecialBanner('🎢 ¡VAMOS A LA MONTAÑA RUSA!');
            audioRef.current?.speak('¡Genial! ¡Vamos hacia la montaña rusa!', true);
          }

          if (isRunningToTrampoline && !triggeredEventsRef.current.has('fruzer-final-march')) {
            triggeredEventsRef.current.add('fruzer-final-march');
            laneIdx = 1;
            duckTimer = 0;
            pieClownResolved = false;
            pieClownFallbackZ = -46;
            currentCamYaw = 0;
            wantCamYaw = 0;
            audioRef.current?.playCameraWhip();
            setSpecialBanner('🎪 ¡A LA COLCHONETA GIGANTE!');
            audioRef.current?.speak('¡Qué pasada! ¡Ahora vamos directos a la colchoneta gigante!', true);
          }

          if (fruzerRig) {
            const scaledLaneX = laneX * (isRunningToTrampoline ? 0.65 : 0.44);
            camTargetX =
              fruzerDistRemaining <= 24 || isRunningToCoaster
                ? THREE.MathUtils.lerp(
                    scaledLaneX,
                    0,
                    isRunningToCoaster
                      ? 1
                      : THREE.MathUtils.smoothstep(24 - fruzerDistRemaining, 0, 10),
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
            (isRunningToCoaster && actT < canBoothDoneAtSec + 0.8) ||
            (isRunningToTrampoline && actT < coasterDoneAtSec + 0.8)
              ? 74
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
        // Phase 2A: Camera Spin 1 (180° whip turn + zoom in onto the Knife Thrower!)
        else if (isSpin1) {
          clearOutdoorObstacles();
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
            knifeShowRig.animateThrower(actT, 0.08, false);
            knifeShowRig.wheelStage.visible = false;
          }

          const spinFrac = THREE.MathUtils.smoothstep(actT, T_SPIN1_START, T_CLOSEUP_START);
          const zoomInFrac = THREE.MathUtils.smoothstep(spinFrac, 0.32, 1.0);
          wantCamYaw = Math.PI * spinFrac;
          camTargetX = THREE.MathUtils.lerp(0, 0.24, zoomInFrac);
          camTargetY = THREE.MathUtils.lerp(1.68, 1.62, zoomInFrac);
          camTargetZ = THREE.MathUtils.lerp(0, 7.65, zoomInFrac);
          lookPitchY = 1.58;
          camRoll = Math.sin(spinFrac * Math.PI) * 0.08;
          targetFov = THREE.MathUtils.lerp(64, 39, zoomInFrac);
          camYawDamp = 14;
          camPosDamp = 18;
          camFovDamp = 18;
        }
        // Phase 2A-2: Close-up on the Knife Thrower + Super-Fast Zoom Back to Player BEFORE first throw!
        else if (isKnifeCloseup) {
          const cFrac = THREE.MathUtils.clamp(
            (actT - T_CLOSEUP_START) / (T_KNIVES_START - T_CLOSEUP_START),
            0,
            1,
          );

          if (knifeShowRig) {
            knifeShowRig.throwerStage.visible = true;
            knifeShowRig.throwerStage.position.set(0, 0, 10.8);
            knifeShowRig.throwerStage.rotation.y = Math.PI;
            knifeShowRig.animateThrower(actT, Math.min(0.14, cFrac * 0.22), false);
            for (const kMesh of knifeShowRig.flyingKnives) {
              kMesh.visible = false;
            }
          }

          const pullRaw = THREE.MathUtils.clamp((cFrac - 0.56) / 0.44, 0, 1);
          const fastZoom = 1 - Math.pow(1 - pullRaw, 2.6);
          if (pullRaw > 0 && !triggeredEventsRef.current.has('fruzer-knife-zoomback')) {
            triggeredEventsRef.current.add('fruzer-knife-zoomback');
            audioRef.current?.playCameraWhip();
          }

          wantCamYaw = Math.PI;
          currentCamYaw = Math.PI;
          camTargetX = THREE.MathUtils.lerp(0.24, 0, fastZoom);
          camTargetY = THREE.MathUtils.lerp(1.62, 1.66, fastZoom);
          camTargetZ = THREE.MathUtils.lerp(7.65, 0, fastZoom);
          targetFov = THREE.MathUtils.lerp(39, 62, fastZoom);
          lookPitchY = 1.6;
          camRoll = Math.sin(pullRaw * Math.PI) * -0.03;
          _customLookTarget.set(
            THREE.MathUtils.lerp(-0.12, 0, fastZoom),
            THREE.MathUtils.lerp(1.56, 1.62, fastZoom),
            10.8,
          );
          customLookTarget = _customLookTarget;
          camPosDamp = pullRaw > 0 ? 38 : 22;
          camFovDamp = pullRaw > 0 ? 34 : 20;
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
          clearOutdoorObstacles();
          const boothT = actT - T_BOOTH_START;
          if (!triggeredEventsRef.current.has('fruzer-booth-enter')) {
            triggeredEventsRef.current.add('fruzer-booth-enter');
            canBoothRig.root.visible = true;
            canBoothRig.reset();
            canAutoShotTimer = 1.15;
            canBoothDoneAtSec = -1;
            setCanBallsUsed(0);
            audioRef.current?.playClownHonk();
            setSpecialBanner('🎯 ¡MOKO CIRCUS! · ¡DISPARA A LOS BOTES!');
            audioRef.current?.speak(
              '¡Mira la caseta de Moko Circus! ¡Lanza tres bolas con la máquina para derribar todos los botes!',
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
        // Phase 5: Roller Coaster Ride (1 full circuit literally riding the GLB rails inside Vehiculo_5)
        else if (isCoasterRide && rollerCoasterRig) {
          clearOutdoorObstacles();
          const rideT = THREE.MathUtils.clamp(actT - coasterStartSec, 0, COASTER_RIDE_SEC);

          if (!triggeredEventsRef.current.has('fruzer-coaster-board')) {
            triggeredEventsRef.current.add('fruzer-coaster-board');
            laneIdx = 1;
            duckTimer = 0;
            audioRef.current?.playClownHonk();
            setSpecialBanner('🎢 ¡AL VAGÓN! · ¡SUBIENDO POR LA MONTAÑA RUSA!');
            audioRef.current?.speak('¡Adentro del vagón! ¡Subimos por la montaña rusa!', true);
          }

          // Scrub continuously along the complete Vehiculo_5 rail circuit (8.85 -> 160.82 -> wraps seamlessly -> 8.85):
          // steady climb with 3 bird-dodge events (6.6s), crest U-turn (1.8s), 1.0x gravity vertical drop (2.4s),
          // rail-locked bunny hill & braking (3.7s), and gentle station U-turn (1.8s) back facing North (-Z)!
          const dur = rollerCoasterRig.animDuration || 160.816;
          let animSec = 8.85;
          if (rideT < 0.65) {
            animSec = 8.85;
          } else if (rideT < 7.25) {
            const k = (rideT - 0.65) / 6.6;
            const easeStart = k < 0.10 ? (k * k) / 0.10 : k;
            animSec = THREE.MathUtils.lerp(8.85, 114.6, easeStart);
          } else if (rideT < 9.05) {
            const k = (rideT - 7.25) / 1.8;
            animSec = THREE.MathUtils.lerp(114.6, 126.0, k);
          } else if (rideT < 11.45) {
            // Exact 1.0x natural gravity plunge (126.0 -> 128.4 in 2.4s)
            const k = (rideT - 9.05) / 2.4;
            animSec = THREE.MathUtils.lerp(126.0, 128.4, k);
          } else if (rideT < 15.15) {
            // Smooth rail-locked glide over bunny hill into station entry (~10 m/s -> 5 m/s)
            const k = (rideT - 11.45) / 3.7;
            const decel = k + 0.18 * k * (1 - k);
            animSec = THREE.MathUtils.lerp(128.4, dur, THREE.MathUtils.clamp(decel, 0, 1));
          } else if (rideT < 16.95) {
            // Gentle station turnaround curve back to the North-facing boarding dock (0.0 -> 8.85)
            const k = (rideT - 15.15) / 1.8;
            const smoothStop =
              k < 0.8
                ? k + 0.12 * k * (1 - k)
                : THREE.MathUtils.lerp(
                    0.8 + 0.12 * 0.16,
                    1.0,
                    THREE.MathUtils.smoothstep(k, 0.8, 1.0),
                  );
            animSec = dur + THREE.MathUtils.lerp(0, 8.85, THREE.MathUtils.clamp(smoothStop, 0, 1));
          } else {
            animSec = 8.85;
          }

          // 3 Bird-dodge events during the lift climb: LEFT -> DUCK -> RIGHT (2.10s per bird)
          const BIRD_START_T = 0.85;
          const BIRD_SLOT_SEC = 2.1;
          const BIRD_END_T = BIRD_START_T + COASTER_BIRD_SEQUENCE.length * BIRD_SLOT_SEC; // 7.15s
          let birdCue: CircusCue = 'NONE';
          let cockpitLeanX = 0;
          let cockpitDuckY = 0;
          let cockpitRoll = 0;

          if (rideT >= BIRD_START_T && rideT < BIRD_END_T) {
            const climbElapsed = rideT - BIRD_START_T;
            const bIdx = Math.min(
              COASTER_BIRD_SEQUENCE.length - 1,
              Math.floor(climbElapsed / BIRD_SLOT_SEC),
            );
            const slotT = climbElapsed - bIdx * BIRD_SLOT_SEC;
            const slotFrac = THREE.MathUtils.clamp(slotT / BIRD_SLOT_SEC, 0, 1);
            const step = COASTER_BIRD_SEQUENCE[bIdx];

            const birdCueId = `coaster-bird-cue-${bIdx}`;
            if (!triggeredEventsRef.current.has(birdCueId)) {
              triggeredEventsRef.current.add(birdCueId);
              laneIdx = 1;
              duckTimer = 0;
              setSpecialBanner(step.banner);
              audioRef.current?.speak(step.voice, true);
            }

            if (isAuto && slotFrac >= 0.16 && slotFrac < 0.84) {
              if (step.cmd === 'LEFT') {
                laneIdx = 0;
                duckTimer = 0;
              } else if (step.cmd === 'RIGHT') {
                laneIdx = 2;
                duckTimer = 0;
              } else {
                laneIdx = 1;
                duckTimer = Math.max(duckTimer, 0.9);
              }
            } else if (isAuto && slotFrac >= 0.86) {
              laneIdx = 1;
              duckTimer = 0;
            }

            for (let i = 0; i < COASTER_BIRD_SEQUENCE.length; i++) {
              const showBird = i === bIdx && slotFrac >= 0.04 && slotFrac < 0.96;
              const birdProg = showBird ? THREE.MathUtils.clamp((slotFrac - 0.04) / 0.92, 0, 1) : 0;
              rollerCoasterRig.updateClimbBird(
                i,
                showBird,
                birdProg,
                COASTER_BIRD_SEQUENCE[i].cmd,
                actT,
              );
            }

            if (slotFrac >= 0.82) {
              const resId = `coaster-bird-res-${bIdx}`;
              if (!triggeredEventsRef.current.has(resId)) {
                triggeredEventsRef.current.add(resId);
                const dodged =
                  isAuto ||
                  (step.cmd === 'LEFT'
                    ? laneIdx === 0
                    : step.cmd === 'RIGHT'
                      ? laneIdx === 2
                      : duckTimer > 0);
                registerResult(
                  dodged,
                  _coasterSeatWorld.x,
                  _coasterSeatWorld.y + 0.2,
                  _coasterSeatWorld.z - 0.6,
                );
              }
            }

            birdCue = slotFrac >= 0.04 && slotFrac < 0.46 ? step.cmd : 'NONE';
            cockpitLeanX = THREE.MathUtils.clamp(laneX / 2.5, -1, 1) * 0.32;
            cockpitDuckY = duckTimer > 0 ? 0.3 : 0;
            cockpitRoll = -cockpitLeanX * 0.26;
          } else {
            rollerCoasterRig.hideClimbBirds();
            if (rideT >= BIRD_END_T && !triggeredEventsRef.current.has('fruzer-coaster-birds-done')) {
              triggeredEventsRef.current.add('fruzer-coaster-birds-done');
              laneIdx = 1;
              duckTimer = 0;
              setSpecialBanner(null);
            }
          }

          if (rideT >= 7.25 && !triggeredEventsRef.current.has('fruzer-coaster-crest')) {
            triggeredEventsRef.current.add('fruzer-coaster-crest');
            setSpecialBanner('🎡 ¡ARRIBA DEL TODO! · ¡PREPÁRATE!');
          }
          if (rideT >= 9.35 && !triggeredEventsRef.current.has('fruzer-coaster-drop')) {
            triggeredEventsRef.current.add('fruzer-coaster-drop');
            triggerFlash('good', 220);
            cameraShake = 0.22;
            dodgesRef.current += 1;
            totalObsRef.current += 1;
            comboRef.current += 1;
            setSpecialBanner('🎢 ¡CAÍDA LIBRE! · ¡MANOS ARRIBA!');
            audioRef.current?.speak('¡Manos arriba! ¡Bajamos en picado!', true);
          }

          rollerCoasterRig.setRideAnimTime(animSec);
          rollerCoasterRig.getSeatPoseInRoot(
            _coasterSeatLocal,
            _coasterLookLocal,
            _coasterUpLocal,
            cockpitLeanX,
            cockpitDuckY,
          );
          _coasterSeatWorld.copy(_coasterSeatLocal);
          rollerCoasterRig.root.localToWorld(_coasterSeatWorld);
          _coasterLookWorld.copy(_coasterLookLocal);
          rollerCoasterRig.root.localToWorld(_coasterLookWorld);
          _coasterUpWorld
            .copy(_coasterUpLocal)
            .transformDirection(rollerCoasterRig.root.matrixWorld)
            .normalize();

          if (rideT < 0.65) {
            const b = THREE.MathUtils.smoothstep(rideT, 0, 0.65);
            camTargetX = THREE.MathUtils.lerp(_coasterBoardCamPos.x, _coasterSeatWorld.x, b);
            camTargetY = THREE.MathUtils.lerp(_coasterBoardCamPos.y, _coasterSeatWorld.y, b);
            camTargetZ = THREE.MathUtils.lerp(_coasterBoardCamPos.z, _coasterSeatWorld.z, b);
            _customLookTarget.copy(_coasterBoardLook).lerp(_coasterLookWorld, b);
            _coasterUpWorld.lerpVectors(_worldUp, _coasterUpWorld, b).normalize();
          } else if (rideT > COASTER_RIDE_SEC - 0.65) {
            const e = THREE.MathUtils.smoothstep(
              rideT,
              COASTER_RIDE_SEC - 0.65,
              COASTER_RIDE_SEC,
            );
            camTargetX = THREE.MathUtils.lerp(_coasterSeatWorld.x, 0, e);
            camTargetY = THREE.MathUtils.lerp(_coasterSeatWorld.y, 1.72, e);
            camTargetZ = THREE.MathUtils.lerp(_coasterSeatWorld.z, 0, e);
            _customLookTarget.copy(_coasterLookWorld).lerp(_coasterExitLook, e);
            _coasterUpWorld.lerpVectors(_coasterUpWorld, _worldUp, e).normalize();
          } else {
            camTargetX = _coasterSeatWorld.x;
            camTargetY = _coasterSeatWorld.y;
            camTargetZ = _coasterSeatWorld.z;
            _customLookTarget.copy(_coasterLookWorld);
            if (rideT >= 9.35 && rideT < 11.75) {
              cameraShake = Math.max(cameraShake, 0.07);
            }
          }

          snapCamToTarget = true;
          useCustomCamUp = true;
          customLookTarget = _customLookTarget;
          wantCamYaw = 0;
          targetFov = rideT >= 9.1 && rideT < 12.4 ? 78 : 74;
          camRoll = cockpitRoll;
          curAltitudeM = Math.max(0, Math.round(_coasterSeatWorld.y - 1.2));
          nextCue = birdCue;
        }

        // 2 Jumpable Circus Barrel Obstacles per stretch:
        // Stretch 1 (Entrance -> Knife Thrower) & Stretch 2 (After Knife Thrower -> Shooting Booth)
        // Stretch 2 barrels are placed early during isWheelReveal/isWheelExit so they never pop in at T_CAM_RESUME!
        const barrelSpecs = [
          { id: 'outdoor-barrel-1', tourFrac: 0.064, fallbackTriggerSec: 2.5 },
          { id: 'outdoor-barrel-2', tourFrac: 0.1631, fallbackTriggerSec: 6.4 },
          { id: 'outdoor-barrel-3', tourFrac: 0.306, fallbackTriggerSec: 32.0 },
          { id: 'outdoor-barrel-4', tourFrac: 0.4246, fallbackTriggerSec: 36.8 },
        ] as const;
        const barrelSlots = outdoor.outdoorObstacles.filter((o) => o.kind === 'hay-barrel');
        let activeJumpBarrelZ: number | null = null;
        const showStretch1Barrels = isRunningPart1;
        const showStretch2Barrels = isWheelReveal || isWheelExit || isRunningPart2;

        if (showStretch1Barrels || showStretch2Barrels) {
          for (let bIdx = 0; bIdx < barrelSpecs.length; bIdx++) {
            const spec = barrelSpecs[bIdx];
            const slot = barrelSlots[bIdx];
            if (!slot) continue;
            const belongsToStretch =
              (showStretch1Barrels && bIdx < 2) || (showStretch2Barrels && bIdx >= 2);
            if (!belongsToStretch) {
              slot.root.visible = false;
              continue;
            }

            const canEvaluateJump =
              (isRunningPart1 && bIdx < 2) || (isRunningPart2 && bIdx >= 2);

            if (fruzerRig) {
              const pose = fruzerRig.getTourPoseAt(spec.tourFrac);
              const sceneYaw = fruzerRig.worldToCameraSpace(
                pose.x,
                pose.z,
                -pose.headingYaw,
                _outdoorObsPos,
              );
              const relZ = _outdoorObsPos.z;
              const absX = Math.abs(_outdoorObsPos.x);
              if (relZ > -70 && relZ < 8) {
                slot.active = true;
                slot.root.visible = true;
                slot.root.position.set(_outdoorObsPos.x, 0, relZ);
                slot.root.rotation.set(0, sceneYaw, 0);

                if (canEvaluateJump && !slot.resolved && absX < 3.5 && relZ > -15.5 && relZ < -3.0) {
                  if (activeJumpBarrelZ === null || relZ > activeJumpBarrelZ) {
                    activeJumpBarrelZ = relZ;
                    nextCue = 'JUMP';
                  }
                  if (
                    relZ > -15 &&
                    relZ < -6 &&
                    !triggeredEventsRef.current.has(`${spec.id}-voice`)
                  ) {
                    triggeredEventsRef.current.add(`${spec.id}-voice`);
                    audioRef.current?.speak('¡Salta!', false);
                  }
                }

                if (
                  canEvaluateJump &&
                  isAuto &&
                  !slot.resolved &&
                  absX < 2.2 &&
                  relZ > -5.2 &&
                  relZ < -1.8 &&
                  jumpY <= 0.05
                ) {
                  jumpVy = 11.4;
                  audioRef.current?.playJumpBoing();
                }

                if (canEvaluateJump && !slot.resolved && absX < 2.2 && relZ >= -0.6) {
                  slot.resolved = true;
                  registerResult(jumpY > 0.28 || isAuto, laneX, 1.0);
                }
              } else {
                slot.root.visible = false;
              }
            } else if (canEvaluateJump) {
              if (
                actT >= spec.fallbackTriggerSec &&
                !triggeredEventsRef.current.has(`${spec.id}-spawned`)
              ) {
                triggeredEventsRef.current.add(`${spec.id}-spawned`);
                slot.active = true;
                slot.resolved = false;
                slot.z = -38;
                slot.speed = 22;
                slot.root.position.set(0, 0, slot.z);
                slot.root.rotation.set(0, 0, 0);
                slot.root.visible = true;
              }
              if (slot.active) {
                slot.z += slot.speed * dt;
                slot.root.position.z = slot.z;
                if (!slot.resolved && slot.z > -15.5 && slot.z < -3.0) {
                  if (activeJumpBarrelZ === null || slot.z > activeJumpBarrelZ) {
                    activeJumpBarrelZ = slot.z;
                    nextCue = 'JUMP';
                  }
                  if (
                    slot.z > -15 &&
                    slot.z < -7 &&
                    !triggeredEventsRef.current.has(`${spec.id}-voice`)
                  ) {
                    triggeredEventsRef.current.add(`${spec.id}-voice`);
                    audioRef.current?.speak('¡Salta!', false);
                  }
                }
                if (isAuto && !slot.resolved && slot.z > -6.5 && slot.z < -2.0 && jumpY <= 0.05) {
                  jumpVy = 11.4;
                  audioRef.current?.playJumpBoing();
                }
                if (!slot.resolved && slot.z >= -0.6) {
                  slot.resolved = true;
                  registerResult(jumpY > 0.28 || isAuto, laneX, 1.0);
                }
                if (slot.z > 8) {
                  slot.active = false;
                  slot.root.visible = false;
                }
              }
            }
          }
        } else {
          for (const slot of barrelSlots) {
            slot.root.visible = false;
          }
        }

        // Post-Coaster Pie-Holding Clown Ambush -> Dodge LEFT on the way to the Giant Trampoline!
        if (isRunningToTrampoline) {
          const PIE_CLOWN_TOUR_FRAC = 0.822;
          let clownRelZ = -999;
          let clownX = 0.72;
          let clownVisible = false;

          if (fruzerRig) {
            const cPose = fruzerRig.getTourPoseAt(PIE_CLOWN_TOUR_FRAC);
            fruzerRig.worldToCameraSpace(cPose.x, cPose.z, -cPose.headingYaw, _pieClownPos);
            clownRelZ = _pieClownPos.z;
            clownX = _pieClownPos.x + 0.68;
            if (clownRelZ > -44 && clownRelZ < 7.5) {
              clownVisible = true;
            }
          } else {
            const runT = actT - coasterDoneAtSec;
            if (runT >= 0.4 && pieClownFallbackZ < 7.5) {
              pieClownFallbackZ += 16.5 * dt;
              clownRelZ = pieClownFallbackZ;
              clownX = 0.78;
              clownVisible = true;
            }
          }

          if (clownVisible) {
            outdoor.pieAmbushClown.root.visible = true;
            outdoor.pieAmbushClown.root.position.set(clownX, 0, clownRelZ);
            // Face the oncoming player directly with the cream pie aimed forward!
            outdoor.pieAmbushClown.root.rotation.set(0, Math.atan2(-clownX, -clownRelZ), 0);
            const lunge01 = THREE.MathUtils.smoothstep(clownRelZ, -16, -2.5);
            outdoor.pieAmbushClown.update(actT, lunge01);

            if (!pieClownResolved && clownRelZ > -22 && clownRelZ < -4.8) {
              nextCue = 'LEFT';
              if (clownRelZ > -21.5 && !triggeredEventsRef.current.has('post-coaster-pie-clown-warn')) {
                triggeredEventsRef.current.add('post-coaster-pie-clown-warn');
                audioRef.current?.playClownHonk();
                setSpecialBanner('🤡 ¡PAYASO CON TARTA! · ¡ESQUIVA A LA IZQUIERDA!');
                audioRef.current?.speak('¡Cuidado, un payaso con tarta! ¡Esquiva a la izquierda!', true);
              }
            }

            // Auto-Demo dodges smoothly LEFT around the Pie Clown!
            if (isAuto && !pieClownResolved && clownRelZ > -15.5 && clownRelZ < -1.2) {
              laneIdx = 0;
            }

            if (!pieClownResolved && clownRelZ >= -0.85) {
              pieClownResolved = true;
              const dodgedLeft = laneIdx === 0 || isAuto;
              registerResult(dodgedLeft, laneX, 1.35);
              if (dodgedLeft) {
                setSpecialBanner('🎪 ¡ESQUIVADO! · ¡DIRECTOS A LA COLCHONETA!');
              }
            }

            // Glide back to center lane once safely past the clown so we hit the trampoline dead-center
            if (isAuto && pieClownResolved && clownRelZ > 3.2) {
              laneIdx = 1;
            }
          } else {
            outdoor.pieAmbushClown.root.visible = false;
          }
        } else {
          outdoor.pieAmbushClown.root.visible = false;
        }

        if (
          (isRunningToTrampoline && actT >= coasterDoneAtSec + RUN_TO_TRAMP_SEC) ||
          (isRunningToTrampoline && curDistMeters > 0 && fruzerDistRemaining <= 0.6)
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
          // Keep skyTightrope hidden during gentle trampoline hops so startTower pole doesn't block the view!
          outdoor.skyTightrope.root.visible = false;
          outdoor.skyTightrope.root.position.set(0, 0, 0);
          outdoor.skyTightrope.root.rotation.y = fruzerRig ? Math.PI : 0;
          if (fruzerRig) {
            fruzerRig.root.position.set(0, 0, 0);
            fruzerRig.applyTourProgress(1.0);
            fruzerRig.root.rotation.y = 0;
          }
          if (rollerCoasterRig) {
            if (fruzerRig) {
              const sceneCoasterYaw = fruzerRig.worldToCameraSpace(
                54.25,
                -163.5,
                0,
                _coasterScenePos,
              );
              rollerCoasterRig.root.visible = true;
              rollerCoasterRig.root.position.copy(_coasterScenePos);
              rollerCoasterRig.root.rotation.set(0, sceneCoasterYaw, 0);
              rollerCoasterRig.setRideAnimTime(8.85);
            } else {
              rollerCoasterRig.root.visible = false;
            }
          }
          laneIdx = 1;
          trampPhase = 'approach';
          trampCharge = 0;
          trampJumps = 0;
          trampBounceT = 0;
          trampBounceDur = 0.48;
          trampPeakY = 2.6;
          trampPadSquash = 0;
          trampJumpBuffer = 0;
          trampPoseCd = 0;
          trampMegaT = 0;
          trampAutoWait = 0.1;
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
          outdoor.skyTightrope.root.visible = false;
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
          outdoor.skyTightrope.root.visible = false;

          // 1. Advance gentle airborne hop cycle
          if (trampBounceT > 0) {
            trampBounceT += dt / trampBounceDur;
            if (trampBounceT >= 1) {
              trampBounceT = 0;
              trampPadSquash = 1.0;
              trampAutoWait = 0.06;
              cameraShake = Math.max(cameraShake, 0.08 + trampCharge * 0.06);
              audioRef.current?.playJumpBoing();
              world.spawnConfetti(0, 1.5, 0, 8 + Math.round(trampCharge * 10));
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
              // BAR 100% FILLED -> LAUNCH SUPER JUMP + 180° TURN AWAY FROM POLE!
              trampPhase = 'mega_launch';
              trampMegaT = 0;
              trampBounceT = 0;
              trampPadSquash = 1.0;
              audioRef.current?.playMegaTrampolineBoing();
              triggerFlash('boom', 320);
              cameraShake = 0.55;
              world.spawnConfetti(0, 2.2, -1, 45);
            } else {
              // Small, gentle, comfortable hops ("saltitos pequeños") with zero dizziness
              trampBounceT = 0.001;
              trampPadSquash = 0.85;
              trampBounceDur = THREE.MathUtils.lerp(0.46, 0.54, trampCharge);
              trampPeakY = THREE.MathUtils.lerp(2.4, 3.6, trampCharge);
              cameraShake = Math.max(cameraShake, 0.08);
              audioRef.current?.playJumpBoing();
              triggerFlash('good', 140);
              world.spawnConfetti(0, 1.8, 0, 10 + Math.round(trampCharge * 10));
            }
          }

          // 3. Elastic trampoline pad + gentle small hops (zero dizzy camera rolls/pitch swings)
          if (trampPhase === 'jumping') {
            outdoor.trampoline.root.position.set(0, 0, 0);
            outdoor.trampoline.root.rotation.y = 0;

            const arc = trampBounceT > 0 ? Math.sin(trampBounceT * Math.PI) : 0;
            const curY =
              trampBounceT > 0
                ? 1.52 + arc * (trampPeakY - 1.52)
                : 1.48 + Math.sin(actT * 4.5) * 0.06;

            const idleDepress = trampBounceT === 0 ? Math.max(0, -Math.sin(actT * 4.5)) * 0.12 : 0;
            outdoor.trampoline.padGroup.position.y = 1.1 - trampPadSquash * 0.45 - idleDepress;

            cameraShake = Math.max(cameraShake, 0.06 + arc * 0.05);
            camTargetX = 0;
            camTargetY = curY;
            camTargetZ = 0;
            camRoll = 0;
            targetFov = 68 + arc * 3;
            lookPitchY = 1.85 + arc * 1.1;
            curAltitudeM = Math.max(0, Math.round(curY - 1.5));
          }
        }

        if (trampPhase === 'mega_launch') {
          trampMegaT += dt;
          const megaDur = 2.25;
          const jumpFrac = Math.min(1, trampMegaT / megaDur);
          const bounceSquash = Math.sin(Math.min(1, trampMegaT * 4.5) * Math.PI);
          outdoor.trampoline.padGroup.position.y = 1.1 - bounceSquash * 0.58;
          // Reveal sky tightrope once rising cleanly past the lower post & rotating away from it
          outdoor.skyTightrope.root.visible = jumpFrac >= 0.14;
          if (fruzerRig) {
            outdoor.trampoline.root.position.set(0, 0, 0);
            outdoor.trampoline.root.rotation.y = 0;
            fruzerRig.root.rotation.y = 0;
            // Smooth 180° turn right as super jump launches so camera leaves the pole behind and looks toward the opposite side
            wantCamYaw = Math.PI * THREE.MathUtils.smoothstep(jumpFrac, 0.06, 0.54);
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
          const extraApex = Math.sin(jumpFrac * Math.PI) * 10.0;
          const curY = baseClimb + extraApex;

          camTargetX = 0;
          camTargetY = curY;
          lookPitchY = THREE.MathUtils.lerp(
            2.6,
            outdoor.skyTightrope.heightY - 4.5,
            THREE.MathUtils.smoothstep(jumpFrac, 0.15, 0.92),
          );
          targetFov = 78;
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
          outdoor.ziplineFinale.reset();
          outdoor.ziplineFinale.root.visible = true;
          outdoor.ziplineFinale.root.position.set(0, 0, 0);
          outdoor.ziplineFinale.root.rotation.y = fruzerRig ? Math.PI : 0;
          outdoor.ziplineFinale.updateTrolleyAt(0, actT);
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
            '¡Estás sobre todo el circo iluminado! ¡Abre los brazos en cruz y cruza la cuerda hasta la tirolina!',
            true,
          );
        }
        fruzerRig?.updateAnimations(actT);

        const frac = Math.min(1, actT / ACT_DURATIONS.SKY_TIGHTROPE);
        const hY = outdoor.skyTightrope.heightY;
        const farZ = outdoor.skyTightrope.farTowerZ;

        // Walk progressively across the fixed sky chasm toward the far tower & zipline arch!
        skyWalkZ = THREE.MathUtils.lerp(1.5, farZ + 6.2, frac);
        runCycle += dt * 6.2;

        // No ambush clown at end of tightrope: reach the Golden Finish Arch & Giant Zipline cleanly
        outdoor.skyTightrope.ambushClown.root.visible = false;
        outdoor.ziplineFinale.updateTrolleyAt(0, actT);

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
          world.tightropeStage.balancePole.visible = false;
          transitionToAct('ZIPLINE_FIREWORKS', 0);
        }
      }

      // =========================================================================
      // ACT 7: GIANT ZIPLINE DIVE OVER ILLUMINATED FAIRGROUND + FIREWORKS -> PODIUM!
      // =========================================================================
      else if (act === 'ZIPLINE_FIREWORKS') {
        const T_GRAB_END = 0.65;
        const T_RIDE_END = 6.75;
        const T_ORBIT_END = 7.75;
        const T_FINALE_END = ACT_DURATIONS.ZIPLINE_FIREWORKS;

        if (justEntered) {
          setEnvironmentMode('outdoor');
          animateFrontBoss(actT, false, -40);
          world.tightropeStage.balancePole.visible = false;
          outdoor.trampoline.root.visible = false;
          outdoor.skyTightrope.root.visible = true;
          outdoor.skyTightrope.root.position.set(0, 0, 0);
          outdoor.skyTightrope.root.rotation.y = fruzerRig ? Math.PI : 0;
          outdoor.skyTightrope.ambushClown.root.visible = false;
          outdoor.ziplineFinale.reset();
          outdoor.ziplineFinale.root.visible = true;
          outdoor.ziplineFinale.root.position.set(0, 0, 0);
          outdoor.ziplineFinale.root.rotation.y = fruzerRig ? Math.PI : 0;
          outdoor.ziplineFinale.root.updateMatrixWorld(true);
          if (fruzerRig) {
            fruzerRig.root.position.set(0, 0, 0);
            fruzerRig.applyTourProgress(1.0);
            fruzerRig.root.rotation.y = 0;
          }
          fwSpawnTimer = 0.25;
          fwBurstCount = 0;
          heroVictorySec = 0;
          laneIdx = 1;
          zipDodgeOffset = 0;
          setSpecialBanner('⚡ ¡TIROLINA GIGANTE SOBRE LA FERIA ILUMINADA!');
          audioRef.current?.playZiplineRide();
          audioRef.current?.speak(
            '¡Agarra la tirolina gigante! ¡Bajamos en picado entre fuegos artificiales hasta el podio!',
            true,
          );
          triggerFlash('good', 240);
        }

        // Smoothly darken sky into glowing carnival twilight so fairground neons & fireworks dazzle!
        const twilight = THREE.MathUtils.smoothstep(actT, 0.1, 2.2);
        const daySky = fruzerRig ? fruzerSkyColor : outdoorSkyColor;
        const dayFog = fruzerRig ? fruzerFogColor : outdoorFogColor;
        (scene.background as THREE.Color).copy(daySky).lerp(twilightSkyColor, twilight);
        sceneFog.color.copy(dayFog).lerp(twilightFogColor, twilight);
        sceneFog.near = THREE.MathUtils.lerp(155, 195, twilight);
        sceneFog.far = THREE.MathUtils.lerp(420, 490, twilight);
        skyDomeRig?.setNightBlend(twilight);

        if (fruzerRig) {
          hemiLight.intensity = THREE.MathUtils.lerp(isUltra4k ? 1.58 : 1.92, isUltra4k ? 0.88 : 1.15, twilight);
          sunLight.intensity = THREE.MathUtils.lerp(isUltra4k ? 1.65 : 2.15, isUltra4k ? 0.65 : 0.92, twilight);
          fruzerRig.updateAnimations(actT + 10, twilight);
        }

        // Continuous colorful 3D fireworks bursting across the fairground & podium skyline!
        fwSpawnTimer -= dt;
        if (fwSpawnTimer <= 0 && actT >= 0.4) {
          fwBurstCount += 1;
          const isPodiumView = actT >= T_RIDE_END - 0.3;
          fwSpawnTimer = isPodiumView ? 0.68 : 0.56;
          if (!isPodiumView) {
            const rideProg = THREE.MathUtils.clamp((actT - T_GRAB_END) / (T_RIDE_END - T_GRAB_END), 0, 1);
            const sideSign = fwBurstCount % 2 === 0 ? 1 : -1;
            const fwX = sideSign * (14 + (fwBurstCount % 3) * 9);
            const fwY = THREE.MathUtils.lerp(36, 18, rideProg) + (fwBurstCount % 3) * 5;
            const fwZ = THREE.MathUtils.lerp(-95, -210, rideProg) - 18;
            outdoor.ziplineFinale.spawnFireworkBurst(fwX, fwY, fwZ, fwBurstCount);
          } else {
            const podPos = outdoor.ziplineFinale.podiumLocalPos;
            const spreadX = ((fwBurstCount % 5) - 2) * 14 + (Math.random() - 0.5) * 6;
            const fwY = 17 + (fwBurstCount % 3) * 6;
            const fwZ = podPos.z + 34 + (fwBurstCount % 3) * 18;
            outdoor.ziplineFinale.spawnFireworkBurst(spreadX, fwY, fwZ, fwBurstCount);
          }
          audioRef.current?.playFireworkBurst();
        }
        outdoor.ziplineFinale.updateFireworks(dt, actT);

        // Keep clouds drifting slowly below during upper flight
        for (let i = 0; i < outdoor.skyTightrope.clouds.length; i++) {
          const cl = outdoor.skyTightrope.clouds[i];
          cl.position.x += Math.sin(actT * 0.4 + i) * dt * 0.85;
        }

        const zf = outdoor.ziplineFinale;
        zf.root.updateMatrixWorld(true);

        if (actT < T_GRAB_END) {
          // Phase 7A: Latch onto the Golden Arch Zipline Trolley!
          const grabF = THREE.MathUtils.smoothstep(actT, 0, T_GRAB_END);
          zf.trolleyGroup.visible = true;
          zf.heroRig.root.visible = false;
          zf.podiumLight.intensity = 2;
          zf.updateZiplineBirds(false, 0, 0, actT);
          zf.updateTrolleyAt(0, actT, 0);
          zf.getCablePointAt(0, _zipCamLocal);
          _zipCamLocal.y -= THREE.MathUtils.lerp(1.4, 1.05, grabF);
          _zipCamLocal.z += THREE.MathUtils.lerp(4.2, 0.62, grabF);
          _zipLookLocal.copy(zf.endAnchorLocalPos);
          nextCue = 'ZIPLINE';
          targetFov = THREE.MathUtils.lerp(72, 78, grabF);
          camRoll = 0;
          curAltitudeM = outdoor.skyTightrope.heightY;
        } else if (actT < T_RIDE_END) {
          // Phase 7B: Thrilling Steep Dive over the Illuminated Fairground + Incoming Flock of Birds (Dodge RIGHT!)
          const T_ZIP_BIRD_START = 2.15;
          const T_ZIP_CUE_START = 2.85;
          const T_ZIP_CUE_END = 4.05;
          const T_ZIP_BIRD_PASS = 4.25;
          const T_ZIP_BIRD_END = 5.05;

          const rideU = THREE.MathUtils.clamp((actT - T_GRAB_END) / (T_RIDE_END - T_GRAB_END), 0, 1);
          const easedU = rideU * rideU * 0.25 + rideU * 0.75;
          zf.trolleyGroup.visible = true;
          zf.heroRig.root.visible = false;
          zf.podiumLight.intensity = THREE.MathUtils.lerp(2, 12, rideU);

          const isBirdFlockActive = actT >= T_ZIP_BIRD_START && actT <= T_ZIP_BIRD_END;
          if (isBirdFlockActive) {
            const birdP = THREE.MathUtils.clamp(
              (actT - T_ZIP_BIRD_START) / (T_ZIP_BIRD_END - T_ZIP_BIRD_START),
              0,
              1,
            );
            zf.updateZiplineBirds(true, birdP, easedU, actT);

            if (actT >= T_ZIP_CUE_START && !triggeredEventsRef.current.has('zipline-birds-warn')) {
              triggeredEventsRef.current.add('zipline-birds-warn');
              audioRef.current?.playClownHonk();
              setSpecialBanner('🐦 ¡PÁJAROS DE FRENTE! · ¡MUÉVETE A LA DERECHA!');
              audioRef.current?.speak('¡Cuidado, vienen pájaros! ¡Muévete a la derecha!', true);
            }

            if (isAuto) {
              if (actT >= 3.05 && actT <= 4.5) {
                laneIdx = 2;
              } else if (actT > 4.5) {
                laneIdx = 1;
              }
            }

            if (actT >= T_ZIP_BIRD_PASS && !triggeredEventsRef.current.has('zipline-birds-resolved')) {
              triggeredEventsRef.current.add('zipline-birds-resolved');
              const dodgedRight = laneIdx === 2 || isAuto;
              zf.getCablePointAt(easedU, _zipConfettiWorld);
              _zipConfettiWorld.x += zipDodgeOffset;
              _zipConfettiWorld.y -= 0.7;
              _zipConfettiWorld.z -= 2.6;
              zf.root.localToWorld(_zipConfettiWorld);
              registerResult(dodgedRight, _zipConfettiWorld.x, _zipConfettiWorld.y, _zipConfettiWorld.z);
              if (dodgedRight) {
                setSpecialBanner('⚡ ¡PÁJAROS ESQUIVADOS! · ¡DIRECTOS AL PODIO!');
              }
            }
          } else {
            zf.updateZiplineBirds(false, 0, easedU, actT);
            if (isAuto && actT > T_ZIP_BIRD_END) {
              laneIdx = 1;
            }
          }

          // Smooth pendulum swing right/left on the zipline handlebars, centering cleanly before podium touchdown
          const rawZipTarget = laneIdx === 2 ? 1.85 : laneIdx === 0 ? -1.4 : 0;
          const endCenterBlend = rideU > 0.84 ? 1 - THREE.MathUtils.smoothstep(rideU, 0.84, 0.96) : 1;
          zipDodgeOffset = THREE.MathUtils.damp(zipDodgeOffset, rawZipTarget * endCenterBlend, 7.5, dt);

          zf.updateTrolleyAt(easedU, actT, zipDodgeOffset);
          zf.getCablePointAt(easedU, _zipCamLocal);
          _zipCamLocal.x += zipDodgeOffset;
          _zipCamLocal.y -= 1.06;
          _zipCamLocal.z += 0.62;

          zf.getCablePointAt(Math.min(1, easedU + 0.22), _zipLookLocal);
          _zipLookLocal.x += zipDodgeOffset * 0.55;
          _zipLookLocal.y -= 1.6;
          nextCue =
            actT >= T_ZIP_CUE_START && actT <= T_ZIP_CUE_END ? 'RIGHT' : 'ZIPLINE';
          targetFov = 78 + Math.sin(rideU * Math.PI) * 9;
          camRoll = Math.sin(rideU * Math.PI * 3) * 0.045 - zipDodgeOffset * 0.13;
          cameraShake = Math.max(cameraShake, 0.045);
          curAltitudeM = Math.max(0, Math.round(_zipCamLocal.y));
        } else if (actT < T_ORBIT_END) {
          zf.updateZiplineBirds(false, 0, 1, actT);
          // Phase 7C: Touch down onto Winner's Podium & Swing around to Hero View!
          const orbF = THREE.MathUtils.smoothstep(actT, T_RIDE_END, T_ORBIT_END);
          if (!triggeredEventsRef.current.has('zipline-podium-land')) {
            triggeredEventsRef.current.add('zipline-podium-land');
            audioRef.current?.playVictoryFanfare();
            triggerFlash('good', 260);
            _zipConfettiWorld.set(zf.podiumLocalPos.x, 3.0, zf.podiumLocalPos.z);
            zf.root.localToWorld(_zipConfettiWorld);
            world.spawnConfetti(_zipConfettiWorld.x, _zipConfettiWorld.y, _zipConfettiWorld.z, 55);
            setSpecialBanner('🏆 ¡EN EL PODIO CON EL TROFEO! · ¡CAMPEÓN DEL CIRCO!');
            audioRef.current?.speak(
              '¡Aterrizaje perfecto en el podio con tu trofeo! ¡Eres el campeón del Gran Circo Loco!',
              true,
            );
          }

          zf.trolleyGroup.visible = false;
          zf.podiumLight.intensity = 16;
          zf.updateHeroVictory(actT, orbF);

          const ang = orbF * Math.PI;
          const radius = THREE.MathUtils.lerp(2.4, 4.4, orbF);
          _zipCamLocal.set(
            zf.podiumLocalPos.x + Math.sin(ang) * radius * 1.15,
            THREE.MathUtils.lerp(3.5, 2.85, orbF),
            zf.podiumLocalPos.z + Math.cos(ang) * radius,
          );
          _zipLookLocal.set(zf.podiumLocalPos.x + 0.18, 2.45, zf.podiumLocalPos.z);
          nextCue = 'PODIUM';
          targetFov = THREE.MathUtils.lerp(78, 62, orbF);
          camRoll = 0;
          curAltitudeM = 0;
        } else {
          // Phase 7D: Camera Pulls Back & Up revealing Happy Blue Hero + Trophy + Illuminated Fairground & Fireworks!
          const pullF = THREE.MathUtils.smoothstep(actT, T_ORBIT_END, T_FINALE_END);
          zf.trolleyGroup.visible = false;
          zf.podiumLight.intensity = 18;
          zf.updateHeroVictory(actT, 1);

          _zipCamLocal.set(
            zf.podiumLocalPos.x + Math.sin(pullF * Math.PI * 0.5) * 1.45,
            THREE.MathUtils.lerp(2.85, 5.15, pullF),
            zf.podiumLocalPos.z - THREE.MathUtils.lerp(4.4, 11.8, pullF),
          );
          _zipLookLocal.set(zf.podiumLocalPos.x + 0.25, THREE.MathUtils.lerp(2.45, 2.95, pullF), zf.podiumLocalPos.z);
          nextCue = 'PODIUM';
          targetFov = THREE.MathUtils.lerp(62, 58, pullF);
          camRoll = 0;
          curAltitudeM = 0;
        }

        _zipCamWorld.copy(_zipCamLocal);
        zf.root.localToWorld(_zipCamWorld);
        _zipLookWorld.copy(_zipLookLocal);
        zf.root.localToWorld(_zipLookWorld);

        camTargetX = _zipCamWorld.x;
        camTargetY = _zipCamWorld.y;
        camTargetZ = _zipCamWorld.z;
        // Snap smoothly at fast zipline speeds so handlebars stay locked cleanly in front of lens
        if (actT >= T_GRAB_END && actT < T_RIDE_END) {
          camera.position.copy(_zipCamWorld);
        }
        _customLookTarget.copy(_zipLookWorld);
        customLookTarget = _customLookTarget;
        wantCamYaw = Math.atan2(_zipLookWorld.x - _zipCamWorld.x, -(_zipLookWorld.z - _zipCamWorld.z));

        if (actT >= T_FINALE_END) {
          phaseRef.current = 'FINISHED';
          setPhase('FINISHED');
          setActiveCue('NONE');
          setSpecialBanner(null);
          setMeters(CIRCUS_TOTAL_METERS);
          audioRef.current?.stopMusic();
          audioRef.current?.playVictoryFanfare();
          triggerFlash('good', 280);
          _zipConfettiWorld.set(zf.podiumLocalPos.x, 3.2, zf.podiumLocalPos.z);
          zf.root.localToWorld(_zipConfettiWorld);
          world.spawnConfetti(_zipConfettiWorld.x, _zipConfettiWorld.y, _zipConfettiWorld.z, 65);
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

      // Smoothly apply camera position, yaw, pitch, roll & FOV
      currentCamYaw = THREE.MathUtils.damp(currentCamYaw, wantCamYaw, camYawDamp, dt);
      if (snapCamToTarget) {
        camera.position.set(camTargetX, camTargetY, camTargetZ);
      } else {
        camera.position.x = THREE.MathUtils.damp(camera.position.x, camTargetX, camPosDamp, dt);
        camera.position.y = THREE.MathUtils.damp(camera.position.y, camTargetY, camPosDamp, dt);
        camera.position.z = THREE.MathUtils.damp(camera.position.z, camTargetZ, camPosDamp, dt);
      }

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
      if (useCustomCamUp) {
        camera.up.copy(_coasterUpWorld);
      } else {
        camera.up.copy(_worldUp);
      }
      camera.lookAt(_lookTarget);

      currentCamRoll = THREE.MathUtils.damp(currentCamRoll, camRoll, 10, dt);
      if (Math.abs(currentCamRoll) > 0.0005) {
        camera.rotateZ(currentCamRoll);
      }

      if (Math.abs(camera.fov - targetFov) > 0.15) {
        camera.fov = THREE.MathUtils.damp(camera.fov, targetFov, camFovDamp, dt);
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

      // Compute live progress meters; sync 60 FPS HUD snapshot ONLY when YouTube compositor is actively recording
      const [liveBandStart, liveBandEnd] = ACT_PROGRESS_BANDS[actRef.current];
      const liveActFrac =
        actRef.current === 'BOSS_PIE_BATTLE'
          ? (100 - bossHpRef.current) / 100
          : actRef.current === 'TRAMPOLINE_LAUNCH'
            ? Math.min(1, trampCharge * 0.85 + Math.min(1, trampMegaT / 2.25) * 0.15)
            : Math.min(1, actTimeRef.current / ACT_DURATIONS[actRef.current]);
      const liveMeters = Math.min(
        CIRCUS_TOTAL_METERS,
        THREE.MathUtils.lerp(liveBandStart, liveBandEnd, liveActFrac),
      );
      if (compositorRef.current) {
        const snap = hudSnapshotRef.current;
        snap.phase = phaseRef.current;
        snap.currentAct = actRef.current;
        snap.activeCue = nextCue;
        snap.progressPct = Math.min(100, (liveMeters / CIRCUS_TOTAL_METERS) * 100);
        snap.bossHp = bossHpRef.current;
        snap.cannonCountdown =
          actRef.current === 'CANNON_LOAD' && lastCannonBeep <= 3 ? lastCannonBeep : null;
        snap.canBallsUsed = canBoothRig.ballsFired;
        snap.trampolineChargePct = Math.round(trampCharge * 100);
        snap.trampolineJumps = trampJumps;
        snap.balanceMeter = balanceVal;
        snap.armsCrossOk = armsCrossNow;
        snap.timeSec = now / 1000;
      }

      // Push React HUD updates at ~12Hz
      if (now - lastHudPushPerf > 85) {
        lastHudPushPerf = now;
        const mNow = Math.round(liveMeters);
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
      }

      renderFrame();
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);

    const disposeAll = () => {
      if (disposed) return;
      disposed = true;
      tvStageHooksRef.current = null;
      assetsAbort.abort();
      cancelAnimationFrame(rafId);
      resizeObserver?.disconnect();
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', onContextRestored);
      composer?.dispose();
      composerTarget?.dispose();
      envTexture?.dispose();
      giantClownRig.dispose();
      bizarreRig?.dispose();
      fruzerRig?.dispose();
      rollerCoasterRig?.dispose();
      skyDomeRig?.dispose();
      knifeShowRig?.dispose();
      canBoothRig.dispose();
      runnerHeroRig.dispose();
      runnerHeroMats.dispose();
      outdoor.dispose();
      world.dispose();
      renderer.dispose();
      if (canvasElemRef.current === renderer.domElement) {
        canvasElemRef.current = null;
      }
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

      {/* Speed lines around edges during fast running, YouTube intro, falling, zipline & cannon flight */}
      {((phase === 'INTRO_SHOWCASE' || phase === 'INTRO_READY_Q') ||
        (phase === 'PLAYING' &&
          activeCue !== 'SKY_TIGHTROPE' &&
          activeCue !== 'PIE_BATTLE' &&
          activeCue !== 'PODIUM')) && (
        <div
          aria-hidden="true"
          className={`pointer-events-none absolute inset-0 z-10 ${
            phase === 'INTRO_SHOWCASE' || phase === 'INTRO_READY_Q'
              ? 'opacity-50'
              : activeCue === 'CANNON_FLY' ||
                  activeCue === 'TRAMPOLINE' ||
                  activeCue === 'ZIPLINE'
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

      {/* Subtle feedback vignette / cream splat / light flash */}
      {flashKind !== 'none' && (
        <div
          aria-hidden="true"
          className={`pointer-events-none absolute inset-0 z-20 ${
            flashKind === 'light'
              ? 'bg-white/80 shadow-[inset_0_0_120px_rgba(255,255,255,0.98)]'
              : flashKind === 'boom'
                ? 'bg-amber-300/45 shadow-[inset_0_0_160px_rgba(249,115,22,0.95)]'
                : flashKind === 'cream'
                  ? 'bg-white/25 shadow-[inset_0_0_120px_rgba(255,255,255,0.85)]'
                  : flashKind === 'bonk'
                    ? 'shadow-[inset_0_0_120px_rgba(239,68,68,0.8)]'
                    : 'shadow-[inset_0_0_90px_rgba(250,204,21,0.55)]'
          }`}
        />
      )}

      {/* TOP PROGRESS BAR ONLY */}
      {phase === 'PLAYING' && (
        <div className="pointer-events-none absolute inset-x-0 top-0 z-20 px-4 sm:px-8 pt-4 sm:pt-5">
          <div className="max-w-4xl mx-auto">
            <div className="relative h-5 sm:h-6 rounded-full bg-slate-900/75 border-[3px] border-blue-600 shadow-lg overflow-visible">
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
          </div>
        </div>
      )}

      {/* LIVE YOUTUBE VIDEO RECORDING BAR (Desktop only — never rendered on Smart TV) */}
      {!isAutoTvDevice && isRecordingVideo && phase !== 'READY' && (
        <div className="absolute top-3 right-3 z-40 flex items-center gap-2 rounded-xl bg-slate-950/90 border border-rose-500/80 px-3 py-1.5 shadow-xl">
          <Circle className="w-3 h-3 text-rose-500 fill-rose-500 shrink-0" />
          <span className="font-mono tabular-nums text-xs font-bold text-white whitespace-nowrap">
            REC {String(Math.floor(recordingElapsedSec / 60)).padStart(2, '0')}:
            {String(recordingElapsedSec % 60).padStart(2, '0')}
          </span>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              stopAndExportRecording();
            }}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-rose-600 hover:bg-rose-500 text-[11px] font-bold text-white cursor-pointer whitespace-nowrap"
          >
            <Square className="w-2.5 h-2.5 fill-current" />
            <span>Exportar ya</span>
          </button>
        </div>
      )}

      {/* ACT 2: GIANT POMNI BOSS HP BAR (GLOSSY HEART + GOLDEN BEZEL + GREEN FILL) */}
      {phase === 'PLAYING' && currentAct === 'BOSS_PIE_BATTLE' && (
        <>
          <div className="pointer-events-none absolute inset-x-0 top-14 sm:top-16 z-30 flex justify-center px-6">
            <div
              role="progressbar"
              aria-valuenow={bossHp}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label={`Energía del Payaso Gigante: ${bossHp}%`}
              className="relative flex items-center w-full max-w-xl"
            >
              {/* Overlapping glossy 3D red heart */}
              <svg
                viewBox="0 0 64 58"
                aria-hidden="true"
                className="relative z-10 w-12 h-11 sm:w-14 sm:h-12 -mr-4 sm:-mr-5 shrink-0 drop-shadow-[0_4px_6px_rgba(0,0,0,0.6)]"
              >
                <defs>
                  <linearGradient id="bossHeartGrad" x1="20%" y1="0%" x2="80%" y2="100%">
                    <stop offset="0%" stopColor="#ff8fa3" />
                    <stop offset="28%" stopColor="#ff2e38" />
                    <stop offset="72%" stopColor="#dc0e19" />
                    <stop offset="100%" stopColor="#7f080e" />
                  </linearGradient>
                </defs>
                <path
                  d="M32 54 C30 52 4 36 4 18 C4 8.5 11.5 2 20.5 2 C26.2 2 30.2 5.2 32 8.8 C33.8 5.2 37.8 2 43.5 2 C52.5 2 60 8.5 60 18 C60 36 34 52 32 54 Z"
                  fill="url(#bossHeartGrad)"
                  stroke="#7f080e"
                  strokeWidth="1.8"
                />
                <ellipse
                  cx="17.5"
                  cy="14.5"
                  rx="6.2"
                  ry="3.6"
                  transform="rotate(-28 17.5 14.5)"
                  fill="rgba(255,255,255,0.72)"
                />
                <circle cx="12" cy="21" r="2.2" fill="rgba(255,255,255,0.55)" />
              </svg>

              {/* Golden metallic bevel frame + recessed warm brown groove + glossy green fill */}
              <div className="flex-1 h-7 sm:h-8 rounded-full p-[3.5px] bg-gradient-to-b from-yellow-200 via-amber-400 to-amber-700 shadow-[0_5px_14px_rgba(0,0,0,0.65)]">
                <div className="relative w-full h-full rounded-full p-[2px] bg-gradient-to-b from-[#3d1504] via-[#6b2608] to-[#87340d] shadow-[inset_0_3px_6px_rgba(0,0,0,0.8)] overflow-hidden">
                  <div
                    className="relative h-full rounded-full transition-[width] duration-150 overflow-hidden shadow-[0_0_8px_rgba(34,197,94,0.45)]"
                    style={{
                      width: `${Math.max(0, Math.min(100, bossHp))}%`,
                      background:
                        'linear-gradient(180deg, #a7f3d0 0%, #34d399 14%, #16a34a 45%, #15803d 78%, #064e3b 100%)',
                    }}
                  >
                    <div
                      className="absolute inset-x-1.5 top-[1.5px] h-[36%] rounded-full"
                      style={{
                        background:
                          'linear-gradient(180deg, rgba(255,255,255,0.75) 0%, rgba(255,255,255,0.08) 100%)',
                      }}
                    />
                    {bossHp > 6 && (
                      <div className="absolute right-1.5 top-1 w-3.5 h-2 rounded-full bg-white/75 -rotate-12" />
                    )}
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div className="pointer-events-none absolute inset-x-0 bottom-7 z-20 flex justify-center px-4">
            <div className="flex items-center gap-2.5 px-5 py-2.5 rounded-2xl bg-slate-950/90 border-2 border-yellow-300 shadow-2xl">
              <Hand className="w-6 h-6 text-yellow-300 shrink-0" />
              <span className="font-display text-base sm:text-xl font-black text-yellow-300 leading-none whitespace-nowrap">
                ¡LANZA TARTAS!
              </span>
            </div>
          </div>
        </>
      )}

      {/* ACT 6: SKY-HIGH TIGHTROPE COMPACT BALANCE METER + LARGE TRANSPARENT ARMS-IN-CROSS HANDS CUE */}
      {phase === 'PLAYING' && activeCue === 'SKY_TIGHTROPE' && (
        <>
          <div className="pointer-events-none absolute inset-x-0 top-14 sm:top-16 z-20 flex flex-col items-center gap-1.5 px-4">
            <svg
              viewBox="0 0 260 96"
              aria-label="Pon los brazos en cruz"
              className={`w-72 sm:w-96 h-28 sm:h-36 drop-shadow-[0_3px_10px_rgba(15,23,42,0.65)] transition-opacity ${
                armsCrossOk ? 'opacity-90' : 'opacity-75'
              }`}
            >
              {/* Outstretched arms + head silhouette */}
              <circle
                cx="130"
                cy="20"
                r="10"
                fill="rgba(255,255,255,0.22)"
                stroke="rgba(255,255,255,0.88)"
                strokeWidth="3.2"
              />
              <path
                d="M 130 32 L 130 68 M 56 44 L 204 44"
                fill="none"
                stroke="rgba(255,255,255,0.88)"
                strokeWidth="5.4"
                strokeLinecap="round"
              />
              {/* Left open transparent hand */}
              <g transform="translate(34, 44)">
                <circle
                  cx="0"
                  cy="0"
                  r="14"
                  fill="rgba(255,255,255,0.22)"
                  stroke="rgba(255,255,255,0.92)"
                  strokeWidth="3"
                />
                <path
                  d="M -4 -8 L -4 -16 M 0 -9 L 0 -18 M 4 -8 L 4 -16 M -8 -4 L -15 -7"
                  stroke="rgba(255,255,255,0.92)"
                  strokeWidth="2.6"
                  strokeLinecap="round"
                />
              </g>
              {/* Right open transparent hand */}
              <g transform="translate(226, 44)">
                <circle
                  cx="0"
                  cy="0"
                  r="14"
                  fill="rgba(255,255,255,0.22)"
                  stroke="rgba(255,255,255,0.92)"
                  strokeWidth="3"
                />
                <path
                  d="M -4 -8 L -4 -16 M 0 -9 L 0 -18 M 4 -8 L 4 -16 M 8 -4 L 15 -7"
                  stroke="rgba(255,255,255,0.92)"
                  strokeWidth="2.6"
                  strokeLinecap="round"
                />
              </g>
              {/* Subtle outward arrows */}
              <path
                d="M 78 34 L 68 44 L 78 54 M 182 34 L 192 44 L 182 54"
                fill="none"
                stroke="rgba(253,224,71,0.9)"
                strokeWidth="3.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
            <span className="font-display text-xl sm:text-3xl font-black tracking-wider uppercase text-white/90 drop-shadow-[0_3px_10px_rgba(0,0,0,0.75)]">
              BRAZOS EN CRUZ
            </span>
          </div>

          <div className="pointer-events-none absolute inset-x-0 bottom-8 sm:bottom-10 z-20 flex justify-center px-4">
            <div className="w-72 sm:w-96 h-4 rounded-full bg-slate-900/90 border-2 border-white/25 relative overflow-hidden shadow-xl">
              <div className="absolute inset-y-0 left-[30%] right-[30%] bg-emerald-500/55" />
              <div
                className="absolute top-0 bottom-0 w-4 -ml-2 rounded-full bg-yellow-300 border-2 border-slate-950 shadow transition-[left] duration-75"
                style={{ left: `${50 + balanceMeter * 46}%` }}
              />
            </div>
          </div>
        </>
      )}

      {/* ACT 7: GIANT ZIPLINE LARGE TRANSPARENT GRAB-UP HANDS CUE */}
      {phase === 'PLAYING' && activeCue === 'ZIPLINE' && (
        <div className="pointer-events-none absolute inset-x-0 top-14 sm:top-16 z-20 flex flex-col items-center gap-1.5 px-4">
          <svg
            viewBox="0 0 200 100"
            aria-label="Cógete de arriba"
            className="w-64 sm:w-88 h-28 sm:h-36 opacity-80 drop-shadow-[0_3px_10px_rgba(15,23,42,0.65)]"
          >
            {/* Zipline bar above */}
            <line
              x1="28"
              y1="20"
              x2="172"
              y2="20"
              stroke="rgba(255,255,255,0.9)"
              strokeWidth="6.5"
              strokeLinecap="round"
            />
            {/* Left transparent raised hand gripping bar */}
            <g transform="translate(64, 46)">
              <rect
                x="-11"
                y="-12"
                width="22"
                height="24"
                rx="8"
                fill="rgba(255,255,255,0.24)"
                stroke="rgba(255,255,255,0.92)"
                strokeWidth="3"
              />
              <path
                d="M -7 -12 L -7 -24 M -2 -12 L -2 -26 M 3 -12 L 3 -26 M 8 -12 L 8 -23 M 0 12 L 0 36"
                stroke="rgba(255,255,255,0.92)"
                strokeWidth="3.2"
                strokeLinecap="round"
              />
            </g>
            {/* Right transparent raised hand gripping bar */}
            <g transform="translate(136, 46)">
              <rect
                x="-11"
                y="-12"
                width="22"
                height="24"
                rx="8"
                fill="rgba(255,255,255,0.24)"
                stroke="rgba(255,255,255,0.92)"
                strokeWidth="3"
              />
              <path
                d="M -8 -12 L -8 -23 M -3 -12 L -3 -26 M 2 -12 L 2 -26 M 7 -12 L 7 -24 M 0 12 L 0 36"
                stroke="rgba(255,255,255,0.92)"
                strokeWidth="3.2"
                strokeLinecap="round"
              />
            </g>
            {/* Subtle upward arrows */}
            <path
              d="M 92 52 L 100 40 L 108 52 M 100 42 L 100 72"
              fill="none"
              stroke="rgba(253,224,71,0.92)"
              strokeWidth="3.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
          <span className="font-display text-xl sm:text-3xl font-black tracking-wider uppercase text-white/90 drop-shadow-[0_3px_10px_rgba(0,0,0,0.75)]">
            CÓGETE ARRIBA
          </span>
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
        </div>
      )}

      {/* MOKO CIRCUS BOOTH SHORT HUD */}
      {phase === 'PLAYING' && activeCue === 'CAN_TOSS' && (
        <div className="pointer-events-none absolute inset-x-0 bottom-7 z-20 flex justify-center px-4">
          <div className="flex items-center gap-2.5 px-5 py-2.5 rounded-2xl bg-slate-950/90 border-2 border-yellow-300 shadow-2xl">
            <Target className="w-6 h-6 text-yellow-300 shrink-0" />
            <span className="font-display text-base sm:text-xl font-black text-yellow-300 leading-none whitespace-nowrap">
              ¡DISPARA A LOS BOTES!
            </span>
            <span className="font-mono tabular-nums text-base sm:text-lg font-black text-white/95 whitespace-nowrap">
              · {Math.max(0, 3 - canBallsUsed)} / 3
            </span>
          </div>
        </div>
      )}

      {/* ACT 5: REPEATING COOL "SALTA" TEXT DIRECTLY ABOVE SEGMENTED SEMI-CIRCULAR SPEEDOMETER WITH SMOKE PARTICLES (HIDES AT 100% ON CLIMB) */}
      {phase === 'PLAYING' && currentAct === 'TRAMPOLINE_LAUNCH' && trampolineChargePct < 100 && (
        <div className="pointer-events-none absolute inset-x-0 bottom-5 sm:bottom-7 z-20 flex flex-col items-center gap-0.5 px-4">
          <div
            key={`salta-beat-${trampolineJumps}`}
            className="circus-salta-pop flex items-center gap-3 sm:gap-5 select-none mb-1"
          >
            <ArrowUp className="circus-salta-arrow w-8 h-8 sm:w-11 sm:h-11 text-yellow-300 stroke-[3.5] drop-shadow-[0_4px_0_#991b1b]" />
            <svg
              viewBox="0 0 360 96"
              aria-label="¡SALTA!"
              className="w-52 sm:w-72 h-14 sm:h-20 overflow-visible drop-shadow-[0_7px_0_#7c2d12]"
            >
              <defs>
                <linearGradient id="saltaTextGrad" x1="0%" y1="0%" x2="0%" y2="100%">
                  <stop offset="0%" stopColor="#fffef0" />
                  <stop offset="38%" stopColor="#fde047" />
                  <stop offset="100%" stopColor="#f97316" />
                </linearGradient>
              </defs>
              <text
                x="180"
                y="72"
                textAnchor="middle"
                fill="url(#saltaTextGrad)"
                stroke="#1e1b4b"
                strokeWidth="12"
                strokeLinejoin="round"
                paintOrder="stroke fill"
                fontFamily="Fredoka, Outfit, sans-serif"
                fontWeight="900"
                fontSize="70"
                letterSpacing="4"
                transform="skewX(-8) translate(12, 0)"
              >
                ¡SALTA!
              </text>
            </svg>
            <ArrowUp className="circus-salta-arrow w-8 h-8 sm:w-11 sm:h-11 text-yellow-300 stroke-[3.5] drop-shadow-[0_4px_0_#991b1b]" />
          </div>

          <div className="relative w-64 sm:w-80 h-36 sm:h-44 flex items-end justify-center">
            {/* Continuous swirling turbo smoke puffs around left, right & top of speedometer */}
            {[
              {
                cls: 'circus-smoke-left',
                pos: 'left-4 bottom-2',
                size: 'w-12 h-12 sm:w-14 sm:h-14',
                delay: '0s',
                warm: false,
              },
              {
                cls: 'circus-smoke-left',
                pos: 'left-8 bottom-4',
                size: 'w-10 h-10 sm:w-12 sm:h-12',
                delay: '0.45s',
                warm: trampolineChargePct >= 65,
              },
              {
                cls: 'circus-smoke-left',
                pos: 'left-2 bottom-6',
                size: 'w-14 h-14 sm:w-16 sm:h-16',
                delay: '0.92s',
                warm: false,
              },
              {
                cls: 'circus-smoke-right',
                pos: 'right-4 bottom-2',
                size: 'w-12 h-12 sm:w-14 sm:h-14',
                delay: '0.18s',
                warm: false,
              },
              {
                cls: 'circus-smoke-right',
                pos: 'right-8 bottom-4',
                size: 'w-10 h-10 sm:w-12 sm:h-12',
                delay: '0.68s',
                warm: trampolineChargePct >= 65,
              },
              {
                cls: 'circus-smoke-right',
                pos: 'right-2 bottom-6',
                size: 'w-14 h-14 sm:w-16 sm:h-16',
                delay: '1.12s',
                warm: false,
              },
              {
                cls: 'circus-smoke-up',
                pos: 'left-1/3 bottom-10',
                size: 'w-11 h-11 sm:w-14 sm:h-14',
                delay: '0.32s',
                warm: trampolineChargePct >= 80,
              },
              {
                cls: 'circus-smoke-up',
                pos: 'right-1/3 bottom-10',
                size: 'w-11 h-11 sm:w-14 sm:h-14',
                delay: '0.88s',
                warm: trampolineChargePct >= 80,
              },
            ].map((puff, idx) => (
              <span
                key={`smoke-loop-${idx}`}
                aria-hidden="true"
                className={`circus-smoke-puff ${puff.cls} absolute ${puff.pos} ${puff.size}`}
                style={{
                  animationDelay: puff.delay,
                  background: puff.warm
                    ? 'radial-gradient(circle, rgba(254,240,138,0.88) 0%, rgba(251,146,60,0.42) 48%, rgba(255,255,255,0) 74%)'
                    : 'radial-gradient(circle, rgba(255,255,255,0.92) 0%, rgba(226,232,240,0.52) 48%, rgba(255,255,255,0) 74%)',
                }}
              />
            ))}

            {/* Extra reactive smoke explosion puffs triggered on every trampoline bounce */}
            {trampolineJumps > 0 && (
              <div
                key={`smoke-burst-${trampolineJumps}`}
                aria-hidden="true"
                className="pointer-events-none absolute inset-0"
              >
                {[
                  { pos: 'left-6 bottom-3', x: '-96px', y: '-54px', size: 'w-14 h-14' },
                  { pos: 'left-12 bottom-6', x: '-62px', y: '-88px', size: 'w-12 h-12' },
                  { pos: 'right-6 bottom-3', x: '96px', y: '-54px', size: 'w-14 h-14' },
                  { pos: 'right-12 bottom-6', x: '62px', y: '-88px', size: 'w-12 h-12' },
                  { pos: 'left-1/2 -ml-6 bottom-8', x: '-22px', y: '-96px', size: 'w-12 h-12' },
                  { pos: 'left-1/2 -ml-6 bottom-8', x: '24px', y: '-96px', size: 'w-12 h-12' },
                ].map((bp, bi) => (
                  <span
                    key={bi}
                    className={`circus-smoke-burst absolute ${bp.pos} ${bp.size}`}
                    style={
                      {
                        '--puff-x': bp.x,
                        '--puff-y': bp.y,
                        background:
                          trampolineChargePct >= 75
                            ? 'radial-gradient(circle, rgba(255,251,235,0.96) 0%, rgba(253,186,116,0.56) 46%, rgba(255,255,255,0) 74%)'
                            : 'radial-gradient(circle, rgba(255,255,255,0.96) 0%, rgba(203,213,225,0.58) 46%, rgba(255,255,255,0) 74%)',
                      } as CSSProperties
                    }
                  />
                ))}
              </div>
            )}

            {/* Semi-circular 6-segment color speedometer matching reference image */}
            <svg
              viewBox="0 0 240 144"
              role="meter"
              aria-valuenow={trampolineChargePct}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label={`Impulso de salto: ${trampolineChargePct}%`}
              className="relative z-10 w-full h-full overflow-visible drop-shadow-[0_6px_14px_rgba(0,0,0,0.45)]"
            >
              {(() => {
                const cx = 120;
                const cy = 118;
                const polar = (degFromTop: number, rad: number) => {
                  const radAngle = ((degFromTop - 90) * Math.PI) / 180;
                  return {
                    x: cx + Math.cos(radAngle) * rad,
                    y: cy + Math.sin(radAngle) * rad,
                  };
                };
                const annularWedge = (a0: number, a1: number, rIn: number, rOut: number) => {
                  const pOut0 = polar(a0, rOut);
                  const pOut1 = polar(a1, rOut);
                  const pIn1 = polar(a1, rIn);
                  const pIn0 = polar(a0, rIn);
                  const large = a1 - a0 > 180 ? 1 : 0;
                  return [
                    `M ${pOut0.x.toFixed(1)} ${pOut0.y.toFixed(1)}`,
                    `A ${rOut} ${rOut} 0 ${large} 1 ${pOut1.x.toFixed(1)} ${pOut1.y.toFixed(1)}`,
                    `L ${pIn1.x.toFixed(1)} ${pIn1.y.toFixed(1)}`,
                    `A ${rIn} ${rIn} 0 ${large} 0 ${pIn0.x.toFixed(1)} ${pIn0.y.toFixed(1)}`,
                    'Z',
                  ].join(' ');
                };

                const pct = Math.max(0, Math.min(100, trampolineChargePct));
                const needleDeg = -76 + (pct / 100) * 152;
                const activeIdx = Math.min(5, Math.floor((pct / 100) * 5.99));
                const segments = [
                  { a0: -89, a1: -62.5, color: '#009a44' },
                  { a0: -58.5, a1: -32.5, color: '#8cc63f' },
                  { a0: -28.5, a1: -2.5, color: '#f7ea1f' },
                  { a0: 2.5, a1: 28.5, color: '#f7941d' },
                  { a0: 32.5, a1: 58.5, color: '#f15a24' },
                  { a0: 62.5, a1: 89, color: '#ed1c24' },
                ];

                return (
                  <>
                    {/* Crisp white semi-circular field behind the 6 color wedges */}
                    <path
                      d={`M 12 118 A 108 108 0 0 1 228 118 L 228 127 L 12 127 Z`}
                      fill="rgba(255,255,255,0.94)"
                    />

                    {/* 6 segmented color wedges */}
                    {segments.map((seg, i) => (
                      <path
                        key={i}
                        d={annularWedge(seg.a0, seg.a1, 63, 99)}
                        fill={seg.color}
                        stroke={i === activeIdx && pct > 0 ? '#ffffff' : 'none'}
                        strokeWidth={i === activeIdx && pct > 0 ? 2 : 0}
                      />
                    ))}

                    {/* Flat grey bottom bar + double concentric grey hub arch */}
                    <path
                      d="M 12 118 L 78 118 A 42 42 0 0 1 162 118 L 228 118"
                      fill="none"
                      stroke="#bcbec0"
                      strokeWidth="6.5"
                      strokeLinecap="butt"
                    />
                    <path
                      d="M 88 118 A 32 32 0 0 1 152 118 Z"
                      fill="#bcbec0"
                    />

                    {/* Sharp black tapered needle with ring hub & counterweight tail */}
                    <g
                      style={{
                        transform: `rotate(${needleDeg}deg)`,
                        transformOrigin: `${cx}px ${cy}px`,
                        transition: 'transform 160ms cubic-bezier(0.16, 1, 0.3, 1)',
                      }}
                    >
                      {/* Counterweight tail below pivot */}
                      <rect
                        x={cx - 4.2}
                        y={cy + 6}
                        width="8.4"
                        height="16"
                        rx="1.5"
                        fill="#1c2128"
                      />
                      {/* Long sharp needle tip */}
                      <polygon
                        points={`${cx - 3.6},${cy - 4} ${cx},${cy - 78} ${cx + 3.6},${cy - 4}`}
                        fill="#1c2128"
                      />
                      {/* Ring pivot */}
                      <circle
                        cx={cx}
                        cy={cy}
                        r="9.5"
                        fill="#ffffff"
                        stroke="#1c2128"
                        strokeWidth="4.8"
                      />
                    </g>
                  </>
                );
              })()}
            </svg>
          </div>
        </div>
      )}

      {/* DIRECTIONAL DODGE SIGN (JUMP / DUCK / LEFT / RIGHT) */}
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

      {/* YOUTUBE INTRO SCENE 1: MOKO LOGO TOP + CHARACTERS FLANKING LEFT & RIGHT (2s) */}
      {phase === 'INTRO_SHOWCASE' && (
        <div className="pointer-events-none absolute inset-0 z-30 overflow-hidden">
          <div className="absolute inset-x-0 top-3 sm:top-6 flex justify-center px-4">
            <img
              src="/assets/moko/moko-logo.png"
              alt="MOKO"
              className="circus-intro-logo w-[clamp(220px,38vw,520px)] h-auto object-contain select-none"
              style={{
                filter: 'drop-shadow(0 10px 24px rgba(0,0,0,0.55))',
              }}
            />
          </div>

          <img
            src="/assets/moko/moko-left.png"
            alt="Personaje azul de MOKO"
            className="circus-intro-left absolute left-2 sm:left-8 bottom-0 h-[clamp(170px,46vh,430px)] w-auto object-contain select-none"
            style={{
              filter: 'drop-shadow(0 14px 26px rgba(0,0,0,0.6))',
            }}
          />

          <img
            src="/assets/moko/moko-right.png"
            alt="Personaje amarillo de MOKO"
            className="circus-intro-right absolute right-2 sm:right-8 bottom-0 h-[clamp(145px,38vh,340px)] w-auto object-contain select-none"
            style={{
              filter: 'drop-shadow(0 14px 26px rgba(0,0,0,0.6))',
            }}
          />
        </div>
      )}

      {/* YOUTUBE INTRO SCENE 2: BIG "¿ESTÁS PREPARADO?!" OVER LIVE ACT 1 GAMEPLAY (2s) */}
      {phase === 'INTRO_READY_Q' && (
        <div className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center px-4">
          <div
            className="circus-intro-ready-text font-display font-black uppercase italic text-center text-white select-none leading-none tracking-tight text-[clamp(2.4rem,7.2vw,6.2rem)]"
            style={{
              textShadow:
                '0 0 18px rgba(45, 212, 191, 0.95), 0 0 38px rgba(34, 211, 238, 0.7), 0 6px 0 rgba(15, 23, 42, 0.75)',
            }}
          >
            ¿ESTÁS PREPARADO?!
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
                <span>Payaso Gigante 3D listo</span>
                {isAutoTvDevice ? (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>Modo Smart TV Optimizado</span>
                  </>
                ) : (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>{bizarreReady ? 'Carpa 3D lista' : 'Cargando Carpa 3D...'}</span>
                    <span aria-hidden="true">·</span>
                    <span>{fruzerReady ? 'Feria 3D lista' : 'Cargando Feria 3D...'}</span>
                  </>
                )}
              </div>
              <h1 className="font-display text-2xl sm:text-4xl font-black text-white [text-wrap:balance]">
                {circusVariant === 'bizarre-corridor'
                  ? 'El Gran Circo Loco 3D · Recorrido'
                  : 'El Gran Circo Loco 3D'}
              </h1>
              <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
                {circusVariant === 'bizarre-corridor'
                  ? 'Corre por dentro de la gran carpa con giros 180°, derrota al Payaso Gigante a tartazos (¡agáchate cuando te lance su tarta gigante!), sal disparado del cañón hacia la gran feria del circo, rebota en la colchoneta, cruza la cuerda floja a 36m y lánzate en tirolina gigante entre fuegos artificiales hasta el podio con trofeo.'
                  : 'Corre por la carpa con giros 180°, derrota al Payaso Gigante a tartazos (¡agáchate cuando te lance su tarta gigante!), sal disparado del cañón a la gran feria del circo, rebota en la colchoneta gigante, cruza la cuerda floja a 36 metros y baja en tirolina entre fuegos artificiales hasta aterrizar en el podio con trofeo.'}
              </p>
            </div>

            {/* Scenario Variant Selector: Carpa Clásica vs Gran Carpa Recorrido */}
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
                onClick={() => {
                  setCircusVariant('bizarre-corridor');
                  tvStageHooksRef.current?.ensureBizarreLoaded();
                }}
                className={`flex items-center gap-3 px-3.5 py-2.5 rounded-xl border text-left transition-colors cursor-pointer ${
                  circusVariant === 'bizarre-corridor'
                    ? 'bg-fuchsia-500/20 border-fuchsia-400 text-white'
                    : 'bg-slate-950/70 border-white/10 text-slate-300 hover:border-white/25'
                }`}
              >
                <Eye className="w-5 h-5 text-fuchsia-400 shrink-0" />
                <div className="min-w-0">
                  <div className="text-sm font-bold whitespace-nowrap">🎪 Gran Carpa · Recorrido</div>
                  <div className="text-[11px] text-slate-400 truncate">Pasillo clonado con bombillas y arcos</div>
                </div>
              </button>
            </div>

            {/* Dual Quality Mode & YouTube Studio Selectors (Desktop / PC only — hidden on Smart TV) */}
            {!isAutoTvDevice && (
              <>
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
                        🎬 Calidad YouTube Ultra 4K (Auto PC)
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
                        📺 Modo Smart TV (Ligero)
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
              </>
            )}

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
                  onClick={() => startCircusRun('SKY_TIGHTROPE', 0)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-bold text-fuchsia-300 cursor-pointer whitespace-nowrap"
                >
                  <Eye className="w-3.5 h-3.5" />
                  <span>Cuerda + Tirolina</span>
                </button>
              </div>
            </div>

            <div className={`grid grid-cols-1 ${isAutoTvDevice ? '' : 'sm:grid-cols-2'} gap-2.5`}>
              <button
                type="button"
                onClick={() => startCircusRun('TENT_RUN', 0)}
                className="w-full py-3.5 px-5 rounded-2xl bg-yellow-400 hover:bg-yellow-300 text-slate-950 font-display text-base sm:text-lg font-black flex items-center justify-center gap-2 transition-colors cursor-pointer shadow-lg"
              >
                <Play className="w-5 h-5 fill-current shrink-0" />
                <span>¡Empezar Aventura (1.000M)!</span>
              </button>

              {!isAutoTvDevice && (
                <button
                  type="button"
                  onClick={startYoutubeRecordAndPlay}
                  disabled={isPreparingExport}
                  className="w-full py-3.5 px-5 rounded-2xl bg-rose-600 hover:bg-rose-500 disabled:opacity-75 text-white font-display text-base sm:text-lg font-black flex items-center justify-center gap-2 transition-colors cursor-pointer shadow-lg border border-rose-300/40"
                >
                  <Video className="w-5 h-5 shrink-0" />
                  <span>
                    {isPreparingExport
                      ? 'Cargando 4K y texturas...'
                      : 'Grabar y Exportar YouTube (Máx. Calidad)'}
                  </span>
                </button>
              )}
            </div>

            {!isAutoTvDevice && recordingError && (
              <div className="rounded-xl bg-rose-950/80 border border-rose-400/50 px-3.5 py-2 text-xs text-rose-200">
                {recordingError}
              </div>
            )}

            {!isAutoTvDevice && exportedVideo && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-emerald-950/75 border border-emerald-400/50 px-3.5 py-2.5 text-xs">
                <span className="font-semibold text-emerald-200 truncate">
                  Vídeo listo: {exportedVideo.filename} ({exportedVideo.sizeMb} MB)
                </span>
                <button
                  type="button"
                  onClick={() => triggerBlobDownload(exportedVideo.url, exportedVideo.filename)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold cursor-pointer whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Descargar vídeo</span>
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* FINISH SCREEN (leaves Podium + Happy Blue Hero + Fireworks visible behind!) */}
      {phase === 'FINISHED' && (
        <div className="absolute inset-0 z-30 flex items-end sm:items-center justify-center sm:justify-end p-4 sm:p-8 bg-slate-950/30">
          <div className="w-full max-w-sm rounded-3xl bg-slate-900/95 border-2 border-yellow-400/75 p-5 sm:p-6 shadow-2xl space-y-5 text-center">
            <div className="space-y-1">
              <div className="text-xs font-semibold text-yellow-300">¡Los 7 Actos Completados!</div>
              <h2 className="font-display text-2xl sm:text-3xl font-black text-white">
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

            {isRecordingVideo && (
              <div className="rounded-xl bg-rose-950/75 border border-rose-400/50 px-3.5 py-2 text-xs font-semibold text-rose-200">
                Finalizando y exportando vídeo YouTube automáticamente...
              </div>
            )}

            {!isRecordingVideo && exportedVideo && (
              <button
                type="button"
                onClick={() => triggerBlobDownload(exportedVideo.url, exportedVideo.filename)}
                className="w-full py-3 px-4 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-display font-black flex items-center justify-center gap-2 cursor-pointer"
              >
                <Download className="w-4 h-4" />
                <span>Descargar Vídeo Exportado ({exportedVideo.sizeMb} MB)</span>
              </button>
            )}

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
                  if (isRecordingVideo) stopAndExportRecording();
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
