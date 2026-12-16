import { useCallback, useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { BlueHudHead, RedHudHead } from '../assets/jumpContest';
import { soundFx } from '../audio/soundEffects';
import {
  attachBasketToCharacter,
  buildOrchardWorld3D,
  ORCHARD_LANE_X,
  type FruitKind3D,
  type OrchardWorld3D,
} from '../three/cazafrutas/orchard3d';
import {
  createBlueSpiky3D,
  createRedCloud3D,
  type Character3DRig,
} from '../three/speedRun/characters3d';
import { createSpeedRunMaterials } from '../three/speedRun/materials';
import type { GameStateSnapshot, LanePosition, TelemetryPacket } from '../types/game';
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

interface Cazafrutas3DGameProps {
  telemetryP1: TelemetryPacket | null;
  telemetryP2?: TelemetryPacket | null;
  playerCount: 1 | 2;
  onPlayerCountChange: (count: 1 | 2) => void;
  onGameStateChange?: (snapshot: GameStateSnapshot) => void;
  onSwitchTo2D?: () => void;
  externalPaused?: boolean;
  fullscreenLayout?: boolean;
}

type Phase = 'READY' | 'PLAYING' | 'FINISHED';

interface PlayerRuntime3D {
  id: 1 | 2;
  isCpu: boolean;
  lane: 0 | 1 | 2;
  x: number;
  y: number;
  vy: number;
  grounded: boolean;
  score: number;
  combo: number;
  catchFlashTimer: number;
  bonkTimer: number;
  idleCycle: number;
  lastJumpSeq: number | null;
  lastLane: LanePosition;
  cpuTimer: number;
}

interface FallingFruit3D {
  id: number;
  kind: FruitKind3D;
  lane: 0 | 1 | 2;
  x: number;
  y: number;
  z: number;
  vy: number;
  rotSpeed: number;
  highBonus: boolean;
  mesh: THREE.Group;
  ringMesh: THREE.Mesh;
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

const DURATION_OPTIONS = [30, 45, 60];

function formatClockTime(sec: number): string {
  const safe = Math.max(0, Math.ceil(sec));
  const mins = Math.floor(safe / 60);
  const rem = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

function laneToIdx(lane: LanePosition): 0 | 1 | 2 {
  if (lane === 'MOVE_LEFT') return 0;
  if (lane === 'MOVE_RIGHT') return 2;
  return 1;
}

function createInitialPlayer(id: 1 | 2, playerCount: 1 | 2): PlayerRuntime3D {
  const lane: 0 | 1 | 2 = id === 1 ? (playerCount === 1 ? 1 : 0) : 2;
  return {
    id,
    isCpu: false,
    lane,
    x: ORCHARD_LANE_X[lane],
    y: 0,
    vy: 0,
    grounded: true,
    score: 0,
    combo: 0,
    catchFlashTimer: 0,
    bonkTimer: 0,
    idleCycle: id === 1 ? 0 : Math.PI * 0.65,
    lastJumpSeq: null,
    lastLane: 'CENTER',
    cpuTimer: 0.35,
  };
}

export function Cazafrutas3DGame({
  telemetryP1,
  telemetryP2 = null,
  playerCount,
  onPlayerCountChange,
  onGameStateChange,
  onSwitchTo2D,
  externalPaused = false,
  fullscreenLayout = false,
}: Cazafrutas3DGameProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);

  const [phase, setPhase] = useState<Phase>('READY');
  const [durationSec, setDurationSec] = useState<number>(45);
  const [remainingSec, setRemainingSec] = useState<number>(45);
  const [scoreP1, setScoreP1] = useState(0);
  const [scoreP2, setScoreP2] = useState(0);
  const [comboP1, setComboP1] = useState(0);
  const [bannerText, setBannerText] = useState<string | null>(null);
  const [unlockedBadge, setUnlockedBadge] = useState<string | null>(null);
  const [contextLost, setContextLost] = useState(false);
  const [webglError, setWebglError] = useState<string | null>(null);

  const phaseRef = useRef<Phase>('READY');
  const durationSecRef = useRef<number>(45);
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

  const playersRef = useRef<[PlayerRuntime3D, PlayerRuntime3D]>([
    createInitialPlayer(1, playerCount),
    createInitialPlayer(2, playerCount),
  ]);
  const worldRef = useRef<OrchardWorld3D | null>(null);
  const fruitsGroupRef = useRef<THREE.Group | null>(null);
  const fruitsRef = useRef<FallingFruit3D[]>([]);
  const fruitMeshPoolRef = useRef<Record<FruitKind3D, THREE.Group[]>>({
    apple: [],
    orange: [],
    banana: [],
    golden: [],
    pinecone: [],
  });
  const ringPoolRef = useRef<Record<FruitKind3D, THREE.Mesh[]>>({
    apple: [],
    orange: [],
    banana: [],
    golden: [],
    pinecone: [],
  });
  const nextFruitIdRef = useRef(1);
  const spawnTimerRef = useRef(0.35);
  const roundStartPerfRef = useRef(0);
  const recordedFinishRef = useRef(false);
  const manualActionQueueRef = useRef<
    Array<{ player: 1 | 2; action: 'LEFT' | 'RIGHT' | 'JUMP' }>
  >([]);
  const bannerTimerRef = useRef<number | null>(null);
  const lastJumpSeqP1BusRef = useRef<number | null>(null);
  const lastJumpSeqP2BusRef = useRef<number | null>(null);

  useEffect(() => {
    return liveTelemetryBus.subscribeTelemetry((pkt) => {
      if (pkt.playerSlot === 2) {
        telemetryP2Ref.current = pkt;
        if (typeof pkt.jumpSeq === 'number') {
          if (lastJumpSeqP2BusRef.current !== null && pkt.jumpSeq > lastJumpSeqP2BusRef.current && phaseRef.current === 'PLAYING') {
            manualActionQueueRef.current.push({ player: 2, action: 'JUMP' });
          }
          lastJumpSeqP2BusRef.current = pkt.jumpSeq;
        }
      } else {
        telemetryP1Ref.current = pkt;
        if (typeof pkt.jumpSeq === 'number') {
          if (lastJumpSeqP1BusRef.current !== null && pkt.jumpSeq > lastJumpSeqP1BusRef.current && phaseRef.current === 'PLAYING') {
            manualActionQueueRef.current.push({ player: 1, action: 'JUMP' });
          }
          lastJumpSeqP1BusRef.current = pkt.jumpSeq;
        }
        if (pkt.p2 && typeof pkt.p2.jumpSeq === 'number' && playerCountRef.current === 2) {
          if (lastJumpSeqP2BusRef.current !== null && pkt.p2.jumpSeq > lastJumpSeqP2BusRef.current && phaseRef.current === 'PLAYING') {
            manualActionQueueRef.current.push({ player: 2, action: 'JUMP' });
          }
          lastJumpSeqP2BusRef.current = pkt.p2.jumpSeq;
        }
      }
    });
  }, []);

  const showBanner = useCallback((text: string) => {
    setBannerText(text);
    if (bannerTimerRef.current) window.clearTimeout(bannerTimerRef.current);
    bannerTimerRef.current = window.setTimeout(() => {
      setBannerText(null);
    }, 950);
  }, []);

  const clearAllFruits = useCallback(() => {
    for (const f of fruitsRef.current) {
      f.mesh.visible = false;
      f.ringMesh.visible = false;
      fruitMeshPoolRef.current[f.kind].push(f.mesh);
      ringPoolRef.current[f.kind].push(f.ringMesh);
    }
    fruitsRef.current = [];
  }, []);

  const resetArenaState = useCallback(
    (targetPhase: Phase, customSecs?: number) => {
      const secs = customSecs ?? durationSecRef.current;
      durationSecRef.current = secs;
      setDurationSec(secs);

      clearAllFruits();
      spawnTimerRef.current = 0.25;
      recordedFinishRef.current = false;
      roundStartPerfRef.current = performance.now();

      const count = playerCountRef.current;
      playersRef.current = [
        createInitialPlayer(1, count),
        createInitialPlayer(2, count),
      ];

      phaseRef.current = targetPhase;
      setPhase(targetPhase);
      setRemainingSec(secs);
      setScoreP1(0);
      setScoreP2(0);
      setComboP1(0);
      setBannerText(null);
      setUnlockedBadge(null);
    },
    [clearAllFruits],
  );

  const startGameImmediate = useCallback(
    (customSecs?: number) => {
      resetArenaState('PLAYING', customSecs);
      soundFx.playCountdownTick();
    },
    [resetArenaState],
  );

  const pendingCustomSecsRef = useRef<number | undefined>(undefined);
  const { countdownSec, isCountingDown, beginCountdown } = useMokoCountdown({
    onComplete: () => {
      const customSecs = pendingCustomSecsRef.current;
      pendingCustomSecsRef.current = undefined;
      startGameImmediate(customSecs);
    },
    externalPaused,
  });

  const startGame = useCallback(
    (customSecs?: number) => {
      if (isCountingDown) return;
      pendingCustomSecsRef.current = customSecs;
      beginCountdown();
    },
    [beginCountdown, isCountingDown],
  );

  useRemoteGameCommands({
    onStartGame: () => {
      if ((phaseRef.current === 'READY' || phaseRef.current === 'FINISHED') && !isCountingDown) {
        startGame();
      }
    },
  });

  useEffect(() => {
    onGameStateRef.current?.({
      game: 'fruit-catcher-3d',
      status: isCountingDown ? 'COUNTDOWN' : phase,
      countdownSec: countdownSec ?? undefined,
      jumps: scoreP1,
      jumpsP2: scoreP2,
      remainingSec,
      durationSec,
      playerCount,
    });
  }, [phase, isCountingDown, countdownSec, scoreP1, scoreP2, remainingSec, durationSec, playerCount]);

  useEffect(() => {
    if (phaseRef.current === 'READY') {
      resetArenaState('READY');
    }
  }, [playerCount, resetArenaState]);

  useEffect(() => {
    return () => {
      if (bannerTimerRef.current) window.clearTimeout(bannerTimerRef.current);
    };
  }, []);

  // Keyboard support for testing or couch play
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat) return;
      if (phaseRef.current !== 'PLAYING') {
        if (e.code === 'Space' || e.code === 'Enter') {
          e.preventDefault();
          startGame();
        }
        return;
      }

      if (e.code === 'KeyA') manualActionQueueRef.current.push({ player: 1, action: 'LEFT' });
      else if (e.code === 'KeyD') manualActionQueueRef.current.push({ player: 1, action: 'RIGHT' });
      else if (e.code === 'KeyW' || e.code === 'Space') {
        e.preventDefault();
        manualActionQueueRef.current.push({ player: 1, action: 'JUMP' });
      } else if (e.code === 'ArrowLeft') {
        e.preventDefault();
        manualActionQueueRef.current.push({
          player: playerCountRef.current === 2 ? 2 : 1,
          action: 'LEFT',
        });
      } else if (e.code === 'ArrowRight') {
        e.preventDefault();
        manualActionQueueRef.current.push({
          player: playerCountRef.current === 2 ? 2 : 1,
          action: 'RIGHT',
        });
      } else if (e.code === 'ArrowUp' || e.code === 'Enter') {
        e.preventDefault();
        manualActionQueueRef.current.push({
          player: playerCountRef.current === 2 ? 2 : 1,
          action: 'JUMP',
        });
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [startGame]);

  // Dedicated Three.js WebGL Scene Lifecycle
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const cfg = getThreeRenderConfig();
    const isSoftwareGl = cfg.isSoftwareGl;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = createSafeWebGLRenderer({
        antialias: cfg.antialias,
        powerPreference: cfg.tier === 'tv-low' ? 'low-power' : 'high-performance',
        alpha: false,
        stencil: false,
      });
    } catch {
      setWebglError('Tu navegador no permite WebGL 3D. Puedes usar Cazafrutas 2D.');
      return;
    }

    const initW = Math.max(320, container.clientWidth);
    const initH = Math.max(240, container.clientHeight);
    const initSized = computeCappedRenderSize(
      initW,
      initH,
      cfg.maxInternalWidth,
      cfg.maxInternalHeight,
    );
    renderer.setPixelRatio(cfg.pixelRatio);
    renderer.setSize(initSized.width, initSized.height, false);
    const scaler = new AdaptiveResolutionScaler(
      renderer,
      cfg.pixelRatio,
      cfg.isSoftwareGl || cfg.isTv ? 0.6 : 0.75,
    );
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = cfg.useACES ? THREE.ACESFilmicToneMapping : THREE.NoToneMapping;
    if (cfg.useACES) {
      renderer.toneMappingExposure = 1.08;
    }
    renderer.shadowMap.enabled = cfg.shadows;
    if (cfg.shadows) {
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    }
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x38bdf8);
    scene.fog = new THREE.Fog(0x7dd3fc, 22, 62);

    const camera = new THREE.PerspectiveCamera(50, initW / initH, 0.1, 120);
    camera.position.set(0, 5.2, 10.6);
    camera.lookAt(0, 1.8, -0.5);

    let pmremGenerator: THREE.PMREMGenerator | null = null;
    let envTarget: THREE.WebGLRenderTarget | null = null;
    if (cfg.useEnvMap) {
      pmremGenerator = new THREE.PMREMGenerator(renderer);
      envTarget = pmremGenerator.fromScene(new RoomEnvironment(), 0.04);
      scene.environment = envTarget.texture;
    }

    const hemiLight = new THREE.HemisphereLight(
      0xe0f2fe,
      0x65a30d,
      cfg.useEnvMap ? 1.0 : 1.35,
    );
    scene.add(hemiLight);

    const sunLight = new THREE.DirectionalLight(0xfff7ed, cfg.useEnvMap ? 1.85 : 2.1);
    sunLight.position.set(10, 18, 12);
    if (cfg.shadows) {
      sunLight.castShadow = true;
      sunLight.shadow.mapSize.set(1024, 1024);
      sunLight.shadow.camera.near = 2;
      sunLight.shadow.camera.far = 45;
      sunLight.shadow.camera.left = -10;
      sunLight.shadow.camera.right = 10;
      sunLight.shadow.camera.top = 10;
      sunLight.shadow.camera.bottom = -10;
      sunLight.shadow.bias = -0.0005;
    }
    scene.add(sunLight);

    const mats = createSpeedRunMaterials();
    const world = buildOrchardWorld3D(mats);
    scene.add(world.group);
    worldRef.current = world;

    const fruitsGroup = new THREE.Group();
    scene.add(fruitsGroup);
    fruitsGroupRef.current = fruitsGroup;

    // Pre-warm fruit & target ring pools so zero meshes/shaders compile during gameplay
    const kinds: FruitKind3D[] = ['apple', 'orange', 'banana', 'golden', 'pinecone'];
    fruitMeshPoolRef.current = { apple: [], orange: [], banana: [], golden: [], pinecone: [] };
    ringPoolRef.current = { apple: [], orange: [], banana: [], golden: [], pinecone: [] };
    for (const k of kinds) {
      for (let i = 0; i < 3; i++) {
        const m = world.createFruitMesh(k);
        m.visible = false;
        fruitsGroup.add(m);
        fruitMeshPoolRef.current[k].push(m);

        const r = world.createTargetRingMesh(k);
        r.visible = false;
        fruitsGroup.add(r);
        ringPoolRef.current[k].push(r);
      }
    }

    const blueRig = createBlueSpiky3D(mats);
    const redRig = createRedCloud3D(mats);
    const disposeBasket1 = attachBasketToCharacter(blueRig, mats);
    const disposeBasket2 = attachBasketToCharacter(redRig, mats);
    scene.add(blueRig.root);
    scene.add(redRig.root);

    // Smoke puff pool
    const smokeGeo = new THREE.SphereGeometry(0.28, 10, 8);
    const smokePool: SmokePuffParticle[] = [];
    for (let i = 0; i < 24; i++) {
      const m = new THREE.Mesh(smokeGeo, mats.smokePuff);
      m.visible = false;
      scene.add(m);
      smokePool.push({ mesh: m, active: false, age: 0, life: 0.45, vx: 0, vy: 0, vz: 0 });
    }

    if (!isSoftwareGl) {
      try {
        renderer.compile(scene, camera);
      } catch {
        // Ignore non-fatal compile prewarm errors on restricted TV GPUs
      }
    }

    const spawnSmokeBurst = (x: number, y: number, z: number, count: number) => {
      let spawned = 0;
      for (const p of smokePool) {
        if (!p.active) {
          p.active = true;
          p.age = 0;
          p.life = 0.34 + Math.random() * 0.16;
          p.mesh.position.set(
            x + (Math.random() - 0.5) * 0.6,
            y + 0.15,
            z + (Math.random() - 0.5) * 0.6,
          );
          p.mesh.scale.setScalar(0.55);
          p.mesh.visible = true;
          p.vx = (Math.random() - 0.5) * 2.2;
          p.vy = 1.0 + Math.random() * 1.4;
          p.vz = (Math.random() - 0.5) * 2.0;
          spawned++;
          if (spawned >= count) break;
        }
      }
    };

    const handleResize = () => {
      if (!container) return;
      const rw = Math.max(320, container.clientWidth);
      const rh = Math.max(240, container.clientHeight);
      const aspect = rw / rh;
      camera.aspect = aspect;
      camera.fov = aspect < 1 ? 64 : 50;
      camera.updateProjectionMatrix();
      const sized = computeCappedRenderSize(
        rw,
        rh,
        cfg.maxInternalWidth,
        cfg.maxInternalHeight,
      );
      renderer.setSize(sized.width, sized.height, false);
    };

    const resizeObserver =
      typeof ResizeObserver !== 'undefined' ? new ResizeObserver(handleResize) : null;
    resizeObserver?.observe(container);
    window.addEventListener('resize', handleResize);
    handleResize();

    const onContextLost = (e: Event) => {
      e.preventDefault();
      setContextLost(true);
    };
    const onContextRestored = () => {
      setContextLost(false);
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', onContextRestored);

    let disposed = false;
    let rafId = 0;
    let prevPerf = performance.now();
    let lastHudPushPerf = 0;

    const triggerJump3D = (p: PlayerRuntime3D) => {
      if (p.grounded || p.y <= 0.08) {
        p.vy = 10.6;
        p.grounded = false;
        spawnSmokeBurst(p.x, 0, 0.25, 4);
        if (p.id === 1) soundFx.playFunnyJumpP1();
        else soundFx.playFunnyJumpP2();
      }
    };

    const tick = () => {
      if (disposed) return;

      const now = performance.now();
      const frameMs = now - prevPerf;
      scaler.recordFrame(frameMs);
      const dt = Math.min(0.05, Math.max(0.001, frameMs / 1000));
      prevPerf = now;
      const elapsedSec = now / 1000;

      const [p1, p2] = playersRef.current;

      // Consume queued manual/keyboard actions
      if (externalPausedRef.current) {
        manualActionQueueRef.current.length = 0;
        if (phaseRef.current === 'PLAYING') {
          roundStartPerfRef.current += frameMs;
        }
      } else {
        while (manualActionQueueRef.current.length > 0) {
          const evt = manualActionQueueRef.current.shift()!;
          const target = evt.player === 1 ? p1 : p2;
          if (evt.action === 'LEFT') target.lane = Math.max(0, target.lane - 1) as 0 | 1 | 2;
          else if (evt.action === 'RIGHT') target.lane = Math.min(2, target.lane + 1) as 0 | 1 | 2;
          else if (evt.action === 'JUMP') triggerJump3D(target);
        }
      }

      if (phaseRef.current === 'PLAYING' && !externalPausedRef.current) {
        const roundElapsedSec = (now - roundStartPerfRef.current) / 1000;
        const remSec = Math.max(0, durationSecRef.current - roundElapsedSec);

        if (remSec <= 0) {
          phaseRef.current = 'FINISHED';
          setPhase('FINISHED');
          setRemainingSec(0);
          clearAllFruits();
          soundFx.playRoundFinish();
          if (!recordedFinishRef.current) {
            recordedFinishRef.current = true;
            const bestHuman = Math.max(
              p1.score,
              playerCountRef.current === 2 ? p2.score : 0,
            );
            const res = recordMokoGameResult({
              game: 'fruit-catcher-3d',
              score: bestHuman,
              playerCount: playerCountRef.current,
            });
            if (res.newlyUnlocked.length > 0) {
              setUnlockedBadge(res.newlyUnlocked[0].title);
              soundFx.playAchievementUnlock();
            }
            onGameStateRef.current?.({
              game: 'fruit-catcher-3d',
              status: 'FINISHED',
              jumps: p1.score,
              jumpsP2: p2.score,
              remainingSec: 0,
              durationSec: durationSecRef.current,
              playerCount: playerCountRef.current,
            });
          }
        } else {
          // Camera telemetry P1
          const t1 = telemetryP1Ref.current;
          if (t1) {
            if (t1.lane !== p1.lastLane) {
              p1.lane = laneToIdx(t1.lane);
              p1.lastLane = t1.lane;
            }
            if (typeof t1.jumpSeq === 'number' && t1.jumpSeq !== p1.lastJumpSeq) {
              p1.lastJumpSeq = t1.jumpSeq;
              triggerJump3D(p1);
            } else if (t1.activeActions.includes('JUMP') && p1.grounded) {
              triggerJump3D(p1);
            }
          }

          // Camera telemetry P2 (only in 2-player mode)
          if (playerCountRef.current === 2) {
            const p2Src = telemetryP2Ref.current ?? telemetryP1Ref.current?.p2;
            if (p2Src) {
              const p2Actions = p2Src.activeActions;
              const p2JumpSeq = p2Src.jumpSeq;
              if (p2Actions.includes('MOVE_LEFT')) p2.lane = 0;
              else if (p2Actions.includes('MOVE_RIGHT')) p2.lane = 2;
              if (typeof p2JumpSeq === 'number' && p2JumpSeq !== p2.lastJumpSeq) {
                p2.lastJumpSeq = p2JumpSeq;
                triggerJump3D(p2);
              } else if (p2Actions.includes('JUMP') && p2.grounded) {
                triggerJump3D(p2);
              }
            }
          }

          // Spawn 3D falling fruits
          spawnTimerRef.current -= dt;
          if (spawnTimerRef.current <= 0) {
            spawnTimerRef.current = Math.max(0.38, 0.74 - roundElapsedSec * 0.005);
            const lane = Math.floor(Math.random() * 3) as 0 | 1 | 2;
            const r = Math.random();
            let kind: FruitKind3D = 'apple';
            let highBonus = false;
            if (r < 0.14) kind = 'pinecone';
            else if (r < 0.3) {
              kind = 'golden';
              highBonus = true;
            } else if (r < 0.55) kind = 'banana';
            else if (r < 0.78) kind = 'orange';

            let mesh = fruitMeshPoolRef.current[kind].pop();
            if (!mesh) {
              mesh = world.createFruitMesh(kind);
              fruitsGroup.add(mesh);
            }
            let ringMesh = ringPoolRef.current[kind].pop();
            if (!ringMesh) {
              ringMesh = world.createTargetRingMesh(kind);
              fruitsGroup.add(ringMesh);
            }
            const fx = ORCHARD_LANE_X[lane];
            const fz = 0.25;
            mesh.position.set(fx, 8.6, fz);
            mesh.visible = true;
            ringMesh.position.set(fx, 0.03, fz);
            ringMesh.visible = true;

            fruitsRef.current.push({
              id: nextFruitIdRef.current++,
              kind,
              lane,
              x: fx,
              y: 8.6,
              z: fz,
              vy: 3.1 + Math.min(2.1, roundElapsedSec * 0.04) + Math.random() * 0.9,
              rotSpeed: (Math.random() - 0.5) * 2.8,
              highBonus,
              mesh,
              ringMesh,
            });
          }

          // Update falling fruits & check 3D catches (in-place to avoid per-frame array GC)
          const fruits = fruitsRef.current;
          for (let i = fruits.length - 1; i >= 0; i--) {
            const fruit = fruits[i];
            fruit.y -= fruit.vy * dt;
            fruit.mesh.position.y = fruit.y;
            fruit.mesh.rotation.y += fruit.rotSpeed * dt;

            const ringScale = Math.max(0.45, 1.25 - fruit.y * 0.08);
            fruit.ringMesh.scale.setScalar(ringScale);

            let caught = false;
            for (const p of playersRef.current) {
              if (playerCountRef.current === 1 && p.id === 2) continue;
              const basketY = p.y + 0.85;
              const dx = Math.abs(fruit.x - p.x);
              const dy = Math.abs(fruit.y - basketY);
              if (dx < 0.95 && dy < 0.85) {
                caught = true;
                if (fruit.kind === 'pinecone') {
                  p.score = Math.max(0, p.score - 2);
                  p.combo = 0;
                  p.bonkTimer = 0.4;
                  soundFx.playObstacleBonk();
                  showBanner(`${p.id === 1 ? '🔵' : '🔴'} -2 ¡Pincha!`);
                } else {
                  const pts = fruit.kind === 'golden' ? 4 : fruit.kind === 'banana' ? 2 : 1;
                  p.combo += 1;
                  const bonus = p.combo >= 5 ? 1 : 0;
                  p.score += pts + bonus;
                  p.catchFlashTimer = 0.28;
                  spawnSmokeBurst(p.x, basketY, 0.6, 4);
                  if (fruit.kind === 'golden') {
                    soundFx.playCoinCollect();
                    showBanner(`${p.id === 1 ? '🔵' : '🔴'} +${pts + bonus} ¡DORADA!`);
                  } else {
                    soundFx.playFruitPop();
                  }
                }
                break;
              }
            }

            if (caught || fruit.y < -0.25) {
              fruit.mesh.visible = false;
              fruit.ringMesh.visible = false;
              fruitMeshPoolRef.current[fruit.kind].push(fruit.mesh);
              ringPoolRef.current[fruit.kind].push(fruit.ringMesh);
              fruits.splice(i, 1);
            }
          }
        }
      }

      // Step player 3D physics & character rigs (always animate smoothly)
      const stepPlayerRig = (p: PlayerRuntime3D, rig: Character3DRig, zOffset: number) => {
        const targetX = ORCHARD_LANE_X[p.lane];
        const dx = targetX - p.x;
        p.x += dx * Math.min(1, dt * 11);

        if (!p.grounded || p.y > 0 || p.vy !== 0) {
          p.y += p.vy * dt;
          p.vy -= 26 * dt;
          if (p.y <= 0) {
            p.y = 0;
            p.vy = 0;
            p.grounded = true;
          }
        }

        p.catchFlashTimer = Math.max(0, p.catchFlashTimer - dt);
        p.bonkTimer = Math.max(0, p.bonkTimer - dt);
        p.idleCycle += dt * (Math.abs(dx) > 0.15 ? 11 : 4.2);

        rig.root.position.set(p.x, p.y, 0.25 + zOffset);

        const stretchY = p.grounded ? (p.catchFlashTimer > 0 ? 1.12 : 1) : 1.1;
        const stretchXZ = p.grounded ? (p.catchFlashTimer > 0 ? 1.08 : 1) : 0.92;
        rig.bodyGroup.scale.set(stretchXZ, stretchY, stretchXZ);

        // Slight turn into movement while always keeping expressive faces visible toward camera!
        const leanY = Math.max(-0.45, Math.min(0.45, dx * 0.22));
        rig.bodyGroup.rotation.y = THREE.MathUtils.damp(rig.bodyGroup.rotation.y, leanY, 10, dt);
        rig.bodyGroup.rotation.z = THREE.MathUtils.damp(rig.bodyGroup.rotation.z, -dx * 0.08, 10, dt);
        rig.bodyGroup.rotation.x = p.bonkTimer > 0 ? -0.35 : 0;
        rig.bodyGroup.position.y =
          0.96 + (p.grounded ? Math.abs(Math.sin(p.idleCycle)) * 0.07 : 0);

        const swing = Math.abs(dx) > 0.15 && p.grounded ? Math.sin(p.idleCycle) * 0.7 : 0;
        rig.leftLeg.rotation.x = swing;
        rig.rightLeg.rotation.x = -swing;
        rig.leftArm.rotation.z = !p.grounded ? -0.75 : Math.sin(p.idleCycle) * 0.25;
        rig.rightArm.rotation.z = !p.grounded ? 0.75 : -Math.sin(p.idleCycle) * 0.25;

        const shadowScale = Math.max(0.4, 1 - p.y * 0.16);
        rig.shadow.scale.setScalar(shadowScale);
        rig.shadow.position.y = 0.03 - p.y;
      };

      stepPlayerRig(p1, blueRig, 0.12);
      if (playerCountRef.current === 1) {
        redRig.root.visible = false;
      } else {
        redRig.root.visible = true;
        stepPlayerRig(p2, redRig, -0.12);
      }

      // Gentle floating clouds
      for (let i = 0; i < world.clouds.length; i++) {
        const c = world.clouds[i];
        const baseY = (c.userData.baseY as number | undefined) ?? c.position.y;
        c.userData.baseY = baseY;
        c.position.y = baseY + Math.sin(elapsedSec * 0.9 + i) * 0.28;
      }

      // Update smoke puffs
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

      // Throttled HUD sync (only updates React when discrete values actually change)
      if (now - lastHudPushPerf > 100) {
        lastHudPushPerf = now;
        setScoreP1((prev) => (prev === p1.score ? prev : p1.score));
        setScoreP2((prev) => (prev === p2.score ? prev : p2.score));
        setComboP1((prev) => (prev === p1.combo ? prev : p1.combo));
        if (phaseRef.current === 'PLAYING') {
          const roundElapsedSec = (now - roundStartPerfRef.current) / 1000;
          const remCeil = Math.max(0, Math.ceil(durationSecRef.current - roundElapsedSec));
          setRemainingSec((prev) => {
            if (prev === remCeil) return prev;
            onGameStateRef.current?.({
              game: 'fruit-catcher-3d',
              status: 'PLAYING',
              jumps: p1.score,
              jumpsP2: p2.score,
              remainingSec: remCeil,
              durationSec: durationSecRef.current,
              playerCount: playerCountRef.current,
            });
            return remCeil;
          });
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

    if (isSoftwareGl) tick();
    else rafId = requestAnimationFrame(tick);

    const disposeAll = () => {
      if (disposed) return;
      disposed = true;
      cancelAnimationFrame(rafId);
      clearTimeout(syncTimerId);
      resizeObserver?.disconnect();
      window.removeEventListener('resize', handleResize);
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', onContextRestored);

      clearAllFruits();
      disposeBasket1();
      disposeBasket2();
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
      fruitsGroupRef.current = null;
    };

    const unregisterMemory = registerMemoryCleanup(disposeAll);

    return () => {
      unregisterMemory();
      disposeAll();
    };
  }, [clearAllFruits, showBanner]);

  const progressPct = Math.max(0, Math.min(100, (remainingSec / Math.max(1, durationSec)) * 100));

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

      {/* Top HUD Matching Speed Run 3D */}
      <div
        className={`pointer-events-none absolute top-3 inset-x-3 sm:top-4 sm:inset-x-5 z-10 flex items-start justify-between gap-2 ${
          fullscreenLayout ? 'pr-40 sm:pr-44' : ''
        }`}
      >
        {/* Top-Left: Blue & Red Fruit Score Badges */}
        <div className="flex items-center gap-2 sm:gap-3">
          <div className="flex items-center gap-2 bg-[#0055FF] border-4 border-white rounded-2xl px-2.5 py-1.5 shadow-[0_5px_0_rgba(15,23,42,0.35)]">
            <div className="scale-75 -my-2 -mx-1.5">
              <BlueHudHead />
            </div>
            <span className="font-display font-mono tabular-nums text-2xl sm:text-3xl font-extrabold text-white pr-1">
              {scoreP1}
            </span>
          </div>

          {playerCount === 2 && (
            <div className="flex items-center gap-2 bg-[#F03A17] border-4 border-white rounded-2xl px-2.5 py-1.5 shadow-[0_5px_0_rgba(15,23,42,0.35)]">
              <div className="scale-75 -my-2 -mx-1.5">
                <RedHudHead />
              </div>
              <span className="font-display font-mono tabular-nums text-2xl sm:text-3xl font-extrabold text-white pr-1">
                {scoreP2}
              </span>
            </div>
          )}
        </div>

        {/* Top-Center: Stopwatch Pill */}
        <div className="flex items-center gap-2.5 bg-[#003399] border-4 border-white rounded-full px-4 py-1.5 shadow-[0_5px_0_rgba(15,23,42,0.35)]">
          <svg viewBox="0 0 36 36" className="w-7 h-7 shrink-0" aria-hidden="true">
            <rect x="14" y="1" width="8" height="4" rx="1.5" fill="#FACC15" />
            <circle cx="18" cy="20" r="13" fill="#FFFFFF" stroke="#60A5FA" strokeWidth="2.5" />
            <line x1="18" y1="20" x2="18" y2="11" stroke="#0f172a" strokeWidth="2.5" strokeLinecap="round" />
            <line x1="18" y1="20" x2="24" y2="20" stroke="#EF4444" strokeWidth="2.2" strokeLinecap="round" />
          </svg>
          <span className="font-display font-mono tabular-nums text-xl sm:text-2xl font-extrabold text-white tracking-wider">
            {formatClockTime(remainingSec)}
          </span>
        </div>

        {/* Top-Right: Time Progress / Combo Pill */}
        <div className="hidden sm:flex items-center gap-2 bg-[#003399] border-4 border-white rounded-full p-1.5 shadow-[0_5px_0_rgba(15,23,42,0.35)]">
          <div className="w-32 md:w-40 h-5 rounded-full bg-[#0f172a] overflow-hidden p-0.5">
            <div
              className={`h-full rounded-full transition-[width] duration-75 ${
                progressPct > 25 ? 'bg-gradient-to-r from-lime-300 to-emerald-400' : 'bg-rose-500'
              }`}
              style={{ width: `${Math.max(4, Math.round(progressPct))}%` }}
            />
          </div>
          <span className="text-lg pr-1" aria-hidden="true">
            🍎
          </span>
        </div>
      </div>

      {/* Floating Bonus/Hazard Banner */}
      {bannerText && (
        <div className="pointer-events-none absolute top-20 left-1/2 -translate-x-1/2 z-20 bg-slate-950/90 border-2 border-amber-300 text-amber-300 font-display font-extrabold text-base sm:text-xl px-4 py-1.5 rounded-2xl shadow-xl">
          {bannerText}
        </div>
      )}

      {/* Bottom-Left: CAZAFRUTAS 3D Badge */}
      {!fullscreenLayout && (
        <div className="pointer-events-none absolute bottom-3 left-3 sm:bottom-4 sm:left-5 z-10 flex items-center gap-2">
          <div
            className={`flex items-center gap-2 border-4 border-white rounded-2xl px-3.5 py-1.5 shadow-[0_5px_0_rgba(15,23,42,0.35)] transition-transform duration-150 ${
              comboP1 >= 5 ? 'bg-[#EF4444] scale-105' : 'bg-[#003399]/95 scale-100'
            }`}
          >
            <span className="text-xl leading-none" aria-hidden="true">
              🍎
            </span>
            <div className="leading-tight">
              <div className="font-display text-xs sm:text-sm font-black italic tracking-wider text-white">
                CAZAFRUTAS 3D
              </div>
              <div className="text-[10px] font-bold text-amber-300">
                {comboP1 >= 3 ? `¡RACHA x${comboP1}!` : 'Muévete · Salta · Atrapa'}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* On-screen test / touch controls when playing */}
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
            onClick={() => manualActionQueueRef.current.push({ player: 1, action: 'RIGHT' })}
            className="h-9 px-2.5 rounded-xl bg-slate-900/85 hover:bg-slate-800 border-2 border-white/60 text-white text-xs font-extrabold cursor-pointer"
          >
            ➡️
          </button>
        </div>
      )}

      <GameCountdownOverlay seconds={countdownSec} />

      {/* Start Overlay Matching Speed Run 3D */}
      {phase === 'READY' && !isCountingDown && (
        <div className="absolute inset-0 z-20 bg-slate-950/65 flex items-center justify-center p-4">
          <div className="bg-[#FFF8E7] border-4 border-white rounded-3xl p-5 sm:p-7 max-w-md w-full text-center space-y-4 shadow-[0_12px_0_rgba(15,23,42,0.35)]">
            <div className="flex items-center justify-center gap-2 flex-wrap">
              <span className="inline-block px-3 py-1 rounded-xl bg-[#0055FF] text-white text-xs font-extrabold tracking-wide">
                EDICIÓN 3D · ESTILO SPEED RUN
              </span>
              {onSwitchTo2D && (
                <button
                  type="button"
                  onClick={onSwitchTo2D}
                  className="px-3 py-1 rounded-xl bg-amber-300 hover:bg-amber-200 text-slate-950 text-xs font-extrabold border-2 border-white shadow cursor-pointer"
                >
                  Ir a versión 2D
                </button>
              )}
            </div>

            <h2 className="font-display text-2xl sm:text-3xl font-extrabold text-slate-900 leading-tight">
              ¡Cazafrutas 3D en el Prado!
            </h2>
            <p className="text-xs sm:text-sm text-slate-700 font-medium leading-relaxed">
              Muévete entre los 3 carriles (Izq / Centro / Der), salta para cazar estrellas doradas
              (+4) y esquiva las piñas oscuras con pinchos.
            </p>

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

            {/* Duration Picker */}
            <div className="grid grid-cols-3 gap-2">
              {DURATION_OPTIONS.map((sec) => (
                <button
                  key={sec}
                  type="button"
                  onClick={() => {
                    durationSecRef.current = sec;
                    setDurationSec(sec);
                    setRemainingSec(sec);
                  }}
                  className={`h-10 rounded-xl border-2 border-white font-mono tabular-nums text-sm font-extrabold transition-colors cursor-pointer ${
                    durationSec === sec
                      ? 'bg-amber-400 text-slate-950 shadow'
                      : 'bg-white hover:bg-amber-50 text-slate-700'
                  }`}
                >
                  {sec}s
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => startGame()}
              className="w-full h-14 rounded-2xl bg-emerald-500 hover:bg-emerald-400 active:translate-y-0.5 text-slate-950 font-display text-lg font-extrabold border-4 border-white shadow-[0_5px_0_#065f46] transition-all cursor-pointer"
            >
              ¡EMPEZAR CAZAFRUTAS 3D! 🍎
            </button>
          </div>
        </div>
      )}

      {/* Finish Podium Overlay Matching Speed Run 3D */}
      {phase === 'FINISHED' && !isCountingDown && !onGameStateChange && (
        <div className="absolute inset-0 z-20 bg-slate-950/70 flex items-center justify-center p-4">
          <div className="bg-[#FFF8E7] border-4 border-white rounded-3xl p-6 sm:p-8 max-w-md w-full text-center space-y-4 shadow-[0_12px_0_rgba(15,23,42,0.4)]">
            <div className="text-4xl">🏆</div>
            {unlockedBadge && (
              <div className="inline-block bg-amber-300 text-slate-950 text-xs font-extrabold px-3 py-1 rounded-full">
                🏅 ¡Nuevo logro: {unlockedBadge}!
              </div>
            )}
            <h2 className="font-display text-2xl sm:text-3xl font-extrabold text-slate-900">
              {playerCount === 1
                ? '¡Cosecha completada!'
                : scoreP1 > scoreP2
                  ? '¡Chispa Azul gana la cosecha!'
                  : scoreP2 > scoreP1
                    ? '¡Nube Roja gana la cosecha!'
                    : '¡Empate de frutas!'}
            </h2>

            {playerCount === 1 ? (
              <div className="bg-[#0055FF] text-white rounded-2xl p-4 border-2 border-white">
                <div className="text-xs font-bold opacity-90">🔵 Chispa Azul · Frutas</div>
                <div className="font-mono tabular-nums text-4xl font-extrabold">
                  {scoreP1} 🍎
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-3 pt-1">
                <div className="bg-[#0055FF] text-white rounded-2xl p-3 border-2 border-white">
                  <div className="text-xs font-bold opacity-90">🔵 Chispa Azul</div>
                  <div className="font-mono tabular-nums text-3xl font-extrabold">
                    {scoreP1} 🍎
                  </div>
                </div>
                <div className="bg-[#F03A17] text-white rounded-2xl p-3 border-2 border-white">
                  <div className="text-xs font-bold opacity-90">🔴 Nube Roja</div>
                  <div className="font-mono tabular-nums text-3xl font-extrabold">
                    {scoreP2} 🍎
                  </div>
                </div>
              </div>
            )}

            <button
              type="button"
              onClick={() => startGame()}
              className="w-full h-14 rounded-2xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-display text-lg font-extrabold border-4 border-white shadow-[0_5px_0_#92400e] transition-all cursor-pointer"
            >
              ¡JUGAR OTRA VEZ! 🔄
            </button>

            {onSwitchTo2D && (
              <button
                type="button"
                onClick={onSwitchTo2D}
                className="w-full h-11 rounded-2xl bg-white hover:bg-slate-100 text-slate-800 font-display text-sm font-extrabold border-2 border-slate-300 cursor-pointer"
              >
                Probar Cazafrutas 2D
              </button>
            )}
          </div>
        </div>
      )}

      {(contextLost || webglError) && (
        <div className="absolute inset-0 z-30 bg-slate-950/92 flex items-center justify-center p-6 text-center">
          <div className="space-y-3 max-w-md">
            <p className="text-sm font-bold text-amber-300">
              {webglError ||
                'El contexto 3D WebGL se ha reiniciado. Recarga la vista si no vuelve automáticamente.'}
            </p>
            {onSwitchTo2D && (
              <button
                type="button"
                onClick={onSwitchTo2D}
                className="px-4 py-2 rounded-xl bg-amber-400 text-slate-950 font-bold text-sm cursor-pointer"
              >
                Abrir Cazafrutas 2D
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
