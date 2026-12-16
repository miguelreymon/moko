import * as THREE from 'three';
import { freezeStaticHierarchy } from '../../utils/tvPerformance';
import type { SpeedRunMaterials } from '../speedRun/materials';
import type {
  BoostPadZone,
  CheckpointGate,
  CollectibleCoin,
  SpeedRunLevel,
  SpeedRunLevelMeta,
  SpringPadZone,
  TrackHazard,
} from '../speedRun/course3d';
import type { CityAssetLibrary, CityModelKey } from './cityAssets';
import type { CityPedestrianLibrary, CityPedestrianRig } from './cityPedestrians';

export const CITY_LANE_X = [-2.25, 0, 2.25] as const;

export const CITY_SPEED_RUN_LEVELS: Record<SpeedRunLevel, SpeedRunLevelMeta> = {
  1: {
    level: 1,
    title: 'Nivel 1 · Ruta Urbana (30s)',
    subtitle: 'Tráfico en movimiento y giros de cámara por 3 calles distintas en 30 segundos.',
    baseSpeed: 8.0,
    boostSpeed: 12.6,
    finishZ: -240, // Total route distance (240m / 8.0 m/s = 30s)
  },
  2: {
    level: 2,
    title: 'Nivel 2 · Hora Punta (30s)',
    subtitle: '4 calles con más coches en marcha y giros rápidos durante 30 segundos.',
    baseSpeed: 9.0,
    boostSpeed: 13.8,
    finishZ: -270,
  },
  3: {
    level: 3,
    title: 'Nivel 3 · Turbo Metrópoli (30s)',
    subtitle: 'Tráfico rápido, saltos y cambios de cámara extremos por toda la ciudad.',
    baseSpeed: 10.0,
    boostSpeed: 15.0,
    finishZ: -300,
  },
};

export type StreetCameraPreset = 'chase' | 'low-action' | 'wide-hero' | 'side-dynamic';

export interface CityStreetSegment {
  id: number;
  name: string;
  startS: number;
  endS: number;
  length: number;
  startPos: THREE.Vector3;
  endPos: THREE.Vector3;
  dir: THREE.Vector3;
  right: THREE.Vector3;
  yaw: number;
  cameraPreset: StreetCameraPreset;
  turnAtEnd: 'LEFT' | 'RIGHT' | null;
}

export interface MovingCityCar {
  id: string;
  segIdx: number;
  s: number;
  initialS: number;
  laneIdx: number;
  speed: number; // negative = oncoming toward player, positive = same-direction cruising
  halfLength: number;
  activateAtPlayerS: number;
  mesh: THREE.Group;
  beaconMesh: THREE.Mesh;
}

export interface CityPedestrian {
  id: string;
  segIdx: number;
  s: number;
  initialS: number;
  minS: number;
  maxS: number;
  side: -1 | 1;
  lateralOffset: number;
  speed: number;
  initialSpeed: number;
  walkPhase: number;
  facingYaw: number;
  rig: CityPedestrianRig;
}

export interface CityHazardOnPath extends TrackHazard {
  s: number;
  segIdx: number;
}

export interface CityPadOnPath extends BoostPadZone {
  s: number;
  laneIdx: number;
}

export interface CitySpringOnPath extends SpringPadZone {
  s: number;
  laneIdx: number;
}

export interface CityCoinOnPath extends CollectibleCoin {
  s: number;
}

export interface CityCheckpointOnPath extends CheckpointGate {
  s: number;
}

export interface CityCourseBlock {
  cx: number;
  cz: number;
  group: THREE.Group;
}

export interface CityCourseWorld {
  level: SpeedRunLevel;
  levelConfig: SpeedRunLevelMeta;
  totalLength: number;
  segments: CityStreetSegment[];
  group: THREE.Group;
  cityBlocks: CityCourseBlock[];
  boostPads: CityPadOnPath[];
  springPads: CitySpringOnPath[];
  trackHazards: CityHazardOnPath[];
  movingCars: MovingCityCar[];
  pedestrians: CityPedestrian[];
  checkpoints: CityCheckpointOnPath[];
  coins: CityCoinOnPath[];
  finishStar: THREE.Mesh;
  finishS: number;
  dispose: () => void;
}

export interface SampledCameraRig {
  back: number;
  up: number;
  side: number;
  lookAhead: number;
  fovOffset: number;
}

function getPresetCameraParams(preset: StreetCameraPreset): SampledCameraRig {
  switch (preset) {
    case 'low-action':
      return { back: 6.4, up: 2.85, side: 1.85, lookAhead: 15.5, fovOffset: 6 };
    case 'wide-hero':
      return { back: 8.6, up: 4.85, side: -1.65, lookAhead: 16.0, fovOffset: 2 };
    case 'side-dynamic':
      return { back: 6.9, up: 3.35, side: -2.05, lookAhead: 15.0, fovOffset: 5 };
    case 'chase':
    default:
      return { back: 7.8, up: 4.1, side: 0, lookAhead: 14.0, fovOffset: 0 };
  }
}

export function lerpAngle(a: number, b: number, t: number): number {
  let diff = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return a + diff * t;
}

/**
 * Samples the 3D city centerline, tangent, lateral axis, yaw, and active camera rig
 * smoothly across street corners (zero allocations in frame loop).
 */
