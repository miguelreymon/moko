import { useCallback, useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Flame,
  Footprints,
  Play,
  RotateCcw,
  Shield,
  Video,
  Volume2,
  VolumeX,
  Zap,
} from 'lucide-react';
import { soundFx } from '../audio/soundEffects';
import { useRemoteGameCommands } from '../hooks/useRemoteGameCommands';
import { ActionFitAudioEngine } from '../three/actionFitCity/actionAudio';
import {
  buildActionCityWorld,
  type ActionCityWorld,
} from '../three/actionFitCity/actionCityScene';
import {
  ACTION_CUE_UI,
  ACTION_FIT_TIMELINE,
  ACTION_FIT_TOTAL_DURATION_SEC,
  formatMmSs,
  getSceneAtTime,
  type ActionCueKind,
  type ActionSceneId,
} from '../three/actionFitCity/actionDirector';
import {
  loadCityAssetLibrary,
  type CityAssetLibrary,
} from '../three/citySpeedRun/cityAssets';
import type { GameStateSnapshot, TelemetryPacket } from '../types/game';
import { registerMemoryCleanup } from '../utils/memoryCleanup';
import { recordMokoGameResult } from '../utils/mokoProgress';
import { liveTelemetryBus } from '../utils/telemetryBus';
import {
  computeCappedRenderSize,
  createSafeWebGLRenderer,
  getThreeRenderConfig,
} from '../utils/tvPerformance';

interface ActionFitCityGameProps {
  telemetryP1: TelemetryPacket | null;
  telemetryP2?: TelemetryPacket | null;
  playerCount: 1 | 2;
  onPlayerCountChange: (count: 1 | 2) => void;
  onGameStateChange?: (snapshot: GameStateSnapshot) => void;
  externalPaused?: boolean;
  fullscreenLayout?: boolean;
}

type MissionPhase = 'READY' | 'COUNTDOWN' | 'PLAYING' | 'FINISHED';
type PlayMode = 'interactive' | 'youtube-auto';

interface ManualInputEvent {
  action: 'JUMP' | 'SQUAT' | 'LEFT' | 'RIGHT' | 'PUNCH';
}

const LANE_X = [-2.55, 0, 2.55] as const;

