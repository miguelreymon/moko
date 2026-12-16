import { useCallback, useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Eye,
  Flag,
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
type CircusCue = 'NONE' | 'JUMP' | 'DUCK' | 'LEFT' | 'RIGHT' | 'LOOK_BACK';

const CIRCUS_DURATION_SEC = 75;
const CIRCUS_TOTAL_METERS = 500;
const LANE_X = [-2.5, 0, 2.5] as const;

// Two scripted 180-degree rear-camera reveal windows (in seconds)
const REAR_LOOK_EVENTS = [
  {
    id: 'unicycle-clown',
    startSec: 20.5,
    endSec: 24.1,
    kind: 'clown' as const,
    banner: '¡MIRA ATRÁS! · ¡OTRO PAYASO EN MONOCICLO!',
    voice: '¡Ojo! ¡Mira atrás! ¡Un payaso en monociclo te sigue!',
  },
  {
    id: 'giant-ball',
    startSec: 46.5,
    endSec: 50.1,
    kind: 'cannonball' as const,
    banner: '¡MIRA ATRÁS! · ¡BOLA GIGANTE DE CIRCO!',
    voice: '¡Cuidado atrás! ¡Una bola gigante de circo! ¡Corre más rápido!',
  },
];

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

  const [meters, setMeters] = useState(0);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [dodges, setDodges] = useState(0);
  const [totalObstacles, setTotalObstacles] = useState(0);
  const [combo, setCombo] = useState(0);
  const [activeCue, setActiveCue] = useState<CircusCue>('NONE');
  const [rearBanner, setRearBanner] = useState<string | null>(null);
  const [flashKind, setFlashKind] = useState<'none' | 'good' | 'bonk'>('none');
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
  const lastJumpSeqRef = useRef<number | null>(null);
  const triggeredRearEventsRef = useRef<Set<string>>(new Set());

  phaseRef.current = phase;
  playModeRef.current = playMode;
  externalPausedRef.current = externalPaused;
  if (telemetryP1) telemetryP1Ref.current = telemetryP1;
  onGameStateRef.current = onGameStateChange;

  const triggerFlash = useCallback((kind: 'good' | 'bonk', ms = 210) => {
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
    triggeredRearEventsRef.current = new Set();

    setElapsedSec(startSec);
    setMeters(Math.round((startSec / CIRCUS_DURATION_SEC) * CIRCUS_TOTAL_METERS));
    setDodges(0);
    setTotalObstacles(0);
    setCombo(0);
    setActiveCue('NONE');
    setRearBanner(null);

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
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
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
  // Main Three.js 1st-Person Circus Loop (with Front Boss + 180° Rear Reveals)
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

    // Bright joyful Big Top interior sky/fog
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x38bdf8);
    scene.fog = new THREE.Fog(0xfef3c7, 46, 115);

    const camera = new THREE.PerspectiveCamera(rawW / rawH < 1 ? 76 : 66, rawW / rawH, 0.12, 160);
    camera.position.set(0, 1.72, 0);

    const hemiLight = new THREE.HemisphereLight(0xfffbeb, 0xf59e0b, 1.55);
    scene.add(hemiLight);

    const sunLight = new THREE.DirectionalLight(0xffffff, 1.85);
    sunLight.position.set(12, 26, 14);
    scene.add(sunLight);

    const world: CircusWorld = buildCircusWorld(lowMemoryTv);
    scene.add(world.root);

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
    let currentLookBackYaw = 0; // 0 = forward at giant clown, Math.PI = 180° rear surprise!

    let throwTimer = 1.4;
    let throwWaveIdx = 0;
    let bossThrowAnimL = 0;
    let bossThrowAnimR = 0;
    let lastSpokenObsId = -1;

    const _lookDir = new THREE.Vector3();
    const _lookTarget = new THREE.Vector3();

    const clearAllObstacles = () => {
      for (const o of world.obstacles) {
        o.active = false;
        o.root.visible = false;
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
          world.finishArch.visible = false;
          world.rearChaser.root.visible = false;
          laneIdx = 1;
          laneX = 0;
          jumpY = 0;
          jumpVy = 0;
          duckTimer = 0;
          currentLookBackYaw = 0;
          throwTimer = 1.1;
          audioRef.current?.startMusic();
          audioRef.current?.playClownHonk();
          audioRef.current?.speak('¡A correr! ¡Esquiva lo que lanza el gran payaso!', true);
        } else if (remain < lastCountdownBeepRef.current) {
          lastCountdownBeepRef.current = remain;
          setCountdownNum(remain);
          soundFx.playUpcoming();
        }
      }

      // Idle showcase preview before starting
      if (phaseRef.current !== 'PLAYING') {
        runCycle += dt * 3.0;
        const totalSpan = world.tentChunks.length * world.chunkLength;
        for (const chunk of world.tentChunks) {
          chunk.position.z += 9 * dt;
          if (chunk.position.z > world.chunkLength) chunk.position.z -= totalSpan;
        }
        // Giant front clown bounces cheerfully in front of camera!
        world.frontBossClown.root.position.set(0, Math.abs(Math.sin(runCycle * 1.4)) * 0.45, -36);
        world.frontBossClown.head.rotation.z = Math.sin(runCycle) * 0.14;
        world.frontBossClown.leftArm.rotation.x = Math.sin(runCycle * 2) * 0.45;
        world.frontBossClown.rightArm.rotation.x = -Math.sin(runCycle * 2) * 0.45;

        camera.position.set(Math.sin(runCycle * 0.5) * 0.4, 1.85, 0);
        camera.lookAt(0, 4.2, -36);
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
        setRearBanner(null);
        audioRef.current?.stopMusic();
        audioRef.current?.playVictoryFanfare();
        audioRef.current?.speak('¡Bravo! ¡Has superado el Gran Circo Loco!', true);
        world.spawnConfetti(0, 2.5, -3, 36);
        if (!recordedFinishRef.current) {
          recordedFinishRef.current = true;
          recordMokoGameResult({
            game: 'circus-run-3d',
            score: dodgesRef.current * 20,
            playerCount: 1,
          });
        }
        renderer.render(scene, camera);
        rafId = requestAnimationFrame(tick);
        return;
      }

      // Process player inputs (Keyboard + Live Mobile Telemetry)
      laneCooldown = Math.max(0, laneCooldown - dt);
      while (manualQueueRef.current.length > 0) {
        const act = manualQueueRef.current.shift()!;
        if (act === 'JUMP' && jumpY <= 0.06) {
          jumpVy = 11.2;
          audioRef.current?.playJumpBoing();
        } else if (act === 'DUCK') {
          duckTimer = 0.85;
        } else if (act === 'LEFT') {
          laneIdx = Math.max(0, laneIdx - 1) as 0 | 1 | 2;
        } else if (act === 'RIGHT') {
          laneIdx = Math.min(2, laneIdx + 1) as 0 | 1 | 2;
        }
      }

      const isAuto = playModeRef.current === 'youtube-auto';
      if (!isAuto) {
        const pkt = telemetryP1Ref.current;
        if (pkt && pkt.activeActions) {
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
          if (pkt.activeActions.includes('DUCK')) {
            duckTimer = Math.max(duckTimer, 0.55);
          }
        }
      }

      // Vertical physics & lane smoothing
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

      // Check if we are in one of the dramatic 180° Rear-Camera Surprise Moments!
      const activeRearEv = REAR_LOOK_EVENTS.find(
        (ev) => elapsed >= ev.startSec && elapsed <= ev.endSec,
      );
      const nearRearEv = REAR_LOOK_EVENTS.some(
        (ev) => elapsed >= ev.startSec - 2.3 && elapsed <= ev.endSec + 0.4,
      );

      if (activeRearEv && !triggeredRearEventsRef.current.has(activeRearEv.id)) {
        triggeredRearEventsRef.current.add(activeRearEv.id);
        clearAllObstacles();
        laneIdx = 1;
        audioRef.current?.playCameraWhip();
        audioRef.current?.playClownHonk();
        audioRef.current?.speak(activeRearEv.voice, true);
        setRearBanner(activeRearEv.banner);
      } else if (!activeRearEv) {
        setRearBanner((cur) => (cur ? null : cur));
      }

      // Scroll the Big Top Circus tent smoothly!
      const runSpeed = elapsed > 50 ? 25 : 20.5;
      runCycle += dt * (elapsed > 50 ? 14 : 11.5);
      const totalSpan = world.tentChunks.length * world.chunkLength;
      for (const chunk of world.tentChunks) {
        chunk.position.z += runSpeed * dt;
        if (chunk.position.z > world.chunkLength) chunk.position.z -= totalSpan;
      }

      // Animate Giant Front Boss Clown (ALWAYS visible ahead when looking forward!)
      const finalSprint = elapsed > CIRCUS_DURATION_SEC - 4.0;
      world.frontBossClown.root.visible = !finalSprint;
      world.frontBossClown.root.position.set(
        Math.sin(elapsed * 1.4) * 1.8,
        Math.abs(Math.sin(elapsed * 4.5)) * 0.55,
        -38,
      );
      world.frontBossClown.head.rotation.z = Math.sin(elapsed * 3.1) * 0.14;
      world.frontBossClown.head.rotation.y = Math.sin(elapsed * 1.9) * 0.2;
      world.frontBossClown.leftArm.rotation.x = -bossThrowAnimL * 1.65 + Math.sin(elapsed * 4) * 0.25;
      world.frontBossClown.rightArm.rotation.x = -bossThrowAnimR * 1.65 - Math.sin(elapsed * 4) * 0.25;

      // Animate Rear Chaser (Second Unicycle Clown OR Giant Rolling Circus Ball!)
      if (activeRearEv) {
        world.rearChaser.root.visible = true;
        const localT = (elapsed - activeRearEv.startSec) / (activeRearEv.endSec - activeRearEv.startSec);
        const isBall = activeRearEv.kind === 'cannonball';
        world.rearChaser.clownGroup.visible = !isBall;
        world.rearChaser.cannonballGroup.visible = isBall;

        // Gets dramatically close behind your heels (+6m -> +3.8m -> +6m)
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

      // Spawn Obstacles thrown by the Giant Front Clown (paused during 180° Rear Reveals!)
      throwTimer -= dt;
      if (!nearRearEv && throwTimer <= 0 && elapsed < CIRCUS_DURATION_SEC - 3.6) {
        throwTimer = elapsed > 50 ? 2.15 : 2.75;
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
          slot.speed = elapsed > 50 ? 26 : 21.5;

          if (kind === 'circus-ball' || kind === 'cream-pie') {
            // Pick center or side lane so player dodges left or right cleanly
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

      // Update active obstacles & auto-pilot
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

        // Auto-Pilot (YouTube Kids Video Mode) executes every dodge smoothly on beat!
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

        // Resolve obstacle as it crosses player Z=0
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

      // Finish Arch zooms in at final 3.5 seconds!
      if (finalSprint) {
        world.finishArch.visible = true;
        world.finishArch.position.set(0, 0, -(CIRCUS_DURATION_SEC - elapsed) * 20);
      }

      // Determine active center cue + optional voice prompt
      let nextCue: CircusCue = 'NONE';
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

      // Smooth 1st-Person Camera with 180° Whip-Turn for Rear Surprises!
      const wantRearYaw = activeRearEv ? Math.PI : 0;
      currentLookBackYaw = THREE.MathUtils.damp(currentLookBackYaw, wantRearYaw, 8.5, dt);

      const eyeY =
        duckTimer > 0
          ? 0.72
          : 1.72 + jumpY + Math.abs(Math.sin(runCycle)) * 0.11;

      camera.position.set(laneX, eyeY, 0);
      if (cameraShake > 0.005) {
        camera.position.x += (Math.random() - 0.5) * cameraShake * 0.35;
        camera.position.y += (Math.random() - 0.5) * cameraShake * 0.35;
      }

      // Compute forward/rear look vector smoothly rotating 180° around Y!
      _lookDir.set(Math.sin(currentLookBackYaw), 0, -Math.cos(currentLookBackYaw));
      const lookPitchY = activeRearEv ? 2.15 : 2.35;
      _lookTarget.set(
        camera.position.x * 0.4 + _lookDir.x * 24,
        lookPitchY,
        _lookDir.z * 24,
      );
      camera.lookAt(_lookTarget);

      // Subtle dynamic strafe tilt when looking forward
      if (!activeRearEv) {
        camera.rotation.z = -(laneX - LANE_X[laneIdx]) * 0.055;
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
      }

      renderer.render(scene, camera);
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);

    const disposeAll = () => {
      if (disposed) return;
      disposed = true;
      cancelAnimationFrame(rafId);
      resizeObserver?.disconnect();
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', onContextRestored);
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

      {/* Speed lines around edges during gameplay */}
      {phase === 'PLAYING' && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 z-10 opacity-30"
          style={{
            background:
              'repeating-conic-gradient(from 0deg at 50% 50%, rgba(255,255,255,0.4) 0deg 1deg, transparent 1deg 14deg)',
            maskImage: 'radial-gradient(circle at center, transparent 58%, black 94%)',
            WebkitMaskImage: 'radial-gradient(circle at center, transparent 58%, black 94%)',
          }}
        />
      )}

      {/* Subtle feedback vignette */}
      {flashKind !== 'none' && (
        <div
          aria-hidden="true"
          className={`pointer-events-none absolute inset-0 z-20 ${
            flashKind === 'bonk'
              ? 'shadow-[inset_0_0_120px_rgba(239,68,68,0.8)]'
              : 'shadow-[inset_0_0_90px_rgba(250,204,21,0.55)]'
          }`}
        />
      )}

      {/* TOP YOUTUBE KIDS / ESCAPIFY-STYLE PROGRESS BAR + DISTANCE METER */}
      {phase === 'PLAYING' && (
        <div className="pointer-events-none absolute inset-x-0 top-0 z-20 px-4 sm:px-8 pt-4 sm:pt-5">
          <div className="max-w-4xl mx-auto flex items-center gap-4">
            {/* Progress Track with Runner Marker & Finish Flag */}
            <div className="relative flex-1 h-5 sm:h-6 rounded-full bg-slate-900/65 border-[3px] border-blue-600 shadow-lg overflow-visible">
              <div
                className="h-full rounded-full bg-gradient-to-r from-yellow-300 via-amber-400 to-yellow-300 transition-[width] duration-150"
                style={{ width: `${progressPct}%` }}
              />
              {/* Animated Circus Runner Avatar Marker */}
              <div
                className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-10 h-10 sm:w-12 sm:h-12 rounded-full bg-red-500 border-[3px] border-yellow-300 shadow-xl flex items-center justify-center transition-[left] duration-150"
                style={{ left: `${progressPct}%` }}
              >
                <Sparkles className="w-5 h-5 sm:w-6 sm:h-6 text-yellow-200" />
              </div>
              {/* Finish Flag */}
              <div className="absolute -right-2 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full bg-blue-600 border-2 border-yellow-300 flex items-center justify-center shadow-lg">
                <Flag className="w-4 h-4 text-yellow-300 fill-yellow-300" />
              </div>
            </div>

            {/* Big Crisp Distance Meter (e.g. 245M) */}
            <div className="font-mono tabular-nums text-2xl sm:text-4xl font-black text-yellow-300 drop-shadow-[0_3px_0_rgba(15,23,42,0.95)] shrink-0">
              {meters}M
            </div>
          </div>
        </div>
      )}

      {/* DRAMATIC 180° REAR-CAMERA REVEAL BANNER */}
      {phase === 'PLAYING' && rearBanner && (
        <div className="pointer-events-none absolute inset-x-0 top-20 sm:top-24 z-30 flex justify-center px-4">
          <div className="flex items-center gap-3 px-6 py-3 rounded-2xl bg-red-600 border-4 border-yellow-300 shadow-[0_8px_0_#7f1d1d] animate-bounce">
            <Eye className="w-7 h-7 text-yellow-200 shrink-0" />
            <span className="font-display text-lg sm:text-2xl font-black tracking-tight text-white">
              {rearBanner}
            </span>
          </div>
        </div>
      )}

      {/* GIANT CENTER-UPPER ACTION SIGN (Escapify style — readable across the living room!) */}
      {phase === 'PLAYING' && activeCue !== 'NONE' && activeCue !== 'LOOK_BACK' && (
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
            ¡El Gran Payaso está listo!
          </p>
        </div>
      )}

      {/* PRE-GAME BRIEFING OVERLAY */}
      {phase === 'READY' && (
        <div className="absolute inset-0 z-30 flex items-center justify-center p-4 sm:p-8 bg-slate-950/65 backdrop-blur-md">
          <div className="w-full max-w-xl rounded-3xl bg-slate-900/95 border-2 border-yellow-400/50 p-6 sm:p-8 shadow-2xl space-y-6">
            <div className="space-y-2">
              <div className="text-xs font-semibold text-yellow-300 flex items-center gap-2">
                <span>1.ª Persona · 500 Metros</span>
                <span aria-hidden="true">·</span>
                <span>Payaso Delante + Giros 180° Atrás</span>
              </div>
              <h1 className="font-display text-3xl sm:text-4xl font-black text-white [text-wrap:balance]">
                El Gran Circo Loco 3D
              </h1>
              <p className="text-sm sm:text-base text-slate-300 leading-relaxed">
                El Gran Payaso te lanza aros de fuego, pelotas gigantes y tartas de frente… ¡y en mitad de la carrera la cámara gira 180° para descubrir quién viene detrás!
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
                  <div className="text-xs text-slate-400 truncate">Salta, agáchate y esquiva de verdad</div>
                </div>
              </button>
            </div>

            {/* Voice toggle + Instant Rear-Cam Preview button */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-1 border-t border-white/10">
              <button
                type="button"
                onClick={() => setVoiceEnabled((v) => !v)}
                className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-slate-200 cursor-pointer whitespace-nowrap"
              >
                {voiceEnabled ? <Volume2 className="w-4 h-4 text-emerald-400" /> : <VolumeX className="w-4 h-4 text-slate-400" />}
                <span>{voiceEnabled ? 'Voz narradora ON' : 'Voz narradora OFF'}</span>
              </button>

              <button
                type="button"
                onClick={() => startCircusRun(18)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-red-600/80 hover:bg-red-500 text-xs font-bold text-white cursor-pointer whitespace-nowrap"
              >
                <Eye className="w-4 h-4" />
                <span>Probar Giro 180° Atrás</span>
              </button>
            </div>

            <button
              type="button"
              onClick={() => startCircusRun(0)}
              className="w-full py-4 px-6 rounded-2xl bg-yellow-400 hover:bg-yellow-300 text-slate-950 font-display text-lg font-black flex items-center justify-center gap-2.5 transition-colors cursor-pointer shadow-lg"
            >
              <Play className="w-5 h-5 fill-current" />
              <span>¡Empezar Gran Circo (500M)!</span>
            </button>
          </div>
        </div>
      )}

      {/* FINISH SCREEN */}
      {phase === 'FINISHED' && (
        <div className="absolute inset-0 z-30 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-md">
          <div className="w-full max-w-md rounded-3xl bg-slate-900 border-2 border-yellow-400/60 p-6 sm:p-8 shadow-2xl space-y-6 text-center">
            <div className="space-y-1">
              <div className="text-xs font-semibold text-yellow-300">¡500 Metros Completados!</div>
              <h2 className="font-display text-3xl sm:text-4xl font-black text-white">
                ¡Circo Superado!
              </h2>
            </div>

            <div className="grid grid-cols-3 gap-3 py-4 border-y border-white/10">
              <div>
                <div className="text-xs text-slate-400">Esquivas</div>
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