export function sampleCityPathFrame(
  segments: CityStreetSegment[],
  rawS: number,
  outPos: THREE.Vector3,
  outDir: THREE.Vector3,
  outRight: THREE.Vector3,
  outCam?: SampledCameraRig,
): { segIdx: number; yaw: number; turnCue: 'LEFT' | 'RIGHT' | null } {
  const firstSeg = segments[0];
  const lastSeg = segments[segments.length - 1];
  const s = Math.max(-10, Math.min(lastSeg.endS + 16, rawS));

  let segIdx = segments.length - 1;
  for (let i = 0; i < segments.length; i++) {
    if (s <= segments[i].endS || i === segments.length - 1) {
      segIdx = i;
      break;
    }
  }
  const seg = segments[segIdx];
  const localS = s - seg.startS;
  outPos.copy(seg.startPos).addScaledVector(seg.dir, localS);
  outDir.copy(seg.dir);
  outRight.copy(seg.right);
  let yaw = seg.yaw;

  const baseCam = getPresetCameraParams(seg.cameraPreset);
  if (outCam) {
    outCam.back = baseCam.back;
    outCam.up = baseCam.up;
    outCam.side = baseCam.side;
    outCam.lookAhead = baseCam.lookAhead;
    outCam.fovOffset = baseCam.fovOffset;
  }

  let turnCue: 'LEFT' | 'RIGHT' | null = null;
  const turnRadius = 6.2;

  // Check if approaching the end corner of current segment
  if (segIdx < segments.length - 1) {
    const nextSeg = segments[segIdx + 1];
    const distToCorner = seg.endS - s;
    if (distToCorner > 0 && distToCorner <= 15 && seg.turnAtEnd) {
      turnCue = seg.turnAtEnd;
    }
    if (s > seg.endS - turnRadius) {
      const u = THREE.MathUtils.clamp((s - (seg.endS - turnRadius)) / (turnRadius * 2), 0, 1);
      const t = u * u * (3 - 2 * u);

      // Smooth bezier-like corner arc inside intersection
      const cornerPosX = seg.endPos.x;
      const cornerPosZ = seg.endPos.z;
      const pBeforeX = cornerPosX - seg.dir.x * turnRadius;
      const pBeforeZ = cornerPosZ - seg.dir.z * turnRadius;
      const pAfterX = cornerPosX + nextSeg.dir.x * turnRadius;
      const pAfterZ = cornerPosZ + nextSeg.dir.z * turnRadius;
      const omt = 1 - t;
      outPos.set(
        omt * omt * pBeforeX + 2 * omt * t * cornerPosX + t * t * pAfterX,
        0,
        omt * omt * pBeforeZ + 2 * omt * t * cornerPosZ + t * t * pAfterZ,
      );

      yaw = lerpAngle(seg.yaw, nextSeg.yaw, t);
      outDir.set(-Math.sin(yaw), 0, -Math.cos(yaw)).normalize();
      outRight.set(-outDir.z, 0, outDir.x).normalize();

      if (outCam) {
        const nextCam = getPresetCameraParams(nextSeg.cameraPreset);
        outCam.back = THREE.MathUtils.lerp(baseCam.back, nextCam.back, t);
        outCam.up = THREE.MathUtils.lerp(baseCam.up, nextCam.up, t);
        outCam.side = THREE.MathUtils.lerp(baseCam.side, nextCam.side, t);
        outCam.lookAhead = THREE.MathUtils.lerp(baseCam.lookAhead, nextCam.lookAhead, t);
        outCam.fovOffset = THREE.MathUtils.lerp(baseCam.fovOffset, nextCam.fovOffset, t);
      }
      return { segIdx, yaw, turnCue };
    }
  }

  // Check if just exiting previous corner at start of current segment
  if (segIdx > 0 && s < seg.startS + turnRadius) {
    const prevSeg = segments[segIdx - 1];
    const u = THREE.MathUtils.clamp((s - (seg.startS - turnRadius)) / (turnRadius * 2), 0, 1);
    const t = u * u * (3 - 2 * u);

    const cornerPosX = seg.startPos.x;
    const cornerPosZ = seg.startPos.z;
    const pBeforeX = cornerPosX - prevSeg.dir.x * turnRadius;
    const pBeforeZ = cornerPosZ - prevSeg.dir.z * turnRadius;
    const pAfterX = cornerPosX + seg.dir.x * turnRadius;
    const pAfterZ = cornerPosZ + seg.dir.z * turnRadius;
    const omt = 1 - t;
    outPos.set(
      omt * omt * pBeforeX + 2 * omt * t * cornerPosX + t * t * pAfterX,
      0,
      omt * omt * pBeforeZ + 2 * omt * t * cornerPosZ + t * t * pAfterZ,
    );

    yaw = lerpAngle(prevSeg.yaw, seg.yaw, t);
    outDir.set(-Math.sin(yaw), 0, -Math.cos(yaw)).normalize();
    outRight.set(-outDir.z, 0, outDir.x).normalize();

    if (outCam) {
      const prevCam = getPresetCameraParams(prevSeg.cameraPreset);
      outCam.back = THREE.MathUtils.lerp(prevCam.back, baseCam.back, t);
      outCam.up = THREE.MathUtils.lerp(prevCam.up, baseCam.up, t);
      outCam.side = THREE.MathUtils.lerp(prevCam.side, baseCam.side, t);
      outCam.lookAhead = THREE.MathUtils.lerp(prevCam.lookAhead, baseCam.lookAhead, t);
      outCam.fovOffset = THREE.MathUtils.lerp(prevCam.fovOffset, baseCam.fovOffset, t);
    }
  }

  if (s < 0) {
    outPos.copy(firstSeg.startPos).addScaledVector(firstSeg.dir, s);
  }
  return { segIdx, yaw, turnCue };
}

function createStarShape(outerR: number, innerR: number): THREE.Shape {
  const shape = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 === 0 ? outerR : innerR;
    const angle = (i * Math.PI) / 5 - Math.PI / 2;
    const x = Math.cos(angle) * r;
    const y = Math.sin(angle) * r;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  shape.closePath();
  return shape;
}

interface SegmentSpec {
  name: string;
  dir: THREE.Vector3;
  length: number;
  cameraPreset: StreetCameraPreset;
}

