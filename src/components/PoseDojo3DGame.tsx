import { useCallback, useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { BlueHudHead, RedHudHead } from '../assets/jumpContest';
import { soundFx } from '../audio/soundEffects';
import { buildDojoWorld3D, type DojoWorld3D } from '../three/poseDojo/dojoWorld3d';
import {
  applyPoseToRig,
  createDojoKarateMascots,
  type DojoPoseName,
} from '../three/poseDojo/karateMascots3d';
import type { GameStateSnapshot, MotionAction, TelemetryPacket } from '../types/game';
import { registerMemoryCleanup } from '../utils/memoryCleanup';
import { recordMokoGameResult } from '../utils/mokoProgress';
import { liveTelemetryBus } from '../utils/telemetryBus';
import { useMokoCountdown } from '../hooks/useMokoCountdown';
import { useRemoteGameCommands } from '../hooks/useRemoteGameCommands';
import {
  AdaptiveResolutionScaler,
  computeCappedRenderSize,
  createSafeWebGLRenderer,
  getThreeRenderConfig,
} from '../utils/tvPerformance';
import { GameCountdownOverlay } from './GameCountdownOverlay';

interface PoseDojo3DGameProps {
  telemetryP1: TelemetryPacket | null;
  telemetryP2?: TelemetryPacket | null;
  playerCount: 1 | 2;
  onPlayerCountChange: (count: 1 | 2) => void;
  onGameStateChange?: (snapshot: GameStateSnapshot) => void;
  externalPaused?: boolean;
  fullscreenLayout?: boolean;
}

type DojoPhase = 'READY' | 'PLAYING' | 'FINISHED';

interface DojoPoseDef {
  action: MotionAction;
  title: string;
  cue: string;
  keyHint: string;
}

const DOJO_POSES: DojoPoseDef[] = [
  { action: 'PUNCH', title: '¡GOLPE KARATE!', cue: 'Lanza un golpe al frente', keyHint: 'F' },
  { action: 'HANDS_UP', title: '¡MANOS ARRIBA!', cue: 'Sube los dos brazos', keyHint: 'W' },
  { action: 'DUCK', title: '¡POSTURA BAJA!', cue: 'Agáchate como ninja', keyHint: 'S' },
  { action: 'MOVE_LEFT', title: '¡PASO IZQUIERDA!', cue: 'Inclínate a la izquierda', keyHint: 'A' },
  { action: 'MOVE_RIGHT', title: '¡PASO DERECHA!', cue: 'Inclínate a la derecha', keyHint: 'D' },
  { action: 'JUMP', title: '¡SALTO NINJA!', cue: 'Salta bien alto', keyHint: 'Espacio' },
  { action: 'FREEZE', title: '¡ESTATUA ZEN!', cue: 'Quédate quieto en equilibrio', keyHint: 'Q' },
  { action: 'RUN_IN_PLACE', title: '¡PASOS RÁPIDOS!', cue: 'Corre rápido en el sitio', keyHint: 'E' },
];

const ROUND_DURATION_SEC = 45;
const POSE_TIMEOUT_SEC = 5.6;

function formatClockSec(sec: number): string {
  const s = Math.max(0, Math.ceil(sec));
  const mins = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

function PoseSilhouetteSvg({ action }: { action: MotionAction }) {
  switch (action) {
    case 'PUNCH':
      return (
        <svg viewBox="0 0 44 44" className="w-9 h-9 shrink-0" aria-hidden="true">
          <circle cx="20" cy="10" r="5" fill="#0044CC" />
          <path
            d="M15 17 L26 17 L39 14 L39 19 L27 23 L25 29 L31 39 L26 41 L20 31 L14 41 L9 39 L15 28 L9 24 L12 19 Z"
            fill="#0044CC"
          />
        </svg>
      );
    case 'HANDS_UP':
      return (
        <svg viewBox="0 0 44 44" className="w-9 h-9 shrink-0" aria-hidden="true">
          <circle cx="22" cy="12" r="5" fill="#0044CC" />
          <path
            d="M10 6 L17 17 L27 17 L34 6 L38 9 L30 22 L27 29 L31 40 L26 41 L22 32 L18 41 L13 40 L17 29 L14 22 L6 9 Z"
            fill="#0044CC"
          />
        </svg>
      );
    case 'DUCK':
      return (
        <svg viewBox="0 0 44 44" className="w-9 h-9 shrink-0" aria-hidden="true">
          <circle cx="22" cy="17" r="5" fill="#0044CC" />
          <path
            d="M14 23 L30 23 L33 32 L27 32 L26 39 L21 39 L21 32 L17 32 L16 39 L11 39 Z"
            fill="#0044CC"
          />
        </svg>
      );
    case 'MOVE_LEFT':
      return (
        <svg viewBox="0 0 44 44" className="w-9 h-9 shrink-0" aria-hidden="true">
          <circle cx="19" cy="11" r="5" fill="#0044CC" />
          <path
            d="M5 17 L18 17 L28 21 L24 30 L32 39 L27 41 L20 32 L12 40 L8 37 L15 26 L5 22 Z"
            fill="#0044CC"
          />
        </svg>
      );
    case 'MOVE_RIGHT':
      return (
        <svg viewBox="0 0 44 44" className="w-9 h-9 shrink-0" aria-hidden="true">
          <circle cx="25" cy="11" r="5" fill="#0044CC" />
          <path
            d="M39 17 L26 17 L16 21 L20 30 L12 39 L17 41 L24 32 L32 40 L36 37 L29 26 L39 22 Z"
            fill="#0044CC"
          />
        </svg>
      );
    case 'JUMP':
      return (
        <svg viewBox="0 0 44 44" className="w-9 h-9 shrink-0" aria-hidden="true">
          <circle cx="22" cy="8" r="5" fill="#0044CC" />
          <path
            d="M8 10 L17 15 L27 15 L36 10 L38 14 L28 20 L26 26 L34 32 L30 36 L22 30 L14 36 L10 32 L18 26 L16 20 L6 14 Z"
            fill="#0044CC"
          />
        </svg>
      );
    case 'FREEZE':
      return (
        <svg viewBox="0 0 44 44" className="w-9 h-9 shrink-0" aria-hidden="true">
          <circle cx="22" cy="10" r="5" fill="#0044CC" />
          <path
            d="M6 18 L38 18 L38 22 L26 22 L26 29 L33 32 L31 36 L24 33 L24 41 L19 41 L19 22 L6 22 Z"
            fill="#0044CC"
          />
        </svg>
      );
    case 'RUN_IN_PLACE':
    default:
      return (
        <svg viewBox="0 0 44 44" className="w-9 h-9 shrink-0" aria-hidden="true">
          <circle cx="23" cy="10" r="5" fill="#0044CC" />
          <path
            d="M12 18 L24 16 L34 21 L31 25 L25 22 L24 29 L32 37 L28 40 L21 32 L14 40 L10 37 L17 28 L10 23 Z"
            fill="#0044CC"
          />
        </svg>
      );
  }
}

export function PoseDojo3DGame({
  telemetryP1,
  telemetryP2,
  playerCount,
  onPlayerCountChange,
  onGameStateChange,
  externalPaused = false,
  fullscreenLayout = false,
}: PoseDojo3DGameProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);

  const [phase, setPhase] = useState<DojoPhase>('READY');
  const [remainingSec, setRemainingSec] = useState(ROUND_DURATION_SEC);
  const [scoreP1, setScoreP1] = useState(0);
  const [scoreP2, setScoreP2] = useState(0);
  const [comboP1, setComboP1] = useState(0);
  const [currentPoseIdx, setCurrentPoseIdx] = useState(0);
  const [cueBanner, setCueBanner] = useState<string | null>(null);
  const [unlockedBadge, setUnlockedBadge] = useState<string | null>(null);
  const [contextLost, setContextLost] = useState(false);
  const [webglError, setWebglError] = useState<string | null>(null);

  const phaseRef = useRef<DojoPhase>('READY');
  const playerCountRef = useRef<1 | 2>(playerCount);
  const telemetryP1Ref = useRef<TelemetryPacket | null>(
    telemetryP1 ?? liveTelemetryBus.getLatest(1),
  );
  const telemetryP2Ref = useRef<TelemetryPacket | null>(
    telemetryP2 ?? liveTelemetryBus.getLatest(2),
  );
  const onGameStateRef = useRef(onGameStateChange);
  const externalPausedRef = useRef(externalPaused);

  playerCountRef.current = playerCount;
  if (telemetryP1) telemetryP1Ref.current = telemetryP1;
  if (telemetryP2) telemetryP2Ref.current = telemetryP2;
  onGameStateRef.current = onGameStateChange;
  externalPausedRef.current = externalPaused;

  const score1Ref = useRef(0);
  const score2Ref = useRef(0);
  const combo1Ref = useRef(0);
  const remainingRef = useRef(ROUND_DURATION_SEC);
  const poseIdxRef = useRef(0);
  const poseTimerRef = useRef(0);
  const advanceDelayRef = useRef<number | null>(null);
  const p1MatchedRef = useRef(false);
  const p2MatchedRef = useRef(false);
  const p1RigPoseRef = useRef<{ pose: DojoPoseName; timer: number }>({ pose: 'PUNCH', timer: 0 });
  const p2RigPoseRef = useRef<{ pose: DojoPoseName; timer: number }>({ pose: 'PUNCH', timer: 0 });
  const p1RingFlashRef = useRef(0);
  const p2RingFlashRef = useRef(0);
  const lastJumpSeq1Ref = useRef<number | null>(null);
  const lastJumpSeq2Ref = useRef<number | null>(null);
  const cueTimerRef = useRef<number | null>(null);
  const recordedFinishRef = useRef(false);

  const showCueBanner = useCallback((msg: string) => {
    setCueBanner(msg);
    if (cueTimerRef.current) window.clearTimeout(cueTimerRef.current);
    cueTimerRef.current = window.setTimeout(() => {
      setCueBanner(null);
    }, 950);
  }, []);

  const pickNextPoseIdx = useCallback((prevIdx: number): number => {
    let next = Math.floor(Math.random() * DOJO_POSES.length);
    if (next === prevIdx) {
      next = (prevIdx + 1 + Math.floor(Math.random() * (DOJO_POSES.length - 1))) % DOJO_POSES.length;
    }
    return next;
  }, []);

  const triggerMatchForPlayer = useCallback(
    (slot: 1 | 2, action: MotionAction) => {
      if (phaseRef.current !== 'PLAYING' || externalPausedRef.current) return;
      const targetPose = DOJO_POSES[poseIdxRef.current];
      if (!targetPose || action !== targetPose.action) return;

      if (slot === 1 && !p1MatchedRef.current) {
        p1MatchedRef.current = true;
        combo1Ref.current += 1;
        const pts = combo1Ref.current >= 4 ? 3 : 2;
        score1Ref.current += pts;
        setScoreP1(score1Ref.current);
        setComboP1(combo1Ref.current);

        p1RigPoseRef.current = { pose: action, timer: 1.15 };
        p1RingFlashRef.current = 0.75;

        if (combo1Ref.current >= 3) {
          soundFx.playBoostPad();
          showCueBanner(`¡RACHA x${combo1Ref.current}! +${pts} 🥋`);
        } else {
          soundFx.playHit();
          showCueBanner(`¡CLAVADO! +${pts} ⭐`);
        }
      } else if (slot === 2 && playerCountRef.current === 2 && !p2MatchedRef.current) {
        p2MatchedRef.current = true;
        const pts = p1MatchedRef.current ? 2 : 3;
        score2Ref.current += pts;
        setScoreP2(score2Ref.current);

        p2RigPoseRef.current = { pose: action, timer: 1.15 };
        p2RingFlashRef.current = 0.75;

        if (!p1MatchedRef.current) {
          soundFx.playHit();
          showCueBanner(`¡NUBE ROJA PRIMERO! +${pts}`);
        }
      } else {
        return;
      }

      // Advance cleanly after brief celebration window
      const bothDone =
        playerCountRef.current === 1
          ? p1MatchedRef.current
          : p1MatchedRef.current && p2MatchedRef.current;

      if (bothDone) {
        if (advanceDelayRef.current === null || advanceDelayRef.current > 0.55) {
          advanceDelayRef.current = 0.55;
        }
      } else if (advanceDelayRef.current === null) {
        advanceDelayRef.current = 1.25;
      }
    },
    [showCueBanner],
  );

  // Subscribe to real-time MediaPipe pose telemetry
  useEffect(() => {
    return liveTelemetryBus.subscribeTelemetry((pkt) => {
      if (phaseRef.current !== 'PLAYING') return;
      const targetAction = DOJO_POSES[poseIdxRef.current]?.action;
      if (!targetAction) return;

      if (pkt.playerSlot === 2) {
        telemetryP2Ref.current = pkt;
        const jumpHit =
          typeof pkt.jumpSeq === 'number' &&
          lastJumpSeq2Ref.current !== null &&
          pkt.jumpSeq > lastJumpSeq2Ref.current;
        if (typeof pkt.jumpSeq === 'number') lastJumpSeq2Ref.current = pkt.jumpSeq;

        if (
          (targetAction === 'JUMP' && (jumpHit || pkt.activeActions.includes('JUMP'))) ||
          pkt.activeActions.includes(targetAction) ||
          pkt.primaryAction === targetAction
        ) {
          triggerMatchForPlayer(2, targetAction);
        }
      } else {
        telemetryP1Ref.current = pkt;
        const jumpHit1 =
          typeof pkt.jumpSeq === 'number' &&
          lastJumpSeq1Ref.current !== null &&
          pkt.jumpSeq > lastJumpSeq1Ref.current;
        if (typeof pkt.jumpSeq === 'number') lastJumpSeq1Ref.current = pkt.jumpSeq;

        if (
          (targetAction === 'JUMP' && (jumpHit1 || pkt.activeActions.includes('JUMP'))) ||
          pkt.activeActions.includes(targetAction) ||
          pkt.primaryAction === targetAction
        ) {
          triggerMatchForPlayer(1, targetAction);
        }

        if (pkt.p2 && playerCountRef.current === 2) {
          const jumpHit2 =
            typeof pkt.p2.jumpSeq === 'number' &&
            lastJumpSeq2Ref.current !== null &&
            pkt.p2.jumpSeq > lastJumpSeq2Ref.current;
          if (typeof pkt.p2.jumpSeq === 'number') lastJumpSeq2Ref.current = pkt.p2.jumpSeq;

          if (
            (targetAction === 'JUMP' && (jumpHit2 || pkt.p2.activeActions.includes('JUMP'))) ||
            pkt.p2.activeActions.includes(targetAction) ||
            pkt.p2.primaryAction === targetAction
          ) {
            triggerMatchForPlayer(2, targetAction);
          }
        }
      }
    });
  }, [triggerMatchForPlayer]);

  const startRoundImmediate = useCallback(() => {
    score1Ref.current = 0;
    score2Ref.current = 0;
    combo1Ref.current = 0;
    remainingRef.current = ROUND_DURATION_SEC;
    poseIdxRef.current = 0; // Always kick off with the iconic Karate Strike pose!
    poseTimerRef.current = 0;
    advanceDelayRef.current = null;
    p1MatchedRef.current = false;
    p2MatchedRef.current = false;
    p1RigPoseRef.current = { pose: 'IDLE', timer: 0 };
    p2RigPoseRef.current = { pose: 'IDLE', timer: 0 };
    p1RingFlashRef.current = 0;
    p2RingFlashRef.current = 0;
    recordedFinishRef.current = false;

    phaseRef.current = 'PLAYING';
    setPhase('PLAYING');
    setScoreP1(0);
    setScoreP2(0);
    setComboP1(0);
    setRemainingSec(ROUND_DURATION_SEC);
    setCurrentPoseIdx(0);
    setCueBanner('¡IMITA LA POSE DEL HOLOGRAMA!');
    setUnlockedBadge(null);

    soundFx.playBoostPad();
  }, []);

  const { countdownSec, isCountingDown, beginCountdown } = useMokoCountdown({
    onComplete: startRoundImmediate,
    externalPaused,
  });

  const startRound = useCallback(() => {
    if (!isCountingDown) {
      beginCountdown();
    }
  }, [beginCountdown, isCountingDown]);

  useRemoteGameCommands({
    onStartGame: () => {
      if ((phaseRef.current === 'READY' || phaseRef.current === 'FINISHED') && !isCountingDown) {
        startRound();
      }
    },
  });

  // Keyboard support for PC / TV remote testing
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (phaseRef.current !== 'PLAYING') {
        if ((e.code === 'Space' || e.code === 'Enter') && phaseRef.current === 'READY') {
          e.preventDefault();
          startRound();
        }
        return;
      }

      const key = e.key.toLowerCase();
      const mapP1: Record<string, MotionAction> = {
        f: 'PUNCH',
        '1': 'PUNCH',
        w: 'HANDS_UP',
        arrowup: 'HANDS_UP',
        '2': 'HANDS_UP',
        s: 'DUCK',
        arrowdown: 'DUCK',
        '3': 'DUCK',
        a: 'MOVE_LEFT',
        arrowleft: 'MOVE_LEFT',
        '4': 'MOVE_LEFT',
        d: 'MOVE_RIGHT',
        arrowright: 'MOVE_RIGHT',
        '5': 'MOVE_RIGHT',
        ' ': 'JUMP',
        '6': 'JUMP',
        q: 'FREEZE',
        '7': 'FREEZE',
        e: 'RUN_IN_PLACE',
        '8': 'RUN_IN_PLACE',
      };
      const mapP2: Record<string, MotionAction> = {
        j: 'PUNCH',
        i: 'HANDS_UP',
        k: 'DUCK',
        u: 'MOVE_LEFT',
        o: 'MOVE_RIGHT',
        l: 'JUMP',
      };

      if (mapP1[key]) {
        e.preventDefault();
        triggerMatchForPlayer(1, mapP1[key]);
      } else if (playerCountRef.current === 2 && mapP2[key]) {
        e.preventDefault();
        triggerMatchForPlayer(2, mapP2[key]);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [startRound, triggerMatchForPlayer]);

  // Report game state snapshots to TV Room & Torneos Cup Engine
  useEffect(() => {
    onGameStateRef.current?.({
      game: 'pose-dojo-3d',
      status: isCountingDown ? 'COUNTDOWN' : phase,
      countdownSec: countdownSec ?? undefined,
      jumps: scoreP1,
      jumpsP2: playerCount === 2 ? scoreP2 : undefined,
      remainingSec: Math.ceil(remainingSec),
      durationSec: ROUND_DURATION_SEC,
      playerCount,
    });
  }, [phase, isCountingDown, countdownSec, scoreP1, scoreP2, remainingSec, playerCount]);

  // Cleanup cue banner timeout on unmount
  useEffect(() => {
    return () => {
      if (cueTimerRef.current) window.clearTimeout(cueTimerRef.current);
    };
  }, []);

  // Main Three.js Sunny Dojo Scene & Render Loop
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const cfg = getThreeRenderConfig();

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = createSafeWebGLRenderer({
        antialias: cfg.antialias,
        powerPreference: cfg.tier === 'tv-low' ? 'low-power' : 'high-performance',
        alpha: false,
        stencil: false,
      });
    } catch {
      setWebglError('Tu navegador no permite WebGL 3D en este dispositivo.');
      return;
    }

    const isSoftwareGl = cfg.isSoftwareGl;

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
    const scaler = new AdaptiveResolutionScaler(
      renderer,
      cfg.pixelRatio,
      cfg.isSoftwareGl || cfg.isTv ? 0.6 : 0.75,
    );

    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x38bdf8);
    scene.fog = new THREE.Fog(0x7dd3fc, 22, 54);

    let pmremGenerator: THREE.PMREMGenerator | null = null;
    let envTarget: THREE.WebGLRenderTarget | null = null;
    if (cfg.useEnvMap) {
      pmremGenerator = new THREE.PMREMGenerator(renderer);
      envTarget = pmremGenerator.fromScene(new RoomEnvironment(), 0.04);
      scene.environment = envTarget.texture;
    }

    const camera = new THREE.PerspectiveCamera(46, 16 / 9, 0.1, 120);
    camera.position.set(0, 2.75, 8.6);
    camera.lookAt(0, 1.55, -1.2);

    // Sunny Dojo Lighting
    const hemiLight = new THREE.HemisphereLight(
      0xbae6fd,
      0xd97706,
      cfg.useEnvMap ? 0.95 : 1.32,
    );
    scene.add(hemiLight);

    const sunLight = new THREE.DirectionalLight(0xfff7ed, cfg.useEnvMap ? 2.05 : 2.3);
    sunLight.position.set(7.5, 13.5, 9.5);
    if (cfg.shadows) {
      sunLight.castShadow = true;
      sunLight.shadow.mapSize.set(1024, 1024);
      sunLight.shadow.camera.near = 1;
      sunLight.shadow.camera.far = 36;
      sunLight.shadow.camera.left = -9;
      sunLight.shadow.camera.right = 9;
      sunLight.shadow.camera.top = 8;
      sunLight.shadow.camera.bottom = -6;
      sunLight.shadow.bias = -0.0005;
      sunLight.shadow.normalBias = 0.02;
    }
    scene.add(sunLight);
    scene.add(sunLight.target);

    // Hologram Cyan Portal Glow Light (skip per-pixel PointLight math on low-end Smart TV GPUs)
    let holoLight: THREE.PointLight | null = null;
    if (cfg.tier !== 'tv-low') {
      holoLight = new THREE.PointLight(0x38bdf8, 2.4, 7.5, 1.6);
      holoLight.position.set(0, 1.8, -1.3);
      scene.add(holoLight);
    }

    // Build Dojo Courtyard & Mascots
    const world: DojoWorld3D = buildDojoWorld3D(renderer);
    scene.add(world.root);

    const mascots = createDojoKarateMascots();
    // P1 Blue Spiky in Karate Gi on Left Ring
    mascots.blueKarate.root.position.set(-2.95, 0, 1.55);
    mascots.blueKarate.root.rotation.y = 0.24;
    scene.add(mascots.blueKarate.root);

    // P2 Red Cloud in Karate Gi on Right Ring (only shown when playerCount === 2)
    mascots.redKarate.root.position.set(2.95, 0, 1.55);
    mascots.redKarate.root.rotation.y = -0.24;
    scene.add(mascots.redKarate.root);

    // Center Hologram Figure inside Portal Ring
    mascots.hologramFigure.root.position.set(0, 0.14, 0.08);
    mascots.hologramFigure.root.scale.setScalar(1.06);
    world.hologramAnchor.add(mascots.hologramFigure.root);

    let currentAspect = 16 / 9;
    const resizeRenderer = () => {
      const w = Math.max(240, container.clientWidth);
      const h = Math.max(180, container.clientHeight);
      const sized = computeCappedRenderSize(
        w,
        h,
        cfg.maxInternalWidth,
        cfg.maxInternalHeight,
      );
      renderer.setSize(sized.width, sized.height, false);
      currentAspect = w / h;
      camera.aspect = currentAspect;
      camera.fov = currentAspect < 1 ? 64 : currentAspect < 1.35 ? 54 : 46;
      camera.updateProjectionMatrix();
    };
    resizeRenderer();

    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(resizeRenderer);
      resizeObserver.observe(container);
    }
    window.addEventListener('resize', resizeRenderer);

    const onContextLost = (ev: Event) => {
      ev.preventDefault();
      setContextLost(true);
    };
    const onContextRestored = () => {
      setContextLost(false);
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', onContextRestored);

    let disposed = false;
    let rafId = 0;
    let syncTimerId = 0;
    let prevPerf = performance.now();
    let lastSecUiPush = -1;

    const tick = () => {
      if (disposed) return;

      const now = performance.now();
      const frameMs = now - prevPerf;
      scaler.recordFrame(frameMs);
      const dt = Math.min(0.05, Math.max(0.001, frameMs / 1000));
      prevPerf = now;
      const elapsedSec = now / 1000;

      const isSolo = playerCountRef.current === 1;
      mascots.redKarate.root.visible = !isSolo;
      world.p2RingGroup.visible = !isSolo;

      // In Solo mode, shift P1 slightly inward only if nice, OR keep iconic composition
      // Keeping (-2.95, 1.55) keeps P1 clearly beside the hologram just like the artwork!

      // 1) Advance gameplay countdown & pose progression
      if (phaseRef.current === 'PLAYING' && !externalPausedRef.current) {
        remainingRef.current = Math.max(0, remainingRef.current - dt);
        const ceilSec = Math.ceil(remainingRef.current);
        if (ceilSec !== lastSecUiPush) {
          lastSecUiPush = ceilSec;
          setRemainingSec(remainingRef.current);
        }

        if (remainingRef.current <= 0) {
          phaseRef.current = 'FINISHED';
          setPhase('FINISHED');
          setRemainingSec(0);
          soundFx.playRoundFinish();

          if (!recordedFinishRef.current) {
            recordedFinishRef.current = true;
            const res = recordMokoGameResult({
              game: 'pose-dojo-3d',
              score: score1Ref.current,
              playerCount: playerCountRef.current,
            });
            if (res.newlyUnlocked.length > 0) {
              setUnlockedBadge(res.newlyUnlocked[0].title);
            }
          }
        } else {
          poseTimerRef.current += dt;

          if (advanceDelayRef.current !== null) {
            advanceDelayRef.current -= dt;
            if (advanceDelayRef.current <= 0) {
              advanceDelayRef.current = null;
              poseTimerRef.current = 0;
              p1MatchedRef.current = false;
              p2MatchedRef.current = false;
              const nextIdx = pickNextPoseIdx(poseIdxRef.current);
              poseIdxRef.current = nextIdx;
              setCurrentPoseIdx(nextIdx);
            }
          } else if (poseTimerRef.current >= POSE_TIMEOUT_SEC) {
            if (!p1MatchedRef.current) {
              combo1Ref.current = 0;
              setComboP1(0);
            }
            poseTimerRef.current = 0;
            p1MatchedRef.current = false;
            p2MatchedRef.current = false;
            const nextIdx = pickNextPoseIdx(poseIdxRef.current);
            poseIdxRef.current = nextIdx;
            setCurrentPoseIdx(nextIdx);
          }
        }
      }

      // 2) Pose Characters & Center Hologram
      const activeTargetAction = DOJO_POSES[poseIdxRef.current]?.action ?? 'PUNCH';
      const holoPose: DojoPoseName =
        phaseRef.current === 'FINISHED' ? 'CELEBRATE' : activeTargetAction;

      applyPoseToRig(mascots.hologramFigure, holoPose, elapsedSec, dt, false);

      // Update P1 Blue Spiky pose
      let p1Pose: DojoPoseName = 'IDLE';
      if (phaseRef.current === 'READY') {
        p1Pose = 'PUNCH'; // Exact artwork greeting stance!
      } else if (phaseRef.current === 'FINISHED') {
        p1Pose = 'CELEBRATE';
      } else if (p1RigPoseRef.current.timer > 0) {
        p1RigPoseRef.current.timer = Math.max(0, p1RigPoseRef.current.timer - dt);
        p1Pose = p1RigPoseRef.current.pose;
      } else {
        const liveAct = telemetryP1Ref.current?.primaryAction;
        if (liveAct && liveAct !== 'IDLE') {
          p1Pose = liveAct;
        }
      }
      applyPoseToRig(mascots.blueKarate, p1Pose, elapsedSec, dt, false);

      // Update P2 Red Cloud pose (only if 2P)
      if (!isSolo) {
        let p2Pose: DojoPoseName = 'IDLE';
        if (phaseRef.current === 'READY') {
          p2Pose = 'PUNCH';
        } else if (phaseRef.current === 'FINISHED') {
          p2Pose = 'CELEBRATE';
        } else if (p2RigPoseRef.current.timer > 0) {
          p2RigPoseRef.current.timer = Math.max(0, p2RigPoseRef.current.timer - dt);
          p2Pose = p2RigPoseRef.current.pose;
        } else {
          const liveAct2 = telemetryP2Ref.current?.primaryAction ?? telemetryP1Ref.current?.p2?.primaryAction;
          if (liveAct2 && liveAct2 !== 'IDLE') {
            p2Pose = liveAct2;
          }
        }
        applyPoseToRig(mascots.redKarate, p2Pose, elapsedSec, dt, true);
      }

      // 3) Floor Ring Match Flash & Pulse
      if (p1RingFlashRef.current > 0) {
        p1RingFlashRef.current = Math.max(0, p1RingFlashRef.current - dt);
        world.p1RingMat.color.setHex(0x22c55e);
        world.p1RingGroup.scale.setScalar(1 + Math.sin(p1RingFlashRef.current * Math.PI * 2) * 0.1);
      } else {
        world.p1RingMat.color.setHex(0x2563eb);
        world.p1RingGroup.scale.setScalar(1);
      }

      if (p2RingFlashRef.current > 0) {
        p2RingFlashRef.current = Math.max(0, p2RingFlashRef.current - dt);
        world.p2RingMat.color.setHex(0x22c55e);
        world.p2RingGroup.scale.setScalar(1 + Math.sin(p2RingFlashRef.current * Math.PI * 2) * 0.1);
      } else {
        world.p2RingMat.color.setHex(0xf03a17);
        world.p2RingGroup.scale.setScalar(1);
      }

      // 4) Animate Ambient Dojo Props (Lanterns, Banners, Portal Ring Glow, Clouds, Sakura Petals)
      const pulse = 1 + Math.sin(elapsedSec * 3.5) * 0.025;
      world.hologramOuterRing.scale.setScalar(pulse);
      if (holoLight) {
        holoLight.intensity = 2.2 + Math.sin(elapsedSec * 3.5) * 0.35;
      }

      world.lanternPivots.forEach((pivot, i) => {
        pivot.rotation.z = Math.sin(elapsedSec * 1.6 + i * 1.4) * 0.06;
      });
      world.bannerPivots.forEach((pivot, i) => {
        pivot.rotation.x = Math.sin(elapsedSec * 1.4 + i * 1.1) * 0.04;
      });
      world.cloudGroups.forEach((cg, i) => {
        const baseX = (cg.userData.baseX as number | undefined) ?? cg.position.x;
        cg.userData.baseX = baseX;
        cg.position.x = baseX + Math.sin(elapsedSec * 0.25 + i) * 0.65;
      });
      for (const petal of world.sakuraPetals) {
        petal.mesh.position.y -= petal.fallRate * dt;
        petal.mesh.position.x =
          petal.baseX + Math.sin(elapsedSec * petal.speed + petal.phase) * 0.65;
        petal.mesh.rotation.x = elapsedSec * 1.8 + petal.phase;
        petal.mesh.rotation.z = elapsedSec * 1.4;
        if (petal.mesh.position.y < 0.15) {
          petal.mesh.position.y = 5.4;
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
      window.removeEventListener('resize', resizeRenderer);
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', onContextRestored);

      mascots.dispose();
      world.dispose();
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
    };

    const unregisterMemory = registerMemoryCleanup(disposeAll);

    return () => {
      unregisterMemory();
      disposeAll();
    };
  }, [pickNextPoseIdx]);

  const activePose = DOJO_POSES[currentPoseIdx] ?? DOJO_POSES[0];
  const timerPct = Math.max(0, Math.min(100, (remainingSec / ROUND_DURATION_SEC) * 100));

  return (
    <div
      className={
        fullscreenLayout
          ? 'relative w-full h-full overflow-hidden bg-[#38BDF8] select-none'
          : 'relative w-full aspect-video min-h-[380px] max-h-[78vh] rounded-3xl overflow-hidden border-4 border-white/30 bg-[#38BDF8] shadow-2xl select-none'
      }
    >
      {/* Full-Bleed Three.js Dojo Canvas */}
      <div ref={mountRef} className="absolute inset-0 w-full h-full" />

      {/* Top HUD Row (Exact Artwork Match · Zero backdrop-filter over WebGL) */}
      <div
        className={`pointer-events-none absolute top-2.5 inset-x-3 sm:top-4 sm:inset-x-6 z-10 flex items-start justify-between gap-2 ${
          fullscreenLayout ? 'pr-40 sm:pr-44' : ''
        }`}
      >
        {/* Top-Left: Blue Spiky Score Pill */}
        <div className="flex items-center gap-2 sm:gap-3 bg-gradient-to-b from-[#1D6BFF] to-[#0044CC] border-[3px] border-[#93C5FD] rounded-full pl-2 pr-5 py-1 shadow-[0_5px_0_rgba(0,34,128,0.65)]">
          <div className="scale-90 -my-2 -ml-1">
            <BlueHudHead />
          </div>
          <span
            className="font-cartoon tabular-nums text-3xl sm:text-4xl font-bold text-white leading-none"
            style={{ textShadow: '0 2px 0 #002280' }}
          >
            {scoreP1}
          </span>
        </div>

        {/* Top-Center: Stopwatch + Navy Clock Capsule + Golden Progress Bar */}
        <div className="flex flex-col items-center gap-1.5">
          <div className="relative flex items-center bg-gradient-to-b from-[#1E3A8A] to-[#0F2461] border-[3px] border-[#93C5FD] rounded-full pl-11 pr-5 py-1 shadow-[0_4px_0_rgba(15,23,42,0.5)]">
            <svg
              viewBox="0 0 44 44"
              className="w-11 h-11 absolute -left-2 -top-1"
              aria-hidden="true"
            >
              <rect x="17" y="1" width="10" height="5" rx="2" fill="#2563EB" stroke="#FFFFFF" strokeWidth="1.5" />
              <circle cx="22" cy="24" r="16" fill="#2563EB" stroke="#FFFFFF" strokeWidth="2.5" />
              <circle cx="22" cy="24" r="12" fill="#FFFFFF" />
              <line x1="22" y1="24" x2="22" y2="15" stroke="#0F172A" strokeWidth="2.8" strokeLinecap="round" />
              <line x1="22" y1="24" x2="29" y2="27" stroke="#0F172A" strokeWidth="2.5" strokeLinecap="round" />
            </svg>
            <span
              className="font-cartoon tabular-nums text-2xl sm:text-3xl font-bold text-white tracking-wider leading-none"
              style={{ textShadow: '0 2px 0 #09153E' }}
            >
              {formatClockSec(remainingSec)}
            </span>
          </div>

          <div className="w-40 sm:w-52 h-4 rounded-full bg-[#0F2461] border-2 border-[#93C5FD] p-0.5 shadow-[0_3px_0_rgba(15,23,42,0.45)] overflow-hidden">
            <div
              className="h-full rounded-full bg-gradient-to-b from-[#FDE047] via-[#FACC15] to-[#EAB308] transition-[width] duration-100"
              style={{ width: `${Math.max(4, timerPct)}%` }}
            />
          </div>
        </div>

        {/* Top-Right: Red Cloud Score Pill (ONLY in 2-Player mode) */}
        {playerCount === 2 ? (
          <div className="flex items-center gap-2 sm:gap-3 bg-gradient-to-b from-[#FF5232] to-[#DC2626] border-[3px] border-[#FCA5A5] rounded-full pl-2 pr-5 py-1 shadow-[0_5px_0_rgba(127,29,29,0.65)]">
            <div className="scale-90 -my-2 -ml-1">
              <RedHudHead />
            </div>
            <span
              className="font-cartoon tabular-nums text-3xl sm:text-4xl font-bold text-white leading-none"
              style={{ textShadow: '0 2px 0 #7F1D1D' }}
            >
              {scoreP2}
            </span>
          </div>
        ) : (
          <div className="w-24 sm:w-32" aria-hidden="true" />
        )}
      </div>

      {/* Hero Cartoon Title Banner: ¡IMITA LAS POSES! + Yellow Comic Burst Rays */}
      <div className="pointer-events-none absolute top-[72px] sm:top-[84px] inset-x-0 z-10 flex items-center justify-center px-3">
        <div className="flex items-center gap-2 sm:gap-3">
          {/* Left Comic Rays */}
          <svg viewBox="0 0 46 36" className="w-8 h-7 sm:w-11 sm:h-9 shrink-0 -rotate-6" aria-hidden="true">
            <polygon points="4,4 38,14 34,21 2,16" fill="#FACC15" stroke="#CA8A04" strokeWidth="1.5" />
            <polygon points="10,24 42,24 42,31 8,33" fill="#FACC15" stroke="#CA8A04" strokeWidth="1.5" />
          </svg>

          <h1
            className="font-cartoon text-2xl sm:text-4xl md:text-[42px] font-bold tracking-wide leading-none text-center"
            style={{
              WebkitTextStroke: '6px #003BB5',
              paintOrder: 'stroke fill',
              textShadow: '0 4px 0 #002375, 0 7px 14px rgba(0, 35, 117, 0.45)',
            }}
          >
            <span className="text-white">¡IMITA LAS </span>
            <span className="text-[#FACC15]">POSES!</span>
          </h1>

          {/* Right Comic Rays */}
          <svg viewBox="0 0 46 36" className="w-8 h-7 sm:w-11 sm:h-9 shrink-0 rotate-6" aria-hidden="true">
            <polygon points="42,4 8,14 12,21 44,16" fill="#FACC15" stroke="#CA8A04" strokeWidth="1.5" />
            <polygon points="36,24 4,24 4,31 38,33" fill="#FACC15" stroke="#CA8A04" strokeWidth="1.5" />
          </svg>
        </div>
      </div>

      {/* Center Live Hit / Combo Pop Cue */}
      {cueBanner && phase === 'PLAYING' && (
        <div
          className={`pointer-events-none ${
            fullscreenLayout ? 'top-[206px] sm:top-[224px]' : 'top-[132px] sm:top-[146px]'
          } absolute left-1/2 -translate-x-1/2 z-20 animate-pop-in`}
        >
          <div
            className="px-5 py-1.5 rounded-full bg-[#22C55E] border-[3px] border-white text-white font-cartoon text-base sm:text-xl font-bold shadow-[0_4px_0_#15803D] whitespace-nowrap"
            style={{ textShadow: '0 2px 0 #14532D' }}
          >
            {cueBanner}
          </div>
        </div>
      )}

      {/* Pose Instruction Pill (Placed under title in fullscreen TV mode so bottom stays clean) */}
      <div
        className={`pointer-events-none ${
          fullscreenLayout ? 'top-[132px] sm:top-[148px]' : 'bottom-4'
        } absolute left-1/2 -translate-x-1/2 z-10 flex items-center gap-2 max-w-[92vw]`}
      >
        {/* Left Comic Rays */}
        <svg viewBox="0 0 34 32" className="hidden sm:block w-7 h-7 shrink-0" aria-hidden="true">
          <polygon points="2,6 28,12 25,18 2,14" fill="#FACC15" stroke="#CA8A04" strokeWidth="1.2" />
          <polygon points="6,23 30,22 29,28 4,30" fill="#FACC15" stroke="#CA8A04" strokeWidth="1.2" />
        </svg>

        <div className="bg-[#FFFDF8] border-[4px] border-[#0044CC] rounded-full px-5 sm:px-7 py-2 shadow-[0_6px_0_#002A80] flex items-center gap-3.5">
          <PoseSilhouetteSvg action={activePose.action} />
          <div className="text-left leading-tight">
            <div className="font-cartoon text-sm sm:text-xl font-bold text-[#0044CC] whitespace-nowrap">
              {phase === 'PLAYING' ? activePose.title : '¡Copia los movimientos'}
            </div>
            <div className="font-cartoon text-xs sm:text-base font-bold text-[#1D4ED8] whitespace-nowrap">
              {phase === 'PLAYING'
                ? `${activePose.cue}${comboP1 >= 2 ? ` · Racha x${comboP1}` : ''}`
                : 'de MOKO!'}
            </div>
          </div>
        </div>
      </div>

      {/* Compact On-Screen Pose Buttons (bottom-left during play for non-TV embedded mode) */}
      {!fullscreenLayout && phase === 'PLAYING' && (
        <div className="absolute bottom-2.5 left-2.5 sm:bottom-4 sm:left-4 z-20 flex flex-wrap gap-1 max-w-[230px]">
          {DOJO_POSES.slice(0, 6).map((p) => (
            <button
              key={p.action}
              type="button"
              onClick={() => triggerMatchForPlayer(1, p.action)}
              title={`${p.title} (${p.keyHint})`}
              className={`h-8 px-2 rounded-xl border-2 text-[11px] font-bold cursor-pointer transition-transform active:scale-95 ${
                p.action === activePose.action
                  ? 'bg-[#FACC15] text-[#0F172A] border-[#0044CC] shadow'
                  : 'bg-white/90 text-[#0044CC] border-[#93C5FD]'
              }`}
            >
              {p.keyHint}
            </button>
          ))}
        </div>
      )}

      <GameCountdownOverlay seconds={countdownSec} />

      {/* READY Overlay (Clean cartoon card matching Dojo look) */}
      {phase === 'READY' && !isCountingDown && (
        <div className="absolute inset-0 z-20 bg-slate-950/55 flex items-center justify-center p-4">
          <div className="bg-[#FFFDF8] border-[5px] border-[#0044CC] rounded-[32px] p-5 sm:p-7 max-w-md w-full text-center space-y-4 shadow-[0_12px_0_#002A80]">
            <div className="inline-block px-3.5 py-1 rounded-full bg-[#FACC15] border-2 border-[#CA8A04] text-[#0F172A] font-cartoon text-xs font-bold tracking-wide">
              🥋 DOJO MOKO 3D
            </div>
            <h2 className="font-cartoon text-3xl sm:text-4xl font-bold text-[#0044CC] leading-tight">
              ¡Imita las Poses!
            </h2>
            <p className="text-xs sm:text-sm text-slate-700 font-semibold leading-relaxed">
              Observa la figura azul luminosa del centro del dojo y copia cada postura con tu
              cuerpo antes de que acabe el tiempo.
            </p>

            {/* 1 or 2 Players Selector */}
            <div className="grid grid-cols-2 gap-2 p-1.5 bg-sky-100 border-2 border-[#93C5FD] rounded-2xl">
              <button
                type="button"
                onClick={() => onPlayerCountChange(1)}
                className={`py-2.5 rounded-xl text-xs sm:text-sm font-extrabold transition-colors cursor-pointer ${
                  playerCount === 1
                    ? 'bg-[#0055FF] text-white shadow'
                    : 'text-slate-700 hover:bg-white/80'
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
                    : 'text-slate-700 hover:bg-white/80'
                }`}
              >
                2 Niños (Azul vs Rojo)
              </button>
            </div>

            <button
              type="button"
              onClick={startRound}
              className="w-full h-14 rounded-2xl bg-gradient-to-b from-[#4ADE80] to-[#16A34A] hover:brightness-105 active:translate-y-0.5 text-white font-cartoon text-xl font-bold border-4 border-white shadow-[0_5px_0_#14532D] transition-all cursor-pointer"
              style={{ textShadow: '0 2px 0 #14532D' }}
            >
              ¡ENTRAR AL DOJO! 🥋
            </button>
          </div>
        </div>
      )}

      {/* FINISHED Podium Overlay */}
      {phase === 'FINISHED' && !isCountingDown && !onGameStateChange && (
        <div className="absolute inset-0 z-20 bg-slate-950/65 flex items-center justify-center p-4">
          <div className="bg-[#FFFDF8] border-[5px] border-[#0044CC] rounded-[32px] p-6 sm:p-8 max-w-md w-full text-center space-y-4 shadow-[0_12px_0_#002A80]">
            <div className="text-5xl">🏆</div>
            <h2 className="font-cartoon text-3xl font-bold text-[#0044CC]">
              {playerCount === 1
                ? '¡Entrenamiento Completado!'
                : scoreP1 === scoreP2
                  ? '¡Empate Ninja!'
                  : scoreP1 > scoreP2
                    ? '¡Chispa Azul Maestro Dojo!'
                    : '¡Nube Roja Maestro Dojo!'}
            </h2>

            {unlockedBadge && (
              <div className="inline-block px-3.5 py-1 rounded-full bg-amber-300 border-2 border-amber-500 text-slate-900 text-xs font-extrabold">
                ⭐ Nuevo Logro: {unlockedBadge}
              </div>
            )}

            {playerCount === 1 ? (
              <div className="bg-[#0055FF] text-white rounded-2xl p-4 border-4 border-[#93C5FD]">
                <div className="text-xs font-bold opacity-90">🔵 Chispa Azul · Puntuación</div>
                <div className="font-cartoon tabular-nums text-4xl font-bold">
                  {scoreP1} pts
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-3 pt-1">
                <div className="bg-[#0055FF] text-white rounded-2xl p-3 border-4 border-[#93C5FD]">
                  <div className="text-xs font-bold opacity-90">🔵 Chispa Azul</div>
                  <div className="font-cartoon tabular-nums text-3xl font-bold">
                    {scoreP1} pts
                  </div>
                </div>
                <div className="bg-[#F03A17] text-white rounded-2xl p-3 border-4 border-[#FCA5A5]">
                  <div className="text-xs font-bold opacity-90">🔴 Nube Roja</div>
                  <div className="font-cartoon tabular-nums text-3xl font-bold">
                    {scoreP2} pts
                  </div>
                </div>
              </div>
            )}

            <button
              type="button"
              onClick={startRound}
              className="w-full h-14 rounded-2xl bg-gradient-to-b from-[#FDE047] to-[#EAB308] hover:brightness-105 text-[#0F172A] font-cartoon text-xl font-bold border-4 border-white shadow-[0_5px_0_#92400E] transition-all cursor-pointer"
            >
              ¡OTRA RONDA EN EL DOJO! 🔄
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
