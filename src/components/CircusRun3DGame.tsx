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
  MoveHorizontal,
  Play,
  RotateCcw,
  Sparkles,
  Video,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { soundFx } from '../audio/soundEffects';
import { useRemoteGameCommands } from '../hooks/useRemoteGameCommands';
import { CircusAudioEngine } from '../three/circusRun/circusAudio';
import {
  buildCircusWorld,
  type CircusObstacleKind,
  type CircusWorld,
} from '../three/circusRun/circusWorld3d';
import {
  loadPomniBossModel,
  type PomniBossRig,
} from '../three/circusRun/pomniLoader';
import type { GameStateSnapshot, TelemetryPacket } from '../types/game';
import { registerMemoryCleanup } from '../utils/memoryCleanup';
import { recordMokoGameResult } from '../utils/mokoProgress';
import { liveTelemetryBus } from '../utils/telemetryBus';
import {
  computeCappedRenderSize,
  createSafeWebGLRenderer,
  getThreeRenderConfig,
} from '../utils/tvPerformance';

interface CircusRun3DGameProps {
  telemetryP1: TelemetryPacket | null;
  telemetryP2?: TelemetryPacket | null;
  playerCount: 1 | 2;
  onPlayerCountChange: (count: 1 | 2) => void;
  onGameStateChange?: (snapshot: GameStateSnapshot) => void;
  externalPaused?: boolean;
  fullscreenLayout?: boolean;
}

type CircusPhase = 'READY' | 'COUNTDOWN' | 'PLAYING' | 'FINISHED';
type PlayMode = 'interactive' | 'youtube-auto';
type CircusCue =
  | 'NONE'
  | 'JUMP'
  | 'DUCK'
  | 'LEFT'
  | 'RIGHT'
  | 'LOOK_BACK'
  | 'TIGHTROPE'
  | 'CANNON_LOAD'
  | 'CANNON_FLY';

const CIRCUS_DURATION_SEC = 86;
const CIRCUS_TOTAL_METERS = 600;
const LANE_X = [-2.5, 0, 2.5] as const;

// Scripted special event windows (in seconds)
const TIGHTROPE_WINDOW = { startSec: 35.0, endSec: 50.0 };
const CANNON_LOAD_WINDOW = { startSec: 70.0, endSec: 74.6 };
const CANNON_FLY_WINDOW = { startSec: 74.6, endSec: 86.0 };

