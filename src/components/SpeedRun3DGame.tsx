import { useCallback, useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { soundFx } from '../audio/soundEffects';
import { BlueHudHead, RedHudHead } from '../assets/jumpContest';
import { createBlueSpiky3D, createRedCloud3D, type Character3DRig } from '../three/speedRun/characters3d';
import { buildSkyCourseWorld, LANE_X, type SkyCourseWorld } from '../three/speedRun/course3d';
import { createSpeedRunMaterials } from '../three/speedRun/materials';
import type { GameStateSnapshot, TelemetryPacket } from '../types/game';
import { registerMemoryCleanup } from '../utils/memoryCleanup';
import { liveTelemetryBus } from '../utils/telemetryBus';
import {
  AdaptiveResolutionScaler,
  computeCappedRenderSize,
  getThreeRenderConfig,
} from '../utils/tvPerformance';

interface SpeedRun3DGameProps {
  telemetryP1: TelemetryPacket | null;
  telemetryP2?: TelemetryPacket | null;
  playerCount: 1 | 2;
  onPlayerCountChange: (count: 1 | 2) => void;
  onGameStateChange?: (snapshot: GameStateSnapshot) => void;
  fullscreenLayout?: boolean;
}

type RacePhase = 'READY' | 'PLAYING' | 'FINISHED';

interface RacerRuntime {
  id: 1 | 2;
  isCpu: boolean;
  x: number;
  y: number;
  z: number;
  vy: number;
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
  lastPadKey: string;
  lastSpringKey: string;
  laneCooldown: number;
  jumpEdgeCooldown: number;
  cpuThinkTimer: number;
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

function findGroundUnder(
  world: SkyCourseWorld,
  x: number,
  z: number,
  prevY: number,
): number | null {
  let bestY: number | null = null;
  for (const p of world.platforms) {
    if (
      z <= p.zStart + 0.35 &&
      z >= p.zEnd - 0.35 &&
      x >= p.xMin - 0.35 &&
      x <= p.xMax + 0.35 &&
      prevY >= p.topY - 0.9
    ) {
      if (bestY === null || p.topY > bestY) {
        bestY = p.topY;
      }
    }
  }
  return bestY;
}

function findSafeRespawnPoint(world: SkyCourseWorld, z: number): { x: number; y: number; z: number } {
  let best = world.platforms[0];
  let bestDist = Infinity;
  for (const p of world.platforms) {
    const centerZ = (p.zStart + p.zEnd) * 0.5;
    if (centerZ >= z - 4) {
      const dist = Math.abs(centerZ - z);
      if (dist < bestDist) {
        bestDist = dist;
        best = p;
      }
    }
  }
  const safeZ = Math.min(best.zStart - 1.5, Math.max(best.zEnd + 1.5, (best.zStart + best.zEnd) * 0.5));
  return { x: 0, y: best.topY + 1.2, z: safeZ };
}

function createInitialRacer(id: 1 | 2, playerCount: 1 | 2): RacerRuntime {
  const laneIdx = id === 1 ? (playerCount === 1 ? 1 : 0) : 2;
  return {
    id,
    isCpu: false,
    x: LANE_X[laneIdx],
    y: 0,
    z: id === 1 ? -1 : -1.4,
    vy: 0,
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
    lastPadKey: '',
    lastSpringKey: '',
    laneCooldown: 0,
    jumpEdgeCooldown: 0,
    cpuThinkTimer: 0.3,
    smokeSpawnAccum: 0,
  };
}

export function SpeedRun3DGame({
  telemetryP1,
  telemetryP2,
  playerCount,
  onPlayerCountChange,
  onGameStateChange,
  fullscreenLayout = false,
}: SpeedRun3DGameProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);

  const [phase, setPhase] = useState<RacePhase>('READY');
  const [hudCoinsP1, setHudCoinsP1] = useState(0);
  const [hudCoinsP2, setHudCoinsP2] = useState(0);
  const [hudElapsedMs, setHudElapsedMs] = useState(0);
  const [hudProgressPct, setHudProgressPct] = useState(0);
  const [isSpeedBoosted, setIsSpeedBoosted] = useState(false);
  const [winnerId, setWinnerId] = useState<1 | 2 | 'tie' | null>(null);
  const [contextLost, setContextLost] = useState(false);
  const [webglError, setWebglError] = useState<string | null>(null);

  const phaseRef = useRef<RacePhase>('READY');
  const playerCountRef = useRef<1 | 2>(playerCount);
  const telemetryP1Ref = useRef<TelemetryPacket | null>(
    telemetryP1 ?? liveTelemetryBus.getLatest(1),
  );
  const telemetryP2Ref = useRef<TelemetryPacket | null>(
    telemetryP2 ?? liveTelemetryBus.getLatest(2),
  );
  const onGameStateRef = useRef(onGameStateChange);

  playerCountRef.current = playerCount;
  if (telemetryP1) telemetryP1Ref.current = telemetryP1;
  if (telemetryP2) telemetryP2Ref.current = telemetryP2;
  onGameStateRef.current = onGameStateChange;

  const racersRef = useRef<[RacerRuntime, RacerRuntime]>([
    createInitialRacer(1, playerCount),
    createInitialRacer(2, playerCount),
  ]);
  const raceStartPerfRef = useRef<number>(0);
  const worldRef = useRef<SkyCourseWorld | null>(null);
  const manualActionQueueRef = useRef<
    Array<{ player: 1 | 2; action: 'LEFT' | 'RIGHT' | 'JUMP' | 'DUCK' }>
  >([]);
  const keyStateRef = useRef<Record<string, boolean>>({});
  const lastJumpSeqP1Ref = useRef<number | null>(null);
  const lastJumpSeqP2Ref = useRef<number | null>(null);

  useEffect(() => {
    return liveTelemetryBus.subscribeTelemetry((pkt) => {
      if (pkt.playerSlot === 2) {
        telemetryP2Ref.current = pkt;
        if (typeof pkt.jumpSeq === 'number') {
          if (lastJumpSeqP2Ref.current !== null && pkt.jumpSeq > lastJumpSeqP2Ref.current && phaseRef.current === 'PLAYING') {
            manualActionQueueRef.current.push({ player: 2, action: 'JUMP' });
          }
          lastJumpSeqP2Ref.current = pkt.jumpSeq;
        }
      } else {
        telemetryP1Ref.current = pkt;
        if (typeof pkt.jumpSeq === 'number') {
          if (lastJumpSeqP1Ref.current !== null && pkt.jumpSeq > lastJumpSeqP1Ref.current && phaseRef.current === 'PLAYING') {
            manualActionQueueRef.current.push({ player: 1, action: 'JUMP' });
          }
          lastJumpSeqP1Ref.current = pkt.jumpSeq;
        }
        if (pkt.p2 && typeof pkt.p2.jumpSeq === 'number' && playerCountRef.current === 2) {
          if (lastJumpSeqP2Ref.current !== null && pkt.p2.jumpSeq > lastJumpSeqP2Ref.current && phaseRef.current === 'PLAYING') {
            manualActionQueueRef.current.push({ player: 2, action: 'JUMP' });
          }
          lastJumpSeqP2Ref.current = pkt.p2.jumpSeq;
        }
      }
    });
  }, []);

  const resetRaceState = useCallback((targetPhase: RacePhase) => {
    const count = playerCountRef.current;
    racersRef.current = [
      createInitialRacer(1, count),
      createInitialRacer(2, count),
    ];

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
    }

    phaseRef.current = targetPhase;
    raceStartPerfRef.current = performance.now();
    setPhase(targetPhase);
    setHudCoinsP1(0);
    setHudCoinsP2(0);
    setHudElapsedMs(0);
    setHudProgressPct(0);
    setIsSpeedBoosted(false);
    setWinnerId(null);
  }, []);

  const startRace = useCallback(() => {
    resetRaceState('PLAYING');
    soundFx.playBoostPad();
  }, [resetRaceState]);

  useEffect(() => {
    if (phaseRef.current === 'READY') {
      resetRaceState('READY');
    }
  }, [playerCount, resetRaceState]);

  // Report live scoreboard snapshot back to Mobile controller via TV WebSocket (deduped by integer seconds)
  const hudElapsedSec = Math.floor(hudElapsedMs / 1000);
  useEffect(() => {
    onGameStateRef.current?.({
      game: 'speed-run-3d',
      status: phase,
      jumps: hudCoinsP1,
      jumpsP2: hudCoinsP2,
      remainingSec: hudElapsedSec,
      durationSec: 60,
    });
  }, [phase, hudCoinsP1, hudCoinsP2, hudElapsedSec]);

  // Keyboard support for testing or couch play without camera
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat) return;
      keyStateRef.current[e.code] = true;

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
    const onKeyUp = (e: KeyboardEvent) => {
      keyStateRef.current[e.code] = false;
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, []);

  // Main Three.js Scene & Simulation Loop
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const cfg = getThreeRenderConfig();
    const isSoftwareGl = cfg.isSoftwareGl;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: cfg.antialias,
        powerPreference: 'high-performance',
      });
    } catch {
      setWebglError('Tu navegador o Smart TV no soporta gráficos 3D WebGL. Prueba el juego "Concurso Saltos 2D".');
      return;
    }

    renderer.setPixelRatio(cfg.pixelRatio);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = cfg.useACES ? THREE.ACESFilmicToneMapping : THREE.NoToneMapping;
    if (cfg.useACES) {
      renderer.toneMappingExposure = 1.06;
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
    scene.background = new THREE.Color(0x38bdf8);
    scene.fog = new THREE.Fog(0x7dd3fc, 55, 185);

    let pmremGenerator: THREE.PMREMGenerator | null = null;
    let envTarget: THREE.WebGLRenderTarget | null = null;
    if (cfg.useEnvMap) {
      try {
        pmremGenerator = new THREE.PMREMGenerator(renderer);
        envTarget = pmremGenerator.fromScene(new RoomEnvironment(), 0.04);
        scene.environment = envTarget.texture;
        scene.environmentIntensity = 0.65;
      } catch {
        // Fallback safely on older WebGL implementations without PMREM
      }
    }

    let currentAspect = rawWidth / rawHeight;
    const camera = new THREE.PerspectiveCamera(currentAspect < 1 ? 66 : 52, currentAspect, 0.3, 300);
    camera.position.set(6.5, 4.8, 7.2);

    // Warm sunlight + vibrant sky hemisphere lighting (compensated when PMREM is skipped on TV)
    const hemiLight = new THREE.HemisphereLight(
      0xe0f2fe,
      0x65a30d,
      cfg.useEnvMap ? 1.05 : 1.38,
    );
    scene.add(hemiLight);

    const sunLight = new THREE.DirectionalLight(0xfffbeb, cfg.useEnvMap ? 1.85 : 2.1);
    sunLight.position.set(16, 26, 14);
    sunLight.castShadow = cfg.shadows;
    if (cfg.shadows) {
      sunLight.shadow.mapSize.set(1024, 1024);
      sunLight.shadow.camera.near = 2;
      sunLight.shadow.camera.far = 90;
      sunLight.shadow.camera.left = -22;
      sunLight.shadow.camera.right = 22;
      sunLight.shadow.camera.top = 22;
      sunLight.shadow.camera.bottom = -22;
      sunLight.shadow.bias = -0.0005;
    }
    scene.add(sunLight);
    scene.add(sunLight.target);

    // World & Brand Mascot Characters
    const mats = createSpeedRunMaterials();
    const world = buildSkyCourseWorld(mats);
    worldRef.current = world;
    scene.add(world.group);

    const blueRig: Character3DRig = createBlueSpiky3D(mats);
    const redRig: Character3DRig = createRedCloud3D(mats);
    scene.add(blueRig.root);
    scene.add(redRig.root);

    // Pre-allocated Smoke Puff particle pool (zero GC during gameplay)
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

    const spawnSmoke = (x: number, y: number, z: number, count: number) => {
      let spawned = 0;
      for (const p of smokePool) {
        if (!p.active) {
          p.active = true;
          p.age = 0;
          p.life = 0.36 + Math.random() * 0.16;
          p.vx = (Math.random() - 0.5) * 1.4;
          p.vy = 0.8 + Math.random() * 1.2;
          p.vz = 1.2 + Math.random() * 1.5;
          p.mesh.position.set(x + (Math.random() - 0.5) * 0.4, y + 0.2, z + 0.2);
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
        // Ignore non-fatal compile prewarm errors on restricted TV GPUs
      }
    }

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

    // Pre-allocated camera & vector helpers (zero allocations inside loop)
    const _camDesiredPos = new THREE.Vector3();
    const _camTarget = new THREE.Vector3();
    const _camLookSmooth = new THREE.Vector3(0, 1.0, -10);

    let lastHudPushPerf = 0;
    let disposed = false;
    let rafId = 0;
    let prevPerf = performance.now();

    const triggerJump = (racer: RacerRuntime, forceY = 11.4) => {
      if (!racer.grounded && forceY < 15) return;
      racer.vy = forceY;
      racer.grounded = false;
      spawnSmoke(racer.x, racer.y, racer.z, 3);
      if (forceY >= 15) {
        soundFx.playSpringBoing();
      } else if (racer.id === 1) {
        soundFx.playFunnyJumpP1();
      } else {
        soundFx.playFunnyJumpP2();
      }
    };

    const applyPlayerInputs = (r1: RacerRuntime, r2: RacerRuntime, dt: number) => {
      // Drain manual button / keyboard queue
      while (manualActionQueueRef.current.length > 0) {
        const ev = manualActionQueueRef.current.shift()!;
        const target = ev.player === 1 ? r1 : r2;
        if (target.isCpu || target.finished) continue;
        if (ev.action === 'LEFT') target.laneIdx = Math.max(0, target.laneIdx - 1);
        if (ev.action === 'RIGHT') target.laneIdx = Math.min(2, target.laneIdx + 1);
        if (ev.action === 'JUMP') triggerJump(target);
        if (ev.action === 'DUCK') target.duckTimer = 0.7;
      }

      // Camera / MediaPipe Pose Inputs
      const t1 = telemetryP1Ref.current;
      const t2 = telemetryP2Ref.current;

      // Helper to read actions for a racer
      const processMotion = (
        racer: RacerRuntime,
        actions: string[] | undefined,
        laneHint: 'MOVE_LEFT' | 'CENTER' | 'MOVE_RIGHT' | null,
      ) => {
        if (!actions || racer.isCpu || racer.finished) return;

        racer.laneCooldown = Math.max(0, racer.laneCooldown - dt);
        racer.jumpEdgeCooldown = Math.max(0, racer.jumpEdgeCooldown - dt);

        if (laneHint && playerCountRef.current === 1) {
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

        if (actions.includes('JUMP') && racer.jumpEdgeCooldown <= 0) {
          triggerJump(racer);
          racer.jumpEdgeCooldown = 0.32;
        }

        if (actions.includes('DUCK')) {
          racer.duckTimer = Math.max(racer.duckTimer, 0.5);
        }

        if (actions.includes('RUN_IN_PLACE')) {
          racer.boostTimer = Math.max(racer.boostTimer, 0.35);
        }
      };

      if (t1) {
        processMotion(r1, t1.activeActions, playerCountRef.current === 1 ? t1.lane : null);
      }

      if (playerCountRef.current === 2) {
        if (t2) {
          processMotion(r2, t2.activeActions, null);
        } else if (t1?.p2) {
          processMotion(r2, t1.p2.activeActions, null);
        }
      }
    };

    const stepRacerPhysics = (racer: RacerRuntime, rig: Character3DRig, dt: number, elapsedSec: number) => {
      racer.boostTimer = Math.max(0, racer.boostTimer - dt);
      racer.duckTimer = Math.max(0, racer.duckTimer - dt);
      racer.bonkTimer = Math.max(0, racer.bonkTimer - dt);
      racer.invulnTimer = Math.max(0, racer.invulnTimer - dt);

      const targetX = LANE_X[racer.laneIdx];
      racer.x = THREE.MathUtils.damp(racer.x, targetX, 11, dt);

      if (phaseRef.current === 'PLAYING' && !racer.finished) {
        // Forward run speed
        let forwardSpeed = 8.4;
        if (racer.boostTimer > 0) forwardSpeed = 14.2;
        if (racer.bonkTimer > 0) forwardSpeed = -3.2;
        if (racer.isCpu) forwardSpeed *= 0.94; // Fair kid-friendly rival pace

        racer.z -= forwardSpeed * dt;
        racer.runCycle += dt * (racer.boostTimer > 0 ? 18 : 12);

        // Smoke puff trail while sprinting or boosted
        if (racer.grounded) {
          racer.smokeSpawnAccum += dt * (racer.boostTimer > 0 ? 12 : 4.5);
          if (racer.smokeSpawnAccum >= 1) {
            racer.smokeSpawnAccum = 0;
            spawnSmoke(racer.x, racer.y, racer.z, 1);
          }
        }

        // Gravity & platform collision
        racer.vy -= 27 * dt;
        const prevY = racer.y;
        racer.y += racer.vy * dt;

        const floorY = findGroundUnder(world, racer.x, racer.z, prevY);
        if (floorY !== null && racer.y <= floorY && racer.vy <= 0) {
          racer.y = floorY;
          racer.vy = 0;
          racer.grounded = true;
        } else if (floorY === null || racer.y > floorY + 0.05) {
          racer.grounded = false;
        }

        // Cloud abyss respawn
        if (racer.y < -4.8) {
          const safe = findSafeRespawnPoint(world, racer.z);
          racer.x = safe.x;
          racer.y = safe.y;
          racer.z = safe.z;
          racer.vy = 2.0;
          racer.laneIdx = 1;
          racer.invulnTimer = 1.2;
          soundFx.playSmokePoof();
          spawnSmoke(racer.x, racer.y, racer.z, 5);
        }

        // Blue Speed Boost Pads
        for (let i = 0; i < world.boostPads.length; i++) {
          const pad = world.boostPads[i];
          const dx = Math.abs(racer.x - pad.x);
          const dz = Math.abs(racer.z - pad.z);
          if (dx < pad.radius && dz < pad.radius && racer.grounded) {
            const key = `pad-${i}`;
            if (racer.lastPadKey !== key || racer.boostTimer < 0.8) {
              racer.lastPadKey = key;
              racer.boostTimer = 1.6;
              soundFx.playBoostPad();
              spawnSmoke(racer.x, racer.y, racer.z, 4);
            }
          }
        }

        // Red Spring Bounce Pads
        for (let i = 0; i < world.springPads.length; i++) {
          const sp = world.springPads[i];
          const dx = Math.abs(racer.x - sp.x);
          const dz = Math.abs(racer.z - sp.z);
          if (dx < sp.radius && dz < sp.radius && Math.abs(racer.vy) < 12) {
            const key = `sp-${i}`;
            if (racer.lastSpringKey !== key || sp.pressTimer <= 0) {
              racer.lastSpringKey = key;
              sp.pressTimer = 0.25;
              triggerJump(racer, 17.5);
            }
          }
        }

        // Sweeper Obstacles
        if (racer.invulnTimer <= 0) {
          for (const obs of world.obstacles) {
            const angle = elapsedSec * obs.speed + obs.phase;
            const barHalf = obs.radius;
            const localX = racer.x - obs.x;
            const localZ = racer.z - obs.z;
            const distSq = localX * localX + localZ * localZ;
            if (distSq <= barHalf * barHalf) {
              // Distance from point to rotating line segment of beam
              const dirX = Math.cos(angle);
              const dirZ = -Math.sin(angle);
              const perpDist = Math.abs(localX * dirZ - localZ * dirX);
              if (perpDist < 0.65) {
                const clearanceLow = racer.y >= obs.y + 0.22;
                const clearanceHigh = racer.duckTimer > 0 && racer.y < obs.y - 0.5;
                const hit = obs.type === 'low-bar' ? !clearanceLow : !clearanceHigh;
                if (hit) {
                  racer.bonkTimer = 0.35;
                  racer.invulnTimer = 1.15;
                  racer.vy = 6.2;
                  racer.grounded = false;
                  racer.coins = Math.max(0, racer.coins - 1);
                  soundFx.playObstacleBonk();
                  spawnSmoke(racer.x, racer.y + 0.6, racer.z, 5);
                  break;
                }
              }
            }
          }
        }

        // Collectible Coins
        for (const coin of world.coins) {
          if (coin.collectedByP1 || coin.collectedByP2) continue;
          const dx = racer.x - coin.x;
          const dy = racer.y + 0.85 - coin.y;
          const dz = racer.z - coin.z;
          if (dx * dx + dy * dy + dz * dz < 1.75) {
            if (racer.id === 1) coin.collectedByP1 = true;
            else coin.collectedByP2 = true;
            coin.mesh.visible = false;
            racer.coins += 1;
            soundFx.playCoinCollect();
            spawnSmoke(coin.x, coin.y - 0.3, coin.z, 3);
          }
        }

        // Finish Archway Check
        if (racer.z <= world.finishZ) {
          racer.finished = true;
          racer.finishTimeMs = performance.now() - raceStartPerfRef.current;
          soundFx.playRoundFinish();
          spawnSmoke(racer.x, racer.y + 0.8, racer.z, 8);
        }
      } else if (phaseRef.current === 'READY') {
        // Lively waiting idle bounce
        racer.runCycle += dt * 4.5;
      } else if (phaseRef.current === 'FINISHED') {
        racer.runCycle += dt * 6;
      }

      // Sync 3D Character Rig transform + expressive limbs
      rig.root.position.set(racer.x, racer.y, racer.z);

      // Keep shadow glued to current platform below racer
      const groundNow = findGroundUnder(world, racer.x, racer.z, racer.y + 0.5);
      if (groundNow !== null) {
        const heightAbove = Math.max(0, racer.y - groundNow);
        rig.shadow.visible = true;
        rig.shadow.position.y = groundNow - racer.y + 0.03;
        const s = Math.max(0.42, 1.0 - heightAbove * 0.12);
        rig.shadow.scale.setScalar(s);
      } else {
        rig.shadow.visible = false;
      }

      // Squash & stretch + 3/4 expressive facing toward diagonal chase camera
      const targetScaleY =
        racer.duckTimer > 0
          ? 0.54
          : !racer.grounded
            ? 1.12
            : 1.0 + Math.abs(Math.sin(racer.runCycle)) * 0.05;
      const targetScaleXZ = racer.duckTimer > 0 ? 1.24 : !racer.grounded ? 0.92 : 1.0;

      rig.bodyGroup.scale.y = THREE.MathUtils.damp(rig.bodyGroup.scale.y, targetScaleY, 16, dt);
      rig.bodyGroup.scale.x = THREE.MathUtils.damp(rig.bodyGroup.scale.x, targetScaleXZ, 16, dt);
      rig.bodyGroup.scale.z = THREE.MathUtils.damp(rig.bodyGroup.scale.z, targetScaleXZ, 16, dt);

      const jumpCelebrateSpin =
        phaseRef.current === 'FINISHED'
          ? 0.55 + Math.sin(elapsedSec * 4) * 0.25
          : 1.78 + (racer.x - targetX) * 0.14;
      rig.bodyGroup.rotation.y = THREE.MathUtils.damp(
        rig.bodyGroup.rotation.y,
        jumpCelebrateSpin,
        10,
        dt,
      );
      rig.bodyGroup.rotation.x = racer.bonkTimer > 0 ? -0.45 : phaseRef.current === 'PLAYING' ? 0.15 : 0;
      rig.bodyGroup.position.y =
        (racer.duckTimer > 0 ? 0.55 : 0.96) +
        (phaseRef.current === 'FINISHED' ? Math.abs(Math.sin(elapsedSec * 6)) * 0.55 : Math.abs(Math.sin(racer.runCycle)) * 0.09);

      // Invulnerability blink after obstacle bonk
      rig.bodyGroup.visible =
        racer.invulnTimer <= 0 || Math.floor(racer.invulnTimer * 18) % 2 === 0;

      // Arms & Legs swing
      const swing = phaseRef.current === 'PLAYING' && racer.grounded ? Math.sin(racer.runCycle) * 0.85 : 0;
      rig.leftLeg.rotation.x = swing;
      rig.rightLeg.rotation.x = -swing;
      rig.leftArm.rotation.z = !racer.grounded || phaseRef.current === 'FINISHED' ? -0.85 : Math.sin(racer.runCycle) * 0.45;
      rig.rightArm.rotation.z = !racer.grounded || phaseRef.current === 'FINISHED' ? 0.85 : -Math.sin(racer.runCycle) * 0.45;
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

      if (phaseRef.current === 'PLAYING') {
        applyPlayerInputs(r1, r2, dt);
      }

      stepRacerPhysics(r1, blueRig, dt, elapsedSec);
      if (isSolo) {
        redRig.root.visible = false;
      } else {
        redRig.root.visible = true;
        stepRacerPhysics(r2, redRig, dt, elapsedSec);
      }

      // Animate world elements (sweepers, coins, spring rebound, finish star)
      for (const obs of world.obstacles) {
        obs.pivot.rotation.y = elapsedSec * obs.speed + obs.phase;
      }
      for (const coin of world.coins) {
        if (coin.mesh.visible) {
          coin.mesh.rotation.y = elapsedSec * 2.8 + coin.z * 0.1;
          coin.mesh.position.y = coin.y + Math.sin(elapsedSec * 3.5 + coin.z) * 0.12;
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

      // Update Smoke Puff pool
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

      // Check race completion
      if (phaseRef.current === 'PLAYING' && (r1.finished || (!isSolo && r2.finished))) {
        phaseRef.current = 'FINISHED';
        setPhase('FINISHED');
        if (isSolo) {
          setWinnerId(1);
        } else if (r1.finished && r2.finished) {
          setWinnerId(r1.coins >= r2.coins ? 1 : 2);
        } else {
          setWinnerId(r1.finished ? 1 : 2);
        }
      }

      // Smooth 3/4 diagonal chase camera following the leading mascot
      const leadZ = isSolo ? r1.z : Math.min(r1.z, r2.z);
      const avgX = isSolo ? r1.x : (r1.x + r2.x) * 0.5;
      const leadY = Math.max(0, Math.min(4.5, isSolo ? r1.y : (r1.y + r2.y) * 0.5));

      _camDesiredPos.set(avgX * 0.45 + 6.4, leadY + 4.3, leadZ + 7.6);
      camera.position.lerp(_camDesiredPos, 1 - Math.exp(-5.5 * dt));

      _camTarget.set(avgX * 0.3, leadY + 1.05, leadZ - 11.5);
      _camLookSmooth.lerp(_camTarget, 1 - Math.exp(-7 * dt));
      camera.lookAt(_camLookSmooth);

      // Subtle speed-boost FOV surge (wider in portrait mobile mode)
      const baseFov = currentAspect < 1 ? 66 : 52;
      const targetFov = r1.boostTimer > 0 || (!isSolo && r2.boostTimer > 0) ? baseFov + 7 : baseFov;
      if (Math.abs(camera.fov - targetFov) > 0.1) {
        camera.fov = THREE.MathUtils.damp(camera.fov, targetFov, 7, dt);
        camera.updateProjectionMatrix();
      }

      // Keep sun shadow frustum centered around active racers (only when shadows enabled)
      if (cfg.shadows) {
        sunLight.position.set(avgX + 16, leadY + 26, leadZ + 14);
        sunLight.target.position.set(avgX, leadY, leadZ - 10);
      }

      // Throttled HUD React state sync (~10Hz only when playing or values changed)
      if (now - lastHudPushPerf > 100) {
        lastHudPushPerf = now;
        setHudCoinsP1((prev) => (prev === r1.coins ? prev : r1.coins));
        setHudCoinsP2((prev) => (prev === r2.coins ? prev : r2.coins));
        const boosted = r1.boostTimer > 0 || r2.boostTimer > 0;
        setIsSpeedBoosted((prev) => (prev === boosted ? prev : boosted));
        if (phaseRef.current === 'PLAYING') {
          setHudElapsedMs(now - raceStartPerfRef.current);
          const pct = Math.round(Math.max(0, Math.min(100, (-leadZ / Math.abs(world.finishZ)) * 100)));
          setHudProgressPct((prev) => (prev === pct ? prev : pct));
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
      window.removeEventListener('resize', onWindowResize);
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', onContextRestored);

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
    };

    const unregisterMemory = registerMemoryCleanup(disposeAll);

    return () => {
      unregisterMemory();
      disposeAll();
    };
  }, []);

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

      {/* Top HUD Overlay (Zero backdrop-blur over WebGL!) */}
      <div className="pointer-events-none absolute top-3 inset-x-3 sm:top-4 sm:inset-x-5 z-10 flex items-start justify-between gap-2">
        {/* Top-Left: Blue & Red Coin Badges */}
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

        {/* Top-Center: Stopwatch Pill */}
        <div className="flex items-center gap-2.5 bg-[#003399] border-4 border-white rounded-full px-4 py-1.5 shadow-[0_5px_0_rgba(15,23,42,0.35)]">
          <svg viewBox="0 0 36 36" className="w-7 h-7 shrink-0" aria-hidden="true">
            <rect x="14" y="1" width="8" height="4" rx="1.5" fill="#FACC15" />
            <circle cx="18" cy="20" r="13" fill="#FFFFFF" stroke="#60A5FA" strokeWidth="2.5" />
            <line x1="18" y1="20" x2="18" y2="11" stroke="#0f172a" strokeWidth="2.5" strokeLinecap="round" />
            <line x1="18" y1="20" x2="24" y2="20" stroke="#EF4444" strokeWidth="2.2" strokeLinecap="round" />
          </svg>
          <span className="font-display font-mono tabular-nums text-xl sm:text-2xl font-extrabold text-white tracking-wider">
            {formatRaceTime(hudElapsedMs)}
          </span>
        </div>

        {/* Top-Right: Course Progress Bar to Checkered Flag */}
        <div className="hidden sm:flex items-center gap-1.5 bg-[#003399] border-4 border-white rounded-full p-1.5 shadow-[0_5px_0_rgba(15,23,42,0.35)]">
          <div className="w-36 md:w-48 h-5 rounded-full bg-[#0f172a] overflow-hidden p-0.5">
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

      {/* Bottom-Left: ⚡ SPEED RUN Badge */}
      <div className="pointer-events-none absolute bottom-3 left-3 sm:bottom-4 sm:left-5 z-10 flex items-center gap-2">
        <div
          className={`flex items-center gap-2 border-4 border-white rounded-2xl px-3.5 py-1.5 shadow-[0_5px_0_rgba(15,23,42,0.35)] transition-transform duration-150 ${
            isSpeedBoosted
              ? 'bg-[#0055FF] scale-110'
              : 'bg-[#003399]/95 scale-100'
          }`}
        >
          <span className="text-xl leading-none" aria-hidden="true">
            ⚡
          </span>
          <div className="leading-tight">
            <div className="font-display text-xs sm:text-sm font-black italic tracking-wider text-white">
              SPEED RUN
            </div>
            <div className="text-[10px] font-bold text-amber-300">
              {isSpeedBoosted ? '¡TURBO ACTIVADO!' : 'Salta · Esquiva · Corre'}
            </div>
          </div>
        </div>
      </div>

      {/* Quick on-screen test / touch controls when playing */}
      {phase === 'PLAYING' && (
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

      {/* Start Overlay (Opaque solid card, zero backdrop-blur) */}
      {phase === 'READY' && (
        <div className="absolute inset-0 z-20 bg-slate-950/65 flex items-center justify-center p-4">
          <div className="bg-[#FFF8E7] border-4 border-white rounded-3xl p-5 sm:p-7 max-w-md w-full text-center space-y-4 shadow-[0_12px_0_rgba(15,23,42,0.35)]">
            <div className="inline-block px-3 py-1 rounded-xl bg-[#0055FF] text-white text-xs font-extrabold tracking-wide">
              EDICIÓN 3D · ESTILO FALL GUYS
            </div>
            <h2 className="font-display text-2xl sm:text-3xl font-extrabold text-slate-900 leading-tight">
              ¡Speed Run 3D entre Nubes!
            </h2>
            <p className="text-xs sm:text-sm text-slate-700 font-medium leading-relaxed">
              Muévete de carril (Izq/Der), salta las barras bajas, agáchate en las altas y
              recoge todas las monedas estrella hasta la meta.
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

            <button
              type="button"
              onClick={startRace}
              className="w-full h-14 rounded-2xl bg-emerald-500 hover:bg-emerald-400 active:translate-y-0.5 text-slate-950 font-display text-lg font-extrabold border-4 border-white shadow-[0_5px_0_#065f46] transition-all cursor-pointer"
            >
              ¡EMPEZAR CARRERA 3D! 🏁
            </button>
          </div>
        </div>
      )}

      {/* Finish Podium Overlay */}
      {phase === 'FINISHED' && (
        <div className="absolute inset-0 z-20 bg-slate-950/70 flex items-center justify-center p-4">
          <div className="bg-[#FFF8E7] border-4 border-white rounded-3xl p-6 sm:p-8 max-w-md w-full text-center space-y-4 shadow-[0_12px_0_rgba(15,23,42,0.4)]">
            <div className="text-4xl">🏆</div>
            <h2 className="font-display text-2xl sm:text-3xl font-extrabold text-slate-900">
              {playerCount === 1
                ? '¡Meta alcanzada!'
                : winnerId === 1
                  ? '¡Chispa Azul gana la carrera!'
                  : '¡Nube Roja gana la carrera!'}
            </h2>
            <p className="font-mono tabular-nums text-sm font-bold text-slate-600">
              Tiempo total: {formatRaceTime(hudElapsedMs)}
            </p>

            {playerCount === 1 ? (
              <div className="bg-[#0055FF] text-white rounded-2xl p-4 border-2 border-white">
                <div className="text-xs font-bold opacity-90">🔵 Chispa Azul · Monedas</div>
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
              onClick={startRace}
              className="w-full h-14 rounded-2xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-display text-lg font-extrabold border-4 border-white shadow-[0_5px_0_#92400e] transition-all cursor-pointer"
            >
              ¡CORRER OTRA VEZ! 🔄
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