function buildRouteSpecs(level: SpeedRunLevel): SegmentSpec[] {
  if (level === 1) {
    // 240m total -> 30s at 8.0 m/s across 3 streets & 2 turns!
    return [
      { name: 'Gran Avenida', dir: new THREE.Vector3(0, 0, -1), length: 90, cameraPreset: 'chase' },
      { name: 'Calle del Mercado', dir: new THREE.Vector3(1, 0, 0), length: 60, cameraPreset: 'low-action' },
      { name: 'Bulevar Norte', dir: new THREE.Vector3(0, 0, -1), length: 90, cameraPreset: 'wide-hero' },
    ];
  }
  if (level === 2) {
    // 270m total -> 30s at 9.0 m/s across 4 streets & 3 turns!
    return [
      { name: 'Gran Avenida', dir: new THREE.Vector3(0, 0, -1), length: 90, cameraPreset: 'chase' },
      { name: 'Calle Comercial', dir: new THREE.Vector3(1, 0, 0), length: 60, cameraPreset: 'low-action' },
      { name: 'Avenida Central', dir: new THREE.Vector3(0, 0, -1), length: 60, cameraPreset: 'wide-hero' },
      { name: 'Paseo Oeste', dir: new THREE.Vector3(-1, 0, 0), length: 60, cameraPreset: 'side-dynamic' },
    ];
  }
  // Level 3: 300m total -> 30s at 10.0 m/s across 4 streets & 3 turns!
  return [
    { name: 'Gran Avenida', dir: new THREE.Vector3(0, 0, -1), length: 90, cameraPreset: 'chase' },
    { name: 'Calle Este', dir: new THREE.Vector3(1, 0, 0), length: 60, cameraPreset: 'low-action' },
    { name: 'Torre Norte', dir: new THREE.Vector3(0, 0, -1), length: 75, cameraPreset: 'wide-hero' },
    { name: 'Recta Turbo', dir: new THREE.Vector3(-1, 0, 0), length: 75, cameraPreset: 'side-dynamic' },
  ];
}