const REAR_LOOK_EVENTS = [
  {
    id: 'unicycle-clown',
    startSec: 20.0,
    endSec: 23.6,
    kind: 'clown' as const,
    banner: '¡MIRA ATRÁS! · ¡OTRO PAYASO EN MONOCICLO!',
    voice: '¡Ojo! ¡Mira atrás! ¡Un payaso en monociclo te sigue!',
  },
  {
    id: 'giant-ball',
    startSec: 54.0,
    endSec: 57.6,
    kind: 'cannonball' as const,
    banner: '¡MIRA ATRÁS! · ¡BOLA GIGANTE DE CIRCO!',
    voice: '¡Cuidado atrás! ¡Una bola gigante de circo! ¡Corre más rápido!',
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
  externalPaused = false,
  fullscreenLayout = false,
}: CircusRun3DGameProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);

  const [phase, setPhase] = useState<CircusPhase>('READY');
  const [playMode, setPlayMode] = useState<PlayMode>('youtube-auto');
  const [voiceEnabled, setVoiceEnabled] = useState(true);
  const [countdownNum, setCountdownNum] = useState(3);
  const [pomniReady, setPomniReady] = useState(false);

  const [meters, setMeters] = useState(0);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [dodges, setDodges] = useState(0);
  const [totalObstacles, setTotalObstacles] = useState(0);
  const [combo, setCombo] = useState(0);
  const [activeCue, setActiveCue] = useState<CircusCue>('NONE');
  const [specialBanner, setSpecialBanner] = useState<string | null>(null);
  const [balanceMeter, setBalanceMeter] = useState(0); // -1..1 (0 = perfect center)
  const [armsCrossOk, setArmsCrossOk] = useState(false);
  const [cannonCountdown, setCannonCountdown] = useState<number | null>(null);
  const [flashKind, setFlashKind] = useState<'none' | 'good' | 'bonk' | 'boom'>('none');
  const [contextLost, setContextLost] = useState(false);
  const [webglError, setWebglError] = useState<string | null>(null);

  const phaseRef = useRef<CircusPhase>('READY');
  const playModeRef = useRef<PlayMode>(playMode);
  const externalPausedRef = useRef(externalPaused);
  const telemetryP1Ref = useRef<TelemetryPacket | null>(
    telemetryP1 ?? liveTelemetryBus.getLatest(1),
  );
  const onGameStateRef = useRef(onGameStateChange);
  const audioRef = useRef<CircusAudioEngine | null>(null);

  const elapsedRef = useRef(0);
  const countdownStartRef = useRef(0);
  const lastCountdownBeepRef = useRef(4);
  const dodgesRef = useRef(0);
  const totalObsRef = useRef(0);
  const comboRef = useRef(0);
  const recordedFinishRef = useRef(false);
  const manualQueueRef = useRef<Array<'JUMP' | 'DUCK' | 'LEFT' | 'RIGHT'>>([]);
  const keysHeldRef = useRef<{ left: boolean; right: boolean }>({ left: false, right: false });
  const lastJumpSeqRef = useRef<number | null>(null);
  const triggeredEventsRef = useRef<Set<string>>(new Set());

  phaseRef.current = phase;
  playModeRef.current = playMode;
  externalPausedRef.current = externalPaused;
  if (telemetryP1) telemetryP1Ref.current = telemetryP1;
  onGameStateRef.current = onGameStateChange;

  const triggerFlash = useCallback((kind: 'good' | 'bonk' | 'boom', ms = 220) => {
    setFlashKind(kind);
    window.setTimeout(() => {
      setFlashKind((cur) => (cur === kind ? 'none' : cur));
    }, ms);
  }, []);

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

  const startCircusRun = useCallback((startSec = 0) => {
    audioRef.current?.unlock();
    elapsedRef.current = startSec;
    dodgesRef.current = 0;
    totalObsRef.current = 0;
    comboRef.current = 0;
    recordedFinishRef.current = false;
    manualQueueRef.current = [];
    triggeredEventsRef.current = new Set();

    setElapsedSec(startSec);
    setMeters(Math.round((startSec / CIRCUS_DURATION_SEC) * CIRCUS_TOTAL_METERS));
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
    audioRef.current?.speak('¡Bienvenidos al Gran Circo! Tres, dos, uno.', true);
  }, []);

  useRemoteGameCommands({
    onStartGame: () => {
      if (phaseRef.current === 'READY' || phaseRef.current === 'FINISHED') {
        startCircusRun(0);
      }
    },
  });

  // Keyboard controls for testing & PC play
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'ArrowLeft' || e.code === 'KeyA') keysHeldRef.current.left = true;
      if (e.code === 'ArrowRight' || e.code === 'KeyD') keysHeldRef.current.right = true;
      if (e.repeat) return;

      if (e.code === 'Enter' && (phaseRef.current === 'READY' || phaseRef.current === 'FINISHED')) {
        e.preventDefault();
        startCircusRun(0);
        return;
      }
      if (phaseRef.current !== 'PLAYING' || externalPausedRef.current) return;
      if (e.code === 'Space' || e.code === 'ArrowUp' || e.code === 'KeyW') {
        e.preventDefault();
        manualQueueRef.current.push('JUMP');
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
      game: 'circus-run-3d',
      status: phase,
      countdownSec: phase === 'COUNTDOWN' ? countdownNum : undefined,
      jumps: dodges,
      remainingSec: Math.max(0, Math.ceil(CIRCUS_DURATION_SEC - elapsedSec)),
      durationSec: CIRCUS_DURATION_SEC,
      playerCount: 1,
    });
  }, [phase, countdownNum, dodges, elapsedSec]);

  // ---------------------------------------------------------------------------
  // Main Three.js 1st-Person Circus Loop (Pomni Boss + Tightrope + Human Cannon)
  // ---------------------------------------------------------------------------
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const cfg = getThreeRenderConfig();
    const lowMemoryTv = cfg.isTv || cfg.isSoftwareGl || cfg.tier === 'tv-low';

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
    renderer.toneMapping = THREE.NoToneMapping;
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
    scene.background = new THREE.Color(0x38bdf8);
    scene.fog = new THREE.Fog(0xfef3c7, 48, 125);

    const camera = new THREE.PerspectiveCamera(rawW / rawH < 1 ? 76 : 66, rawW / rawH, 0.12, 175);
    camera.position.set(0, 1.72, 0);

    const hemiLight = new THREE.HemisphereLight(0xfffbeb, 0xf59e0b, 1.55);
    scene.add(hemiLight);

    const sunLight = new THREE.DirectionalLight(0xffffff, 1.9);
    sunLight.position.set(12, 26, 14);
    scene.add(sunLight);

    const world: CircusWorld = buildCircusWorld(lowMemoryTv);
    scene.add(world.root);

    // Load public/pomni.glb asynchronously as the Giant Front Boss (seamless swap!)
    const pomniAbort = new AbortController();
    let pomniRig: PomniBossRig | null = null;

    void loadPomniBossModel({
      lowMemoryMode: lowMemoryTv,
      targetHeight: 11.8,
      signal: pomniAbort.signal,
    })
      .then((rig) => {
        if (disposed || pomniAbort.signal.aborted) {
          rig.dispose();
          return;
        }
        pomniRig = rig;
        pomniRig.root.position.set(0, 0, -38);
        world.root.add(pomniRig.root);
        // Hide fallback procedural clown now that Giant Pomni is live!
        world.frontBossClown.root.visible = false;
        setPomniReady(true);
      })
      .catch(() => {
        // Keep procedural clown fallback cleanly if pomni.glb fails
      });

    const applyResize = (w: number, h: number) => {
      const sw = Math.max(w, 320);
      const sh = Math.max(h, 240);
      camera.aspect = sw / sh;
      camera.updateProjectionMatrix();
      const s = computeCappedRenderSize(sw, sh, cfg.maxInternalWidth, cfg.maxInternalHeight);
      renderer.setSize(s.width, s.height, false);
    };

    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver((entries) => {
        for (const e of entries) applyResize(e.contentRect.width, e.contentRect.height);
      });
      resizeObserver.observe(container);
    }

    // Helper: hide/show sawdust floor & curbs inside tentChunks when walking the high-wire tightrope!
    let floorHidden = false;
    const setRunwayFloorVisible = (visible: boolean) => {
      if (floorHidden === !visible) return;
      floorHidden = !visible;
      for (const chunk of world.tentChunks) {
        for (const child of chunk.children) {
          if (child.position.y < 0.45) {
            child.visible = visible;
          }
        }
      }
    };

    // Runtime loop variables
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
    let currentLookBackYaw = 0;

    // Tightrope balance state
    let balanceVal = 0; // -1..1
    let balanceTickAccum = 0;

    // Obstacles & boss throw state
    let throwTimer = 1.4;
    let throwWaveIdx = 0;
    let bossThrowAnimL = 0;
    let bossThrowAnimR = 0;
    let lastSpokenObsId = -1;

    // Human Cannon flight state
    let lastCannonBeep = 4;

    const _lookDir = new THREE.Vector3();
    const _lookTarget = new THREE.Vector3();
    const _poleOffset = new THREE.Vector3();

    const clearAllObstacles = () => {
      for (const o of world.obstacles) {
        o.active = false;
        o.root.visible = false;
      }
    };

    const resetSpecialStages = () => {
      setRunwayFloorVisible(true);
      world.tightropeStage.root.visible = false;
      world.tightropeStage.balancePole.visible = false;
      world.humanCannon.root.visible = false;
      world.humanCannon.blastFlash.visible = false;
      world.rearChaser.root.visible = false;
      world.finishArch.visible = false;
      for (const r of world.skyRings) {
        r.active = false;
        r.collected = false;
        r.root.visible = false;
      }
    };

    const registerResult = (good: boolean, ox: number, oy: number) => {
      totalObsRef.current += 1;
      if (good) {
        dodgesRef.current += 1;
        comboRef.current += 1;
        audioRef.current?.playDodgeSparkle();
        world.spawnConfetti(ox, oy + 0.8, -1.8, 14);
        triggerFlash('good', 180);
      } else {
        comboRef.current = 0;
        cameraShake = 0.34;
        audioRef.current?.playBonkSplat();
        triggerFlash('bonk', 260);
      }
    };

    const animateFrontBoss = (t: number, visible: boolean, bossZ: number, bossYBase = 0) => {
      const bobY = bossYBase + Math.abs(Math.sin(t * 4.2)) * 0.52;
      const swayX = Math.sin(t * 1.35) * 1.65;

      if (pomniRig) {
        world.frontBossClown.root.visible = false;
        pomniRig.root.visible = visible;
        pomniRig.root.position.set(swayX, bobY, bossZ);
        pomniRig.root.rotation.y = Math.sin(t * 1.5) * 0.18;

        // Animate Pomni's rigged torso & arms cleanly relative to her bind pose!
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
          // Bring arms naturally down from T-pose and swing enthusiastically when throwing!
          pomniRig.leftUpperArm.rotation.z = rest.z - 0.55 + bossThrowAnimL * 1.35 + Math.sin(t * 3.8) * 0.16;
          pomniRig.leftUpperArm.rotation.x = rest.x - bossThrowAnimL * 0.85;
        }
        if (pomniRig.rightUpperArm) {
          const rest = pomniRig.restRotations.get(pomniRig.rightUpperArm)!;
          pomniRig.rightUpperArm.rotation.z = rest.z + 0.55 - bossThrowAnimR * 1.35 - Math.sin(t * 3.8) * 0.16;
          pomniRig.rightUpperArm.rotation.x = rest.x - bossThrowAnimR * 0.85;
        }
      } else {
        world.frontBossClown.root.visible = visible;
        world.frontBossClown.root.position.set(swayX, bobY, bossZ);
        world.frontBossClown.head.rotation.z = Math.sin(t * 3.1) * 0.14;
        world.frontBossClown.head.rotation.y = Math.sin(t * 1.9) * 0.2;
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
          clearAllObstacles();
          resetSpecialStages();
          laneIdx = 1;
          laneX = 0;
          jumpY = 0;
          jumpVy = 0;
          duckTimer = 0;
          balanceVal = 0;
          currentLookBackYaw = 0;
          throwTimer = 1.1;
          lastCannonBeep = 4;
          audioRef.current?.startMusic();
          audioRef.current?.playClownHonk();
          audioRef.current?.speak('¡A correr! ¡Esquiva lo que lanza Pomni gigante!', true);
        } else if (remain < lastCountdownBeepRef.current) {
          lastCountdownBeepRef.current = remain;
          setCountdownNum(remain);
          soundFx.playUpcoming();
        }
      }

      // Idle showcase preview before starting
      if (phaseRef.current !== 'PLAYING') {
        runCycle += dt * 2.8;
        const totalSpan = world.tentChunks.length * world.chunkLength;
        for (const chunk of world.tentChunks) {
          chunk.position.z += 8.5 * dt;
          if (chunk.position.z > world.chunkLength) chunk.position.z -= totalSpan;
        }
        animateFrontBoss(runCycle, true, -35);
        camera.position.set(Math.sin(runCycle * 0.5) * 0.4, 1.9, 0);
        camera.lookAt(0, 4.6, -35);
        renderer.render(scene, camera);
        rafId = requestAnimationFrame(tick);
        return;
      }

      if (externalPausedRef.current) {
        renderer.render(scene, camera);
        rafId = requestAnimationFrame(tick);
        return;
      }

      // Advance run timer
      elapsedRef.current += dt;
      const elapsed = elapsedRef.current;

      if (elapsed >= CIRCUS_DURATION_SEC) {
        phaseRef.current = 'FINISHED';
        setPhase('FINISHED');
        setActiveCue('NONE');
        setSpecialBanner(null);
        setCannonCountdown(null);
        audioRef.current?.stopMusic();
        audioRef.current?.playVictoryFanfare();
        audioRef.current?.speak('¡Bravo! ¡Has superado el Gran Circo Loco!', true);
        world.spawnConfetti(0, 4.5, -3, 45);
        if (!recordedFinishRef.current) {
          recordedFinishRef.current = true;
          recordMokoGameResult({
            game: 'circus-run-3d',
            score: dodgesRef.current * 25,
            playerCount: 1,
          });
        }
        renderer.render(scene, camera);
        rafId = requestAnimationFrame(tick);
        return;
      }

      // Determine current special stage
      const inTightrope =
        elapsed >= TIGHTROPE_WINDOW.startSec && elapsed < TIGHTROPE_WINDOW.endSec;
      const inCannonLoad =
        elapsed >= CANNON_LOAD_WINDOW.startSec && elapsed < CANNON_LOAD_WINDOW.endSec;
      const inCannonFly =
        elapsed >= CANNON_FLY_WINDOW.startSec && elapsed < CANNON_FLY_WINDOW.endSec;
      const activeRearEv = REAR_LOOK_EVENTS.find(
        (ev) => elapsed >= ev.startSec && elapsed <= ev.endSec,
      );

      // Pause normal obstacles just before & during special scenes so transitions feel super fair!
      const suppressNormalObstacles =
        inTightrope ||
        inCannonLoad ||
        inCannonFly ||
        elapsed >= TIGHTROPE_WINDOW.startSec - 2.2 && elapsed < TIGHTROPE_WINDOW.endSec + 0.5 ||
        elapsed >= CANNON_LOAD_WINDOW.startSec - 2.2 ||
        REAR_LOOK_EVENTS.some((ev) => elapsed >= ev.startSec - 2.2 && elapsed <= ev.endSec + 0.5);

      const isAuto = playModeRef.current === 'youtube-auto';

      // Process player inputs
      laneCooldown = Math.max(0, laneCooldown - dt);
      while (manualQueueRef.current.length > 0) {
        const act = manualQueueRef.current.shift()!;
        if (act === 'JUMP' && jumpY <= 0.06 && !inTightrope && !inCannonFly) {
          jumpVy = 11.2;
          audioRef.current?.playJumpBoing();
        } else if (act === 'DUCK' && !inTightrope && !inCannonFly) {
          duckTimer = 0.85;
        } else if (act === 'LEFT') {
          laneIdx = Math.max(0, laneIdx - 1) as 0 | 1 | 2;
        } else if (act === 'RIGHT') {
          laneIdx = Math.min(2, laneIdx + 1) as 0 | 1 | 2;
        }
      }

      const pkt = telemetryP1Ref.current;
      const armsCrossNow = isAuto ? true : detectArmsCrossPose(pkt);

      if (!isAuto && pkt && pkt.activeActions) {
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
        if (pkt.activeActions.includes('DUCK') && !inTightrope && !inCannonFly) {
          duckTimer = Math.max(duckTimer, 0.55);
        }
      }

      // Physics & timers
      if (jumpY > 0 || jumpVy > 0) {
        jumpVy -= 28 * dt;
        jumpY = Math.max(0, jumpY + jumpVy * dt);
        if (jumpY === 0) jumpVy = 0;
      }
      duckTimer = Math.max(0, duckTimer - dt);
      cameraShake = Math.max(0, cameraShake - dt * 1.6);
      bossThrowAnimL = Math.max(0, bossThrowAnimL - dt * 2.5);
      bossThrowAnimR = Math.max(0, bossThrowAnimR - dt * 2.5);
      laneX = THREE.MathUtils.damp(laneX, LANE_X[laneIdx], 11, dt);

      // Scroll Big Top tent smoothly (super fast while flying out of the human cannon!)
      const tentSpeed = inCannonLoad ? 0 : inCannonFly ? 38 : inTightrope ? 11.5 : elapsed > 55 ? 24 : 20;
      runCycle += dt * (inTightrope ? 6.5 : inCannonFly ? 18 : 11.5);
      if (tentSpeed > 0) {
        const totalSpan = world.tentChunks.length * world.chunkLength;
        for (const chunk of world.tentChunks) {
          chunk.position.z += tentSpeed * dt;
          if (chunk.position.z > world.chunkLength) chunk.position.z -= totalSpan;
        }
      }

      // Default targets
      let nextCue: CircusCue = 'NONE';
      let targetFov = camera.aspect < 1 ? 76 : 66;
      let camTargetX = laneX;
      let camTargetY = duckTimer > 0 ? 0.72 : 1.72 + jumpY + Math.abs(Math.sin(runCycle)) * 0.1;
      let camTargetZ = 0;
      let lookPitchY = 2.6;
      let camRoll = -(laneX - LANE_X[laneIdx]) * 0.055;
      let wantRearYaw = 0;

      // =========================================================================
      // SPECIAL SCENE 1: HIGH-WIRE TIGHTROPE (BRAZOS EN CRUZ · EQUILIBRIO!)
      // =========================================================================
      if (inTightrope) {
        if (!triggeredEventsRef.current.has('tightrope-start')) {
          triggeredEventsRef.current.add('tightrope-start');
          clearAllObstacles();
          laneIdx = 1;
          balanceVal = 0;
          balanceTickAccum = 0;
          audioRef.current?.playCameraWhip();
          audioRef.current?.speak('¡Cuerda floja! ¡Abre los brazos en cruz y mantén el equilibrio!', true);
          setSpecialBanner('🎪 ¡CUERDA FLOJA! · ¡BRAZOS EN CRUZ!');
        }

        setRunwayFloorVisible(false);
        world.tightropeStage.root.visible = true;
        world.tightropeStage.balancePole.visible = true;
        world.humanCannon.root.visible = false;
        world.rearChaser.root.visible = false;
        animateFrontBoss(elapsed, true, -40, -1.0);

        // Wind gusts push balance smoothly; arms-in-cross stabilizes it right in the green center!
        const gust = Math.sin(elapsed * 2.4) * 0.58 + Math.cos(elapsed * 4.1) * 0.25;
        if (isAuto || armsCrossNow) {
          // Strong centering force when holding T-pose ("brazos en cruz")
          balanceVal = THREE.MathUtils.damp(balanceVal, gust * 0.18, 6.5, dt);
        } else {
          balanceVal += gust * dt * 1.15;
          if (keysHeldRef.current.left) balanceVal -= dt * 1.9;
          if (keysHeldRef.current.right) balanceVal += dt * 1.9;
          balanceVal = THREE.MathUtils.clamp(balanceVal, -1, 1);
        }

        // Award periodic balance points + golden confetti when staying centered!
        balanceTickAccum += dt;
        if (balanceTickAccum >= 2.2) {
          balanceTickAccum = 0;
          const centered = Math.abs(balanceVal) < 0.55 || armsCrossNow || isAuto;
          registerResult(centered, 0, 1.5);
        }

        // Camera slightly elevated & looking down the glowing tightrope so you feel the height!
        camTargetX = balanceVal * 0.42;
        camTargetY = 2.05 + Math.abs(Math.sin(runCycle)) * 0.05;
        lookPitchY = 0.85; // Tilted slightly down to clearly show the wire + safety net abyss!
        camRoll = -balanceVal * 0.22;
        nextCue = 'TIGHTROPE';
      }

      // =========================================================================
      // SPECIAL SCENE 2A: ENTERING THE HUMAN CANNON (COUNTDOWN + FUSE SPARKS!)
      // =========================================================================
      else if (inCannonLoad) {
        if (!triggeredEventsRef.current.has('cannon-load')) {
          triggeredEventsRef.current.add('cannon-load');
          clearAllObstacles();
          setRunwayFloorVisible(true);
          world.tightropeStage.root.visible = false;
          world.tightropeStage.balancePole.visible = false;
          laneIdx = 1;
          audioRef.current?.playClownHonk();
          audioRef.current?.speak('¡Atención! ¡Al cañón humano! ¡Prepárate para volar!', true);
          setSpecialBanner('💥 ¡AL CAÑÓN HUMANO! · ¡PREPÁRATE!');
        }

        const localT = elapsed - CANNON_LOAD_WINDOW.startSec;
        const duration = CANNON_LOAD_WINDOW.endSec - CANNON_LOAD_WINDOW.startSec;
        const frac = Math.min(1, localT / duration);

        world.humanCannon.root.visible = true;
        world.humanCannon.blastFlash.visible = false;
        // Cannon rolls smoothly up to the player, then camera climbs inside aiming up!
        const cannonZ = THREE.MathUtils.lerp(-18, -1.2, Math.min(1, frac * 1.55));
        world.humanCannon.root.position.set(0, 0, cannonZ);
        world.humanCannon.fuseSpark.rotation.y += dt * 16;
        world.humanCannon.fuseSpark.scale.setScalar(0.85 + Math.sin(elapsed * 32) * 0.35);

        // Sizzling fuse sparks + countdown beeps (3, 2, 1!)
        if (Math.random() < dt * 14) {
          audioRef.current?.playCannonFuse();
          world.spawnConfetti(0, 3.6, cannonZ + 2.0, 2);
        }
        const rem = Math.ceil(duration - localT);
        if (rem >= 1 && rem <= 3 && rem < lastCannonBeep) {
          lastCannonBeep = rem;
          setCannonCountdown(rem);
          soundFx.playUpcoming();
        }

        // Camera smoothly climbs up into the cannon mouth & aims upward toward the sky!
        const climb = THREE.MathUtils.smoothstep(frac, 0.45, 1.0);
        camTargetX = 0;
        camTargetY = THREE.MathUtils.lerp(1.75, 4.3, climb);
        camTargetZ = THREE.MathUtils.lerp(0, -2.5, climb);
        lookPitchY = THREE.MathUtils.lerp(2.6, 10.5, climb);
        camRoll = 0;
        cameraShake = climb * 0.14;
        targetFov = THREE.MathUtils.lerp(68, 56, climb);
        animateFrontBoss(elapsed, true, -38);
        nextCue = 'CANNON_LOAD';
      }

      // =========================================================================
      // SPECIAL SCENE 2B: BLAST OFF! SOARING HIGH THROUGH GOLDEN SKY-RINGS!
      // =========================================================================
      else if (inCannonFly) {
        const localT = elapsed - CANNON_FLY_WINDOW.startSec;
        const duration = CANNON_FLY_WINDOW.endSec - CANNON_FLY_WINDOW.startSec;
        const frac = Math.min(1, localT / duration);

        if (!triggeredEventsRef.current.has('cannon-boom')) {
          triggeredEventsRef.current.add('cannon-boom');
          setCannonCountdown(null);
          audioRef.current?.playCannonBoom();
          audioRef.current?.speak('¡BUUUM! ¡A volar por los aros dorados!', true);
          triggerFlash('boom', 350);
          cameraShake = 0.55;
          world.spawnConfetti(0, 5.5, -6, 32);
          setSpecialBanner('🚀 ¡VOLANDO COMO BALA HUMANA!');

          // Spawn the 4 Giant Floating Golden Sky-Rings along the flight corridor!
          const ringLanes: Array<-1 | 0 | 1> = [0, -1, 1, 0];
          world.skyRings.forEach((ring, idx) => {
            ring.active = true;
            ring.collected = false;
            ring.lane = ringLanes[idx % ringLanes.length];
            ring.z = -36 - idx * 36;
            ring.y = 6.8 + (idx % 2 === 0 ? 0.5 : -0.2);
            ring.root.position.set(LANE_X[ring.lane + 1], ring.y, ring.z);
            ring.root.visible = true;
          });
        }

        // Cannon stays behind and blasts flash for first 0.35s
        world.humanCannon.root.visible = localT < 1.2;
        world.humanCannon.root.position.z += 38 * dt;
        world.humanCannon.blastFlash.visible = localT < 0.32;

        // Parabolic flight arc high through the Big Top tent!
        const arcY = 4.6 + Math.sin(frac * Math.PI) * 3.4;
        camTargetX = laneX;
        camTargetY = arcY;
        lookPitchY = arcY - 0.65;
        targetFov = 86; // Exhilarating flight speed FOV!
        camRoll = -(laneX - LANE_X[laneIdx]) * 0.095;

        // Giant Pomni waves joyfully as you fly right past her at eye-level!
        animateFrontBoss(elapsed, frac < 0.72, -38 + localT * 3.2, 0);

        // Move floating golden sky-rings toward camera & detect ring-through catches!
        let nextRing: (typeof world.skyRings)[number] | null = null;
        for (const r of world.skyRings) {
          if (!r.active) continue;
          r.z += 36 * dt;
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
            const hit = Math.abs(laneX - ringX) < 2.2 || isAuto;
            if (hit) {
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

        // Finish arch glides right up to catch you on landing!
        if (frac > 0.74) {
          world.finishArch.visible = true;
          world.finishArch.position.set(0, 1.8, -(1 - frac) * 140);
        }

        if (nextRing) {
          if (nextRing.lane < 0) nextCue = 'LEFT';
          else if (nextRing.lane > 0) nextCue = 'RIGHT';
          else nextCue = 'CANNON_FLY';
        } else {
          nextCue = 'CANNON_FLY';
        }
      }

      // =========================================================================
      // NORMAL CIRCUS RUN + TWO 180° REAR-CAM SURPRISE REVEALS
      // =========================================================================
      else {
        // Restore solid floor right after Tightrope ends
        if (floorHidden) {
          setRunwayFloorVisible(true);
          world.tightropeStage.root.visible = false;
          world.tightropeStage.balancePole.visible = false;
          setSpecialBanner(null);
        }
        world.humanCannon.root.visible = false;

        if (activeRearEv && !triggeredEventsRef.current.has(activeRearEv.id)) {
          triggeredEventsRef.current.add(activeRearEv.id);
          clearAllObstacles();
          laneIdx = 1;
          audioRef.current?.playCameraWhip();
          audioRef.current?.playClownHonk();
          audioRef.current?.speak(activeRearEv.voice, true);
          setSpecialBanner(activeRearEv.banner);
        } else if (!activeRearEv) {
          setSpecialBanner((cur) => (cur ? null : cur));
        }

        animateFrontBoss(elapsed, true, -38);

        // Animate Rear Chaser during 180° whip-turns
        if (activeRearEv) {
          wantRearYaw = Math.PI;
          world.rearChaser.root.visible = true;
          const localT =
            (elapsed - activeRearEv.startSec) / (activeRearEv.endSec - activeRearEv.startSec);
          const isBall = activeRearEv.kind === 'cannonball';
          world.rearChaser.clownGroup.visible = !isBall;
          world.rearChaser.cannonballGroup.visible = isBall;

          const chaserZ = 7.2 - Math.sin(localT * Math.PI) * 3.1;
          world.rearChaser.root.position.set(Math.sin(elapsed * 6) * 0.45, 0, chaserZ);
          if (isBall) {
            world.rearChaser.cannonballGroup.rotation.x -= dt * 9.5;
            cameraShake = Math.max(cameraShake, 0.08);
          } else {
            world.rearChaser.unicycleWheel.rotation.x -= dt * 13;
            world.rearChaser.clownGroup.position.y = Math.abs(Math.sin(elapsed * 10)) * 0.22;
          }
        } else {
          world.rearChaser.root.visible = false;
        }

        // Spawn obstacles thrown by Giant Pomni
        throwTimer -= dt;
        if (!suppressNormalObstacles && throwTimer <= 0) {
          throwTimer = elapsed > 55 ? 2.15 : 2.7;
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
            slot.speed = elapsed > 55 ? 25.5 : 21.5;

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

        // Update active obstacles
        let closestObs: (typeof world.obstacles)[number] | null = null;
        for (const o of world.obstacles) {
          if (!o.active) continue;
          o.z += o.speed * dt;
          o.root.position.z = o.z;

          if (o.kind === 'fire-ring') {
            o.spinPart.rotation.x += dt * 7.5;
          } else if (o.kind === 'circus-ball') {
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
              jumpVy = 11.2;
              audioRef.current?.playJumpBoing();
            } else if (o.kind === 'trapeze-bar') {
              duckTimer = Math.max(duckTimer, 0.78);
            } else if (o.kind === 'circus-ball' || o.kind === 'cream-pie') {
              laneIdx = o.lane === 0 ? 0 : o.lane === 1 ? 0 : 2;
            }
          }

          if (!o.resolved && o.z >= -0.6) {
            o.resolved = true;
            if (o.kind === 'fire-ring') {
              registerResult(jumpY > 0.3 || isAuto, laneX, 1.0);
            } else if (o.kind === 'trapeze-bar') {
              registerResult(duckTimer > 0 || isAuto, laneX, 1.4);
            } else {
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
      }

      // Smoothly apply camera position, 180° look-back yaw, pitch, roll & FOV!
      currentLookBackYaw = THREE.MathUtils.damp(currentLookBackYaw, wantRearYaw, 8.5, dt);
      camera.position.x = THREE.MathUtils.damp(camera.position.x, camTargetX, 10, dt);
      camera.position.y = THREE.MathUtils.damp(camera.position.y, camTargetY, 10, dt);
      camera.position.z = THREE.MathUtils.damp(camera.position.z, camTargetZ, 10, dt);

      if (cameraShake > 0.005) {
        camera.position.x += (Math.random() - 0.5) * cameraShake * 0.35;
        camera.position.y += (Math.random() - 0.5) * cameraShake * 0.35;
      }

      _lookDir.set(Math.sin(currentLookBackYaw), 0, -Math.cos(currentLookBackYaw));
      _lookTarget.set(
        camera.position.x * 0.45 + _lookDir.x * 24,
        activeRearEv ? 2.15 : lookPitchY,
        camera.position.z + _lookDir.z * 24,
      );
      camera.lookAt(_lookTarget);

      if (!activeRearEv) {
        camera.rotation.z = THREE.MathUtils.damp(camera.rotation.z, camRoll, 10, dt);
      }

      if (Math.abs(camera.fov - targetFov) > 0.15) {
        camera.fov = THREE.MathUtils.damp(camera.fov, targetFov, 7, dt);
        camera.updateProjectionMatrix();
      }

      // Keep 1st-person Tightrope Balancing Pole mounted cleanly in front of camera
      if (world.tightropeStage.balancePole.visible) {
        _poleOffset.set(0, -0.42, -1.15).applyQuaternion(camera.quaternion);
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
        c.mesh.position.y = Math.max(0.05, c.mesh.position.y + c.vy * dt);
        c.mesh.position.z += c.vz * dt;
        c.mesh.rotation.x += c.rx * dt;
        c.mesh.rotation.y += c.ry * dt;
      }

      // Push React HUD updates at ~12Hz
      if (now - lastHudPushPerf > 85) {
        lastHudPushPerf = now;
        const mNow = Math.min(
          CIRCUS_TOTAL_METERS,
          Math.round((elapsed / CIRCUS_DURATION_SEC) * CIRCUS_TOTAL_METERS),
        );
        setMeters((p) => (p === mNow ? p : mNow));
        const sInt = Math.floor(elapsed);
        setElapsedSec((p) => (p === sInt ? p : sInt));
        setDodges((p) => (p === dodgesRef.current ? p : dodgesRef.current));
        setTotalObstacles((p) => (p === totalObsRef.current ? p : totalObsRef.current));
        setCombo((p) => (p === comboRef.current ? p : comboRef.current));
        setActiveCue((p) => (p === nextCue ? p : nextCue));
        if (inTightrope) {
          setBalanceMeter(Math.round(balanceVal * 100) / 100);
          setArmsCrossOk(armsCrossNow);
        }
      }

      renderer.render(scene, camera);
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);

    const disposeAll = () => {
      if (disposed) return;
      disposed = true;
      pomniAbort.abort();
      cancelAnimationFrame(rafId);
      resizeObserver?.disconnect();
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', onContextRestored);
      pomniRig?.dispose();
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
  }, [triggerFlash]);

  const progressPct = Math.min(100, (meters / CIRCUS_TOTAL_METERS) * 100);
  const accuracyPct = totalObstacles > 0 ? Math.round((dodges / totalObstacles) * 100) : 100;

  return (
    <div
      className={`relative w-full ${
        fullscreenLayout ? 'h-full' : 'h-[72vh] min-h-[460px] rounded-2xl'
      } overflow-hidden bg-sky-400 text-white select-none`}
    >
      {/* 3D WebGL Viewport */}
      <div ref={mountRef} className="absolute inset-0 w-full h-full" />

      {/* Speed lines around edges during gameplay (extra intense during Human Cannon Flight!) */}
      {phase === 'PLAYING' && activeCue !== 'TIGHTROPE' && (
        <div
          aria-hidden="true"
          className={`pointer-events-none absolute inset-0 z-10 ${
            activeCue === 'CANNON_FLY' ? 'opacity-55' : 'opacity-28'
          }`}
          style={{
            background:
              'repeating-conic-gradient(from 0deg at 50% 50%, rgba(255,255,255,0.45) 0deg 1.1deg, transparent 1.1deg 13deg)',
            maskImage: 'radial-gradient(circle at center, transparent 54%, black 92%)',
            WebkitMaskImage: 'radial-gradient(circle at center, transparent 54%, black 92%)',
          }}
        />
      )}

      {/* Subtle feedback vignette / Cannon blast flash */}
      {flashKind !== 'none' && (
        <div
          aria-hidden="true"
          className={`pointer-events-none absolute inset-0 z-20 ${
            flashKind === 'boom'
              ? 'bg-amber-300/45 shadow-[inset_0_0_160px_rgba(249,115,22,0.95)]'
              : flashKind === 'bonk'
                ? 'shadow-[inset_0_0_120px_rgba(239,68,68,0.8)]'
                : 'shadow-[inset_0_0_90px_rgba(250,204,21,0.55)]'
          }`}
        />
      )}

      {/* TOP YOUTUBE KIDS / ESCAPIFY-STYLE PROGRESS BAR + DISTANCE METER */}
      {phase === 'PLAYING' && (
        <div className="pointer-events-none absolute inset-x-0 top-0 z-20 px-4 sm:px-8 pt-4 sm:pt-5">
          <div className="max-w-4xl mx-auto flex items-center gap-4">
            <div className="relative flex-1 h-5 sm:h-6 rounded-full bg-slate-900/65 border-[3px] border-blue-600 shadow-lg overflow-visible">
              <div
                className="h-full rounded-full bg-gradient-to-r from-yellow-300 via-amber-400 to-yellow-300 transition-[width] duration-150"
                style={{ width: `${progressPct}%` }}
              />
              <div
                className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-10 h-10 sm:w-12 sm:h-12 rounded-full bg-red-500 border-[3px] border-yellow-300 shadow-xl flex items-center justify-center transition-[left] duration-150"
                style={{ left: `${progressPct}%` }}
              >
                <Sparkles className="w-5 h-5 sm:w-6 sm:h-6 text-yellow-200" />
              </div>
              <div className="absolute -right-2 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full bg-blue-600 border-2 border-yellow-300 flex items-center justify-center shadow-lg">
                <Flag className="w-4 h-4 text-yellow-300 fill-yellow-300" />
              </div>
            </div>

            <div className="font-mono tabular-nums text-2xl sm:text-4xl font-black text-yellow-300 drop-shadow-[0_3px_0_rgba(15,23,42,0.95)] shrink-0">
              {meters}M
            </div>
          </div>
        </div>
      )}

      {/* SPECIAL SCENE BANNER (Rear 180° / Tightrope / Human Cannon) */}
      {phase === 'PLAYING' && specialBanner && (
        <div className="pointer-events-none absolute inset-x-0 top-20 sm:top-24 z-30 flex justify-center px-4">
          <div className="flex items-center gap-3 px-6 py-2.5 rounded-2xl bg-red-600 border-4 border-yellow-300 shadow-[0_7px_0_#7f1d1d]">
            <span className="font-display text-base sm:text-2xl font-black tracking-tight text-white">
              {specialBanner}
            </span>
          </div>
        </div>
      )}

      {/* TIGHTROPE LIVE BALANCE HUD ("BRAZOS EN CRUZ") */}
      {phase === 'PLAYING' && activeCue === 'TIGHTROPE' && (
        <div className="pointer-events-none absolute inset-x-0 bottom-10 sm:bottom-12 z-20 flex flex-col items-center gap-3 px-4">
          <div className="flex items-center gap-3 px-6 py-3 rounded-2xl bg-slate-950/80 border-2 border-yellow-300 backdrop-blur-md shadow-2xl">
            <MoveHorizontal className="w-8 h-8 text-yellow-300 shrink-0" />
            <div>
              <div className="font-display text-xl sm:text-2xl font-black text-yellow-300 leading-none">
                ¡BRAZOS EN CRUZ · EQUILIBRIO!
              </div>
              <div className="text-xs sm:text-sm text-slate-200 mt-1">
                {armsCrossOk
                  ? '¡Equilibrio perfecto en la cuerda!'
                  : 'Abre bien los brazos a los lados (o usa ← / →)'}
              </div>
            </div>
          </div>

          {/* Crisp Balance Bar */}
          <div className="w-72 sm:w-96 h-4 rounded-full bg-slate-900/80 border-2 border-white/25 relative overflow-hidden">
            {/* Green center safe zone */}
            <div className="absolute inset-y-0 left-[30%] right-[30%] bg-emerald-500/50" />
            {/* Live balance needle */}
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
          <div className="mt-2 px-5 py-2 rounded-xl bg-slate-950/80 border-2 border-amber-400 text-amber-300 font-display text-xl sm:text-2xl font-black">
            ¡ENCENDIENDO MECHA DEL CAÑÓN!
          </div>
        </div>
      )}

      {/* HUMAN CANNON FLIGHT PROMPT */}
      {phase === 'PLAYING' && activeCue === 'CANNON_FLY' && (
        <div className="pointer-events-none absolute inset-x-0 bottom-10 z-20 flex justify-center px-4">
          <div className="flex items-center gap-3 px-6 py-3 rounded-2xl bg-slate-950/80 border-2 border-amber-400 backdrop-blur-md">
            <Flame className="w-7 h-7 text-amber-400" />
            <div className="font-display text-xl sm:text-2xl font-black text-amber-300">
              ¡VUELA POR LOS AROS DORADOS!
            </div>
          </div>
        </div>
      )}

      {/* GIANT CENTER-UPPER ACTION SIGN (JUMP / DUCK / LEFT / RIGHT) */}
      {phase === 'PLAYING' &&
        (activeCue === 'JUMP' ||
          activeCue === 'DUCK' ||
          activeCue === 'LEFT' ||
          activeCue === 'RIGHT') && (
          <div className="pointer-events-none absolute inset-x-0 top-24 sm:top-28 z-20 flex justify-center px-4">
            <div
              className={`flex flex-col items-center justify-center px-7 py-3.5 rounded-2xl border-4 shadow-2xl backdrop-blur-sm ${
                activeCue === 'JUMP'
                  ? 'bg-sky-950/80 border-cyan-300 text-cyan-300'
                  : activeCue === 'DUCK'
                    ? 'bg-amber-950/80 border-yellow-300 text-yellow-300'
                    : 'bg-purple-950/80 border-fuchsia-300 text-fuchsia-200'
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
        <div className="pointer-events-none absolute inset-0 z-30 flex flex-col items-center justify-center bg-slate-950/40 backdrop-blur-[2px]">
          <div className="font-mono tabular-nums text-8xl sm:text-9xl font-black text-yellow-300 drop-shadow-[0_8px_0_#b91c1c]">
            {countdownNum}
          </div>
          <p className="mt-3 text-lg sm:text-2xl font-extrabold text-white drop-shadow">
            ¡Pomni Gigante te espera en la pista!
          </p>
        </div>
      )}

      {/* PRE-GAME BRIEFING OVERLAY */}
      {phase === 'READY' && (
        <div className="absolute inset-0 z-30 flex items-center justify-center p-4 sm:p-8 bg-slate-950/65 backdrop-blur-md">
          <div className="w-full max-w-2xl rounded-3xl bg-slate-900/95 border-2 border-yellow-400/50 p-6 sm:p-8 shadow-2xl space-y-5">
            <div className="space-y-1.5">
              <div className="text-xs font-semibold text-yellow-300 flex flex-wrap items-center gap-2">
                <span>1.ª Persona · 600 Metros</span>
                <span aria-hidden="true">·</span>
                <span>{pomniReady ? 'Jefe 3D Pomni listo' : 'Cargando Jefe 3D Pomni...'}</span>
              </div>
              <h1 className="font-display text-3xl sm:text-4xl font-black text-white [text-wrap:balance]">
                El Gran Circo Loco 3D
              </h1>
              <p className="text-sm sm:text-base text-slate-300 leading-relaxed">
                Pomni Gigante te espera al frente lanzando aros y tartas, con giros 180° sorpresa atrás, <strong>equilibrio en la cuerda floja con brazos en cruz</strong> y <strong>lanzamiento final en cañón humano</strong>.
              </p>
            </div>

            {/* Interactive vs YouTube Video Auto-Pilot Mode */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setPlayMode('youtube-auto')}
                className={`flex items-center gap-3 px-4 py-3 rounded-xl border text-left transition-colors cursor-pointer ${
                  playMode === 'youtube-auto'
                    ? 'bg-yellow-400/15 border-yellow-300 text-white'
                    : 'bg-slate-950/60 border-white/10 text-slate-300 hover:border-white/25'
                }`}
              >
                <Video className="w-5 h-5 text-yellow-300 shrink-0" />
                <div className="min-w-0">
                  <div className="text-sm font-bold whitespace-nowrap">Modo Vídeo / YouTube</div>
                  <div className="text-xs text-slate-400 truncate">Piloto automático perfecto en 1.ª persona</div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => setPlayMode('interactive')}
                className={`flex items-center gap-3 px-4 py-3 rounded-xl border text-left transition-colors cursor-pointer ${
                  playMode === 'interactive'
                    ? 'bg-cyan-500/15 border-cyan-400 text-white'
                    : 'bg-slate-950/60 border-white/10 text-slate-300 hover:border-white/25'
                }`}
              >
                <Sparkles className="w-5 h-5 text-cyan-400 shrink-0" />
                <div className="min-w-0">
                  <div className="text-sm font-bold whitespace-nowrap">Interactivo (Cámara/Teclado)</div>
                  <div className="text-xs text-slate-400 truncate">Salta, brazos en cruz y vuela por aros</div>
                </div>
              </button>
            </div>

            {/* Voice toggle + Direct Scene Preview Buttons */}
            <div className="flex flex-wrap items-center justify-between gap-2.5 pt-2 border-t border-white/10">
              <button
                type="button"
                onClick={() => setVoiceEnabled((v) => !v)}
                className="inline-flex items-center gap-2 px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-slate-200 cursor-pointer whitespace-nowrap"
              >
                {voiceEnabled ? <Volume2 className="w-4 h-4 text-emerald-400" /> : <VolumeX className="w-4 h-4 text-slate-400" />}
                <span>{voiceEnabled ? 'Voz ON' : 'Voz OFF'}</span>
              </button>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => startCircusRun(18)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-bold text-rose-300 cursor-pointer whitespace-nowrap"
                >
                  <Eye className="w-3.5 h-3.5" />
                  <span>Giro 180°</span>
                </button>
                <button
                  type="button"
                  onClick={() => startCircusRun(34)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-bold text-yellow-300 cursor-pointer whitespace-nowrap"
                >
                  <MoveHorizontal className="w-3.5 h-3.5" />
                  <span>Cuerda Floja</span>
                </button>
                <button
                  type="button"
                  onClick={() => startCircusRun(69)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-bold text-amber-300 cursor-pointer whitespace-nowrap"
                >
                  <Flame className="w-3.5 h-3.5" />
                  <span>Cañón Humano</span>
                </button>
              </div>
            </div>

            <button
              type="button"
              onClick={() => startCircusRun(0)}
              className="w-full py-4 px-6 rounded-2xl bg-yellow-400 hover:bg-yellow-300 text-slate-950 font-display text-lg font-black flex items-center justify-center gap-2.5 transition-colors cursor-pointer shadow-lg"
            >
              <Play className="w-5 h-5 fill-current" />
              <span>¡Empezar Gran Circo (600M)!</span>
            </button>
          </div>
        </div>
      )}

      {/* FINISH SCREEN */}
      {phase === 'FINISHED' && (
        <div className="absolute inset-0 z-30 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-md">
          <div className="w-full max-w-md rounded-3xl bg-slate-900 border-2 border-yellow-400/60 p-6 sm:p-8 shadow-2xl space-y-6 text-center">
            <div className="space-y-1">
              <div className="text-xs font-semibold text-yellow-300">¡600 Metros Completados!</div>
              <h2 className="font-display text-3xl sm:text-4xl font-black text-white">
                ¡Circo Superado!
              </h2>
            </div>

            <div className="grid grid-cols-3 gap-3 py-4 border-y border-white/10">
              <div>
                <div className="text-xs text-slate-400">Retos</div>
                <div className="font-mono tabular-nums text-2xl sm:text-3xl font-bold text-yellow-300 mt-1">
                  {dodges}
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
                <div className="font-mono tabular-nums text-2xl sm:text-3xl font-bold text-white mt-1">
                  x{combo}
                </div>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row gap-3">
              <button
                type="button"
                onClick={() => startCircusRun(0)}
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
                Cambiar Modo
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
