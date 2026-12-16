import { useCallback, useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { BlueHudHead, RedHudHead } from '../assets/jumpContest';
import { soundFx } from '../audio/soundEffects';
import { buildLavaArenaWorld, LAVA_LANE_X, type LavaArenaWorld } from '../three/floorIsLava/lavaArena3d';
import { createBlueSpiky3D, createRedCloud3D, type Character3DRig } from '../three/speedRun/characters3d';
import { createSpeedRunMaterials } from '../three/speedRun/materials';
import type { GameStateSnapshot, TelemetryPacket } from '../types/game';
import { registerMemoryCleanup } from '../utils/memoryCleanup';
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

interface FloorIsLava3DGameProps {
  telemetryP1: TelemetryPacket | null;
  telemetryP2?: TelemetryPacket | null;
  playerCount: 1 | 2;
  onPlayerCountChange: (count: 1 | 2) => void;
  onGameStateChange?: (snapshot: GameStateSnapshot) => void;
  externalPaused?: boolean;
  fullscreenLayout?: boolean;
}

type GamePhase = 'READY' | 'PLAYING' | 'FINISHED';

interface LavaPlayerRuntime {
  id: 1 | 2;
  isCpu: boolean;
  x: number;
  y: number;
  z: number;
  vy: number;
  laneIdx: 0 | 1 | 2;
  grounded: boolean;
  hearts: number;
  score: number;
  invulnTimer: number;
  bonkTimer: number;
  idleCycle: number;
  laneCooldown: number;
  jumpEdgeCooldown: number;
  lastJumpSeq: number | null;
  cpuThinkTimer: number;
  eliminated: boolean;
}

interface SmokeParticle {
  mesh: THREE.Mesh;
  active: boolean;
  age: number;
  life: number;
  vx: number;
  vy: number;
  vz: number;
}

const ROUND_DURATION_SEC = 45;
const ISLAND_TOP_Y = 1.16;

function createInitialPlayer(id: 1 | 2, playerCount: 1 | 2): LavaPlayerRuntime {
  const laneIdx: 0 | 1 | 2 = id === 1 ? (playerCount === 1 ? 1 : 0) : 2;
  return {
    id,
    isCpu: false,
    x: LAVA_LANE_X[laneIdx],
    y: ISLAND_TOP_Y,
    z: id === 1 ? 0.15 : -0.15,
    vy: 0,
    laneIdx,
    grounded: true,
    hearts: 3,
    score: 0,
    invulnTimer: 0,
    bonkTimer: 0,
    idleCycle: id === 1 ? 0 : Math.PI * 0.65,
    laneCooldown: 0,
    jumpEdgeCooldown: 0,
    lastJumpSeq: null,
    cpuThinkTimer: 0.35,
    eliminated: false,
  };
}

export function FloorIsLava3DGame({
  telemetryP1,
  telemetryP2,
  playerCount,
  onPlayerCountChange,
  onGameStateChange,
  externalPaused = false,
  fullscreenLayout = false,
}: FloorIsLava3DGameProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);

  const [phase, setPhase] = useState<GamePhase>('READY');
  const [remainingSec, setRemainingSec] = useState<number>(ROUND_DURATION_SEC);
  const [scoreP1, setScoreP1] = useState(0);
  const [scoreP2, setScoreP2] = useState(0);
  const [heartsP1, setHeartsP1] = useState(3);
  const [heartsP2, setHeartsP2] = useState(3);
  const [alertBanner, setAlertBanner] = useState<string | null>(null);
  const [winnerId, setWinnerId] = useState<1 | 2 | 'tie' | null>(null);
  const [contextLost, setContextLost] = useState(false);
  const [webglError, setWebglError] = useState<string | null>(null);

  const phaseRef = useRef<GamePhase>('READY');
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

  const playersRef = useRef<[LavaPlayerRuntime, LavaPlayerRuntime]>([
    createInitialPlayer(1, playerCount),
    createInitialPlayer(2, playerCount),
  ]);
  const worldRef = useRef<LavaArenaWorld | null>(null);
  const roundStartPerfRef = useRef<number>(0);
  const nextHazardTimerRef = useRef<number>(2.4);
  const hazardToggleRef = useRef<number>(0);
  const scoreTickAccumRef = useRef<number>(0);
  const alertTimerRef = useRef<number | null>(null);
  const manualActionQueueRef = useRef<
    Array<{ player: 1 | 2; action: 'LEFT' | 'RIGHT' | 'JUMP' }>
  >([]);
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

  const resetArenaState = useCallback((targetPhase: GamePhase) => {
    if (alertTimerRef.current !== null) {
      window.clearTimeout(alertTimerRef.current);
      alertTimerRef.current = null;
    }
    const count = playerCountRef.current;
    playersRef.current = [
      createInitialPlayer(1, count),
      createInitialPlayer(2, count),
    ];

    if (worldRef.current) {
      for (const p of worldRef.current.pillars) {
        p.state = 'SAFE';
        p.timer = 0;
        p.currentY = 0;
        p.group.position.set(LAVA_LANE_X[p.laneIdx], 0, 0);
        p.topMat.color.setHex(0x84cc16);
        p.topMat.emissive.setHex(0x000000);
        p.ringMat.color.setHex(0xfef08a);
        p.ringMat.emissive.setHex(0x000000);
      }
      worldRef.current.wave.active = false;
      worldRef.current.wave.z = -28;
      worldRef.current.wave.mesh.visible = false;
      for (let i = 0; i < worldRef.current.stars.length; i++) {
        const s = worldRef.current.stars[i];
        s.active = i === 1;
        s.respawnTimer = i === 1 ? 0 : 1.5 + i;
        s.mesh.visible = s.active;
      }
    }

    phaseRef.current = targetPhase;
    roundStartPerfRef.current = performance.now();
    nextHazardTimerRef.current = 2.0;
    hazardToggleRef.current = 0;
    scoreTickAccumRef.current = 0;

    setPhase(targetPhase);
    setRemainingSec(ROUND_DURATION_SEC);
    setScoreP1(0);
    setScoreP2(0);
    setHeartsP1(3);
    setHeartsP2(3);
    setAlertBanner(null);
    setWinnerId(null);
  }, []);

  const startGameImmediate = useCallback(() => {
    resetArenaState('PLAYING');
    soundFx.playResumeSuccess();
  }, [resetArenaState]);

  const { countdownSec, isCountingDown, beginCountdown } = useMokoCountdown({
    onComplete: startGameImmediate,
    externalPaused,
  });

  const startGame = useCallback(() => {
    if (!isCountingDown) {
      beginCountdown();
    }
  }, [beginCountdown, isCountingDown]);

  useRemoteGameCommands({
    onStartGame: () => {
      if ((phaseRef.current === 'READY' || phaseRef.current === 'FINISHED') && !isCountingDown) {
        startGame();
      }
    },
  });

  useEffect(() => {
    if (phaseRef.current === 'READY') {
      resetArenaState('READY');
    }
  }, [playerCount, resetArenaState]);

  // Report live scoreboard snapshot back to Mobile visor via TV WebSocket
  useEffect(() => {
    onGameStateRef.current?.({
      game: 'floor-is-lava-3d',
      status: isCountingDown ? 'COUNTDOWN' : phase,
      countdownSec: countdownSec ?? undefined,
      jumps: scoreP1,
      jumpsP2: playerCount === 2 ? scoreP2 : undefined,
      remainingSec,
      durationSec: ROUND_DURATION_SEC,
      playerCount,
    });
  }, [phase, isCountingDown, countdownSec, scoreP1, scoreP2, remainingSec, playerCount]);

  // Keyboard support for testing or couch play without camera
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat) return;
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;

      if (e.code === 'KeyA') manualActionQueueRef.current.push({ player: 1, action: 'LEFT' });
      if (e.code === 'KeyD') manualActionQueueRef.current.push({ player: 1, action: 'RIGHT' });
      if (e.code === 'Space' || e.code === 'KeyW') {
        e.preventDefault();
        manualActionQueueRef.current.push({ player: 1, action: 'JUMP' });
      }
      if (e.code === 'ArrowLeft') {
        e.preventDefault();
        manualActionQueueRef.current.push({ player: playerCountRef.current === 2 ? 2 : 1, action: 'LEFT' });
      }
      if (e.code === 'ArrowRight') {
        e.preventDefault();
        manualActionQueueRef.current.push({ player: playerCountRef.current === 2 ? 2 : 1, action: 'RIGHT' });
      }
      if (e.code === 'ArrowUp' || e.code === 'Enter') {
        e.preventDefault();
        manualActionQueueRef.current.push({ player: playerCountRef.current === 2 ? 2 : 1, action: 'JUMP' });
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Main Three.js Volcanic Arena & Game Loop
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const cfg = getThreeRenderConfig();
    const isSoftwareGl = cfg.isSoftwareGl;
    const width = Math.max(container.clientWidth, 320);
    const height = Math.max(container.clientHeight, 240);

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = createSafeWebGLRenderer({
        alpha: false,
        stencil: false,
        antialias: cfg.antialias,
        powerPreference: cfg.tier === 'tv-low' ? 'low-power' : 'high-performance',
      });
    } catch {
      setWebglError('Tu navegador no pudo inicializar gráficos 3D (WebGL).');
      return;
    }

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = cfg.useACES ? THREE.ACESFilmicToneMapping : THREE.NoToneMapping;
    if (cfg.useACES) {
      renderer.toneMappingExposure = 1.08;
    }
    renderer.setPixelRatio(cfg.pixelRatio);
    renderer.shadowMap.enabled = cfg.shadows;
    if (cfg.shadows) {
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    }
    const initSized = computeCappedRenderSize(
      width,
      height,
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
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const onContextLost = (e: Event) => {
      e.preventDefault();
      setContextLost(true);
    };
    const onContextRestored = () => {
      setContextLost(false);
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', onContextRestored);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0xfdba74);
    scene.fog = new THREE.Fog(0xfb923c, 22, 85);

    let pmremGenerator: THREE.PMREMGenerator | null = null;
    let envTarget: THREE.WebGLRenderTarget | null = null;
    if (cfg.useEnvMap) {
      try {
        pmremGenerator = new THREE.PMREMGenerator(renderer);
        envTarget = pmremGenerator.fromScene(new RoomEnvironment(), 0.04);
        scene.environment = envTarget.texture;
        scene.environmentIntensity = 0.65;
      } catch {
        // Fallback safely on older WebGL implementations
      }
    }

    let currentAspect = width / height;
    const camera = new THREE.PerspectiveCamera(currentAspect < 1 ? 66 : 48, currentAspect, 0.3, 200);
    camera.position.set(0, 5.2, currentAspect < 1 ? 11.2 : 8.6);
    camera.lookAt(0, 1.5, -2.5);

    // Warm volcano key light + cool-sky/warm-magma hemisphere fill
    const hemiLight = new THREE.HemisphereLight(
      0xfffbeb,
      0xea580c,
      cfg.useEnvMap ? 1.15 : 1.45,
    );
    scene.add(hemiLight);

    const sunLight = new THREE.DirectionalLight(0xfff7ed, cfg.useEnvMap ? 1.8 : 2.05);
    sunLight.position.set(8, 18, 12);
    sunLight.castShadow = cfg.shadows;
    if (cfg.shadows) {
      sunLight.shadow.mapSize.set(1024, 1024);
      sunLight.shadow.camera.near = 2;
      sunLight.shadow.camera.far = 48;
      sunLight.shadow.camera.left = -12;
      sunLight.shadow.camera.right = 12;
      sunLight.shadow.camera.top = 12;
      sunLight.shadow.camera.bottom = -12;
      sunLight.shadow.bias = -0.0005;
    }
    scene.add(sunLight);

    // Arena & Same Speed Run 3D Characters
    const world = buildLavaArenaWorld({ isLowPerf: false });
    worldRef.current = world;
    scene.add(world.group);

    const mats = createSpeedRunMaterials();
    const blueRig: Character3DRig = createBlueSpiky3D(mats);
    const redRig: Character3DRig = createRedCloud3D(mats);
    scene.add(blueRig.root);
    scene.add(redRig.root);

    // Pre-allocated Smoke Puff particle pool
    const smokeGeo = new THREE.SphereGeometry(0.28, 10, 8);
    const smokePool: SmokeParticle[] = [];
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

    const spawnSmoke = (x: number, y: number, z: number, count: number) => {
      let spawned = 0;
      for (const p of smokePool) {
        if (!p.active) {
          p.active = true;
          p.age = 0;
          p.life = 0.36 + Math.random() * 0.16;
          p.vx = (Math.random() - 0.5) * 1.8;
          p.vy = 0.9 + Math.random() * 1.4;
          p.vz = (Math.random() - 0.5) * 1.6;
          p.mesh.position.set(x + (Math.random() - 0.5) * 0.4, y + 0.2, z + 0.1);
          p.mesh.scale.setScalar(0.55);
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
        // Ignore non-fatal shader compile prewarm issues
      }
    }

    const applyResize = (w: number, h: number) => {
      const safeW = Math.max(w, 320);
      const safeH = Math.max(h, 240);
      currentAspect = safeW / safeH;
      camera.fov = currentAspect < 1 ? 66 : 48;
      camera.aspect = currentAspect;
      camera.position.z = currentAspect < 1 ? 11.2 : 8.6;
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

    const _camDesired = new THREE.Vector3();
    const _camLook = new THREE.Vector3(0, 1.5, -2.5);
    let lastHudPushPerf = 0;
    let lastLavaWaveVertPerf = 0;
    let disposed = false;
    let rafId = 0;
    let prevPerf = performance.now();

    const triggerJump = (p: LavaPlayerRuntime, forceY = 12.2) => {
      if (p.eliminated || (!p.grounded && forceY < 13)) return;
      p.vy = forceY;
      p.grounded = false;
      spawnSmoke(p.x, p.y, p.z, 4);
      if (p.id === 1) soundFx.playFunnyJumpP1();
      else soundFx.playFunnyJumpP2();
    };

    const burnInLava = (p: LavaPlayerRuntime) => {
      if (p.invulnTimer > 0 || p.eliminated) return;
      p.hearts = Math.max(0, p.hearts - 1);
      p.invulnTimer = 1.8;
      p.bonkTimer = 0.5;
      p.vy = 13.5; // Hilarious comic rescue bounce out of the lava!
      p.grounded = false;
      soundFx.playObstacleBonk();
      spawnSmoke(p.x, 0.2, p.z, 6);

      // Steer automatically toward a safe island
      const safePillar = world.pillars.find((pl) => pl.state === 'SAFE') ?? world.pillars[1];
      p.laneIdx = safePillar.laneIdx;

      if (p.hearts <= 0) {
        p.eliminated = true;
      }
    };

    const applyPlayerInputs = (p1: LavaPlayerRuntime, p2: LavaPlayerRuntime, dt: number) => {
      while (manualActionQueueRef.current.length > 0) {
        const ev = manualActionQueueRef.current.shift()!;
        const target = ev.player === 1 ? p1 : p2;
        if (target.isCpu || target.eliminated) continue;
        if (ev.action === 'LEFT') target.laneIdx = Math.max(0, target.laneIdx - 1) as 0 | 1 | 2;
        if (ev.action === 'RIGHT') target.laneIdx = Math.min(2, target.laneIdx + 1) as 0 | 1 | 2;
        if (ev.action === 'JUMP') triggerJump(target);
      }

      const t1 = telemetryP1Ref.current;
      const t2 = telemetryP2Ref.current;

      const processMotion = (
        player: LavaPlayerRuntime,
        calibrated: boolean,
        actions: string[] | undefined,
        jumpSeq: number | undefined,
        laneHint: 'MOVE_LEFT' | 'CENTER' | 'MOVE_RIGHT' | null,
      ) => {
        if (!calibrated || !actions || player.isCpu || player.eliminated) return;

        player.laneCooldown = Math.max(0, player.laneCooldown - dt);
        player.jumpEdgeCooldown = Math.max(0, player.jumpEdgeCooldown - dt);

        if (laneHint && playerCountRef.current === 1) {
          player.laneIdx = laneHint === 'MOVE_LEFT' ? 0 : laneHint === 'MOVE_RIGHT' ? 2 : 1;
        } else if (player.laneCooldown <= 0) {
          if (actions.includes('MOVE_LEFT')) {
            player.laneIdx = Math.max(0, player.laneIdx - 1) as 0 | 1 | 2;
            player.laneCooldown = 0.32;
          } else if (actions.includes('MOVE_RIGHT')) {
            player.laneIdx = Math.min(2, player.laneIdx + 1) as 0 | 1 | 2;
            player.laneCooldown = 0.32;
          }
        }

        let seqTriggered = false;
        if (typeof jumpSeq === 'number') {
          if (player.lastJumpSeq !== null && jumpSeq > player.lastJumpSeq) {
            seqTriggered = true;
          }
          player.lastJumpSeq = jumpSeq;
        }

        if ((seqTriggered || actions.includes('JUMP')) && player.jumpEdgeCooldown <= 0) {
          triggerJump(player);
          player.jumpEdgeCooldown = 0.28;
        }
      };

      if (t1) {
        const useP2Split = playerCountRef.current === 1 && !t1.calibrated && t1.p2?.calibrated;
        processMotion(
          p1,
          useP2Split ? Boolean(t1.p2?.calibrated) : t1.calibrated,
          useP2Split ? t1.p2?.activeActions : t1.activeActions,
          useP2Split ? t1.p2?.jumpSeq : t1.jumpSeq,
          playerCountRef.current === 1 && !useP2Split ? t1.lane : null,
        );
      }

      if (playerCountRef.current === 2) {
        if (t2?.calibrated) {
          processMotion(p2, t2.calibrated, t2.activeActions, t2.jumpSeq, null);
        } else if (t1?.p2) {
          processMotion(p2, t1.p2.calibrated, t1.p2.activeActions, t1.p2.jumpSeq, null);
        }
      }
    };

    const stepPlayer = (
      p: LavaPlayerRuntime,
      rig: Character3DRig,
      dt: number,
      elapsedSec: number,
    ) => {
      p.invulnTimer = Math.max(0, p.invulnTimer - dt);
      p.bonkTimer = Math.max(0, p.bonkTimer - dt);

      if (p.eliminated) {
        rig.root.visible = false;
        return;
      }
      rig.root.visible = true;

      const targetX = LAVA_LANE_X[p.laneIdx];
      p.x = THREE.MathUtils.damp(p.x, targetX, 11, dt);

      if (phaseRef.current === 'PLAYING' && !externalPausedRef.current) {
        p.idleCycle += dt * 7;
        p.vy -= 28 * dt;
        p.y += p.vy * dt;

        // Check pillar floor height beneath player
        let activePillar = world.pillars[0];
        let bestDist = Infinity;
        for (const pil of world.pillars) {
          const d = Math.abs(p.x - LAVA_LANE_X[pil.laneIdx]);
          if (d < bestDist) {
            bestDist = d;
            activePillar = pil;
          }
        }

        const pillarTopNow = activePillar.currentY + ISLAND_TOP_Y;
        const onIslandSurface = bestDist < 1.25 && activePillar.state !== 'SUNK';

        if (onIslandSurface && p.y <= pillarTopNow && p.vy <= 0) {
          p.y = pillarTopNow;
          p.vy = 0;
          p.grounded = true;
        } else if (p.y > pillarTopNow + 0.05 || !onIslandSurface) {
          p.grounded = false;
        }

        // Fell into the bubbling lava!
        if (p.y < 0.05) {
          burnInLava(p);
        }

        // Collect floating golden stars
        for (const star of world.stars) {
          if (!star.active) continue;
          const dx = p.x - LAVA_LANE_X[star.laneIdx];
          const dy = p.y + 0.9 - star.baseY;
          if (dx * dx + dy * dy < 1.8) {
            star.active = false;
            star.respawnTimer = 2.6;
            star.mesh.visible = false;
            p.score += 3;
            soundFx.playCoinCollect();
            spawnSmoke(LAVA_LANE_X[star.laneIdx], star.baseY - 0.3, 0, 3);
          }
        }
      } else {
        p.idleCycle += dt * 4.5;
        p.y = ISLAND_TOP_Y;
        p.grounded = true;
      }

      // Sync 3D character rig & cute animations
      rig.root.position.set(p.x, p.y, p.z);

      // Contact shadow on island surface
      let nearestPil = world.pillars[0];
      let minDx = Infinity;
      for (const pil of world.pillars) {
        const d = Math.abs(p.x - LAVA_LANE_X[pil.laneIdx]);
        if (d < minDx) {
          minDx = d;
          nearestPil = pil;
        }
      }
      if (minDx < 1.3 && nearestPil.state !== 'SUNK') {
        const pilTop = nearestPil.currentY + ISLAND_TOP_Y;
        rig.shadow.visible = true;
        rig.shadow.position.y = pilTop - p.y + 0.03;
        rig.shadow.scale.setScalar(Math.max(0.45, 1.0 - Math.max(0, p.y - pilTop) * 0.14));
      } else {
        rig.shadow.visible = false;
      }

      // Invulnerability blink after lava bounce
      if (p.invulnTimer > 0 && Math.floor(p.invulnTimer * 14) % 2 === 0) {
        rig.bodyGroup.visible = false;
      } else {
        rig.bodyGroup.visible = true;
      }

      const targetSy = !p.grounded ? 1.14 : 1.0 + Math.abs(Math.sin(p.idleCycle)) * 0.05;
      const targetSxz = !p.grounded ? 0.91 : 1.0;
      rig.bodyGroup.scale.y = THREE.MathUtils.damp(rig.bodyGroup.scale.y, targetSy, 16, dt);
      rig.bodyGroup.scale.x = THREE.MathUtils.damp(rig.bodyGroup.scale.x, targetSxz, 16, dt);
      rig.bodyGroup.scale.z = THREE.MathUtils.damp(rig.bodyGroup.scale.z, targetSxz, 16, dt);

      // Faces look directly toward the TV camera (+Z) with joyful lean when hopping sideways
      const leanYaw = (targetX - p.x) * 0.16;
      rig.bodyGroup.rotation.y = THREE.MathUtils.damp(rig.bodyGroup.rotation.y, leanYaw, 10, dt);
      rig.bodyGroup.rotation.x = p.bonkTimer > 0 ? -0.45 : 0;
      rig.bodyGroup.position.y =
        0.96 +
        (phaseRef.current === 'FINISHED'
          ? Math.abs(Math.sin(elapsedSec * 6)) * 0.45
          : Math.abs(Math.sin(p.idleCycle)) * 0.06);

      // Expressive arms & legs
      if (!p.grounded) {
        rig.leftArm.rotation.z = -1.15;
        rig.rightArm.rotation.z = 1.15;
        rig.leftLeg.rotation.x = 0.5;
        rig.rightLeg.rotation.x = -0.35;
      } else {
        const sw = Math.sin(p.idleCycle) * 0.35;
        rig.leftArm.rotation.z = 0.25 + sw * 0.4;
        rig.rightArm.rotation.z = -0.25 - sw * 0.4;
        rig.leftLeg.rotation.x = sw * 0.35;
        rig.rightLeg.rotation.x = -sw * 0.35;
      }
    };

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      if (!gl?.fenceSync) {
        rafId = window.setTimeout(cb, 80);
        return;
      }
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) {
          if (sync) gl.deleteSync(sync);
          return;
        }
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          rafId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          rafId = window.setTimeout(cb, 80);
        }
      };
      rafId = window.setTimeout(poll, 5);
    }

    const tick = (now: number) => {
      if (disposed) return;
      const frameMs = now - prevPerf;
      scaler.recordFrame(frameMs);
      const dt = Math.min(frameMs / 1000, 0.05);
      prevPerf = now;
      const elapsedSec = now / 1000;

      // 1. Animate Lava Sea & Bubbles (skip expensive 625-vertex GPU uploads on Smart TVs)
      if (cfg.tier === 'tv-low') {
        world.lavaMesh.position.y = -0.35 + Math.sin(elapsedSec * 1.65) * 0.04;
      } else if (now - lastLavaWaveVertPerf >= 40) {
        lastLavaWaveVertPerf = now;
        const posAttr = world.lavaMesh.geometry.attributes.position as THREE.BufferAttribute;
        const arr = posAttr.array as Float32Array;
        for (let i = 0; i < arr.length; i += 3) {
          const bx = world.lavaBasePos[i];
          const bz = world.lavaBasePos[i + 2];
          arr[i + 1] =
            Math.sin(bx * 0.35 + elapsedSec * 2.1) * 0.14 +
            Math.cos(bz * 0.35 + elapsedSec * 1.7) * 0.12;
        }
        posAttr.needsUpdate = true;
      }
      if (world.lavaMat.map) {
        world.lavaMat.map.offset.y = elapsedSec * 0.035;
        world.lavaMat.map.offset.x = Math.sin(elapsedSec * 0.4) * 0.03;
      }

      for (const b of world.bubbles) {
        const cycle = (elapsedSec * b.speed + b.phase) % 2.4;
        const life = cycle < 1.2 ? cycle / 1.2 : 0;
        b.mesh.visible = life > 0.05;
        b.mesh.position.set(b.baseX, -0.35 + Math.sin(life * Math.PI) * 0.65, b.baseZ);
        b.mesh.scale.setScalar(0.3 + Math.sin(life * Math.PI) * b.maxScale);
      }

      // 2. Animate Floating Golden Stars
      for (const s of world.stars) {
        if (s.active) {
          s.mesh.rotation.y += dt * 2.6;
          s.mesh.position.y = s.baseY + Math.sin(elapsedSec * 3.5 + s.laneIdx) * 0.16;
        } else if (phaseRef.current === 'PLAYING') {
          s.respawnTimer -= dt;
          if (s.respawnTimer <= 0) {
            s.active = true;
            s.mesh.visible = true;
          }
        }
      }

      const [p1, p2] = playersRef.current;
      const isSolo = playerCountRef.current === 1;

      // 3. Hazards & Countdown during PLAYING
      if (externalPausedRef.current) {
        manualActionQueueRef.current.length = 0;
        if (phaseRef.current === 'PLAYING') {
          roundStartPerfRef.current += frameMs;
        }
      }

      if (phaseRef.current === 'PLAYING' && !externalPausedRef.current) {
        const roundElapsed = (now - roundStartPerfRef.current) / 1000;
        const leftSec = Math.max(0, Math.ceil(ROUND_DURATION_SEC - roundElapsed));

        // Survival points every 1 second
        scoreTickAccumRef.current += dt;
        if (scoreTickAccumRef.current >= 1) {
          scoreTickAccumRef.current -= 1;
          if (!p1.eliminated) p1.score += 1;
          if (!isSolo && !p2.eliminated) p2.score += 1;
        }

        // Trigger Alternating Hazards (Sinking Islands vs Sweeping Lava Wave)
        nextHazardTimerRef.current -= dt;
        if (nextHazardTimerRef.current <= 0) {
          nextHazardTimerRef.current = Math.max(2.9, 4.4 - roundElapsed * 0.03);
          hazardToggleRef.current += 1;

          if (hazardToggleRef.current % 2 === 1) {
            // Pick 1 or 2 islands to warn & sink (always leave at least 1 safe!)
            const safeIndices = world.pillars
              .filter((pl) => pl.state === 'SAFE')
              .map((pl) => pl.laneIdx);
            if (safeIndices.length >= 2) {
              const targetIdx = safeIndices[Math.floor(Math.random() * safeIndices.length)];
              const target = world.pillars[targetIdx];
              target.state = 'WARNING';
              target.timer = 2.1;

              // Later in the round, occasionally sink 2 islands at once!
              if (roundElapsed > 16 && safeIndices.length === 3) {
                const others = safeIndices.filter((idx) => idx !== targetIdx);
                const secondIdx = others[Math.floor(Math.random() * others.length)];
                world.pillars[secondIdx].state = 'WARNING';
                world.pillars[secondIdx].timer = 2.1;
              }

              soundFx.playPausePrompt();
              setAlertBanner('⚠️ ¡Una isla se hunde en la lava — MUÉVETE!');
              if (alertTimerRef.current !== null) window.clearTimeout(alertTimerRef.current);
              alertTimerRef.current = window.setTimeout(() => {
                setAlertBanner(null);
                alertTimerRef.current = null;
              }, 2000);
            }
          } else if (!world.wave.active) {
            // Launch Sweeping Lava Wave!
            world.wave.active = true;
            world.wave.z = -24;
            world.wave.speed = 9.2 + Math.min(3.0, roundElapsed * 0.06);
            world.wave.hitP1 = false;
            world.wave.hitP2 = false;
            world.wave.mesh.visible = true;
            soundFx.playUpcoming();
            setAlertBanner('🌊 ¡OLA DE LAVA — SALTA!');
          }
        }

        // Update Safe/Warning/Sunk Pillars
        for (const pil of world.pillars) {
          if (pil.state === 'WARNING') {
            pil.timer -= dt;
            const pulse = Math.sin(elapsedSec * 18) * 0.5 + 0.5;
            pil.topMat.color.setHex(pulse > 0.5 ? 0xfacc15 : 0xf97316);
            pil.ringMat.color.setHex(0xef4444);
            pil.ringMat.emissive.setHex(0xef4444);
            pil.group.position.x = LAVA_LANE_X[pil.laneIdx] + Math.sin(elapsedSec * 36) * 0.06;
            if (pil.timer <= 0) {
              pil.state = 'SUNK';
              pil.timer = 2.4;
              pil.group.position.x = LAVA_LANE_X[pil.laneIdx];
              soundFx.playSmokePoof();
            }
          } else if (pil.state === 'SUNK') {
            pil.timer -= dt;
            pil.currentY = THREE.MathUtils.damp(pil.currentY, -2.4, 8, dt);
            pil.group.position.y = pil.currentY;
            if (pil.timer <= 0) {
              pil.state = 'SAFE';
              pil.topMat.color.setHex(0x84cc16);
              pil.ringMat.color.setHex(0xfef08a);
              pil.ringMat.emissive.setHex(0x000000);
            }
          } else {
            pil.currentY = THREE.MathUtils.damp(pil.currentY, 0, 7, dt);
            pil.group.position.y = pil.currentY;
            pil.group.position.x = LAVA_LANE_X[pil.laneIdx];
          }
        }

        // Update Sweeping Lava Wave
        if (world.wave.active) {
          world.wave.z += world.wave.speed * dt;
          world.wave.mesh.position.set(0, 0, world.wave.z);

          if (Math.abs(world.wave.z - p1.z) < 0.72 && !world.wave.hitP1 && !p1.eliminated) {
            world.wave.hitP1 = true;
            if (p1.y < ISLAND_TOP_Y + 0.65) {
              burnInLava(p1);
            } else {
              p1.score += 2;
              soundFx.playHit();
            }
          }

          if (!isSolo && Math.abs(world.wave.z - p2.z) < 0.72 && !world.wave.hitP2 && !p2.eliminated) {
            world.wave.hitP2 = true;
            if (p2.y < ISLAND_TOP_Y + 0.65) {
              burnInLava(p2);
            } else {
              p2.score += 2;
              soundFx.playHit();
            }
          }

          if (world.wave.z > 5.5) {
            world.wave.active = false;
            world.wave.mesh.visible = false;
            setAlertBanner(null);
          }
        }

        // End Round Conditions
        const endByKnockout = isSolo
          ? p1.eliminated
          : p1.eliminated || p2.eliminated;

        if (leftSec <= 0 || endByKnockout) {
          phaseRef.current = 'FINISHED';
          setPhase('FINISHED');
          setAlertBanner(null);
          soundFx.playRoundFinish();
          if (isSolo) {
            setWinnerId(p1.eliminated ? 2 : 1);
          } else if (p1.eliminated && !p2.eliminated) {
            setWinnerId(2);
          } else if (p2.eliminated && !p1.eliminated) {
            setWinnerId(1);
          } else {
            setWinnerId(p1.score > p2.score ? 1 : p2.score > p1.score ? 2 : 'tie');
          }
        }

        applyPlayerInputs(p1, p2, dt);
      }

      stepPlayer(p1, blueRig, dt, elapsedSec);
      if (isSolo) {
        redRig.root.visible = false;
      } else {
        redRig.root.visible = true;
        stepPlayer(p2, redRig, dt, elapsedSec);
      }

      // Update Smoke Particles
      for (const s of smokePool) {
        if (!s.active) continue;
        s.age += dt;
        if (s.age >= s.life) {
          s.active = false;
          s.mesh.visible = false;
          continue;
        }
        s.mesh.position.x += s.vx * dt;
        s.mesh.position.y += s.vy * dt;
        s.mesh.position.z += s.vz * dt;
        const progress = s.age / s.life;
        s.mesh.scale.setScalar(0.55 + progress * 0.9);
      }

      // Gentle breathing camera framing
      _camDesired.set(
        Math.sin(elapsedSec * 0.4) * 0.35,
        5.15 + Math.sin(elapsedSec * 0.7) * 0.1,
        currentAspect < 1 ? 11.2 : 8.6,
      );
      camera.position.lerp(_camDesired, 1 - Math.exp(-3 * dt));
      camera.lookAt(_camLook);

      if (now - lastHudPushPerf > 100) {
        lastHudPushPerf = now;
        setScoreP1((prev) => (prev === p1.score ? prev : p1.score));
        setScoreP2((prev) => (prev === p2.score ? prev : p2.score));
        setHeartsP1((prev) => (prev === p1.hearts ? prev : p1.hearts));
        setHeartsP2((prev) => (prev === p2.hearts ? prev : p2.hearts));
        if (phaseRef.current === 'PLAYING') {
          const roundElapsed = (now - roundStartPerfRef.current) / 1000;
          const rem = Math.max(0, Math.ceil(ROUND_DURATION_SEC - roundElapsed));
          setRemainingSec((prev) => (prev === rem ? prev : rem));
        }
      }

      renderer.render(scene, camera);
      if (isSoftwareGl) {
        afterDraw(() => {
          if (!disposed) tick(performance.now());
        });
      } else {
        rafId = requestAnimationFrame(tick);
      }
    };

    rafId = requestAnimationFrame(tick);

    const disposeAll = () => {
      if (disposed) return;
      disposed = true;
      cancelAnimationFrame(rafId);
      clearTimeout(rafId);
      if (alertTimerRef.current !== null) {
        window.clearTimeout(alertTimerRef.current);
        alertTimerRef.current = null;
      }
      if (resizeObserver) resizeObserver.disconnect();
      window.removeEventListener('resize', onWindowResize);
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', onContextRestored);

      smokeGeo.dispose();
      blueRig.dispose();
      redRig.dispose();
      world.dispose();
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
  }, []);

  const renderHearts = (count: number) =>
    [0, 1, 2].map((i) => (
      <span key={i} className={i < count ? 'opacity-100' : 'opacity-25'}>
        ❤️
      </span>
    ));

  if (webglError) {
    return (
      <div className="w-full h-full min-h-[380px] rounded-3xl bg-slate-900 border border-slate-700 flex flex-col items-center justify-center p-6 text-center gap-3">
        <p className="text-base font-bold text-amber-300">{webglError}</p>
        <p className="text-xs text-slate-300 max-w-sm">
          Prueba el juego 2D de Monos o Concurso de Saltos, compatibles sin WebGL 3D.
        </p>
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="px-4 py-2 rounded-xl bg-amber-400 text-slate-950 font-extrabold text-xs cursor-pointer"
        >
          Reintentar
        </button>
      </div>
    );
  }

  return (
    <div
      className={
        fullscreenLayout
          ? 'relative w-full h-full overflow-hidden select-none bg-[#7c2d12]'
          : 'relative w-full aspect-video min-h-[410px] max-h-[78vh] rounded-3xl overflow-hidden border-4 border-white/80 shadow-2xl select-none bg-[#7c2d12]'
      }
    >
      {/* Isolated WebGL Mount Container */}
      <div ref={mountRef} className="w-full h-full" />

      {contextLost && (
        <div className="absolute inset-0 z-30 bg-slate-950/90 flex items-center justify-center text-sm font-bold text-amber-300">
          Restaurando vista 3D...
        </div>
      )}

      {/* Top HUD (No backdrop-blur over WebGL!) */}
      <div
        className={`pointer-events-none absolute top-3 inset-x-3 sm:top-4 sm:inset-x-5 z-10 flex items-start justify-between gap-2 ${
          fullscreenLayout ? 'pr-40 sm:pr-44' : ''
        }`}
      >
        {/* P1 Chispa Azul */}
        <div className="bg-slate-950/88 border-2 border-[#0055FF] rounded-2xl px-3 py-1.5 flex items-center gap-2.5 shadow-xl">
          <BlueHudHead />
          <div>
            <div className="text-[11px] font-extrabold text-sky-300">CHISPA AZUL</div>
            <div className="flex items-center gap-2">
              <span className="font-mono tabular-nums text-xl sm:text-2xl font-extrabold text-white">
                {scoreP1}
              </span>
              <span className="text-xs">{renderHearts(heartsP1)}</span>
            </div>
          </div>
        </div>

        {/* Center Countdown + Alert */}
        <div className="flex flex-col items-center gap-1.5">
          <div className="bg-slate-950/90 border-2 border-amber-400 rounded-2xl px-4 py-1.5 shadow-xl text-center">
            <div className="text-[10px] font-bold uppercase tracking-wider text-amber-300">
              El Suelo es Lava
            </div>
            <div className="font-mono tabular-nums text-2xl sm:text-3xl font-extrabold text-white leading-none">
              {remainingSec}s
            </div>
          </div>

          {alertBanner && (
            <div className="animate-pop-in bg-rose-600 text-white border-2 border-amber-300 rounded-xl px-3.5 py-1 text-xs sm:text-sm font-extrabold shadow-xl whitespace-nowrap">
              {alertBanner}
            </div>
          )}
        </div>

        {/* P2 Nube Roja */}
        {playerCount === 2 ? (
          <div className="bg-slate-950/88 border-2 border-[#F03A17] rounded-2xl px-3 py-1.5 flex items-center gap-2.5 shadow-xl flex-row-reverse text-right">
            <RedHudHead />
            <div>
              <div className="text-[11px] font-extrabold text-rose-300">NUBE ROJA</div>
              <div className="flex items-center justify-end gap-2">
                <span className="text-xs">{renderHearts(heartsP2)}</span>
                <span className="font-mono tabular-nums text-xl sm:text-2xl font-extrabold text-white">
                  {scoreP2}
                </span>
              </div>
            </div>
          </div>
        ) : (
          <div className="w-1" />
        )}
      </div>

      <GameCountdownOverlay seconds={countdownSec} />

      {/* Start Overlay */}
      {phase === 'READY' && !isCountingDown && (
        <div className="absolute inset-0 z-20 flex items-center justify-center p-4 bg-slate-950/55">
          <div className="bg-slate-900 text-white border-4 border-amber-400 rounded-3xl p-5 sm:p-7 max-w-md w-full text-center shadow-2xl space-y-4">
            <div>
              <p className="text-xs font-extrabold text-orange-400 uppercase tracking-wider">
                Aventura 3D · Chispa Azul y Nube Roja
              </p>
              <h2 className="font-display text-2xl sm:text-3xl font-extrabold mt-0.5">
                🔥 ¡El Suelo es Lava!
              </h2>
              <p className="text-xs text-slate-300 mt-1.5 leading-relaxed">
                Muévete a izquierda/derecha a una isla verde cuando avise de hundirse, y{' '}
                <strong>¡SALTA</strong> cuando venga la ola de lava!
              </p>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => onPlayerCountChange(1)}
                className={`h-11 rounded-2xl border-2 font-display font-extrabold text-sm cursor-pointer ${
                  playerCount === 1
                    ? 'bg-[#0055FF] text-white border-sky-300'
                    : 'bg-slate-800 text-slate-300 border-slate-700'
                }`}
              >
                1 Jugador (Solo)
              </button>
              <button
                type="button"
                onClick={() => onPlayerCountChange(2)}
                className={`h-11 rounded-2xl border-2 font-display font-extrabold text-sm cursor-pointer ${
                  playerCount === 2
                    ? 'bg-[#F03A17] text-white border-rose-300'
                    : 'bg-slate-800 text-slate-300 border-slate-700'
                }`}
              >
                2 Jugadores
              </button>
            </div>

            <button
              type="button"
              onClick={startGame}
              className="w-full h-13 rounded-2xl bg-amber-400 hover:bg-amber-300 active:translate-y-0.5 text-slate-950 font-display text-lg font-extrabold shadow-lg transition-all cursor-pointer"
            >
              🔥 ¡Empezar El Suelo es Lava!
            </button>
          </div>
        </div>
      )}

      {/* Finish Overlay */}
      {phase === 'FINISHED' && !isCountingDown && !onGameStateChange && (
        <div className="absolute inset-0 z-20 flex items-center justify-center p-4 bg-slate-950/65">
          <div className="animate-pop-in bg-slate-900 text-white border-4 border-amber-400 rounded-3xl p-6 max-w-md w-full text-center shadow-2xl space-y-4">
            <div className="text-4xl">🏆</div>
            <h2 className="font-display text-2xl sm:text-3xl font-extrabold">
              {playerCount === 1
                ? winnerId === 1
                  ? '¡Sobreviviste al volcán!'
                  : '¡Te atrapó la lava!'
                : winnerId === 1
                  ? '¡Ganó Chispa Azul!'
                  : winnerId === 2
                    ? '¡Ganó Nube Roja!'
                    : '¡Empate en el volcán!'}
            </h2>

            {playerCount === 1 ? (
              <div className="rounded-2xl bg-[#0055FF]/20 border border-[#0055FF] p-4">
                <div className="text-xs font-extrabold text-sky-300">CHISPA AZUL</div>
                <div className="font-mono tabular-nums text-4xl font-extrabold text-white mt-0.5">
                  {scoreP1} pts
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-2xl bg-[#0055FF]/20 border border-[#0055FF] p-3">
                  <div className="text-xs font-extrabold text-sky-300">CHISPA AZUL</div>
                  <div className="font-mono tabular-nums text-3xl font-extrabold text-white mt-0.5">
                    {scoreP1} pts
                  </div>
                </div>
                <div className="rounded-2xl bg-[#F03A17]/20 border border-[#F03A17] p-3">
                  <div className="text-xs font-extrabold text-rose-300">NUBE ROJA</div>
                  <div className="font-mono tabular-nums text-3xl font-extrabold text-white mt-0.5">
                    {scoreP2} pts
                  </div>
                </div>
              </div>
            )}

            <button
              type="button"
              onClick={startGame}
              className="w-full h-13 rounded-2xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-display text-lg font-extrabold cursor-pointer"
            >
              🔄 ¡Jugar otra vez!
            </button>
          </div>
        </div>
      )}

      {/* Discreet Touch/Keyboard Test Controls while Playing */}
      {!fullscreenLayout && phase === 'PLAYING' && (
        <div className="absolute bottom-3 left-3 z-20 flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => manualActionQueueRef.current.push({ player: 1, action: 'LEFT' })}
            className="h-9 px-3 rounded-xl bg-slate-950/88 hover:bg-slate-900 border border-slate-600 text-white text-xs font-bold cursor-pointer"
          >
            ⬅️ Izq
          </button>
          <button
            type="button"
            onClick={() => manualActionQueueRef.current.push({ player: 1, action: 'JUMP' })}
            className="h-9 px-3.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 border border-amber-200 text-xs font-extrabold cursor-pointer"
          >
            🦘 ¡SALTA!
          </button>
          <button
            type="button"
            onClick={() => manualActionQueueRef.current.push({ player: 1, action: 'RIGHT' })}
            className="h-9 px-3 rounded-xl bg-slate-950/88 hover:bg-slate-900 border border-slate-600 text-white text-xs font-bold cursor-pointer"
          >
            Der ➡️
          </button>
        </div>
      )}
    </div>
  );
}