export function ActionFitCityGame({
  telemetryP1,
  onGameStateChange,
  externalPaused = false,
  fullscreenLayout = false,
}: ActionFitCityGameProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);

  const [assetsReady, setAssetsReady] = useState(false);
  const [loadPct, setLoadPct] = useState(0);
  const [phase, setPhase] = useState<MissionPhase>('READY');
  const [playMode, setPlayMode] = useState<PlayMode>('interactive');
  const [voiceEnabled, setVoiceEnabled] = useState(true);
  const [countdownNum, setCountdownNum] = useState(3);

  // Live HUD state (pushed at ~12Hz to avoid React churn in 60fps loop)
  const [elapsedSec, setElapsedSec] = useState(0);
  const [sceneId, setSceneId] = useState<ActionSceneId>('sprint-warmup');
  const [activeCue, setActiveCue] = useState<ActionCueKind>('NONE');
  const [kcal, setKcal] = useState(0);
  const [dodges, setDodges] = useState(0);
  const [totalEvents, setTotalEvents] = useState(0);
  const [combo, setCombo] = useState(0);
  const [maxCombo, setMaxCombo] = useState(0);
  const [speedLinesActive, setSpeedLinesActive] = useState(false);
  const [flashKind, setFlashKind] = useState<'none' | 'hit' | 'success' | 'alert'>('none');
  const [chapterBanner, setChapterBanner] = useState<string | null>(null);
  const [contextLost, setContextLost] = useState(false);
  const [webglError, setWebglError] = useState<string | null>(null);

  const phaseRef = useRef<MissionPhase>('READY');
  const playModeRef = useRef<PlayMode>(playMode);
  const externalPausedRef = useRef(externalPaused);
  const telemetryP1Ref = useRef<TelemetryPacket | null>(
    telemetryP1 ?? liveTelemetryBus.getLatest(1),
  );
  const onGameStateRef = useRef(onGameStateChange);
  const audioRef = useRef<ActionFitAudioEngine | null>(null);
  const manualQueueRef = useRef<ManualInputEvent[]>([]);
  const lastJumpSeqRef = useRef<number | null>(null);

  // Mission runtime refs
  const missionElapsedRef = useRef(0);
  const countdownStartPerfRef = useRef(0);
  const lastCountdownBeepRef = useRef(4);
  const kcalRef = useRef(0);
  const dodgesRef = useRef(0);
  const totalEventsRef = useRef(0);
  const comboRef = useRef(0);
  const maxComboRef = useRef(0);
  const recordedFinishRef = useRef(false);
  const startAtSecRef = useRef(0);

  phaseRef.current = phase;
  playModeRef.current = playMode;
  externalPausedRef.current = externalPaused;
  if (telemetryP1) telemetryP1Ref.current = telemetryP1;
  onGameStateRef.current = onGameStateChange;

  const triggerFlash = useCallback((kind: 'hit' | 'success' | 'alert', ms = 220) => {
    setFlashKind(kind);
    window.setTimeout(() => {
      setFlashKind((cur) => (cur === kind ? 'none' : cur));
    }, ms);
  }, []);

  const showBanner = useCallback((text: string, ms = 2600) => {
    setChapterBanner(text);
    window.setTimeout(() => {
      setChapterBanner((cur) => (cur === text ? null : cur));
    }, ms);
  }, []);

  // Sync mute & voice settings with ActionFitAudioEngine
  useEffect(() => {
    const engine = new ActionFitAudioEngine();
    engine.setMuted(soundFx.isMuted());
    engine.setVoiceEnabled(voiceEnabled);
    audioRef.current = engine;
    const unsubMute = soundFx.onMuteChange((m) => {
      engine.setMuted(m);
    });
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
      audioRef.current?.setIntensity('idle');
    } else if (phase === 'PLAYING') {
      const seg = getSceneAtTime(missionElapsedRef.current);
      audioRef.current?.setIntensity(seg.intensity);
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
          manualQueueRef.current.push({ action: 'JUMP' });
        }
        lastJumpSeqRef.current = pkt.jumpSeq;
      }
    });
  }, []);

  const startMission = useCallback(
    (startSec = 0) => {
      if (!assetsReady) return;
      audioRef.current?.unlock();
      startAtSecRef.current = startSec;
      missionElapsedRef.current = startSec;
      kcalRef.current = 0;
      dodgesRef.current = 0;
      totalEventsRef.current = 0;
      comboRef.current = 0;
      maxComboRef.current = 0;
      recordedFinishRef.current = false;
      manualQueueRef.current = [];

      setElapsedSec(startSec);
      setSceneId(getSceneAtTime(startSec).id);
      setKcal(0);
      setDodges(0);
      setTotalEvents(0);
      setCombo(0);
      setMaxCombo(0);
      setActiveCue('NONE');
      setSpeedLinesActive(false);

      countdownStartPerfRef.current = performance.now();
      lastCountdownBeepRef.current = 4;
      setCountdownNum(3);
      phaseRef.current = 'COUNTDOWN';
      setPhase('COUNTDOWN');
      audioRef.current?.speak('Prepárate. Tres, dos, uno.', true);
    },
    [assetsReady],
  );

  // Remote commands from Mobile Controller
  useRemoteGameCommands({
    onStartGame: () => {
      if (phaseRef.current === 'READY' || phaseRef.current === 'FINISHED') {
        startMission(0);
      }
    },
  });

  // Keyboard controls for desktop / testing
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat) return;
      if (e.code === 'Enter' && (phaseRef.current === 'READY' || phaseRef.current === 'FINISHED')) {
        e.preventDefault();
        startMission(0);
        return;
      }
      if (phaseRef.current !== 'PLAYING' || externalPausedRef.current) return;

      if (e.code === 'Space' || e.code === 'ArrowUp' || e.code === 'KeyW') {
        e.preventDefault();
        manualQueueRef.current.push({ action: 'JUMP' });
      } else if (e.code === 'ArrowDown' || e.code === 'KeyS') {
        e.preventDefault();
        manualQueueRef.current.push({ action: 'SQUAT' });
      } else if (e.code === 'ArrowLeft' || e.code === 'KeyA') {
        e.preventDefault();
        manualQueueRef.current.push({ action: 'LEFT' });
      } else if (e.code === 'ArrowRight' || e.code === 'KeyD') {
        e.preventDefault();
        manualQueueRef.current.push({ action: 'RIGHT' });
      } else if (e.code === 'KeyF' || e.code === 'KeyJ' || e.code === 'KeyK') {
        e.preventDefault();
        manualQueueRef.current.push({ action: 'PUNCH' });
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [startMission]);

  // Publish state snapshot to TV / Mobile Controller
  useEffect(() => {
    onGameStateRef.current?.({
      game: 'action-fit-city',
      status: phase,
      countdownSec: phase === 'COUNTDOWN' ? countdownNum : undefined,
      jumps: dodges,
      remainingSec: Math.max(0, Math.ceil(ACTION_FIT_TOTAL_DURATION_SEC - elapsedSec)),
      durationSec: ACTION_FIT_TOTAL_DURATION_SEC,
      playerCount: 1,
      playMode,
    });
  }, [phase, countdownNum, dodges, elapsedSec, playMode]);

  // ---------------------------------------------------------------------------
  // Main Three.js Scene & Cinematic HIIT Loop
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
    renderer.toneMapping = cfg.useACES ? THREE.ACESFilmicToneMapping : THREE.NoToneMapping;
    renderer.shadowMap.enabled = false; // Fast crisp performance for Smart TVs

    const rawW = Math.max(container.clientWidth, 320);
    const rawH = Math.max(container.clientHeight, 240);
    const initSize = computeCappedRenderSize(rawW, rawH, cfg.maxInternalWidth, cfg.maxInternalHeight);
    renderer.setSize(initSize.width, initSize.height, false);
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

    // Dusk Action-Movie Atmosphere (warm sunset amber + deep indigo skyline)
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x1e293b);
    scene.fog = new THREE.FogExp2(0x1e293b, 0.0115);

    const camera = new THREE.PerspectiveCamera(rawW / rawH < 1 ? 78 : 68, rawW / rawH, 0.12, 220);
    camera.position.set(0, 1.72, 0);

    const hemiLight = new THREE.HemisphereLight(0xfdba74, 0x1e293b, 1.45);
    scene.add(hemiLight);

    const sunLight = new THREE.DirectionalLight(0xffedd5, 1.95);
    sunLight.position.set(18, 28, 12);
    scene.add(sunLight);

    // Dramatic pursuit siren lights (activated in Scene 6 Final Escape)
    const sirenRed = new THREE.PointLight(0xef4444, 0, 26);
    sirenRed.position.set(-4, 3.2, 3);
    const sirenBlue = new THREE.PointLight(0x06b6d4, 0, 26);
    sirenBlue.position.set(4, 3.2, 3);
    scene.add(sirenRed, sirenBlue);

    const applyResize = (w: number, h: number) => {
      const sw = Math.max(w, 320);
      const sh = Math.max(h, 240);
      camera.aspect = sw / sh;
      camera.updateProjectionMatrix();
      const sized = computeCappedRenderSize(sw, sh, cfg.maxInternalWidth, cfg.maxInternalHeight);
      renderer.setSize(sized.width, sized.height, false);
    };

    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver((entries) => {
        for (const e of entries) {
          applyResize(e.contentRect.width, e.contentRect.height);
        }
      });
      resizeObserver.observe(container);
    }

    const abortController = new AbortController();
    let cityAssets: CityAssetLibrary | null = null;
    let world: ActionCityWorld | null = null;

    // Runtime physical & director state (zero React allocations inside loop)
    let disposed = false;
    let rafId = 0;
    let prevPerf = performance.now();
    let lastHudPushPerf = 0;
    let lastSceneId: ActionSceneId | null = null;

    // Player physical state
    let laneIdx: 0 | 1 | 2 = 1;
    let laneX = 0;
    let jumpY = 0;
    let jumpVy = 0;
    let squatTimer = 0;
    let punchTimerL = 0;
    let punchTimerR = 0;
    let punchAlternator = 0;
    let fastFeetHopTimer = 0;
    let fastFeetStepIdx = 0;
    let laneCooldown = 0;
    let punchCooldown = 0;
    let cameraShake = 0;
    let runPhase = 0;

    // Scene-specific timers
    let obstacleSpawnTimer = 1.6;
    let obstacleWaveIdx = 0;
    let burstTimer = 0.8;
    let burstSweepDir = 1;
    let burstSweepActive = false;
    let burstSweepProgress = 0;
    let burstResolved = false;
    let muzzleFlashTimer = 0;

    let droneAttackTimer = 1.6;
    let droneAttackIdx = 0;
    let droneLaserMode: 'none' | 'horizontal-squat' | 'vertical-left' | 'vertical-right' = 'none';
    let droneLaserZ = -18;
    let droneLaserResolved = false;

    let miniDroneSpawnTimer = 0.9;
    let miniDroneWaveIdx = 0;

    // Scratch vectors
    const _camGoalPos = new THREE.Vector3(0, 1.72, 0);
    const _camGoalLook = new THREE.Vector3(0, 1.55, -24);
    const _camCurrLook = new THREE.Vector3(0, 1.55, -24);
    const _gunWorldPos = new THREE.Vector3();
    const _impactPos = new THREE.Vector3();

    const registerDodge = (good: boolean) => {
      totalEventsRef.current += 1;
      if (good) {
        dodgesRef.current += 1;
        comboRef.current += 1;
        if (comboRef.current > maxComboRef.current) {
          maxComboRef.current = comboRef.current;
        }
        kcalRef.current += 0.45;
        audioRef.current?.playDodgeSuccess();
        triggerFlash('success', 180);
      } else {
        comboRef.current = 0;
        cameraShake = Math.max(cameraShake, 0.34);
        audioRef.current?.playDamageThud();
        triggerFlash('hit', 280);
      }
    };

    const resetWorldEntities = (w: ActionCityWorld) => {
      w.ambushBuildingGroup.visible = false;
      w.feet.root.visible = false;
      w.gloves.root.visible = false;
      w.bossDrone.root.visible = false;
      w.bossDrone.laserBeam.visible = false;
      w.bossDrone.verticalBeam.visible = false;
      w.groundSweepGlow.visible = false;
      w.extractionGate.visible = false;
      for (const o of w.obstacles) {
        o.active = false;
        o.mesh.visible = false;
      }
      for (const md of w.miniDrones) {
        md.active = false;
        md.root.visible = false;
      }
      droneLaserMode = 'none';
      burstSweepActive = false;
    };

    const triggerJumpOrFastFeet = () => {
      if (jumpY <= 0.08) {
        jumpVy = 9.8;
      }
      fastFeetHopTimer = 0.42;
      fastFeetStepIdx += 1;
    };

    const triggerPunch = (preferSide?: -1 | 1) => {
      const side = preferSide ?? (punchAlternator % 2 === 0 ? -1 : 1);
      punchAlternator += 1;
      if (side === -1) punchTimerL = 0.28;
      else punchTimerR = 0.28;
      audioRef.current?.playPunchHit();

      // Check close mini-drone hits immediately!
      if (world) {
        for (const md of world.miniDrones) {
          if (md.active && !md.hit && md.z > -7.5 && md.z < 1.2) {
            md.hit = true;
            md.explodeAge = 0.001;
            world.spawnSparks(md.root.position.x, md.root.position.y, md.root.position.z, 0x22d3ee, 14);
            cameraShake = Math.max(cameraShake, 0.22);
            registerDodge(true);
            break;
          }
        }
      }
    };

    const consumeInputs = (dt: number, activeScene: ActionSceneId) => {
      laneCooldown = Math.max(0, laneCooldown - dt);
      punchCooldown = Math.max(0, punchCooldown - dt);

      while (manualQueueRef.current.length > 0) {
        const ev = manualQueueRef.current.shift()!;
        if (ev.action === 'JUMP') {
          if (activeScene === 'combat-drones') triggerPunch();
          else triggerJumpOrFastFeet();
        } else if (ev.action === 'SQUAT') {
          squatTimer = 0.95;
        } else if (ev.action === 'LEFT') {
          if (activeScene === 'combat-drones') triggerPunch(-1);
          else laneIdx = Math.max(0, laneIdx - 1) as 0 | 1 | 2;
        } else if (ev.action === 'RIGHT') {
          if (activeScene === 'combat-drones') triggerPunch(1);
          else laneIdx = Math.min(2, laneIdx + 1) as 0 | 1 | 2;
        } else if (ev.action === 'PUNCH') {
          triggerPunch();
        }
      }

      // Live mobile camera motion detection (when in Interactive Mode)
      if (playModeRef.current === 'interactive') {
        const pkt = telemetryP1Ref.current;
        if (pkt && pkt.activeActions) {
          const actions = pkt.activeActions;

          if (pkt.lane) {
            laneIdx = pkt.lane === 'MOVE_LEFT' ? 0 : pkt.lane === 'MOVE_RIGHT' ? 2 : 1;
          } else if (laneCooldown <= 0) {
            if (actions.includes('MOVE_LEFT')) {
              laneIdx = Math.max(0, laneIdx - 1) as 0 | 1 | 2;
              laneCooldown = 0.35;
            } else if (actions.includes('MOVE_RIGHT')) {
              laneIdx = Math.min(2, laneIdx + 1) as 0 | 1 | 2;
              laneCooldown = 0.35;
            }
          }

          if (actions.includes('DUCK')) {
            squatTimer = Math.max(squatTimer, 0.55);
          }
          if (actions.includes('RUN_IN_PLACE')) {
            fastFeetHopTimer = Math.max(fastFeetHopTimer, 0.32);
            if (activeScene === 'window-fast-feet') {
              fastFeetStepIdx += 1;
            }
          }
          if ((actions.includes('PUNCH') || actions.includes('HANDS_UP')) && punchCooldown <= 0) {
            triggerPunch();
            punchCooldown = 0.34;
          }
        }
      }
    };

    const tick = () => {
      if (disposed) return;

      const now = performance.now();
      const rawDt = (now - prevPerf) / 1000;
      prevPerf = now;
      const dt = Math.min(Math.max(rawDt, 0.001), 0.05);

      if (!world) {
        rafId = requestAnimationFrame(tick);
        return;
      }

      // Update countdown
      if (phaseRef.current === 'COUNTDOWN' && !externalPausedRef.current) {
        const cdElapsed = (now - countdownStartPerfRef.current) / 1000;
        const remain = Math.ceil(3 - cdElapsed);
        if (remain <= 0) {
          phaseRef.current = 'PLAYING';
          setPhase('PLAYING');
          lastSceneId = null;
          resetWorldEntities(world);
          const initSeg = getSceneAtTime(missionElapsedRef.current);
          audioRef.current?.setIntensity(initSeg.intensity);
        } else if (remain < lastCountdownBeepRef.current) {
          lastCountdownBeepRef.current = remain;
          setCountdownNum(remain);
          soundFx.playUpcoming();
        }
      }

      // Idle dramatic preview pan before starting
      if (phaseRef.current !== 'PLAYING') {
        runPhase += dt * 2.2;
        const speed = 7.5;
        const totalSpan = world.streetChunks.length * world.chunkLength;
        for (const chunk of world.streetChunks) {
          chunk.position.z += speed * dt;
          if (chunk.position.z > world.chunkLength) {
            chunk.position.z -= totalSpan;
          }
        }
        camera.position.set(Math.sin(runPhase * 0.4) * 0.65, 2.05 + Math.sin(runPhase) * 0.08, 0);
        camera.lookAt(0, 1.8, -24);
        renderer.render(scene, camera);
        rafId = requestAnimationFrame(tick);
        return;
      }

      if (externalPausedRef.current) {
        renderer.render(scene, camera);
        rafId = requestAnimationFrame(tick);
        return;
      }

      // Advance mission clock
      missionElapsedRef.current += dt;
      const elapsed = missionElapsedRef.current;

      if (elapsed >= ACTION_FIT_TOTAL_DURATION_SEC) {
        phaseRef.current = 'FINISHED';
        setPhase('FINISHED');
        setActiveCue('NONE');
        setSpeedLinesActive(false);
        audioRef.current?.setIntensity('idle');
        audioRef.current?.playVictoryFanfare();
        audioRef.current?.speak(
          `¡Misión completada! Has quemado ${Math.round(kcalRef.current)} calorías.`,
          true,
        );
        if (!recordedFinishRef.current) {
          recordedFinishRef.current = true;
          recordMokoGameResult({
            game: 'action-fit-city',
            score: Math.round(kcalRef.current * 10 + dodgesRef.current * 15),
            playerCount: 1,
          });
        }
        renderer.render(scene, camera);
        rafId = requestAnimationFrame(tick);
        return;
      }

      const seg = getSceneAtTime(elapsed);
      const isAuto = playModeRef.current === 'youtube-auto';
      kcalRef.current += seg.kcalPerSec * dt;

      // Scene transition hook!
      if (lastSceneId !== seg.id) {
        lastSceneId = seg.id;
        setSceneId(seg.id);
        audioRef.current?.setIntensity(seg.intensity);
        showBanner(`${seg.chapterNumber}. ${seg.bannerText}`, 2800);

        if (seg.id === 'window-reveal') {
          audioRef.current?.playAlertStinger();
          triggerFlash('alert', 420);
        }
        audioRef.current?.speak(seg.introVoice, true);

        // Configure scene-specific actors cleanly
        resetWorldEntities(world);
        laneIdx = 1;
        squatTimer = 0;

        if (seg.id === 'window-reveal' || seg.id === 'window-fast-feet') {
          world.ambushBuildingGroup.visible = true;
          world.feet.root.visible = seg.id === 'window-fast-feet';
          burstTimer = 0.65;
          burstSweepActive = false;
        } else if (seg.id === 'drone-lasers') {
          world.bossDrone.root.visible = true;
          world.bossDrone.root.position.set(0, 7.5, -14);
          droneAttackTimer = 1.4;
          droneAttackIdx = 0;
        } else if (seg.id === 'combat-drones') {
          world.gloves.root.visible = true;
          miniDroneSpawnTimer = 0.8;
          miniDroneWaveIdx = 0;
        } else if (seg.id === 'sprint-warmup' || seg.id === 'final-escape') {
          obstacleSpawnTimer = 1.1;
          obstacleWaveIdx = 0;
        }
      }

      // Process player inputs
      consumeInputs(dt, seg.id);

      // Update player vertical jump & timers
      if (jumpY > 0 || jumpVy > 0) {
        jumpVy -= 26 * dt;
        jumpY = Math.max(0, jumpY + jumpVy * dt);
        if (jumpY === 0) jumpVy = 0;
      }
      squatTimer = Math.max(0, squatTimer - dt);
      fastFeetHopTimer = Math.max(0, fastFeetHopTimer - dt);
      punchTimerL = Math.max(0, punchTimerL - dt);
      punchTimerR = Math.max(0, punchTimerR - dt);
      cameraShake = Math.max(0, cameraShake - dt * 1.4);
      muzzleFlashTimer = Math.max(0, muzzleFlashTimer - dt);

      laneX = THREE.MathUtils.damp(laneX, LANE_X[laneIdx], 11, dt);

      // Compute forward street scroll speed per scene
      let streetSpeed = 0;
      if (seg.id === 'sprint-warmup') streetSpeed = 21;
      else if (seg.id === 'active-recovery') streetSpeed = 10.5;
      else if (seg.id === 'drone-lasers') streetSpeed = 15;
      else if (seg.id === 'combat-drones') streetSpeed = 12;
      else if (seg.id === 'final-escape') streetSpeed = 28;
      else streetSpeed = 0; // Stopped during window ambush!

      if (streetSpeed > 0) {
        const totalSpan = world.streetChunks.length * world.chunkLength;
        for (const chunk of world.streetChunks) {
          chunk.position.z += streetSpeed * dt;
          if (chunk.position.z > world.chunkLength) {
            chunk.position.z -= totalSpan;
          }
        }
      }

      // Siren strobe in Final Escape
      if (seg.id === 'final-escape') {
        const pulse = Math.sin(elapsed * 16);
        sirenRed.intensity = pulse > 0 ? 18 : 0;
        sirenBlue.intensity = pulse <= 0 ? 18 : 0;
      } else {
        sirenRed.intensity = 0;
        sirenBlue.intensity = 0;
      }

      // Default cue & camera targets
      let nextCue: ActionCueKind = 'NONE';
      let targetFov = camera.aspect < 1 ? 78 : 68;
      let camRoll = 0;
      runPhase += dt * (seg.id === 'final-escape' ? 15 : seg.id === 'active-recovery' ? 7 : 11.5);

      // =========================================================================
      // SCENE 1 & SCENE 6: URBAN SPRINT & FINAL ESCAPE
      // =========================================================================
      if (seg.id === 'sprint-warmup' || seg.id === 'final-escape') {
        const isFinal = seg.id === 'final-escape';
        nextCue = 'RUN';
        targetFov = (camera.aspect < 1 ? 82 : 74) + (isFinal ? 8 : 0);

        const spawnEvery = isFinal ? 2.15 : 3.2;
        const stopSpawningAt = isFinal ? ACTION_FIT_TOTAL_DURATION_SEC - 3.2 : seg.endSec - 2.6;
        obstacleSpawnTimer -= dt;

        if (obstacleSpawnTimer <= 0 && elapsed < stopSpawningAt) {
          obstacleSpawnTimer = spawnEvery;
          const pattern: Array<'barrier-jump' | 'barrier-duck' | 'car-lane'> = isFinal
            ? ['barrier-jump', 'car-lane', 'barrier-duck', 'car-lane', 'barrier-jump', 'barrier-duck']
            : ['barrier-jump', 'car-lane', 'barrier-duck', 'barrier-jump', 'car-lane'];
          const wantedKind = pattern[obstacleWaveIdx % pattern.length];
          obstacleWaveIdx += 1;

          const slot = world.obstacles.find((o) => !o.active && o.kind === wantedKind);
          if (slot) {
            slot.active = true;
            slot.resolved = false;
            slot.z = -56;
            if (wantedKind === 'car-lane') {
              slot.lane = obstacleWaveIdx % 2 === 0 ? 0 : (obstacleWaveIdx % 3 === 0 ? -1 : 1);
              slot.mesh.position.set(LANE_X[slot.lane + 1], 0.02, slot.z);
            } else {
              slot.lane = 0;
              slot.mesh.position.set(0, 0, slot.z);
            }
            slot.mesh.visible = true;
          }
        }

        // Update active street obstacles
        let closestObs: (typeof world.obstacles)[number] | null = null;
        for (const o of world.obstacles) {
          if (!o.active) continue;
          const speedMult = o.kind === 'car-lane' ? 1.28 : 1.0;
          o.z += streetSpeed * speedMult * dt;
          o.mesh.position.z = o.z;

          if (!o.resolved && o.z > -28 && o.z < 1.2) {
            if (!closestObs || o.z > closestObs.z) closestObs = o;
          }

          // Auto-pilot perfect timing in YouTube Video Mode
          if (isAuto && !o.resolved && o.z > -7.5 && o.z < -2.0) {
            if (o.kind === 'barrier-jump' && jumpY <= 0.05) {
              triggerJumpOrFastFeet();
            } else if (o.kind === 'barrier-duck') {
              squatTimer = Math.max(squatTimer, 0.75);
            } else if (o.kind === 'car-lane') {
              laneIdx = o.lane === 0 ? 0 : 1;
            }
          }

          // Resolve collision when obstacle crosses player plane (z ≈ 0)
          if (!o.resolved && o.z >= -0.6) {
            o.resolved = true;
            if (o.kind === 'barrier-jump') {
              registerDodge(jumpY > 0.32 || isAuto);
            } else if (o.kind === 'barrier-duck') {
              registerDodge(squatTimer > 0 || isAuto);
            } else if (o.kind === 'car-lane') {
              const carX = LANE_X[o.lane + 1];
              registerDodge(Math.abs(laneX - carX) > 1.35 || isAuto);
            }
          }

          if (o.z > 10) {
            o.active = false;
            o.mesh.visible = false;
          }
        }

        if (closestObs) {
          if (closestObs.kind === 'barrier-jump') nextCue = 'JUMP';
          else if (closestObs.kind === 'barrier-duck') nextCue = 'SQUAT';
          else if (closestObs.kind === 'car-lane') {
            nextCue = closestObs.lane >= 0 ? 'DODGE_LEFT' : 'DODGE_RIGHT';
          }
        }

        // Extraction gate zooms in during final 3 seconds!
        if (isFinal && elapsed > ACTION_FIT_TOTAL_DURATION_SEC - 3.5) {
          world.extractionGate.visible = true;
          const remain = ACTION_FIT_TOTAL_DURATION_SEC - elapsed;
          world.extractionGate.position.set(0, 0, -remain * 22);
        }

        const eyeY = squatTimer > 0 ? 0.72 : 1.72 + jumpY + Math.abs(Math.sin(runPhase)) * 0.1;
        camRoll = -(laneX - LANE_X[laneIdx]) * 0.055;
        _camGoalPos.set(laneX, eyeY, 0);
        _camGoalLook.set(laneX * 0.55, eyeY - 0.14, -26);
      }

      // =========================================================================
      // SCENE 2A: DRAMATIC WHIP-PAN UP TO THE AMBUSH WINDOW!
      // =========================================================================
      else if (seg.id === 'window-reveal') {
        const localT = elapsed - seg.startSec;
        nextCue = 'FAST_FEET';
        targetFov = 46; // Tight dramatic telephoto zoom on the window!

        world.ambushBuildingGroup.visible = true;
        // Villain leans out & shakes while firing a warning burst!
        world.villain.torso.rotation.x = 0.15 + Math.sin(localT * 26) * 0.06;
        world.villain.torso.rotation.y = Math.sin(localT * 8) * 0.14;

        if (localT > 1.3 && Math.floor(localT * 9) !== Math.floor((localT - dt) * 9)) {
          muzzleFlashTimer = 0.06;
          audioRef.current?.playGunBurst();
          world.villain.gunBarrel.getWorldPosition(_gunWorldPos);
          _impactPos.set((Math.random() - 0.5) * 1.6, 0.05, -0.5 + (Math.random() - 0.5) * 1.2);
          world.spawnTracer(_gunWorldPos, _impactPos);
        }

        // Camera stops in street and whips straight up to the 2nd-floor window!
        _camGoalPos.set(-1.4, 2.25, -4.2);
        _camGoalLook.set(6.8, 5.45, -11.4);
      }

      // =========================================================================
      // SCENE 2B: CAMERA ON VIRTUAL SNEAKERS — FAST-FEET BULLET DODGE!
      // =========================================================================
      else if (seg.id === 'window-fast-feet') {
        nextCue = 'FAST_FEET';
        targetFov = 58;
        world.ambushBuildingGroup.visible = true;
        world.feet.root.visible = true;
        world.feet.root.position.set(0, 0, -2.1);

        // Animate rapid bullet bursts sweeping across the asphalt under the sneakers!
        burstTimer -= dt;
        if (!burstSweepActive && burstTimer <= 0) {
          burstSweepActive = true;
          burstSweepProgress = 0;
          burstResolved = false;
          burstSweepDir *= -1;
          burstTimer = 1.65;
          audioRef.current?.speak('¡Salta!', false);
        }

        if (burstSweepActive) {
          burstSweepProgress += dt * 1.45; // ~0.69s sweep across feet
          const sweepX = (burstSweepProgress * 2 - 1) * 1.8 * burstSweepDir;
          world.groundSweepGlow.visible = true;
          world.groundSweepGlow.position.set(0, 0.04, -2.1 + (burstSweepProgress - 0.5) * 0.6);

          // Rapid tracers & asphalt sparks hitting near the sneakers!
          if (Math.random() < dt * 20) {
            muzzleFlashTimer = 0.05;
            audioRef.current?.playGunBurst();
            if (Math.random() < 0.45) audioRef.current?.playRicochet();
            world.villain.gunBarrel.getWorldPosition(_gunWorldPos);
            _impactPos.set(sweepX, 0.06, -2.1 + (Math.random() - 0.5) * 0.45);
            world.spawnTracer(_gunWorldPos, _impactPos);
            world.spawnSparks(_impactPos.x, 0.08, _impactPos.z, 0xfde047, 5);
          }

          // Auto-pilot rapid alternating high knees / sneaker hops!
          if (isAuto && burstSweepProgress > 0.22 && burstSweepProgress < 0.78) {
            fastFeetHopTimer = 0.38;
            if (jumpY <= 0.08) triggerJumpOrFastFeet();
          }

          // Evaluate dodge right as sweep crosses sneakers center!
          if (!burstResolved && burstSweepProgress >= 0.52) {
            burstResolved = true;
            const airborne = jumpY > 0.22 || fastFeetHopTimer > 0.05 || isAuto;
            registerDodge(airborne);
          }

          if (burstSweepProgress >= 1) {
            burstSweepActive = false;
            world.groundSweepGlow.visible = false;
          }
        } else {
          world.groundSweepGlow.visible = false;
        }

        // Animate the 3D Virtual Sneakers (crisp alternating fast-feet / double hop!)
        const hopPhase = elapsed * 18;
        const activeFast = fastFeetHopTimer > 0 || jumpY > 0.05;
        const leftLift = activeFast
          ? Math.max(jumpY * 0.85, Math.max(0, Math.sin(hopPhase)) * 0.72)
          : Math.max(0, Math.sin(elapsed * 5)) * 0.05;
        const rightLift = activeFast
          ? Math.max(jumpY * 0.85, Math.max(0, Math.sin(hopPhase + Math.PI)) * 0.72)
          : Math.max(0, Math.sin(elapsed * 5 + Math.PI)) * 0.05;

        world.feet.leftShoe.position.y = leftLift;
        world.feet.leftShoe.rotation.x = activeFast ? -leftLift * 0.45 : 0;
        world.feet.rightShoe.position.y = rightLift;
        world.feet.rightShoe.rotation.x = activeFast ? -rightLift * 0.45 : 0;

        // Low dramatic action-cam focused straight on your sneakers on the asphalt!
        const camBob = activeFast ? Math.sin(hopPhase * 0.5) * 0.06 : 0;
        _camGoalPos.set(Math.sin(elapsed * 1.4) * 0.28, 1.55 + camBob, -0.35);
        _camGoalLook.set(0, 0.28, -2.25);
      }

      // =========================================================================
      // SCENE 3: ACTIVE RECOVERY
      // =========================================================================
      else if (seg.id === 'active-recovery') {
        nextCue = 'RECOVER';
        const eyeY = 1.7 + Math.abs(Math.sin(runPhase)) * 0.05;
        _camGoalPos.set(0, eyeY, 0);
        _camGoalLook.set(0, 1.65, -24);
      }

      // =========================================================================
      // SCENE 4: ASSAULT DRONE LASER SWEEPS (SQUAT & LATERAL DODGE!)
      // =========================================================================
      else if (seg.id === 'drone-lasers') {
        world.bossDrone.root.visible = true;
        // Spin all 4 drone rotors rapidly
        for (const r of world.bossDrone.rotors) {
          r.rotation.y += dt * 32;
        }
        // Hover menacingly ahead
        world.bossDrone.root.position.set(
          Math.sin(elapsed * 2.1) * 1.8,
          THREE.MathUtils.damp(world.bossDrone.root.position.y, 3.15 + Math.sin(elapsed * 3.4) * 0.25, 4, dt),
          -12.5,
        );
        world.bossDrone.root.lookAt(laneX, 1.4, 0);

        droneAttackTimer -= dt;
        if (droneLaserMode === 'none' && droneAttackTimer <= 0 && elapsed < seg.endSec - 2.2) {
          const attackSeq: Array<'horizontal-squat' | 'vertical-left' | 'vertical-right'> = [
            'horizontal-squat',
            'vertical-right',
            'horizontal-squat',
            'vertical-left',
            'horizontal-squat',
            'vertical-right',
            'vertical-left',
          ];
          droneLaserMode = attackSeq[droneAttackIdx % attackSeq.length];
          droneAttackIdx += 1;
          droneLaserZ = -18;
          droneLaserResolved = false;
          droneAttackTimer = 3.25;
          audioRef.current?.playLaserSweep();

          if (droneLaserMode === 'horizontal-squat') {
            audioRef.current?.speak('¡Agáchate!', false);
          } else if (droneLaserMode === 'vertical-left') {
            audioRef.current?.speak('¡A la izquierda!', false);
          } else {
            audioRef.current?.speak('¡A la derecha!', false);
          }
        }

        if (droneLaserMode === 'horizontal-squat') {
          nextCue = 'SQUAT';
          droneLaserZ += 16.5 * dt;
          world.bossDrone.laserBeam.visible = true;
          world.bossDrone.verticalBeam.visible = false;
          world.bossDrone.laserBeam.position.set(0, 1.52, droneLaserZ);

          if (isAuto && droneLaserZ > -6.5 && droneLaserZ < 0.8) {
            squatTimer = Math.max(squatTimer, 0.7);
          }

          if (!droneLaserResolved && droneLaserZ >= -0.3) {
            droneLaserResolved = true;
            registerDodge(squatTimer > 0 || isAuto);
          }
          if (droneLaserZ > 5) {
            droneLaserMode = 'none';
            world.bossDrone.laserBeam.visible = false;
          }
        } else if (droneLaserMode === 'vertical-left' || droneLaserMode === 'vertical-right') {
          // If beam blocks right+center -> dodge LEFT! If beam blocks left+center -> dodge RIGHT!
          const needLeft = droneLaserMode === 'vertical-left';
          nextCue = needLeft ? 'DODGE_LEFT' : 'DODGE_RIGHT';
          droneLaserZ += 17.5 * dt;
          world.bossDrone.laserBeam.visible = false;
          world.bossDrone.verticalBeam.visible = true;
          world.bossDrone.verticalBeam.position.set(needLeft ? 1.15 : -1.15, 2.8, droneLaserZ);

          if (isAuto && droneLaserZ > -7.0 && droneLaserZ < 0.5) {
            laneIdx = needLeft ? 0 : 2;
          }

          if (!droneLaserResolved && droneLaserZ >= -0.3) {
            droneLaserResolved = true;
            const safe = needLeft ? laneX < -1.1 : laneX > 1.1;
            registerDodge(safe || isAuto);
          }
          if (droneLaserZ > 5) {
            droneLaserMode = 'none';
            world.bossDrone.verticalBeam.visible = false;
          }
        } else {
          nextCue = 'RUN';
        }

        const eyeY = squatTimer > 0 ? 0.68 : 1.72 + Math.abs(Math.sin(runPhase)) * 0.08;
        camRoll = -(laneX - LANE_X[laneIdx]) * 0.06;
        _camGoalPos.set(laneX, eyeY, 0);
        _camGoalLook.set(0, 2.15, -14);
      }

      // =========================================================================
      // SCENE 5: CLOSE-QUARTERS MINI-DRONE BOXING!
      // =========================================================================
      else if (seg.id === 'combat-drones') {
        world.gloves.root.visible = true;
        miniDroneSpawnTimer -= dt;

        if (miniDroneSpawnTimer <= 0 && elapsed < seg.endSec - 2.0) {
          miniDroneSpawnTimer = 1.65;
          const slot = world.miniDrones.find((m) => !m.active);
          if (slot) {
            slot.active = true;
            slot.hit = false;
            slot.explodeAge = 0;
            slot.side = miniDroneWaveIdx % 2 === 0 ? -1 : 1;
            miniDroneWaveIdx += 1;
            slot.z = -24;
            slot.baseX = slot.side * 0.85;
            slot.baseY = 1.52 + (miniDroneWaveIdx % 2) * 0.15;
            slot.root.position.set(slot.baseX, slot.baseY, slot.z);
            slot.root.scale.setScalar(1);
            slot.root.visible = true;
          }
        }

        let incomingTarget: (typeof world.miniDrones)[number] | null = null;
        for (const md of world.miniDrones) {
          if (!md.active) continue;
          for (const r of md.rotors) r.rotation.y += dt * 36;
          md.ring.rotation.z += dt * 4.5;

          if (md.hit) {
            md.explodeAge += dt;
            md.root.position.z -= 18 * dt;
            md.root.position.y += 6 * dt;
            md.root.scale.setScalar(Math.max(0.01, 1 - md.explodeAge * 4.2));
            if (md.explodeAge > 0.25) {
              md.active = false;
              md.root.visible = false;
            }
            continue;
          }

          md.z += 14.5 * dt;
          md.root.position.set(
            md.baseX + Math.sin(elapsed * 7 + md.z) * 0.12,
            md.baseY + Math.cos(elapsed * 6) * 0.08,
            md.z,
          );

          if (md.z > -16 && md.z < 0.5) {
            if (!incomingTarget || md.z > incomingTarget.z) incomingTarget = md;
          }

          if (isAuto && md.z > -2.8 && md.z < -0.5) {
            triggerPunch(md.side);
          }

          if (md.z >= 0.4) {
            md.active = false;
            md.root.visible = false;
            registerDodge(false);
          }
        }

        if (incomingTarget) {
          nextCue = incomingTarget.side === -1 ? 'PUNCH_LEFT' : 'PUNCH_RIGHT';
        } else {
          nextCue = 'PUNCH_LEFT';
        }

        const eyeY = 1.68 + Math.sin(runPhase * 0.8) * 0.05;
        _camGoalPos.set(0, eyeY, 0);
        _camGoalLook.set(0, 1.56, -16);
      }

      // Smooth cinematic camera interpolation + micro-shake on impacts
      const lerpRate = seg.id === 'window-reveal' || seg.id === 'window-fast-feet' ? 7.5 : 10.5;
      const alpha = 1 - Math.exp(-lerpRate * dt);
      camera.position.lerp(_camGoalPos, alpha);
      _camCurrLook.lerp(_camGoalLook, alpha);

      if (cameraShake > 0.005) {
        camera.position.x += (Math.random() - 0.5) * cameraShake * 0.35;
        camera.position.y += (Math.random() - 0.5) * cameraShake * 0.35;
      }

      camera.lookAt(_camCurrLook);
      if (Math.abs(camRoll) > 0.001) {
        camera.rotation.z = THREE.MathUtils.damp(camera.rotation.z, camRoll, 10, dt);
      }

      if (Math.abs(camera.fov - targetFov) > 0.15) {
        camera.fov = THREE.MathUtils.damp(camera.fov, targetFov, 7, dt);
        camera.updateProjectionMatrix();
      }

      // Attach first-person boxing gloves to camera transform in Scene 5
      if (world.gloves.root.visible) {
        world.gloves.root.position.copy(camera.position);
        world.gloves.root.quaternion.copy(camera.quaternion);
        const bob = Math.sin(elapsed * 10) * 0.03;
        const thrustL = punchTimerL > 0 ? Math.sin((punchTimerL / 0.28) * Math.PI) * 0.85 : 0;
        const thrustR = punchTimerR > 0 ? Math.sin((punchTimerR / 0.28) * Math.PI) * 0.85 : 0;

        world.gloves.leftGlove.position.set(-0.42 + thrustL * 0.26, -0.32 + bob + thrustL * 0.12, -0.78 - thrustL);
        world.gloves.rightGlove.position.set(0.42 - thrustR * 0.26, -0.32 - bob + thrustR * 0.12, -0.78 - thrustR);
      }

      // Muzzle flash visibility
      world.villain.muzzleFlash.visible = muzzleFlashTimer > 0;
      if (muzzleFlashTimer > 0) {
        world.villain.muzzleFlash.rotation.z += dt * 40;
      }

      // Update sparks pool
      for (const p of world.sparks) {
        if (!p.active) continue;
        p.age += dt;
        if (p.age >= p.life) {
          p.active = false;
          p.mesh.visible = false;
          continue;
        }
        p.vy -= 14 * dt;
        p.mesh.position.x += p.vx * dt;
        p.mesh.position.y = Math.max(0.03, p.mesh.position.y + p.vy * dt);
        p.mesh.position.z += p.vz * dt;
        const s = Math.max(0.05, 1 - p.age / p.life);
        p.mesh.scale.setScalar(s);
      }

      // Update tracer bolts pool
      for (const tr of world.tracers) {
        if (!tr.active) continue;
        tr.t += dt * tr.speed;
        if (tr.t >= 1) {
          tr.active = false;
          tr.mesh.visible = false;
          continue;
        }
        tr.mesh.position.lerpVectors(tr.start, tr.end, tr.t);
      }

      // Push React HUD updates at ~12 Hz
      if (now - lastHudPushPerf > 85) {
        lastHudPushPerf = now;
        const secInt = Math.floor(elapsed);
        setElapsedSec((prev) => (prev === secInt ? prev : secInt));
        const kcalInt = Math.round(kcalRef.current);
        setKcal((prev) => (prev === kcalInt ? prev : kcalInt));
        setDodges((prev) => (prev === dodgesRef.current ? prev : dodgesRef.current));
        setTotalEvents((prev) => (prev === totalEventsRef.current ? prev : totalEventsRef.current));
        setCombo((prev) => (prev === comboRef.current ? prev : comboRef.current));
        setMaxCombo((prev) => (prev === maxComboRef.current ? prev : maxComboRef.current));
        setActiveCue((prev) => (prev === nextCue ? prev : nextCue));
        const wantLines = seg.id === 'final-escape' || seg.id === 'window-fast-feet' || seg.id === 'sprint-warmup';
        setSpeedLinesActive((prev) => (prev === wantLines ? prev : wantLines));
      }

      renderer.render(scene, camera);
      rafId = requestAnimationFrame(tick);
    };

    void loadCityAssetLibrary({
      shadows: false,
      lowMemoryMode: lowMemoryTv,
      signal: abortController.signal,
      onProgress: (pct) => {
        if (!disposed) setLoadPct(pct);
      },
    }).then((lib) => {
      if (disposed || abortController.signal.aborted) {
        lib.dispose();
        return;
      }
      cityAssets = lib;
      world = buildActionCityWorld(lib, lowMemoryTv);
      scene.add(world.root);
      setLoadPct(100);
      setAssetsReady(true);
      prevPerf = performance.now();
      rafId = requestAnimationFrame(tick);
    });

    const disposeAll = () => {
      if (disposed) return;
      disposed = true;
      abortController.abort();
      cancelAnimationFrame(rafId);
      resizeObserver?.disconnect();
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', onContextRestored);
      world?.dispose();
      cityAssets?.dispose();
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

    const unregMem = registerMemoryCleanup(disposeAll);
    return () => {
      unregMem();
      disposeAll();
    };
  }, [showBanner, triggerFlash]);

  const currentScene = getSceneAtTime(elapsedSec);
  const cueMeta = ACTION_CUE_UI[activeCue];
  const progressPct = Math.min(100, (elapsedSec / ACTION_FIT_TOTAL_DURATION_SEC) * 100);
  const accuracyPct = totalEvents > 0 ? Math.round((dodges / totalEvents) * 100) : 100;

  return (
    <div
      className={`relative w-full ${
        fullscreenLayout ? 'h-full' : 'h-[72vh] min-h-[460px] rounded-2xl'
      } overflow-hidden bg-slate-950 text-slate-50 select-none`}
    >
      {/* 3D WebGL Viewport */}
      <div ref={mountRef} className="absolute inset-0 w-full h-full" />

      {/* Subtle anime speed lines around edges during intense sprints & bullet dodges */}
      {phase === 'PLAYING' && speedLinesActive && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 z-10 opacity-35"
          style={{
            background:
              'repeating-conic-gradient(from 0deg at 50% 50%, rgba(255,255,255,0.22) 0deg 1.1deg, transparent 1.1deg 12deg)',
            maskImage: 'radial-gradient(circle at center, transparent 54%, black 92%)',
            WebkitMaskImage: 'radial-gradient(circle at center, transparent 54%, black 92%)',
          }}
        />
      )}

      {/* Impact / Dodge / Alert edge vignette flash */}
      {flashKind !== 'none' && (
        <div
          aria-hidden="true"
          className={`pointer-events-none absolute inset-0 z-20 transition-opacity duration-150 ${
            flashKind === 'hit'
              ? 'shadow-[inset_0_0_130px_rgba(239,68,68,0.85)]'
              : flashKind === 'alert'
                ? 'shadow-[inset_0_0_150px_rgba(245,158,11,0.85)]'
                : 'shadow-[inset_0_0_95px_rgba(6,182,212,0.55)]'
          }`}
        />
      )}

      {/* TOP CINEMATIC HIIT TELEMETRY BAR (PLAYING) */}
      {phase === 'PLAYING' && (
        <div className="pointer-events-none absolute inset-x-0 top-0 z-20 p-4 sm:p-5 bg-gradient-to-b from-slate-950/80 via-slate-950/35 to-transparent">
          <div className="max-w-5xl mx-auto space-y-2.5">
            <div className="flex items-center justify-between gap-4">
              {/* Scene title & exercise (unboxed editorial typography) */}
              <div className="min-w-0">
                <div className="text-xs sm:text-sm font-semibold tracking-wide text-amber-400">
                  {currentScene.chapterNumber}. {currentScene.title}
                </div>
                <div className="text-xs text-slate-300 truncate">
                  {currentScene.exerciseLabel}
                  <span className="mx-2 text-slate-500" aria-hidden="true">·</span>
                  <span>{playMode === 'youtube-auto' ? 'Piloto Automático Vídeo' : 'Modo Interactivo'}</span>
                </div>
              </div>

              {/* Clean Tabular HIIT Metrics */}
              <div className="flex items-center gap-5 sm:gap-7 shrink-0">
                <div className="text-right">
                  <div className="text-[11px] text-slate-400">Tiempo</div>
                  <div className="font-mono tabular-nums text-xl sm:text-2xl font-bold text-white leading-none">
                    {formatMmSs(ACTION_FIT_TOTAL_DURATION_SEC - elapsedSec)}
                  </div>
                </div>
                <div className="text-right">
                  <div className="text-[11px] text-slate-400">Calorías</div>
                  <div className="font-mono tabular-nums text-xl sm:text-2xl font-bold text-amber-400 leading-none flex items-center gap-1 justify-end">
                    <Flame className="w-4 h-4 shrink-0" />
                    <span>{kcal}</span>
                  </div>
                </div>
                <div className="hidden sm:block text-right">
                  <div className="text-[11px] text-slate-400">Combo</div>
                  <div className="font-mono tabular-nums text-xl sm:text-2xl font-bold text-cyan-400 leading-none">
                    x{combo}
                  </div>
                </div>
              </div>
            </div>

            {/* Mission Progress Bar with Chapter Markers */}
            <div className="relative h-2 w-full rounded-full bg-white/15 overflow-hidden">
              <div
                className="h-full bg-gradient-to-r from-cyan-400 via-amber-400 to-red-500 transition-[width] duration-150"
                style={{ width: `${progressPct}%` }}
              />
              {ACTION_FIT_TIMELINE.slice(1).map((seg) => (
                <div
                  key={seg.id}
                  className="absolute top-0 bottom-0 w-0.5 bg-slate-950/70"
                  style={{ left: `${(seg.startSec / ACTION_FIT_TOTAL_DURATION_SEC) * 100}%` }}
                />
              ))}
            </div>
          </div>
        </div>
      )}

      {/* CHAPTER TRANSITION BANNER */}
      {phase === 'PLAYING' && chapterBanner && (
        <div className="pointer-events-none absolute inset-x-0 top-24 sm:top-28 z-20 flex justify-center px-4">
          <div className="px-6 py-2.5 rounded-xl bg-slate-950/85 border border-amber-400/50 backdrop-blur-md text-center shadow-2xl">
            <div className="font-display text-lg sm:text-2xl font-extrabold tracking-tight text-white">
              {chapterBanner}
            </div>
          </div>
        </div>
      )}

      {/* CENTER-UPPER TACTICAL ACTION CUE (Crystal clear from 3m away on TV) */}
      {phase === 'PLAYING' && activeCue !== 'NONE' && (
        <div className="pointer-events-none absolute inset-x-0 bottom-10 sm:bottom-12 z-20 flex justify-center px-4">
          <div
            className={`flex items-center gap-4 px-6 py-3.5 rounded-2xl border-2 backdrop-blur-md shadow-2xl ${cueMeta.bgClass} ${cueMeta.borderClass}`}
          >
            <div
              className="w-12 h-12 rounded-xl flex items-center justify-center shrink-0"
              style={{ backgroundColor: `${cueMeta.accentHex}25`, color: cueMeta.accentHex }}
            >
              {cueMeta.arrow === 'up' && <ArrowUp className="w-8 h-8 stroke-[3]" />}
              {cueMeta.arrow === 'down' && <ArrowDown className="w-8 h-8 stroke-[3]" />}
              {cueMeta.arrow === 'left' && <ArrowLeft className="w-8 h-8 stroke-[3]" />}
              {cueMeta.arrow === 'right' && <ArrowRight className="w-8 h-8 stroke-[3]" />}
              {cueMeta.arrow === 'feet' && <Footprints className="w-8 h-8 stroke-[2.5]" />}
              {cueMeta.arrow === 'punch' && <Zap className="w-8 h-8 stroke-[2.5]" />}
              {cueMeta.arrow === 'run' && <Flame className="w-8 h-8 stroke-[2.5]" />}
              {cueMeta.arrow === 'none' && <Shield className="w-7 h-7" />}
            </div>
            <div>
              <div
                className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight leading-none"
                style={{ color: cueMeta.accentHex }}
              >
                {cueMeta.headline}
              </div>
              <div className="text-xs sm:text-sm text-slate-200 mt-1">{cueMeta.subline}</div>
            </div>
          </div>
        </div>
      )}

      {/* COUNTDOWN OVERLAY */}
      {phase === 'COUNTDOWN' && (
        <div className="pointer-events-none absolute inset-0 z-30 flex flex-col items-center justify-center bg-slate-950/45 backdrop-blur-[2px]">
          <div className="font-mono tabular-nums text-8xl sm:text-9xl font-black text-amber-400 drop-shadow-[0_8px_28px_rgba(0,0,0,0.85)]">
            {countdownNum}
          </div>
          <p className="mt-3 text-base sm:text-xl font-semibold text-white">
            Prepárate frente a la pantalla
          </p>
        </div>
      )}

      {/* PRE-MISSION BRIEFING OVERLAY */}
      {phase === 'READY' && (
        <div className="absolute inset-0 z-30 flex items-center justify-center p-4 sm:p-8 bg-slate-950/75 backdrop-blur-md">
          <div className="w-full max-w-2xl rounded-2xl bg-slate-900/95 border border-white/12 p-6 sm:p-8 shadow-2xl space-y-6">
            <div className="space-y-2">
              <div className="text-xs font-medium text-amber-400 flex items-center gap-2">
                <span>Cardio HIIT Cinemático</span>
                <span aria-hidden="true">·</span>
                <span>2 min 30 s</span>
                <span aria-hidden="true">·</span>
                <span>6 Escenas de Acción</span>
              </div>
              <h1 className="font-display text-3xl sm:text-4xl font-extrabold tracking-tight text-white [text-wrap:balance]">
                Action Fit: Misión Ciudad
              </h1>
              <p className="text-sm sm:text-base text-slate-300 leading-relaxed">
                Sobrevive a una persecución en 1ª persona: emboscada en la ventana con saltos rápidos a los pies, barridos láser en sentadilla y combate cercano contra drones.
              </p>
            </div>

            {/* Play Mode Segmented Selector */}
            <div className="space-y-2">
              <div className="text-xs font-medium text-slate-400">Modo de entrenamiento</div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setPlayMode('interactive')}
                  className={`flex items-center gap-3 px-4 py-3 rounded-xl border text-left transition-colors cursor-pointer ${
                    playMode === 'interactive'
                      ? 'bg-amber-500/15 border-amber-400 text-white'
                      : 'bg-slate-950/60 border-white/10 text-slate-300 hover:border-white/25'
                  }`}
                >
                  <Zap className="w-5 h-5 text-amber-400 shrink-0" />
                  <div className="min-w-0">
                    <div className="text-sm font-bold whitespace-nowrap">Interactivo (Cámara / Teclado)</div>
                    <div className="text-xs text-slate-400 truncate">Detecta saltos, sentadillas y puños</div>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setPlayMode('youtube-auto')}
                  className={`flex items-center gap-3 px-4 py-3 rounded-xl border text-left transition-colors cursor-pointer ${
                    playMode === 'youtube-auto'
                      ? 'bg-cyan-500/15 border-cyan-400 text-white'
                      : 'bg-slate-950/60 border-white/10 text-slate-300 hover:border-white/25'
                  }`}
                >
                  <Video className="w-5 h-5 text-cyan-400 shrink-0" />
                  <div className="min-w-0">
                    <div className="text-sm font-bold whitespace-nowrap">Modo Vídeo / YouTube</div>
                    <div className="text-xs text-slate-400 truncate">Piloto automático perfecto para seguir en TV</div>
                  </div>
                </button>
              </div>
            </div>

            {/* Voice toggle + Scene Jump Preview */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-1 border-t border-white/10">
              <button
                type="button"
                onClick={() => setVoiceEnabled((v) => !v)}
                className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-slate-200 transition-colors cursor-pointer whitespace-nowrap"
              >
                {voiceEnabled ? <Volume2 className="w-4 h-4 text-emerald-400" /> : <VolumeX className="w-4 h-4 text-slate-400" />}
                <span>{voiceEnabled ? 'Voz guía activada' : 'Voz guía silenciada'}</span>
              </button>

              {assetsReady && (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => startMission(24)}
                    className="px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-amber-300 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    Probar Escena Ventana
                  </button>
                  <button
                    type="button"
                    onClick={() => startMission(68)}
                    className="px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-cyan-300 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    Probar Dron Láser
                  </button>
                </div>
              )}
            </div>

            {/* Primary Action */}
            {!assetsReady ? (
              <div className="space-y-2">
                <div className="flex justify-between text-xs text-slate-300">
                  <span>Cargando escenario urbano 3D...</span>
                  <span className="font-mono tabular-nums">{loadPct}%</span>
                </div>
                <div className="h-2 w-full rounded-full bg-slate-800 overflow-hidden">
                  <div
                    className="h-full bg-amber-400 transition-[width] duration-150"
                    style={{ width: `${loadPct}%` }}
                  />
                </div>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => startMission(0)}
                className="w-full py-4 px-6 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-display text-lg font-extrabold flex items-center justify-center gap-2.5 transition-colors cursor-pointer shadow-lg"
              >
                <Play className="w-5 h-5 fill-current" />
                <span>Empezar Misión (2:30)</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* MISSION COMPLETE HIIT SUMMARY */}
      {phase === 'FINISHED' && (
        <div className="absolute inset-0 z-30 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-md">
          <div className="w-full max-w-lg rounded-2xl bg-slate-900 border border-white/15 p-6 sm:p-8 shadow-2xl space-y-6 text-center">
            <div className="space-y-1">
              <div className="text-xs font-semibold text-emerald-400">Extracción completada</div>
              <h2 className="font-display text-3xl sm:text-4xl font-extrabold text-white">
                ¡Misión Superada!
              </h2>
            </div>

            <div className="grid grid-cols-3 gap-3 py-4 border-y border-white/10">
              <div>
                <div className="text-xs text-slate-400">Calorías</div>
                <div className="font-mono tabular-nums text-2xl sm:text-3xl font-bold text-amber-400 mt-1">
                  {kcal}
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-400">Precisión</div>
                <div className="font-mono tabular-nums text-2xl sm:text-3xl font-bold text-cyan-400 mt-1">
                  {accuracyPct}%
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-400">Mejor Combo</div>
                <div className="font-mono tabular-nums text-2xl sm:text-3xl font-bold text-white mt-1">
                  x{maxCombo}
                </div>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row gap-3">
              <button
                type="button"
                onClick={() => startMission(0)}
                className="flex-1 py-3.5 px-5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-display font-extrabold flex items-center justify-center gap-2 cursor-pointer transition-colors"
              >
                <RotateCcw className="w-4 h-4" />
                <span>Repetir Misión</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  phaseRef.current = 'READY';
                  setPhase('READY');
                }}
                className="py-3.5 px-5 rounded-xl bg-slate-800 hover:bg-slate-700 text-white font-semibold cursor-pointer transition-colors"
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
              {webglError ?? 'Se perdió temporalmente el contexto WebGL. Recarga la pantalla para continuar.'}
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