export function buildCityCourseWorld(
  assets: CityAssetLibrary,
  mats: SpeedRunMaterials,
  level: SpeedRunLevel = 1,
  pedestrianLib: CityPedestrianLibrary | null = null,
): CityCourseWorld {
  const levelConfig = CITY_SPEED_RUN_LEVELS[level];
  const specs = buildRouteSpecs(level);

  const segments: CityStreetSegment[] = [];
  let accumS = 0;
  const cursor = new THREE.Vector3(0, 0, 0);

  for (let i = 0; i < specs.length; i++) {
    const sp = specs[i];
    const dir = sp.dir.clone().normalize();
    const right = new THREE.Vector3(-dir.z, 0, dir.x).normalize();
    const yaw = Math.atan2(-dir.x, -dir.z);
    const startPos = cursor.clone();
    const endPos = cursor.clone().addScaledVector(dir, sp.length);

    let turnAtEnd: 'LEFT' | 'RIGHT' | null = null;
    if (i < specs.length - 1) {
      const nextDir = specs[i + 1].dir;
      const dotRight = nextDir.x * right.x + nextDir.z * right.z;
      turnAtEnd = dotRight > 0 ? 'RIGHT' : 'LEFT';
    }

    segments.push({
      id: i,
      name: sp.name,
      startS: accumS,
      endS: accumS + sp.length,
      length: sp.length,
      startPos,
      endPos,
      dir,
      right,
      yaw,
      cameraPreset: sp.cameraPreset,
      turnAtEnd,
    });

    accumS += sp.length;
    cursor.copy(endPos);
  }

  const totalLength = accumS;
  const finishS = totalLength;

  const geometries: THREE.BufferGeometry[] = [];
  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };

  const group = new THREE.Group();
  const cityBlocks: CityCourseBlock[] = [];
  const boostPads: CityPadOnPath[] = [];
  const springPads: CitySpringOnPath[] = [];
  const trackHazards: CityHazardOnPath[] = [];
  const movingCars: MovingCityCar[] = [];
  const pedestrians: CityPedestrian[] = [];
  const checkpoints: CityCheckpointOnPath[] = [];
  const coins: CityCoinOnPath[] = [];

  // Track occupied road grid coordinates (multiples of 15m) so intersections & continuations never overlap
  const gridKey = (x: number, z: number) => `${Math.round(x / 15)},${Math.round(z / 15)}`;
  const occupiedRoadCells = new Set<string>();
  const intersectionCells = new Set<string>();

  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i];
    const steps = Math.round(seg.length / 15);
    for (let k = 0; k <= steps; k++) {
      const tx = seg.startPos.x + seg.dir.x * (k * 15);
      const tz = seg.startPos.z + seg.dir.z * (k * 15);
      occupiedRoadCells.add(gridKey(tx, tz));
    }
    // Past-corner continuation tile (+15m beyond intersection) + finish extension (+15m)
    const extX = seg.endPos.x + seg.dir.x * 15;
    const extZ = seg.endPos.z + seg.dir.z * 15;
    occupiedRoadCells.add(gridKey(extX, extZ));
    if (i < segments.length - 1) {
      intersectionCells.add(gridKey(seg.endPos.x, seg.endPos.z));
    }
  }
  // Also mark finish tile +15m and start extension -15m
  occupiedRoadCells.add(gridKey(-segments[0].dir.x * 15, -segments[0].dir.z * 15));

  const buildingKeys: CityModelKey[] = [
    'building_grid',
    'building_slope',
    'building_terrace',
    'building_tower',
  ];
  const builtTileCells = new Set<string>();
  const laneDashGeo = trackGeo(new THREE.BoxGeometry(0.12, 0.02, 1.4));
  const laneDashInstances: Array<{ x: number; y: number; z: number; yaw: number }> = [];

  let tileCounter = 0;
  const placeStreetTile = (
    cx: number,
    cz: number,
    seg: CityStreetSegment,
    isIntersection: boolean,
    isExtension: boolean,
  ) => {
    const key = gridKey(cx, cz);
    if (builtTileCells.has(key)) return;
    builtTileCells.add(key);

    const block = new THREE.Group();
    block.position.set(cx, 0, cz);

    const roadKey: CityModelKey = isIntersection
      ? tileCounter % 2 === 0
        ? 'road_003'
        : 'road_019'
      : tileCounter % 4 === 2
        ? 'road_001'
        : tileCounter % 2 === 0
          ? 'road_009'
          : 'road_022';

    const road = assets.clone(roadKey);
    road.rotation.y = seg.yaw;
    block.add(road);

    // Lane dashes on non-intersection street tiles
    if (!isIntersection) {
      for (let dz = 6.0; dz >= -6.0; dz -= 3.0) {
        for (const lx of [-1.125, 1.125]) {
          laneDashInstances.push({
            x: cx + seg.right.x * lx + seg.dir.x * dz,
            y: 0.012,
            z: cz + seg.right.z * lx + seg.dir.z * dz,
            yaw: seg.yaw,
          });
        }
      }
    }

    // Check left and right 15m neighbor cells: only place sidewalks/buildings if cell is NOT a road
    for (const side of [-1, 1]) {
      const sideCellX = cx + seg.right.x * (side * 15);
      const sideCellZ = cz + seg.right.z * (side * 15);
      if (occupiedRoadCells.has(gridKey(sideCellX, sideCellZ))) continue;

      if (!isIntersection) {
        const palm = assets.clone('palm');
        palm.scale.setScalar(0.28);
        palm.position.set(
          seg.right.x * (side * 5.6) + seg.dir.x * (tileCounter % 2 === 0 ? -3.2 : 3.2),
          0.2,
          seg.right.z * (side * 5.6) + seg.dir.z * (tileCounter % 2 === 0 ? -3.2 : 3.2),
        );
        palm.rotation.y = (tileCounter * 1.1 + side) % (Math.PI * 2);
        block.add(palm);

        const bush = assets.clone('bush_tall');
        bush.scale.setScalar(0.8);
        bush.position.set(
          seg.right.x * (side * 5.2) + seg.dir.x * (tileCounter % 2 === 0 ? 3.4 : -3.4),
          0.2,
          seg.right.z * (side * 5.2) + seg.dir.z * (tileCounter % 2 === 0 ? 3.4 : -3.4),
        );
        block.add(bush);

        const lamp = assets.clone('street_lamp');
        lamp.scale.setScalar(0.58);
        lamp.position.set(seg.right.x * (side * 4.35), 0.2, seg.right.z * (side * 4.35));
        lamp.rotation.y = seg.yaw + (side === -1 ? Math.PI / 2 : -Math.PI / 2);
        block.add(lamp);

        if (tileCounter % 3 === 1 && !isExtension) {
          const stop = assets.clone('bus_stop');
          stop.scale.setScalar(0.68);
          stop.position.set(seg.right.x * (side * 5.6), 0.2, seg.right.z * (side * 5.6));
          stop.rotation.y = seg.yaw + (side === -1 ? Math.PI / 2 : -Math.PI / 2);
          block.add(stop);
        }
      }

      // Flanking skyscraper building
      const bKey = buildingKeys[(tileCounter + (side > 0 ? 2 : 0)) % buildingKeys.length];
      const building = assets.clone(bKey);
      building.scale.setScalar(0.45 + ((tileCounter + (side > 0 ? 1 : 0)) % 3) * 0.04);
      const distOut = 14.5 + (tileCounter % 2) * 1.1;
      building.position.set(seg.right.x * (side * distOut), 0.2, seg.right.z * (side * distOut));
      building.rotation.y = seg.yaw + (side === -1 ? Math.PI / 2 : -Math.PI / 2);
      block.add(building);
    }

    // If it's a past-corner extension tile, place a plaza fountain + backdrop building blocking straight-ahead overflow
    if (isExtension && !isIntersection) {
      const fountain = assets.clone('fountain');
      fountain.scale.setScalar(0.82);
      fountain.position.set(seg.dir.x * 2.5, 0.2, seg.dir.z * 2.5);
      block.add(fountain);
    }

    freezeStaticHierarchy(block);
    group.add(block);
    cityBlocks.push({ cx, cz, group: block });
    tileCounter += 1;
  };

  // Build street tiles for every segment
  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i];
    if (i === 0) {
      placeStreetTile(
        seg.startPos.x - seg.dir.x * 15,
        seg.startPos.z - seg.dir.z * 15,
        seg,
        false,
        true,
      );
    }
    const steps = Math.round(seg.length / 15);
    for (let k = 0; k <= steps; k++) {
      const tx = seg.startPos.x + seg.dir.x * (k * 15);
      const tz = seg.startPos.z + seg.dir.z * (k * 15);
      const isCorner = intersectionCells.has(gridKey(tx, tz));
      placeStreetTile(tx, tz, seg, isCorner, false);
    }
    // Continuation tile beyond intersection (so turning has visual city depth ahead!)
    placeStreetTile(
      seg.endPos.x + seg.dir.x * 15,
      seg.endPos.z + seg.dir.z * 15,
      seg,
      false,
      true,
    );
  }

  // Ground apron spanning entire multi-street district
  const apronGeo = trackGeo(new THREE.PlaneGeometry(360, 360));
  apronGeo.rotateX(-Math.PI / 2);
  const apron = new THREE.Mesh(apronGeo, mats.terracotta);
  apron.position.set(30, -0.06, -110);
  apron.receiveShadow = true;
  freezeStaticHierarchy(apron);
  group.add(apron);

  // Instanced lane dashes rotated cleanly for each street
  if (laneDashInstances.length > 0) {
    const dashInst = new THREE.InstancedMesh(laneDashGeo, mats.laneLine, laneDashInstances.length);
    const dummy = new THREE.Object3D();
    for (let i = 0; i < laneDashInstances.length; i++) {
      const d = laneDashInstances[i];
      dummy.position.set(d.x, d.y, d.z);
      dummy.rotation.set(0, d.yaw, 0);
      dummy.updateMatrix();
      dashInst.setMatrixAt(i, dummy.matrix);
    }
    dashInst.instanceMatrix.needsUpdate = true;
    dashInst.computeBoundingSphere();
    freezeStaticHierarchy(dashInst);
    group.add(dashInst);
  }

  // Helper to place any element at distance `s` along route + lateral `laneOffset`
  const _tmpPos = new THREE.Vector3();
  const _tmpDir = new THREE.Vector3();
  const _tmpRight = new THREE.Vector3();
  const resolveAtS = (s: number) => {
    const info = sampleCityPathFrame(segments, s, _tmpPos, _tmpDir, _tmpRight);
    const seg = segments[info.segIdx];
    const localS = s - seg.startS;
    const cx = seg.startPos.x + seg.dir.x * localS;
    const cz = seg.startPos.z + seg.dir.z * localS;
    return { seg, segIdx: info.segIdx, cx, cz };
  };

  // Bright Neon Corner Turn Archways at each street intersection!
  const turnPoleGeo = trackGeo(new THREE.CylinderGeometry(0.18, 0.22, 4.4, 10));
  const turnBarGeo = trackGeo(new THREE.BoxGeometry(7.8, 0.85, 0.3));
  const turnChevronGeo = trackGeo(new THREE.ConeGeometry(0.45, 0.85, 4));
  for (let i = 0; i < segments.length - 1; i++) {
    const seg = segments[i];
    if (!seg.turnAtEnd) continue;
    const turnS = seg.endS - 4.5;
    const { cx, cz } = resolveAtS(turnS);
    const g = new THREE.Group();
    g.position.set(cx, 0, cz);
    g.rotation.y = seg.yaw;

    for (const sx of [-3.9, 3.9]) {
      const p = new THREE.Mesh(turnPoleGeo, mats.boostPad);
      p.position.set(sx, 2.2, 0);
      g.add(p);
    }
    const bar = new THREE.Mesh(turnBarGeo, mats.boostPad);
    bar.position.set(0, 4.1, 0);
    g.add(bar);

    for (const ax of [-2.0, 0, 2.0]) {
      const arrow = new THREE.Mesh(turnChevronGeo, mats.obstacleTrim);
      arrow.rotation.z = seg.turnAtEnd === 'RIGHT' ? -Math.PI / 2 : Math.PI / 2;
      arrow.position.set(ax, 4.1, 0.24);
      g.add(arrow);
    }

    freezeStaticHierarchy(g);
    group.add(g);
  }

  // Boost pads
  const padBaseGeo = trackGeo(new THREE.BoxGeometry(1.95, 0.08, 2.7));
  const chevronGeo = trackGeo(new THREE.BoxGeometry(1.0, 0.06, 0.3));
  const addBoostPad = (laneIdx: number, s: number) => {
    const { seg, cx, cz } = resolveAtS(s);
    const lx = CITY_LANE_X[laneIdx];
    const wx = cx + seg.right.x * lx;
    const wz = cz + seg.right.z * lx;

    const pad = new THREE.Group();
    pad.position.set(wx, 0.03, wz);
    pad.rotation.y = seg.yaw;

    const base = new THREE.Mesh(padBaseGeo, mats.boostPad);
    base.receiveShadow = true;
    pad.add(base);
    for (const zOff of [0.45, -0.45]) {
      const l = new THREE.Mesh(chevronGeo, mats.boostArrow);
      l.position.set(-0.32, 0.05, zOff);
      l.rotation.y = -0.55;
      pad.add(l);
      const r = new THREE.Mesh(chevronGeo, mats.boostArrow);
      r.position.set(0.32, 0.05, zOff);
      r.rotation.y = 0.55;
      pad.add(r);
    }
    freezeStaticHierarchy(pad);
    group.add(pad);
    boostPads.push({ s, laneIdx, x: wx, z: wz, radius: 1.35, mesh: pad });
  };

  // Spring pads
  const springBaseGeo = trackGeo(new THREE.CylinderGeometry(0.9, 1.0, 0.16, 16));
  const springCoilGeo = trackGeo(new THREE.TorusGeometry(0.52, 0.09, 8, 16));
  const springCapGeo = trackGeo(new THREE.BoxGeometry(1.6, 0.22, 1.6));
  const addSpringPad = (laneIdx: number, s: number) => {
    const { seg, cx, cz } = resolveAtS(s);
    const lx = CITY_LANE_X[laneIdx];
    const wx = cx + seg.right.x * lx;
    const wz = cz + seg.right.z * lx;

    const sg = new THREE.Group();
    sg.position.set(wx, 0.04, wz);
    sg.rotation.y = seg.yaw;

    const base = new THREE.Mesh(springBaseGeo, mats.springMetal);
    freezeStaticHierarchy(base);
    sg.add(base);
    const coil = new THREE.Mesh(springCoilGeo, mats.springMetal);
    coil.rotation.x = Math.PI / 2;
    coil.position.y = 0.2;
    freezeStaticHierarchy(coil);
    sg.add(coil);
    const cap = new THREE.Mesh(springCapGeo, mats.springRedCap);
    cap.position.y = 0.42;
    cap.castShadow = true;
    sg.add(cap);

    sg.updateMatrix();
    sg.matrixAutoUpdate = false;
    group.add(sg);
    springPads.push({ s, laneIdx, x: wx, z: wz, radius: 1.25, capMesh: cap, pressTimer: 0 });
  };

  // Jump hurdles
  const hurdleBarGeo = trackGeo(new THREE.BoxGeometry(7.2, 0.26, 0.26));
  const hurdleStripeGeo = trackGeo(new THREE.BoxGeometry(0.95, 0.28, 0.3));
  const addCityJumpHurdle = (id: string, s: number, variant: 'dumpster' | 'bins') => {
    const { seg, segIdx, cx, cz } = resolveAtS(s);
    const g = new THREE.Group();
    g.position.set(cx, 0, cz);
    g.rotation.y = seg.yaw;

    if (variant === 'dumpster') {
      for (const lx of CITY_LANE_X) {
        const dumpster = assets.clone('dumpster');
        dumpster.scale.set(0.74, 0.46, 0.72);
        dumpster.position.set(lx, 0, 0);
        g.add(dumpster);
      }
    } else {
      for (const lx of [-2.4, -0.8, 0.8, 2.4]) {
        const key: CityModelKey = Math.abs(lx) > 1.5 ? 'bush_low' : 'trash_bin';
        const prop = assets.clone(key);
        prop.scale.setScalar(0.62);
        prop.position.set(lx, 0, 0);
        g.add(prop);
      }
    }

    const bar = new THREE.Mesh(hurdleBarGeo, mats.jumpHurdle);
    bar.position.set(0, 0.68, 0.28);
    bar.castShadow = true;
    g.add(bar);
    for (const sx of CITY_LANE_X) {
      const stripe = new THREE.Mesh(hurdleStripeGeo, mats.cloudWhite);
      stripe.position.set(sx, 0.68, 0.28);
      g.add(stripe);
    }

    freezeStaticHierarchy(g);
    group.add(g);
    trackHazards.push({
      id,
      kind: 'jump-hurdle',
      s,
      segIdx,
      z: cz,
      y: 0,
      lanes: [0, 1, 2],
      halfDepth: 0.68,
      mesh: g,
    });
  };

  // Duck gates
  const gateBeamGeo = trackGeo(new THREE.BoxGeometry(7.5, 0.72, 0.48));
  const gateArrowGeo = trackGeo(new THREE.ConeGeometry(0.28, 0.46, 4));
  const addCityDuckGate = (id: string, s: number) => {
    const { seg, segIdx, cx, cz } = resolveAtS(s);
    const g = new THREE.Group();
    g.position.set(cx, 0, cz);
    g.rotation.y = seg.yaw;

    const tlLeft = assets.clone('traffic_light_1');
    tlLeft.scale.setScalar(0.65);
    tlLeft.position.set(-3.75, 0, 0);
    g.add(tlLeft);
    const tlRight = assets.clone('traffic_light_2');
    tlRight.scale.setScalar(0.65);
    tlRight.position.set(3.75, 0, 0);
    g.add(tlRight);
    const sign = assets.clone('signboard');
    sign.scale.setScalar(0.42);
    sign.position.set(0, 1.9, 0.15);
    g.add(sign);

    const beam = new THREE.Mesh(gateBeamGeo, mats.duckGate);
    beam.position.set(0, 1.65, 0);
    beam.castShadow = true;
    g.add(beam);
    for (const sx of CITY_LANE_X) {
      const arrow = new THREE.Mesh(gateArrowGeo, mats.obstacleTrim);
      arrow.rotation.x = Math.PI;
      arrow.position.set(sx, 1.65, 0.3);
      g.add(arrow);
    }

    freezeStaticHierarchy(g);
    group.add(g);
    trackHazards.push({
      id,
      kind: 'duck-gate',
      s,
      segIdx,
      z: cz,
      y: 0,
      lanes: [0, 1, 2],
      halfDepth: 0.68,
      mesh: g,
    });
  };

  // Moving City Cars & Vans (active traffic with headlights & beacons!)
  const vehiclePool: CityModelKey[] = ['car_06', 'car_13', 'car_16', 'car_futuristic', 'van'];
  const headlightGeo = trackGeo(new THREE.SphereGeometry(0.14, 10, 8));
  const taillightGeo = trackGeo(new THREE.BoxGeometry(0.32, 0.14, 0.08));
  const beaconConeGeo = trackGeo(new THREE.CylinderGeometry(0.16, 0.3, 0.36, 10));
  const warnStripGeo = trackGeo(new THREE.BoxGeometry(1.75, 0.03, 3.25));
  let carSeed = 0;

  const addMovingCar = (params: {
    id: string;
    segIdx: number;
    initialS: number;
    laneIdx: number;
    speed: number;
    activateAtPlayerS: number;
  }) => {
    const seg = segments[params.segIdx];
    if (!seg) return;
    const vKey = vehiclePool[carSeed % vehiclePool.length];
    carSeed += 1;

    const root = new THREE.Group();
    const model = assets.clone(vKey);
    const scale = vKey === 'van' ? 0.72 : 0.78;
    model.scale.setScalar(scale);
    root.add(model);

    // Front (+Z in local car GLB) glowing headlights, Rear (-Z) red taillights
    for (const hx of [-0.58, 0.58]) {
      const hl = new THREE.Mesh(headlightGeo, mats.obstacleTrim);
      hl.position.set(hx, 0.56, 1.48);
      root.add(hl);
      const tl = new THREE.Mesh(taillightGeo, mats.laneHazard);
      tl.position.set(hx, 0.62, -1.48);
      root.add(tl);
    }

    const strip = new THREE.Mesh(warnStripGeo, mats.laneHazard);
    strip.position.set(0, 0.015, 0);
    root.add(strip);

    const beacon = new THREE.Mesh(beaconConeGeo, mats.obstacleTrim);
    beacon.position.set(0, vKey === 'van' ? 2.45 : 1.88, 0);
    root.add(beacon);

    const localS = params.initialS - seg.startS;
    const lx = CITY_LANE_X[params.laneIdx];
    root.position.set(
      seg.startPos.x + seg.dir.x * localS + seg.right.x * lx,
      0.01,
      seg.startPos.z + seg.dir.z * localS + seg.right.z * lx,
    );
    // Oncoming (speed < 0) faces player (+Z toward -dir -> seg.yaw); cruising (speed > 0) faces forward (+dir -> seg.yaw + PI)
    root.rotation.y = params.speed < 0 ? seg.yaw : seg.yaw + Math.PI;
    group.add(root);

    movingCars.push({
      id: params.id,
      segIdx: params.segIdx,
      s: params.initialS,
      initialS: params.initialS,
      laneIdx: params.laneIdx,
      speed: params.speed,
      halfLength: 1.55,
      activateAtPlayerS: params.activateAtPlayerS,
      mesh: root,
      beaconMesh: beacon,
    });
  };

  // Checkpoints
  const cpPoleGeo = trackGeo(new THREE.CylinderGeometry(0.15, 0.2, 3.8, 10));
  const cpBannerGeo = trackGeo(new THREE.BoxGeometry(7.6, 0.55, 0.22));
  const addCheckpoint = (s: number) => {
    const { seg, cx, cz } = resolveAtS(s);
    const cg = new THREE.Group();
    cg.position.set(cx, 0, cz);
    cg.rotation.y = seg.yaw;
    for (const sx of [-3.75, 3.75]) {
      const p = new THREE.Mesh(cpPoleGeo, mats.checkpointPole);
      p.position.set(sx, 1.9, 0);
      p.castShadow = true;
      cg.add(p);
    }
    const banner = new THREE.Mesh(cpBannerGeo, mats.checkpointPole);
    banner.position.set(0, 3.55, 0);
    cg.add(banner);
    freezeStaticHierarchy(cg);
    group.add(cg);
    checkpoints.push({ s, z: cz, y: 0, bannerMesh: banner });
  };

  // --- POPULATE MULTI-STREET OBSTACLES, MOVING CARS & COINS ---
  const coinEntries: Array<{ s: number; laneIdx: number; y: number }> = [];

  // CALLE 1: Gran Avenida (0 .. 90m)
  addBoostPad(1, 12);
  addCityJumpHurdle('h-c1-1', 25, 'dumpster');
  // Moving traffic on Calle 1 (staggered lanes so 1+ lane always open)
  addMovingCar({ id: 'car-c1-1', segIdx: 0, initialS: 74, laneIdx: 1, speed: -4.6, activateAtPlayerS: 0 });
  addMovingCar({ id: 'car-c1-2', segIdx: 0, initialS: 44, laneIdx: 0, speed: 3.4, activateAtPlayerS: 0 });
  addMovingCar({ id: 'car-c1-3', segIdx: 0, initialS: 88, laneIdx: 2, speed: -4.2, activateAtPlayerS: 10 });
  addCityDuckGate('d-c1-1', 72);

  coinEntries.push(
    { s: 9, laneIdx: 1, y: 1.1 },
    { s: 18, laneIdx: 0, y: 1.1 },
    { s: 18, laneIdx: 2, y: 1.1 },
    { s: 25, laneIdx: 1, y: 1.9 },
    { s: 46, laneIdx: 2, y: 1.1 },
    { s: 62, laneIdx: 0, y: 1.1 },
    { s: 72, laneIdx: 1, y: 1.0 },
    { s: 85, laneIdx: 1, y: 1.1 },
  );

  // CRUCE 1 -> CALLE 2: Calle Comercial (90 .. 150m, Turn RIGHT, Low-Action Camera!)
  addCheckpoint(99);
  addBoostPad(0, 104);
  addMovingCar({ id: 'car-c2-1', segIdx: 1, initialS: 146, laneIdx: 0, speed: -5.0, activateAtPlayerS: 72 });
  addMovingCar({ id: 'car-c2-2', segIdx: 1, initialS: 148, laneIdx: 2, speed: -4.4, activateAtPlayerS: 72 });
  addCityJumpHurdle('h-c2-1', 124, 'bins');
  addSpringPad(1, 136);

  coinEntries.push(
    { s: 104, laneIdx: 0, y: 1.1 },
    { s: 114, laneIdx: 1, y: 1.1 },
    { s: 124, laneIdx: 1, y: 1.9 },
    { s: 140, laneIdx: 1, y: 2.85 },
    { s: 147, laneIdx: 1, y: 1.1 },
  );

  // CRUCE 2 -> CALLE 3: Bulevar Norte (150 .. 240m in L1, Turn LEFT, Wide-Hero Camera!)
  addCheckpoint(159);
  addCityDuckGate('d-c3-1', 168);
  addMovingCar({ id: 'car-c3-1', segIdx: 2, initialS: 222, laneIdx: 1, speed: -5.2, activateAtPlayerS: 132 });
  addMovingCar({ id: 'car-c3-2', segIdx: 2, initialS: 182, laneIdx: 2, speed: 3.6, activateAtPlayerS: 132 });
  addMovingCar({ id: 'car-c3-3', segIdx: 2, initialS: 236, laneIdx: 0, speed: -4.8, activateAtPlayerS: 145 });
  addCityJumpHurdle('h-c3-1', 202, 'dumpster');
  addBoostPad(2, 214);

  coinEntries.push(
    { s: 168, laneIdx: 1, y: 1.0 },
    { s: 180, laneIdx: 0, y: 1.1 },
    { s: 192, laneIdx: 2, y: 1.1 },
    { s: 202, laneIdx: 1, y: 1.9 },
    { s: 218, laneIdx: 2, y: 1.1 },
    { s: 230, laneIdx: 1, y: 1.1 },
  );

  if (level >= 2) {
    // CALLE 4 (Paseo Oeste / Recta Turbo): Turn LEFT onto segment 3 (Side-Dynamic Camera!)
    const seg4Start = segments[3].startS;
    addCheckpoint(seg4Start + 9);
    addMovingCar({
      id: 'car-c4-1',
      segIdx: 3,
      initialS: seg4Start + 52,
      laneIdx: 0,
      speed: -5.5,
      activateAtPlayerS: seg4Start - 22,
    });
    addMovingCar({
      id: 'car-c4-2',
      segIdx: 3,
      initialS: seg4Start + 26,
      laneIdx: 1,
      speed: 3.8,
      activateAtPlayerS: seg4Start - 22,
    });
    addCityDuckGate('d-c4-1', seg4Start + 44);
    addBoostPad(2, seg4Start + 50);

    coinEntries.push(
      { s: seg4Start + 18, laneIdx: 2, y: 1.1 },
      { s: seg4Start + 32, laneIdx: 2, y: 1.1 },
      { s: seg4Start + 44, laneIdx: 1, y: 1.0 },
      { s: finishS - 8, laneIdx: 1, y: 1.1 },
    );
  }

  // Build collectible spinning star coins along world coordinates
  const coinRimGeo = trackGeo(new THREE.CylinderGeometry(0.54, 0.54, 0.16, 20));
  coinRimGeo.rotateX(Math.PI / 2);
  const starShape = createStarShape(0.32, 0.14);
  const coinStarGeo = trackGeo(
    new THREE.ExtrudeGeometry(starShape, {
      depth: 0.22,
      bevelEnabled: false,
    }),
  );
  coinStarGeo.center();

  for (const ce of coinEntries) {
    if (ce.s > finishS - 4) continue;
    const { seg, cx, cz } = resolveAtS(ce.s);
    const lx = CITY_LANE_X[ce.laneIdx];
    const wx = cx + seg.right.x * lx;
    const wz = cz + seg.right.z * lx;

    const coin = new THREE.Group();
    coin.position.set(wx, ce.y, wz);
    const rim = new THREE.Mesh(coinRimGeo, mats.goldCoin);
    rim.castShadow = true;
    coin.add(rim);
    const emblem = new THREE.Mesh(coinStarGeo, mats.obstacleTrim);
    coin.add(emblem);
    group.add(coin);
    coins.push({
      s: ce.s,
      mesh: coin,
      x: wx,
      y: ce.y,
      z: wz,
      collectedByP1: false,
      collectedByP2: false,
    });
  }

  // City Finish Archway at finishS (on final street!)
  const { seg: finSeg, cx: finX, cz: finZ } = resolveAtS(finishS);
  const finishGroup = new THREE.Group();
  finishGroup.position.set(finX, 0, finZ);
  finishGroup.rotation.y = finSeg.yaw;

  const poleGeo = trackGeo(new THREE.CylinderGeometry(0.28, 0.32, 5.2, 14));
  for (const side of [-4.15, 4.15]) {
    const pole = new THREE.Mesh(poleGeo, mats.finishPole);
    pole.position.set(side, 2.6, 0);
    pole.castShadow = true;
    freezeStaticHierarchy(pole);
    finishGroup.add(pole);
  }
  const bannerGeo = trackGeo(new THREE.BoxGeometry(8.5, 1.45, 0.25));
  const banner = new THREE.Mesh(bannerGeo, mats.finishChecker);
  banner.position.set(0, 4.4, 0);
  banner.castShadow = true;
  freezeStaticHierarchy(banner);
  finishGroup.add(banner);

  const bigStarShape = createStarShape(1.05, 0.45);
  const bigStarGeo = trackGeo(
    new THREE.ExtrudeGeometry(bigStarShape, {
      depth: 0.35,
      bevelEnabled: true,
      bevelSize: 0.08,
      bevelThickness: 0.08,
    }),
  );
  bigStarGeo.center();
  const finishStar = new THREE.Mesh(bigStarGeo, mats.goldCoin);
  finishStar.position.set(0, 5.65, 0.15);
  finishGroup.add(finishStar);
  finishGroup.updateMatrix();
  finishGroup.matrixAutoUpdate = false;
  group.add(finishGroup);

  // Sidewalk Walking Pedestrians (Creative_Character_free.glb adapted to 1.60-1.75m height on Y=0.20m sidewalks)
  if (pedestrianLib) {
    let pedSeed = 0;
    for (let segIdx = 0; segIdx < segments.length; segIdx++) {
      const seg = segments[segIdx];
      const minS = segIdx === 0 ? 6.0 : seg.startS + 8.5;
      const maxS = seg.endS - 8.5;
      const span = maxS - minS;
      if (span < 12) continue;

      const countOnStreet = seg.length >= 85 ? 4 : 3;
      for (let k = 0; k < countOnStreet; k++) {
        const frac = (k + 0.5) / countOnStreet;
        const startS = minS + span * frac;
        const side: -1 | 1 = (segIdx + k) % 2 === 0 ? -1 : 1;
        // 6.30..6.78m keeps pedestrians clearly on the sidewalk slab [3.75..7.50m], outside lamps/palms/bus stops
        const lateralOffset = 6.32 + ((pedSeed % 3) * 0.21);
        const walkDir = k % 2 === 0 ? -1 : 1;
        const walkSpeed = walkDir * (1.38 + (pedSeed % 4) * 0.16);
        const charScale = 0.86 + (pedSeed % 4) * 0.02;

        const rig = pedestrianLib.spawn(pedSeed, charScale, mats.shadowDisc);
        const localS = startS - seg.startS;
        const lat = side * lateralOffset;
        const wx = seg.startPos.x + seg.dir.x * localS + seg.right.x * lat;
        const wz = seg.startPos.z + seg.dir.z * localS + seg.right.z * lat;
        const facingYaw = walkSpeed < 0 ? seg.yaw : seg.yaw + Math.PI;

        rig.root.position.set(wx, 0.2, wz);
        rig.root.rotation.y = facingYaw;
        group.add(rig.root);

        pedestrians.push({
          id: `ped-${segIdx}-${k}`,
          segIdx,
          s: startS,
          initialS: startS,
          minS,
          maxS,
          side,
          lateralOffset,
          speed: walkSpeed,
          initialSpeed: walkSpeed,
          walkPhase: pedSeed * 1.15,
          facingYaw,
          rig,
        });

        pedSeed += 1;
      }
    }
  }

  return {
    level,
    levelConfig,
    totalLength,
    segments,
    group,
    cityBlocks,
    boostPads,
    springPads,
    trackHazards,
    movingCars,
    pedestrians,
    checkpoints,
    coins,
    finishStar,
    finishS,
    dispose: () => {
      geometries.forEach((g) => g.dispose());
    },
  };
}
