import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Compass,
  Flag,
  Hand,
  KeyRound,
  Lightbulb,
  MousePointer,
  Pause,
  Play,
  RotateCcw,
  Star,
  Trophy,
  User,
  Users,
} from 'lucide-react';
import { BlueHudHead, RedHudHead } from '../assets/jumpContest';
import { soundFx } from '../audio/soundEffects';
import {
  MAZE_CELL_SIZE,
  MazeWorld3D,
  type MazeGridCell,
  type MazePlayerVisual,
  type MazeSlimeState,
  type MazeStarState,
  type MazeWorldLayout,
} from '../three/mokoMaze/mazeWorld3d';
import type { GameId, GameStateSnapshot, MiniSkeletonPoint, TelemetryPacket } from '../types/game';
import { StabilizedHandChannel } from '../utils/handSkeleton';
import { registerMemoryCleanup } from '../utils/memoryCleanup';
import { loadMokoProgress, recordMokoGameResult } from '../utils/mokoProgress';
import { useMokoCountdown } from '../hooks/useMokoCountdown';
import { useRemoteGameCommands } from '../hooks/useRemoteGameCommands';
import { liveTelemetryBus } from '../utils/telemetryBus';
import { GameCountdownOverlay } from './GameCountdownOverlay';

interface MokoLaberintoGameProps {
  telemetryP1: TelemetryPacket | null;
  telemetryP2?: TelemetryPacket | null;
  playerCount: 1 | 2;
  onPlayerCountChange: (count: 1 | 2) => void;
  onGameStateChange?: (snapshot: GameStateSnapshot) => void;
  externalPaused?: boolean;
  fullscreenLayout?: boolean;
}

type Phase = 'READY' | 'PLAYING' | 'PAUSED' | 'FINISHED';
type MazeMode = 'adventure' | 'relaxed';

interface PlayerSim {
  x: number;
  z: number;
  vx: number;
  vz: number;
  facing: number;
  speedRatio: number;
  bounceBoost: number;
  stunTimer: number;
}

interface SlimeSim extends MazeSlimeState {
  minX: number;
  maxX: number;
  speed: number;
}

interface GeneratedMaze extends MazeWorldLayout {
  startP1: MazeGridCell;
  startP2: MazeGridCell;
  slimes: SlimeSim[];
}

const ADVENTURE_SEC = 90;
const PLAYER_RADIUS = 0.42;
const PLAYER_SPEED = 4.9;

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function formatClock(sec: number, countUp = false): string {
  const s = Math.max(0, countUp ? Math.floor(sec) : Math.ceil(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

function gridToWorldStatic(col: number, row: number, cols: number, rows: number) {
  return {
    x: (col - (cols - 1) * 0.5) * MAZE_CELL_SIZE,
    z: (row - (rows - 1) * 0.5) * MAZE_CELL_SIZE,
  };
}

function findBfsPath(
  walls: number[][],
  start: MazeGridCell,
  goal: MazeGridCell,
): MazeGridCell[] {
  const rows = walls.length;
  const cols = walls[0]?.length ?? 0;
  if (
    start.row < 0 ||
    start.row >= rows ||
    start.col < 0 ||
    start.col >= cols ||
    goal.row < 0 ||
    goal.row >= rows ||
    goal.col < 0 ||
    goal.col >= cols
  ) {
    return [];
  }

  const visited = Array.from({ length: rows }, () => new Uint8Array(cols));
  const parent = Array.from({ length: rows }, () =>
    new Array<MazeGridCell | null>(cols).fill(null),
  );
  const queue: MazeGridCell[] = [start];
  visited[start.row][start.col] = 1;
  const dirs = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ];

  let found = false;
  let head = 0;
  while (head < queue.length) {
    const cur = queue[head++];
    if (cur.col === goal.col && cur.row === goal.row) {
      found = true;
      break;
    }
    for (const [dc, dr] of dirs) {
      const nc = cur.col + dc;
      const nr = cur.row + dr;
      if (
        nr >= 0 &&
        nr < rows &&
        nc >= 0 &&
        nc < cols &&
        visited[nr][nc] === 0 &&
        walls[nr][nc] === 0
      ) {
        visited[nr][nc] = 1;
        parent[nr][nc] = cur;
        queue.push({ col: nc, row: nr });
      }
    }
  }

  if (!found) return [];
  const path: MazeGridCell[] = [];
  let step: MazeGridCell | null = goal;
  while (step) {
    path.push(step);
    if (step.col === start.col && step.row === start.row) break;
    step = parent[step.row][step.col];
  }
  path.reverse();
  return path;
}

function generateKidMaze(level: number): GeneratedMaze {
  // Compact, readable mazes growing gently from 7x5 -> 9x7 -> 11x7
  const cols = level <= 1 ? 7 : level <= 3 ? 9 : 11;
  const rows = level <= 1 ? 5 : 7;

  const walls = Array.from({ length: rows }, () => new Array<number>(cols).fill(1));
  const startP1: MazeGridCell = { col: 1, row: 1 };
  const startP2: MazeGridCell = { col: 1, row: rows - 2 };

  // Recursive backtracker on odd coordinates
  const stack: MazeGridCell[] = [{ col: 1, row: 1 }];
  walls[1][1] = 0;

  while (stack.length > 0) {
    const cur = stack[stack.length - 1];
    const neighbors: { c: number; r: number; wc: number; wr: number }[] = [];
    const offsets = [
      [2, 0],
      [-2, 0],
      [0, 2],
      [0, -2],
    ];
    for (const [dc, dr] of offsets) {
      const nc = cur.col + dc;
      const nr = cur.row + dr;
      if (nc > 0 && nc < cols - 1 && nr > 0 && nr < rows - 1 && walls[nr][nc] === 1) {
        neighbors.push({ c: nc, r: nr, wc: cur.col + dc / 2, wr: cur.row + dr / 2 });
      }
    }
    if (neighbors.length === 0) {
      stack.pop();
    } else {
      const pick = neighbors[Math.floor(Math.random() * neighbors.length)];
      walls[pick.wr][pick.wc] = 0;
      walls[pick.r][pick.c] = 0;
      stack.push({ col: pick.c, row: pick.r });
    }
  }

  // Soft braiding (~20% extra shortcuts) so kids rarely feel trapped in long dead ends
  for (let r = 1; r < rows - 1; r++) {
    for (let c = 1; c < cols - 1; c++) {
      if (walls[r][c] !== 1) continue;
      const horizOpen = walls[r][c - 1] === 0 && walls[r][c + 1] === 0 && walls[r - 1][c] === 1 && walls[r + 1][c] === 1;
      const vertOpen = walls[r - 1][c] === 0 && walls[r + 1][c] === 0 && walls[r][c - 1] === 1 && walls[r][c + 1] === 1;
      if ((horizOpen || vertOpen) && Math.random() < 0.22) {
        walls[r][c] = 0;
      }
    }
  }

  // BFS distance map from P1 start to pick fair Exit & Key locations
  const dist = Array.from({ length: rows }, () => new Array<number>(cols).fill(-1));
  const q: MazeGridCell[] = [startP1];
  dist[startP1.row][startP1.col] = 0;
  let head = 0;
  const openCells: MazeGridCell[] = [];
  while (head < q.length) {
    const cur = q[head++];
    openCells.push(cur);
    for (const [dc, dr] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]) {
      const nc = cur.col + dc;
      const nr = cur.row + dr;
      if (nr >= 0 && nr < rows && nc >= 0 && nc < cols && walls[nr][nc] === 0 && dist[nr][nc] === -1) {
        dist[nr][nc] = dist[cur.row][cur.col] + 1;
        q.push({ col: nc, row: nr });
      }
    }
  }

  // Exit is farthest cell on right side if available, or overall farthest
  let exitCell = openCells[openCells.length - 1];
  let bestExitScore = -1;
  for (const cell of openCells) {
    if (cell.col === startP1.col && cell.row === startP1.row) continue;
    const score = dist[cell.row][cell.col] + (cell.col >= cols - 3 ? 4 : 0);
    if (score > bestExitScore) {
      bestExitScore = score;
      exitCell = cell;
    }
  }

  // Key on Level 2+
  let keyCol: number | null = null;
  let keyRow: number | null = null;
  if (level >= 2) {
    const candidates = openCells.filter(
      (c) =>
        !(c.col === startP1.col && c.row === startP1.row) &&
        !(c.col === startP2.col && c.row === startP2.row) &&
        !(c.col === exitCell.col && c.row === exitCell.row) &&
        dist[c.row][c.col] >= 3,
    );
    if (candidates.length > 0) {
      // Pick a middle-far candidate
      const midIdx = Math.floor(candidates.length * 0.55);
      const chosen = candidates[Math.min(candidates.length - 1, midIdx)];
      keyCol = chosen.col;
      keyRow = chosen.row;
    }
  }

  // Golden Stars spread across open corridor cells
  const targetStars = level === 1 ? 3 : level === 2 ? 4 : 5;
  const starPool = openCells.filter(
    (c) =>
      !(c.col === startP1.col && c.row === startP1.row) &&
      !(c.col === startP2.col && c.row === startP2.row) &&
      !(c.col === exitCell.col && c.row === exitCell.row) &&
      !(c.col === keyCol && c.row === keyRow),
  );
  // Deterministic shuffle spacing
  const stars: MazeStarState[] = [];
  if (starPool.length > 0) {
    const step = Math.max(1, Math.floor(starPool.length / targetStars));
    for (let i = 0; i < starPool.length && stars.length < targetStars; i += step) {
      const c = starPool[i];
      const w = gridToWorldStatic(c.col, c.row, cols, rows);
      stars.push({
        id: stars.length + 1,
        col: c.col,
        row: c.row,
        x: w.x,
        z: w.z,
        collected: false,
      });
    }
  }

  // Friendly slow patrolling slimes starting Level 3+ (horizontal corridor spans >= 3 tiles)
  const slimes: SlimeSim[] = [];
  if (level >= 3) {
    const maxSlimes = level >= 5 ? 2 : 1;
    for (let r = 1; r < rows - 1 && slimes.length < maxSlimes; r++) {
      let runStart = -1;
      for (let c = 1; c < cols; c++) {
        if (walls[r][c] === 0) {
          if (runStart === -1) runStart = c;
        } else {
          if (runStart !== -1 && c - runStart >= 3) {
            const cEnd = c - 1;
            const farFromStarts =
              Math.abs(r - startP1.row) + Math.abs(runStart - startP1.col) >= 3 &&
              Math.abs(r - startP2.row) + Math.abs(runStart - startP2.col) >= 3;
            if (farFromStarts) {
              const pMin = gridToWorldStatic(runStart, r, cols, rows);
              const pMax = gridToWorldStatic(cEnd, r, cols, rows);
              slimes.push({
                id: slimes.length + 1,
                x: (pMin.x + pMax.x) * 0.5,
                z: pMin.z,
                dir: slimes.length % 2 === 0 ? 1 : -1,
                minX: pMin.x,
                maxX: pMax.x,
                speed: 1.55 + Math.min(0.6, (level - 3) * 0.15),
              });
              break;
            }
          }
          runStart = -1;
        }
      }
    }
  }

  return {
    cols,
    rows,
    walls,
    exitCol: exitCell.col,
    exitRow: exitCell.row,
    keyCol,
    keyRow,
    stars,
    startP1,
    startP2,
    slimes,
  };
}

function isWallAt(walls: number[][], col: number, row: number): boolean {
  if (row < 0 || row >= walls.length || col < 0 || col >= (walls[0]?.length ?? 0)) {
    return true;
  }
  return walls[row][col] === 1;
}

function resolveCircleWalls(
  x: number,
  z: number,
  radius: number,
  walls: number[][],
  cols: number,
  rows: number,
): { x: number; z: number; hitX: boolean; hitZ: boolean } {
  let nx = x;
  let nz = z;
  let hitX = false;
  let hitZ = false;
  const half = MAZE_CELL_SIZE * 0.5;

  const approxCol = Math.round(nx / MAZE_CELL_SIZE + (cols - 1) * 0.5);
  const approxRow = Math.round(nz / MAZE_CELL_SIZE + (rows - 1) * 0.5);

  for (let r = approxRow - 1; r <= approxRow + 1; r++) {
    for (let c = approxCol - 1; c <= approxCol + 1; c++) {
      if (!isWallAt(walls, c, r)) continue;
      const cellCenter = gridToWorldStatic(c, r, cols, rows);
      const minX = cellCenter.x - half;
      const maxX = cellCenter.x + half;
      const minZ = cellCenter.z - half;
      const maxZ = cellCenter.z + half;

      const closestX = clamp(nx, minX, maxX);
      const closestZ = clamp(nz, minZ, maxZ);
      const dx = nx - closestX;
      const dz = nz - closestZ;
      const distSq = dx * dx + dz * dz;

      if (distSq < radius * radius) {
        const dist = Math.sqrt(distSq);
        if (dist > 0.0001) {
          const push = radius - dist;
          const px = (dx / dist) * push;
          const pz = (dz / dist) * push;
          nx += px;
          nz += pz;
          if (Math.abs(px) > 0.001) hitX = true;
          if (Math.abs(pz) > 0.001) hitZ = true;
        } else {
          // Center inside AABB fallback: push out nearest edge
          const penL = Math.abs(nx - minX);
          const penR = Math.abs(maxX - nx);
          const penT = Math.abs(nz - minZ);
          const penB = Math.abs(maxZ - nz);
          const m = Math.min(penL, penR, penT, penB);
          if (m === penL) {
            nx = minX - radius;
            hitX = true;
          } else if (m === penR) {
            nx = maxX + radius;
            hitX = true;
          } else if (m === penT) {
            nz = minZ - radius;
            hitZ = true;
          } else {
            nz = maxZ + radius;
            hitZ = true;
          }
        }
      }
    }
  }
  return { x: nx, z: nz, hitX, hitZ };
}

function mapHandToDirection(
  channel: StabilizedHandChannel,
  pts: MiniSkeletonPoint[] | undefined,
  nowMs: number,
): { dx: number; dz: number; active: boolean } {
  const frame = channel.extractRaw(pts, nowMs);
  const chosen = channel.pickDualHand(frame, frame.left, frame.right);
  if (!chosen) return { dx: 0, dz: 0, active: false };

  // Comfortable neutral position slightly below shoulders so kids don't tire their arms
  const neutralY = frame.shCenterY + 0.05;
  const rawX = (chosen.x - frame.shCenterX) * 3.4;
  const rawZ = (chosen.y - neutralY) * 3.8; // hand lower (bigger y) -> down (+Z); hand higher -> up (-Z)

  const mag = Math.hypot(rawX, rawZ);
  if (mag < 0.24) return { dx: 0, dz: 0, active: false };
  const clampedMag = Math.min(1, (mag - 0.24) / 0.65);
  return {
    dx: (rawX / mag) * clampedMag,
    dz: (rawZ / mag) * clampedMag,
    active: true,
  };
}

function LaberintoMokoLogoSvg() {
  return (
    <svg
      viewBox="0 0 410 112"
      className="w-52 sm:w-72 h-auto"
      role="img"
      aria-label="Laberinto Moko 3D"
    >
      <defs>
        <linearGradient id="lmGold" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#FEF08A" />
          <stop offset="55%" stopColor="#FACC15" />
          <stop offset="100%" stopColor="#EA580C" />
        </linearGradient>
      </defs>

      {/* Cute Compass Star Icon */}
      <g transform="translate(52, 56)">
        <circle cx="0" cy="0" r="34" fill="#22C55E" stroke="#0033AA" strokeWidth="6" />
        <polygon
          points="0,-24 7,-7 24,0 7,7 0,24 -7,7 -24,0 -7,-7"
          fill="#FACC15"
          stroke="#0033AA"
          strokeWidth="3"
          strokeLinejoin="round"
        />
      </g>

      <text
        x="244"
        y="44"
        textAnchor="middle"
        fontFamily="Fredoka, Outfit, system-ui, sans-serif"
        fontWeight="900"
        fontSize="36"
        letterSpacing="1"
        fill="#FFFFFF"
        stroke="#0033AA"
        strokeWidth="9"
        strokeLinejoin="round"
        style={{ paintOrder: 'stroke fill' }}
      >
        LABERINTO
      </text>

      <text
        x="244"
        y="90"
        textAnchor="middle"
        fontFamily="Fredoka, Outfit, system-ui, sans-serif"
        fontWeight="900"
        fontSize="44"
        letterSpacing="1"
        fill="url(#lmGold)"
        stroke="#0033AA"
        strokeWidth="10"
        strokeLinejoin="round"
        style={{ paintOrder: 'stroke fill' }}
      >
        MOKO 3D
      </text>
    </svg>
  );
}

export function MokoLaberintoGame({
  telemetryP1,
  telemetryP2 = null,
  playerCount,
  onPlayerCountChange,
  onGameStateChange,
  externalPaused = false,
  fullscreenLayout = false,
}: MokoLaberintoGameProps) {
  const gameId: GameId = 'moko-laberinto';
  const mountRef = useRef<HTMLDivElement | null>(null);
  const worldRef = useRef<MazeWorld3D | null>(null);

  const [phase, setPhase] = useState<Phase>('READY');
  const [mazeMode, setMazeMode] = useState<MazeMode>('adventure');
  const [remainingSec, setRemainingSec] = useState(ADVENTURE_SEC);
  const [levelNum, setLevelNum] = useState(1);
  const [mazesCleared, setMazesCleared] = useState(0);
  const [scoreP1, setScoreP1] = useState(0);
  const [scoreP2, setScoreP2] = useState(0);
  const [starsCollectedCount, setStarsCollectedCount] = useState(0);
  const [starsTotalCount, setStarsTotalCount] = useState(3);
  const [hasKey, setHasKey] = useState(true);
  const [needsKey, setNeedsKey] = useState(false);
  const [hintActive, setHintActive] = useState(false);
  const [bestScore, setBestScore] = useState(
    () => loadMokoProgress().records[gameId]?.bestScore ?? 0,
  );
  const [cueBanner, setCueBanner] = useState<{
    text: string;
    tone: 'gold' | 'portal' | 'boing';
  } | null>(null);
  const [handsConnected, setHandsConnected] = useState(false);
  const [webglError, setWebglError] = useState(false);

  const phaseRef = useRef<Phase>('READY');
  const mazeModeRef = useRef<MazeMode>('adventure');
  const playerCountRef = useRef<1 | 2>(playerCount);
  const onGameStateRef = useRef(onGameStateChange);
  const externalPausedRef = useRef(externalPaused);
  mazeModeRef.current = mazeMode;
  playerCountRef.current = playerCount;
  onGameStateRef.current = onGameStateChange;
  externalPausedRef.current = externalPaused;

  const telP1Ref = useRef<TelemetryPacket | null>(
    telemetryP1 ?? liveTelemetryBus.getLatest(1),
  );
  const telP2Ref = useRef<TelemetryPacket | null>(
    telemetryP2 ?? liveTelemetryBus.getLatest(2),
  );
  const lastSkelP1Ref = useRef<{ pts: MiniSkeletonPoint[]; at: number } | null>(null);
  const lastSkelP2Ref = useRef<{ pts: MiniSkeletonPoint[]; at: number } | null>(null);

  if (telemetryP1) telP1Ref.current = telemetryP1;
  if (telemetryP2) telP2Ref.current = telemetryP2;

  const mazeRef = useRef<GeneratedMaze | null>(null);
  const p1Ref = useRef<PlayerSim>({
    x: 0,
    z: 0,
    vx: 0,
    vz: 0,
    facing: 0,
    speedRatio: 0,
    bounceBoost: 0,
    stunTimer: 0,
  });
  const p2Ref = useRef<PlayerSim>({
    x: 0,
    z: 0,
    vx: 0,
    vz: 0,
    facing: 0,
    speedRatio: 0,
    bounceBoost: 0,
    stunTimer: 0,
  });

  const levelRef = useRef(1);
  const mazesClearedRef = useRef(0);
  const score1Ref = useRef(0);
  const score2Ref = useRef(0);
  const remainingRef = useRef(ADVENTURE_SEC);
  const keyPickedRef = useRef(true);
  const idleSecondsRef = useRef(0);
  const manualHintTimerRef = useRef(0);
  const recordedFinishRef = useRef(false);
  const cueTimerRef = useRef<number | null>(null);

  // Inputs
  const pointerTargetRef = useRef<{
    active: boolean;
    dragging: boolean;
    x: number;
    z: number;
  }>({ active: false, dragging: false, x: 0, z: 0 });

  const dpadInputRef = useRef<{ dx: number; dz: number }>({ dx: 0, dz: 0 });

  const keyInputRef = useRef({
    w: false,
    s: false,
    a: false,
    d: false,
    up: false,
    down: false,
    left: false,
    right: false,
  });

  const showBanner = useCallback((text: string, tone: 'gold' | 'portal' | 'boing') => {
    setCueBanner({ text, tone });
    if (cueTimerRef.current) window.clearTimeout(cueTimerRef.current);
    cueTimerRef.current = window.setTimeout(() => setCueBanner(null), 1150);
  }, []);

  useEffect(() => {
    const syncTel = (pkt: TelemetryPacket) => {
      const now = performance.now();
      if (pkt.playerSlot === 2) {
        telP2Ref.current = pkt;
        if (pkt.skeleton && pkt.skeleton.length >= 7) {
          lastSkelP2Ref.current = { pts: pkt.skeleton, at: now };
        }
      } else {
        telP1Ref.current = pkt;
        if (pkt.skeleton && pkt.skeleton.length >= 7) {
          lastSkelP1Ref.current = { pts: pkt.skeleton, at: now };
        }
        if (pkt.p2?.skeleton && pkt.p2.skeleton.length >= 7) {
          lastSkelP2Ref.current = { pts: pkt.p2.skeleton, at: now };
        }
      }
    };

    const e1 = liveTelemetryBus.getLatest(1);
    if (e1) syncTel(e1);
    const e2 = liveTelemetryBus.getLatest(2);
    if (e2) syncTel(e2);
    return liveTelemetryBus.subscribeTelemetry(syncTel);
  }, []);

  const loadMazeLevel = useCallback((lvl: number) => {
    const generated = generateKidMaze(lvl);
    mazeRef.current = generated;

    const p1Start = gridToWorldStatic(
      generated.startP1.col,
      generated.startP1.row,
      generated.cols,
      generated.rows,
    );
    const p2Start = gridToWorldStatic(
      generated.startP2.col,
      generated.startP2.row,
      generated.cols,
      generated.rows,
    );

    p1Ref.current = {
      x: p1Start.x,
      z: p1Start.z,
      vx: 0,
      vz: 0,
      facing: 0,
      speedRatio: 0,
      bounceBoost: 0,
      stunTimer: 0,
    };
    p2Ref.current = {
      x: p2Start.x,
      z: p2Start.z,
      vx: 0,
      vz: 0,
      facing: 0,
      speedRatio: 0,
      bounceBoost: 0,
      stunTimer: 0,
    };

    const requiresKey = generated.keyCol !== null && generated.keyRow !== null;
    keyPickedRef.current = !requiresKey;
    pointerTargetRef.current.active = false;
    idleSecondsRef.current = 0;
    manualHintTimerRef.current = 0;

    setLevelNum(lvl);
    setStarsCollectedCount(0);
    setStarsTotalCount(generated.stars.length);
    setNeedsKey(requiresKey);
    setHasKey(!requiresKey);
    setHintActive(false);

    worldRef.current?.buildMazeLayout(generated, generated.slimes.length);
    worldRef.current?.setHintPath([]);
    worldRef.current?.setCursorBeacon(false, 0, 0);
  }, []);

  const finishGame = useCallback(() => {
    if (phaseRef.current === 'FINISHED') return;
    phaseRef.current = 'FINISHED';
    setPhase('FINISHED');

    if (!recordedFinishRef.current) {
      recordedFinishRef.current = true;
      const bestOfMatch =
        playerCountRef.current === 2
          ? Math.max(score1Ref.current, score2Ref.current)
          : score1Ref.current;
      const isRelaxed = mazeModeRef.current === 'relaxed';
      const res = recordMokoGameResult({
        game: gameId,
        score: bestOfMatch,
        playerCount: playerCountRef.current,
      });
      const nextBest = res.progress.records[gameId]?.bestScore ?? bestOfMatch;
      setBestScore(nextBest);
      soundFx.playRoundFinish();
      onGameStateRef.current?.({
        game: gameId,
        status: 'FINISHED',
        jumps: score1Ref.current,
        jumpsP2: score2Ref.current,
        bestScore: nextBest,
        remainingSec: isRelaxed ? Math.floor(remainingRef.current) : 0,
        durationSec: isRelaxed ? 0 : ADVENTURE_SEC,
        playerCount: playerCountRef.current,
      });
    }
  }, []);

  const startGameImmediate = useCallback(() => {
    const isRelaxed = mazeModeRef.current === 'relaxed';
    const initialSec = isRelaxed ? 0 : ADVENTURE_SEC;
    levelRef.current = 1;
    mazesClearedRef.current = 0;
    score1Ref.current = 0;
    score2Ref.current = 0;
    remainingRef.current = initialSec;
    recordedFinishRef.current = false;

    setRemainingSec(initialSec);
    setMazesCleared(0);
    setScoreP1(0);
    setScoreP2(0);
    setCueBanner(null);

    loadMazeLevel(1);
    phaseRef.current = 'PLAYING';
    setPhase('PLAYING');
    soundFx.playCountdownTick();

    onGameStateRef.current?.({
      game: gameId,
      status: 'PLAYING',
      jumps: 0,
      jumpsP2: 0,
      remainingSec: initialSec,
      durationSec: isRelaxed ? 0 : ADVENTURE_SEC,
      playerCount: playerCountRef.current,
    });
  }, [loadMazeLevel]);

  const { countdownSec, isCountingDown, beginCountdown } = useMokoCountdown({
    onComplete: startGameImmediate,
    externalPaused,
  });

  const startGame = useCallback(() => {
    if (!isCountingDown) beginCountdown();
  }, [beginCountdown, isCountingDown]);

  useRemoteGameCommands({
    onStartGame: () => {
      if ((phaseRef.current === 'READY' || phaseRef.current === 'FINISHED') && !isCountingDown) {
        startGame();
      }
    },
  });

  const togglePause = useCallback(() => {
    if (phaseRef.current === 'PLAYING') {
      phaseRef.current = 'PAUSED';
      setPhase('PAUSED');
    } else if (phaseRef.current === 'PAUSED') {
      phaseRef.current = 'PLAYING';
      setPhase('PLAYING');
    }
  }, []);

  const triggerHint = useCallback(() => {
    manualHintTimerRef.current = 5.5;
    setHintActive(true);
    soundFx.playUpcoming();
  }, []);

  useEffect(() => {
    const isRelaxed = mazeMode === 'relaxed';
    onGameStateRef.current?.({
      game: gameId,
      status: isCountingDown
        ? 'COUNTDOWN'
        : phaseRef.current === 'PAUSED'
          ? 'PLAYING'
          : phaseRef.current,
      countdownSec: countdownSec ?? undefined,
      jumps: score1Ref.current,
      jumpsP2: playerCount === 2 ? score2Ref.current : undefined,
      remainingSec: isRelaxed
        ? Math.floor(remainingRef.current)
        : Math.max(0, Math.ceil(remainingRef.current)),
      durationSec: isRelaxed ? 0 : ADVENTURE_SEC,
      playerCount,
    });
  }, [playerCount, mazeMode, isCountingDown, countdownSec, phase]);

  // Keyboard bindings
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Space' || e.code === 'Enter') {
        if (phaseRef.current === 'READY' || phaseRef.current === 'FINISHED') {
          e.preventDefault();
          startGame();
        }
        return;
      }
      if (e.code === 'KeyH') {
        if (phaseRef.current === 'PLAYING') triggerHint();
        return;
      }
      if (e.code === 'KeyP' || e.code === 'Escape') {
        if (phaseRef.current === 'PLAYING' || phaseRef.current === 'PAUSED') togglePause();
        return;
      }
      const k = keyInputRef.current;
      if (e.code === 'KeyW') k.w = true;
      if (e.code === 'KeyS') k.s = true;
      if (e.code === 'KeyA') k.a = true;
      if (e.code === 'KeyD') k.d = true;
      if (e.code === 'ArrowUp') {
        e.preventDefault();
        k.up = true;
      }
      if (e.code === 'ArrowDown') {
        e.preventDefault();
        k.down = true;
      }
      if (e.code === 'ArrowLeft') {
        e.preventDefault();
        k.left = true;
      }
      if (e.code === 'ArrowRight') {
        e.preventDefault();
        k.right = true;
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      const k = keyInputRef.current;
      if (e.code === 'KeyW') k.w = false;
      if (e.code === 'KeyS') k.s = false;
      if (e.code === 'KeyA') k.a = false;
      if (e.code === 'KeyD') k.d = false;
      if (e.code === 'ArrowUp') k.up = false;
      if (e.code === 'ArrowDown') k.down = false;
      if (e.code === 'ArrowLeft') k.left = false;
      if (e.code === 'ArrowRight') k.right = false;
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [startGame, togglePause, triggerHint]);

  // Main 3D world mount & simulation loop
  useEffect(() => {
    const el = mountRef.current;
    if (!el) return;

    let world: MazeWorld3D;
    try {
      world = new MazeWorld3D(el, () => setWebglError(true));
    } catch {
      setWebglError(true);
      return;
    }
    worldRef.current = world;
    loadMazeLevel(1);

    const handP1 = new StabilizedHandChannel();
    const handP2 = new StabilizedHandChannel();

    let rafId = 0;
    let lastTime = performance.now();
    let lastHandCheck = false;
    let lastHudTimerSec = -1;
    let lastHintShow = false;

    const tick = (now: number) => {
      rafId = requestAnimationFrame(tick);
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;

      const maze = mazeRef.current;
      if (!maze) return;

      // Sample P1 & P2 hand telemetry
      const skel1 =
        telP1Ref.current?.skeleton && telP1Ref.current.skeleton.length >= 7
          ? telP1Ref.current.skeleton
          : lastSkelP1Ref.current && now - lastSkelP1Ref.current.at <= 300
            ? lastSkelP1Ref.current.pts
            : undefined;
      const skel2Raw = telP2Ref.current?.skeleton ?? telP1Ref.current?.p2?.skeleton;
      const skel2 =
        skel2Raw && skel2Raw.length >= 7
          ? skel2Raw
          : lastSkelP2Ref.current && now - lastSkelP2Ref.current.at <= 300
            ? lastSkelP2Ref.current.pts
            : undefined;

      const camDir1 = mapHandToDirection(handP1, skel1, now);
      const camDir2 = mapHandToDirection(handP2, skel2, now);
      const anyHands = camDir1.active || (playerCountRef.current === 2 && camDir2.active);
      if (anyHands !== lastHandCheck) {
        lastHandCheck = anyHands;
        setHandsConnected(anyHands);
      }

      if (phaseRef.current === 'PLAYING' && !externalPausedRef.current) {
        const isRelaxed = mazeModeRef.current === 'relaxed';
        if (isRelaxed) {
          remainingRef.current += dt;
        } else {
          remainingRef.current = Math.max(0, remainingRef.current - dt);
        }

        const displaySec = isRelaxed
          ? Math.floor(remainingRef.current)
          : Math.ceil(remainingRef.current);
        if (displaySec !== lastHudTimerSec) {
          lastHudTimerSec = displaySec;
          setRemainingSec(displaySec);
          onGameStateRef.current?.({
            game: gameId,
            status: 'PLAYING',
            jumps: score1Ref.current,
            jumpsP2: playerCountRef.current === 2 ? score2Ref.current : undefined,
            remainingSec: displaySec,
            durationSec: isRelaxed ? 0 : ADVENTURE_SEC,
            playerCount: playerCountRef.current,
          });
        }

        if (!isRelaxed && remainingRef.current <= 0) {
          finishGame();
        }

        // Compute P1 desired movement vector (Keyboard + D-Pad + Camera Hand + Pointer Follow)
        const k = keyInputRef.current;
        const p1 = p1Ref.current;
        let dx1 = 0;
        let dz1 = 0;

        if (playerCountRef.current === 1) {
          if (k.a || k.left) dx1 -= 1;
          if (k.d || k.right) dx1 += 1;
          if (k.w || k.up) dz1 -= 1;
          if (k.s || k.down) dz1 += 1;
        } else {
          if (k.a) dx1 -= 1;
          if (k.d) dx1 += 1;
          if (k.w) dz1 -= 1;
          if (k.s) dz1 += 1;
        }

        if (dpadInputRef.current.dx !== 0 || dpadInputRef.current.dz !== 0) {
          dx1 += dpadInputRef.current.dx;
          dz1 += dpadInputRef.current.dz;
        }

        if (dx1 === 0 && dz1 === 0 && camDir1.active) {
          dx1 = camDir1.dx;
          dz1 = camDir1.dz;
          pointerTargetRef.current.active = false;
        } else if (
          dx1 === 0 &&
          dz1 === 0 &&
          !camDir1.active &&
          telP1Ref.current?.lane &&
          telP1Ref.current.lane !== 'CENTER'
        ) {
          // Gentle body-lean fallback
          dx1 = telP1Ref.current.lane === 'MOVE_LEFT' ? -0.85 : 0.85;
        }

        if (dx1 === 0 && dz1 === 0 && pointerTargetRef.current.active) {
          const toX = pointerTargetRef.current.x - p1.x;
          const toZ = pointerTargetRef.current.z - p1.z;
          const dist = Math.hypot(toX, toZ);
          if (dist < 0.22) {
            if (!pointerTargetRef.current.dragging) {
              pointerTargetRef.current.active = false;
            }
          } else {
            dx1 = toX / dist;
            dz1 = toZ / dist;
          }
        }

        const mag1 = Math.hypot(dx1, dz1);
        if (mag1 > 1) {
          dx1 /= mag1;
          dz1 /= mag1;
        }

        // Update Firefly Steering Beacon
        if (pointerTargetRef.current.active) {
          world.setCursorBeacon(true, pointerTargetRef.current.x, pointerTargetRef.current.z, 0x38bdf8);
        } else if (camDir1.active) {
          world.setCursorBeacon(
            true,
            p1.x + camDir1.dx * 1.45,
            p1.z + camDir1.dz * 1.45,
            0x38bdf8,
          );
        } else {
          world.setCursorBeacon(false, 0, 0);
        }

        const stepPlayer = (pl: PlayerSim, dirX: number, dirZ: number) => {
          if (pl.stunTimer > 0) pl.stunTimer = Math.max(0, pl.stunTimer - dt);
          if (pl.bounceBoost > 0) pl.bounceBoost = Math.max(0, pl.bounceBoost - dt * 2.5);

          const spd = PLAYER_SPEED * (pl.stunTimer > 0 ? 0.35 : 1.0);
          const targetVx = dirX * spd;
          const targetVz = dirZ * spd;
          pl.vx += (targetVx - pl.vx) * Math.min(1, dt * 16);
          pl.vz += (targetVz - pl.vz) * Math.min(1, dt * 16);

          const prevX = pl.x;
          const prevZ = pl.z;

          // Axis-separated movement + smart kid-friendly corner sliding
          const rx = resolveCircleWalls(
            pl.x + pl.vx * dt,
            pl.z,
            PLAYER_RADIUS,
            maze.walls,
            maze.cols,
            maze.rows,
          );
          pl.x = rx.x;

          const rz = resolveCircleWalls(
            pl.x,
            pl.z + pl.vz * dt,
            PLAYER_RADIUS,
            maze.walls,
            maze.cols,
            maze.rows,
          );
          pl.z = rz.z;

          // Gentle corner assist: if player intends to turn cleanly along an open aisle, nudge toward aisle center
          const cell = world.worldToGrid(pl.x, pl.z);
          const cellCenter = world.gridToWorld(cell.col, cell.row);
          if (Math.abs(dirX) > 0.65 && Math.abs(dirZ) < 0.28) {
            const nextCol = cell.col + Math.sign(dirX);
            if (!isWallAt(maze.walls, nextCol, cell.row)) {
              pl.z += (cellCenter.z - pl.z) * Math.min(1, dt * 9);
            }
          } else if (Math.abs(dirZ) > 0.65 && Math.abs(dirX) < 0.28) {
            const nextRow = cell.row + Math.sign(dirZ);
            if (!isWallAt(maze.walls, cell.col, nextRow)) {
              pl.x += (cellCenter.x - pl.x) * Math.min(1, dt * 9);
            }
          }

          const movedDist = Math.hypot(pl.x - prevX, pl.z - prevZ);
          pl.speedRatio = clamp(movedDist / (PLAYER_SPEED * dt), 0, 1);
          if (Math.hypot(pl.vx, pl.vz) > 0.4) {
            pl.facing = Math.atan2(pl.vx, pl.vz);
          }
        };

        stepPlayer(p1, dx1, dz1);

        // Idle timer for automatic gentle kids hint
        if (p1.speedRatio < 0.15) {
          idleSecondsRef.current += dt;
        } else {
          idleSecondsRef.current = 0;
        }
        if (manualHintTimerRef.current > 0) {
          manualHintTimerRef.current = Math.max(0, manualHintTimerRef.current - dt);
        }

        const shouldShowHint = manualHintTimerRef.current > 0 || idleSecondsRef.current > 3.6;
        if (shouldShowHint !== lastHintShow) {
          lastHintShow = shouldShowHint;
          setHintActive(shouldShowHint);
        }
        if (shouldShowHint) {
          const p1Cell = world.worldToGrid(p1.x, p1.z);
          let goalCell: MazeGridCell = { col: maze.exitCol, row: maze.exitRow };
          if (!keyPickedRef.current && maze.keyCol !== null && maze.keyRow !== null) {
            goalCell = { col: maze.keyCol, row: maze.keyRow };
          } else {
            const uncollected = maze.stars.filter((s) => !s.collected);
            if (uncollected.length > 0 && uncollected.length <= 2) {
              // Guide to nearest remaining star first!
              let bestDist = Infinity;
              for (const s of uncollected) {
                const d = Math.hypot(s.x - p1.x, s.z - p1.z);
                if (d < bestDist) {
                  bestDist = d;
                  goalCell = { col: s.col, row: s.row };
                }
              }
            }
          }
          const cellPath = findBfsPath(maze.walls, p1Cell, goalCell);
          const worldDots = cellPath
            .slice(1, 29)
            .map((c) => world.gridToWorld(c.col, c.row));
          world.setHintPath(worldDots);
        } else {
          world.setHintPath([]);
        }

        // Player 2 step in 2P mode
        if (playerCountRef.current === 2) {
          let dx2 = 0;
          let dz2 = 0;
          if (k.left) dx2 -= 1;
          if (k.right) dx2 += 1;
          if (k.up) dz2 -= 1;
          if (k.down) dz2 += 1;
          if (dx2 === 0 && dz2 === 0 && camDir2.active) {
            dx2 = camDir2.dx;
            dz2 = camDir2.dz;
          }
          const mag2 = Math.hypot(dx2, dz2);
          if (mag2 > 1) {
            dx2 /= mag2;
            dz2 /= mag2;
          }
          stepPlayer(p2Ref.current, dx2, dz2);
        }

        // Slimes patrol + gentle bounce-back (never resets or frustrates!)
        for (const sl of maze.slimes) {
          sl.x += sl.dir * sl.speed * dt;
          if (sl.x >= sl.maxX) {
            sl.x = sl.maxX;
            sl.dir = -1;
          } else if (sl.x <= sl.minX) {
            sl.x = sl.minX;
            sl.dir = 1;
          }

          const checkSlimeBump = (pl: PlayerSim) => {
            if (pl.stunTimer > 0) return;
            const d = Math.hypot(pl.x - sl.x, pl.z - sl.z);
            if (d < 0.78) {
              pl.stunTimer = 0.55;
              pl.bounceBoost = 1;
              const pushX = d > 0.01 ? (pl.x - sl.x) / d : 0;
              const pushZ = d > 0.01 ? (pl.z - sl.z) / d : 1;
              pl.vx = pushX * 7.5;
              pl.vz = pushZ * 7.5;
              soundFx.playSpringBoing();
              world.spawnBurst(pl.x, 0.7, pl.z, 0xc084fc, 10);
              showBanner('¡Boing! ¡Cuidado con el slime!', 'boing');
            }
          };
          checkSlimeBump(p1);
          if (playerCountRef.current === 2) checkSlimeBump(p2Ref.current);
        }

        // Collectibles (Stars, Key, Exit Portal)
        const checkPickups = (pl: PlayerSim, owner: 1 | 2): boolean => {
          for (const st of maze.stars) {
            if (st.collected) continue;
            if (Math.hypot(pl.x - st.x, pl.z - st.z) < 0.88) {
              st.collected = true;
              const pts = 10;
              if (owner === 1) {
                score1Ref.current += pts;
                setScoreP1(score1Ref.current);
              } else {
                score2Ref.current += pts;
                setScoreP2(score2Ref.current);
              }
              const collectedNow = maze.stars.filter((s) => s.collected).length;
              setStarsCollectedCount(collectedNow);
              soundFx.playCoinCollect();
              world.spawnBurst(st.x, 0.85, st.z, 0xfacc15, 14);
              if (collectedNow === maze.stars.length) {
                if (owner === 1) {
                  score1Ref.current += 15;
                  setScoreP1(score1Ref.current);
                } else {
                  score2Ref.current += 15;
                  setScoreP2(score2Ref.current);
                }
                showBanner('¡Todas las estrellas! +15 ⭐', 'gold');
              }
            }
          }

          if (!keyPickedRef.current && maze.keyCol !== null && maze.keyRow !== null) {
            const kw = world.gridToWorld(maze.keyCol, maze.keyRow);
            if (Math.hypot(pl.x - kw.x, pl.z - kw.z) < 0.92) {
              keyPickedRef.current = true;
              setHasKey(true);
              if (owner === 1) {
                score1Ref.current += 15;
                setScoreP1(score1Ref.current);
              } else {
                score2Ref.current += 15;
                setScoreP2(score2Ref.current);
              }
              soundFx.playMazeKeyPickup();
              world.spawnBurst(kw.x, 0.9, kw.z, 0xfde047, 18);
              showBanner('¡Llave Dorada! ¡Portal abierto! 🔑', 'gold');
            }
          }

          if (keyPickedRef.current) {
            const ep = world.gridToWorld(maze.exitCol, maze.exitRow);
            if (Math.hypot(pl.x - ep.x, pl.z - ep.z) < 0.94) {
              const clearBonus = 30;
              if (owner === 1) {
                score1Ref.current += clearBonus;
                setScoreP1(score1Ref.current);
              } else {
                score2Ref.current += clearBonus;
                setScoreP2(score2Ref.current);
              }
              mazesClearedRef.current += 1;
              setMazesCleared(mazesClearedRef.current);
              soundFx.playMazeClear();
              world.spawnBurst(ep.x, 1.0, ep.z, 0x38bdf8, 24);
              showBanner(`¡Laberinto ${levelRef.current} superado! +30 🌈`, 'portal');
              levelRef.current += 1;
              loadMazeLevel(levelRef.current);
              return true;
            }
          }
          return false;
        };

        const clearedByP1 = checkPickups(p1, 1);
        if (!clearedByP1 && playerCountRef.current === 2) {
          checkPickups(p2Ref.current, 2);
        }
      }

      const activeMaze = mazeRef.current;
      if (!activeMaze) return;

      const p1Vis: MazePlayerVisual = {
        visible: true,
        x: p1Ref.current.x,
        z: p1Ref.current.z,
        facing: p1Ref.current.facing,
        speedRatio: p1Ref.current.speedRatio,
        bounceBoost: p1Ref.current.bounceBoost,
      };
      const p2Vis: MazePlayerVisual = {
        visible: playerCountRef.current === 2,
        x: p2Ref.current.x,
        z: p2Ref.current.z,
        facing: p2Ref.current.facing,
        speedRatio: p2Ref.current.speedRatio,
        bounceBoost: p2Ref.current.bounceBoost,
      };

      world.updateFrame(
        dt,
        p1Vis,
        p2Vis,
        activeMaze.stars,
        keyPickedRef.current,
        keyPickedRef.current,
        activeMaze.slimes,
      );
    };

    rafId = requestAnimationFrame(tick);

    const unregister = registerMemoryCleanup(() => {
      cancelAnimationFrame(rafId);
      world.dispose();
    });

    return () => {
      unregister();
      cancelAnimationFrame(rafId);
      world.dispose();
      worldRef.current = null;
      if (cueTimerRef.current) window.clearTimeout(cueTimerRef.current);
    };
  }, [finishGame, loadMazeLevel, showBanner]);

  const updatePointerRay = useCallback((clientX: number, clientY: number, dragging: boolean) => {
    const el = mountRef.current;
    const world = worldRef.current;
    if (!el || !world || phaseRef.current !== 'PLAYING') return;
    const rect = el.getBoundingClientRect();
    const ndcX = ((clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
    const ndcY = -(((clientY - rect.top) / Math.max(1, rect.height)) * 2 - 1);
    const hit = world.screenToWorldXZ(ndcX, ndcY);
    if (hit) {
      pointerTargetRef.current = {
        active: true,
        dragging,
        x: hit.x,
        z: hit.z,
      };
    }
  }, []);

  const setDpad = (dx: number, dz: number) => {
    dpadInputRef.current = { dx, dz };
    if (dx !== 0 || dz !== 0) {
      pointerTargetRef.current.active = false;
    }
  };

  const isRelaxed = mazeMode === 'relaxed';
  const show1PTotal = scoreP1;
  const winnerText =
    playerCount === 2
      ? scoreP1 === scoreP2
        ? '¡Empate fantástico!'
        : scoreP1 > scoreP2
          ? '¡Gana Moko Azul!'
          : '¡Gana Moko Rojo!'
      : '¡Aventura Completada!';

  return (
    <div
      className={
        fullscreenLayout
          ? 'relative w-full h-full bg-sky-300 overflow-hidden select-none'
          : 'relative w-full aspect-video rounded-3xl border-4 border-[#93C5FD] bg-sky-300 overflow-hidden select-none shadow-2xl'
      }
      onPointerDown={(e) => {
        if ((e.target as HTMLElement).closest('button')) return;
        updatePointerRay(e.clientX, e.clientY, true);
      }}
      onPointerMove={(e) => {
        if (e.buttons > 0 || e.pointerType === 'touch') {
          if ((e.target as HTMLElement).closest('button')) return;
          updatePointerRay(e.clientX, e.clientY, true);
        }
      }}
      onPointerUp={() => {
        pointerTargetRef.current.dragging = false;
      }}
    >
      {/* 3D WebGL Maze Canvas */}
      <div ref={mountRef} className="absolute inset-0 w-full h-full" />

      {webglError && (
        <div className="absolute inset-0 z-40 bg-sky-900 flex flex-col items-center justify-center p-6 text-center text-white space-y-3">
          <Compass className="w-12 h-12 text-amber-300" />
          <p className="font-display text-2xl font-extrabold">
            No se pudo iniciar la vista 3D en este navegador.
          </p>
          <p className="text-sm text-sky-200 max-w-md">
            Prueba a recargar la página o abrir Moko en Chrome o Safari actualizado.
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="px-4 py-2 rounded-xl bg-amber-400 text-slate-950 font-extrabold text-xs cursor-pointer"
          >
            Reintentar
          </button>
        </div>
      )}

      {/* ==================== TOP ARCADE HUD ==================== */}
      <div className="pointer-events-none absolute top-3 inset-x-3 sm:top-4 sm:inset-x-5 z-20 flex items-start justify-between gap-2">
        {/* Left: Player Scores + Objective Status */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-2 px-3 py-1.5 rounded-2xl bg-[#0033AA]/90 border-2 border-[#60A5FA] shadow-[0_4px_0_#001B66] text-white">
            <div className="flex items-center gap-1.5">
              <BlueHudHead className="w-8 h-8" />
              <span className="font-mono tabular-nums text-xl font-black text-[#FDE047]">
                {show1PTotal}
              </span>
            </div>
            {playerCount === 2 && (
              <>
                <span className="text-sky-300 font-black">·</span>
                <div className="flex items-center gap-1.5">
                  <RedHudHead className="w-8 h-8" />
                  <span className="font-mono tabular-nums text-xl font-black text-rose-300">
                    {scoreP2}
                  </span>
                </div>
              </>
            )}
          </div>

          <div className="flex items-center gap-2 px-3 py-2 rounded-2xl bg-[#002880]/90 border-2 border-[#60A5FA] shadow-[0_4px_0_#001B66] text-white text-xs sm:text-sm font-extrabold">
            <span className="inline-flex items-center gap-1 text-[#FDE047]">
              <Star className="w-4 h-4 fill-[#FDE047] text-[#FDE047]" />
              {starsCollectedCount}/{starsTotalCount}
            </span>
            {needsKey && (
              <span
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-xs font-black ${
                  hasKey ? 'bg-emerald-400 text-slate-950' : 'bg-amber-400 text-slate-950'
                }`}
              >
                <KeyRound className="w-3.5 h-3.5" />
                {hasKey ? 'Portal abierto' : 'Busca llave'}
              </span>
            )}
          </div>
        </div>

        {/* Center: Level + Clock */}
        <div className="flex items-center gap-2 px-3.5 py-1.5 rounded-2xl bg-[#FFFDF5] border-[3px] border-[#0033AA] shadow-[0_4px_0_#002B80] text-[#0033AA]">
          <span className="font-display text-xs sm:text-sm font-black uppercase bg-emerald-400 text-slate-950 px-2 py-0.5 rounded-lg">
            Nivel {levelNum}
          </span>
          <span className="font-mono tabular-nums text-xl sm:text-2xl font-black tracking-tight">
            {formatClock(remainingSec, isRelaxed)}
          </span>
        </div>

        {/* Right: Quick Action Buttons (Hint, Pause, Finish in Relaxed mode) */}
        <div className="pointer-events-auto flex items-center gap-2">
          {phase === 'PLAYING' && (
            <>
              <button
                type="button"
                onClick={triggerHint}
                title="Mostrar camino brillante (Tecla H)"
                className={`h-10 px-3 rounded-2xl border-2 font-display text-xs sm:text-sm font-extrabold inline-flex items-center gap-1.5 shadow-[0_3px_0_#92400E] cursor-pointer transition-transform active:translate-y-0.5 ${
                  hintActive
                    ? 'bg-amber-300 text-slate-950 border-white'
                    : 'bg-gradient-to-b from-[#FEF08A] to-[#F59E0B] text-[#0033AA] border-white'
                }`}
              >
                <Lightbulb className="w-4 h-4" />
                <span className="hidden sm:inline">Pista</span>
              </button>

              {isRelaxed && (
                <button
                  type="button"
                  onClick={finishGame}
                  className="h-10 px-3 rounded-2xl bg-emerald-400 hover:bg-emerald-300 border-2 border-white text-slate-950 font-display text-xs sm:text-sm font-extrabold inline-flex items-center gap-1.5 shadow-[0_3px_0_#065F46] cursor-pointer"
                >
                  <Flag className="w-4 h-4" />
                  <span className="hidden sm:inline">Terminar</span>
                </button>
              )}

              <button
                type="button"
                onClick={togglePause}
                aria-label="Pausar"
                className="h-10 w-10 rounded-2xl bg-[#0033AA] hover:bg-[#0044CC] border-2 border-white text-white inline-flex items-center justify-center shadow-[0_3px_0_#001B66] cursor-pointer"
              >
                <Pause className="w-4 h-4" />
              </button>
            </>
          )}
        </div>
      </div>

      {/* Feedback Banner */}
      {cueBanner && phase === 'PLAYING' && (
        <div className="pointer-events-none absolute top-20 inset-x-0 z-20 flex justify-center px-4">
          <div
            className={`px-5 py-2 rounded-2xl border-[3px] border-white font-display text-base sm:text-xl font-black shadow-xl ${
              cueBanner.tone === 'portal'
                ? 'bg-sky-500 text-white'
                : cueBanner.tone === 'boing'
                  ? 'bg-purple-500 text-white'
                  : 'bg-amber-400 text-slate-950'
            }`}
          >
            {cueBanner.text}
          </div>
        </div>
      )}

      {/* Bottom-Left Kid-Friendly Touch/Mouse D-Pad + Hand Status Helper during Play */}
      {phase === 'PLAYING' && (
        <div className="absolute bottom-3 left-3 sm:bottom-4 sm:left-4 z-20 flex items-end gap-3">
          {/* Compact Kid D-Pad (works great on touchscreens or mouse!) */}
          <div className="grid grid-cols-3 gap-1 w-28 sm:w-32 bg-[#002880]/75 border-2 border-[#60A5FA] rounded-2xl p-1.5">
            <div />
            <button
              type="button"
              aria-label="Arriba"
              onPointerDown={() => setDpad(0, -1)}
              onPointerUp={() => setDpad(0, 0)}
              onPointerLeave={() => setDpad(0, 0)}
              className="h-8 sm:h-9 rounded-xl bg-white/90 active:bg-amber-300 text-[#0033AA] flex items-center justify-center shadow cursor-pointer"
            >
              <ArrowUp className="w-5 h-5 stroke-[3]" />
            </button>
            <div />
            <button
              type="button"
              aria-label="Izquierda"
              onPointerDown={() => setDpad(-1, 0)}
              onPointerUp={() => setDpad(0, 0)}
              onPointerLeave={() => setDpad(0, 0)}
              className="h-8 sm:h-9 rounded-xl bg-white/90 active:bg-amber-300 text-[#0033AA] flex items-center justify-center shadow cursor-pointer"
            >
              <ArrowLeft className="w-5 h-5 stroke-[3]" />
            </button>
            <div className="h-8 sm:h-9 rounded-xl bg-sky-400/30 flex items-center justify-center">
              <Compass className="w-4 h-4 text-[#FDE047]" />
            </div>
            <button
              type="button"
              aria-label="Derecha"
              onPointerDown={() => setDpad(1, 0)}
              onPointerUp={() => setDpad(0, 0)}
              onPointerLeave={() => setDpad(0, 0)}
              className="h-8 sm:h-9 rounded-xl bg-white/90 active:bg-amber-300 text-[#0033AA] flex items-center justify-center shadow cursor-pointer"
            >
              <ArrowRight className="w-5 h-5 stroke-[3]" />
            </button>
            <div />
            <button
              type="button"
              aria-label="Abajo"
              onPointerDown={() => setDpad(0, 1)}
              onPointerUp={() => setDpad(0, 0)}
              onPointerLeave={() => setDpad(0, 0)}
              className="h-8 sm:h-9 rounded-xl bg-white/90 active:bg-amber-300 text-[#0033AA] flex items-center justify-center shadow cursor-pointer"
            >
              <ArrowDown className="w-5 h-5 stroke-[3]" />
            </button>
            <div />
          </div>

          <div className="pointer-events-none hidden md:flex items-center gap-2 px-3 py-2 rounded-2xl bg-[#002880]/80 border-2 border-[#60A5FA] text-white text-xs font-bold">
            {handsConnected ? (
              <>
                <Hand className="w-4 h-4 text-emerald-300" />
                <span>¡Mano detectada! Muévela hacia donde quieras caminar</span>
              </>
            ) : (
              <>
                <MousePointer className="w-4 h-4 text-amber-300" />
                <span>Toca o arrastra en el laberinto, usa la mano o las flechas</span>
              </>
            )}
          </div>
        </div>
      )}

      {/* ==================== READY OVERLAY ==================== */}
      {phase === 'READY' && !isCountingDown && (
        <div className="absolute inset-0 z-30 bg-slate-950/65 flex items-center justify-center p-4">
          <div className="bg-[#FFFDF5] border-[5px] border-[#0044CC] rounded-[34px] p-5 sm:p-7 max-w-xl w-full text-center shadow-[0_12px_0_#002B80] space-y-4">
            <div className="flex justify-center">
              <LaberintoMokoLogoSvg />
            </div>

            <p className="text-slate-700 font-semibold text-sm sm:text-base max-w-md mx-auto">
              Recoge las estrellas doradas, coge la llave en los niveles altos y cruza el Portal Arcoíris.
            </p>

            {/* Control guide */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-left">
              <div className="bg-sky-50 border-2 border-sky-200 rounded-2xl p-2.5">
                <div className="font-display font-extrabold text-xs text-[#0033AA]">
                  🤚 Con tu mano
                </div>
                <p className="text-[11px] text-slate-600 mt-0.5 leading-snug">
                  Mueve la mano arriba, abajo, izquierda o derecha para guiar a Moko.
                </p>
              </div>
              <div className="bg-amber-50 border-2 border-amber-200 rounded-2xl p-2.5">
                <div className="font-display font-extrabold text-xs text-amber-900">
                  👆 Toca o arrastra
                </div>
                <p className="text-[11px] text-slate-600 mt-0.5 leading-snug">
                  Toca cualquier camino del laberinto y Moko irá solito hacia ahí.
                </p>
              </div>
              <div className="bg-emerald-50 border-2 border-emerald-200 rounded-2xl p-2.5">
                <div className="font-display font-extrabold text-xs text-emerald-900">
                  💡 Pista mágica
                </div>
                <p className="text-[11px] text-slate-600 mt-0.5 leading-snug">
                  Si te quedas quieto, aparecerán puntitos dorados mostrando la salida.
                </p>
              </div>
            </div>

            {/* Mode + Players selectors */}
            <div className="flex flex-wrap items-center justify-center gap-2">
              <div className="inline-flex rounded-2xl bg-slate-100 p-1 border-2 border-slate-200">
                <button
                  type="button"
                  onClick={() => setMazeMode('adventure')}
                  className={`px-3 py-1.5 rounded-xl font-display text-xs sm:text-sm font-extrabold cursor-pointer ${
                    mazeMode === 'adventure'
                      ? 'bg-[#0055FF] text-white shadow'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  🌟 Aventura (90s)
                </button>
                <button
                  type="button"
                  onClick={() => setMazeMode('relaxed')}
                  className={`px-3 py-1.5 rounded-xl font-display text-xs sm:text-sm font-extrabold cursor-pointer ${
                    mazeMode === 'relaxed'
                      ? 'bg-emerald-500 text-slate-950 shadow'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  🌈 Sin Prisas (∞)
                </button>
              </div>

              <div className="inline-flex rounded-2xl bg-slate-100 p-1 border-2 border-slate-200">
                <button
                  type="button"
                  onClick={() => onPlayerCountChange(1)}
                  className={`px-3 py-1.5 rounded-xl font-display text-xs sm:text-sm font-extrabold inline-flex items-center gap-1 cursor-pointer ${
                    playerCount === 1
                      ? 'bg-[#0055FF] text-white shadow'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <User className="w-3.5 h-3.5" />1 Niño
                </button>
                <button
                  type="button"
                  onClick={() => onPlayerCountChange(2)}
                  className={`px-3 py-1.5 rounded-xl font-display text-xs sm:text-sm font-extrabold inline-flex items-center gap-1 cursor-pointer ${
                    playerCount === 2
                      ? 'bg-rose-500 text-white shadow'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Users className="w-3.5 h-3.5" />2 Niños
                </button>
              </div>
            </div>

            {bestScore > 0 && (
              <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl bg-amber-100 border border-amber-300 text-amber-900 text-xs font-extrabold">
                <Trophy className="w-3.5 h-3.5 text-amber-600" />
                Récord: {bestScore} pts
              </div>
            )}

            <div>
              <button
                type="button"
                onClick={startGame}
                className="w-full sm:w-auto px-10 py-3.5 rounded-full bg-gradient-to-b from-[#FDE047] to-[#F59E0B] border-4 border-white shadow-[0_6px_0_#B45309] font-display text-xl sm:text-2xl font-black text-[#0033AA] hover:brightness-105 active:translate-y-0.5 cursor-pointer inline-flex items-center justify-center gap-2"
              >
                <Play className="w-6 h-6 fill-[#0033AA]" />
                ¡A EXPLORAR!
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ==================== PAUSE OVERLAY ==================== */}
      {phase === 'PAUSED' && (
        <div className="absolute inset-0 z-30 bg-slate-950/75 flex items-center justify-center p-4">
          <div className="bg-[#FFFDF5] border-[5px] border-[#0044CC] rounded-[32px] p-6 max-w-sm w-full text-center shadow-[0_10px_0_#002B80] space-y-4">
            <h2 className="font-display text-3xl font-black text-[#0033AA]">
              Juego en Pausa
            </h2>
            <div className="flex flex-col gap-2.5">
              <button
                type="button"
                onClick={togglePause}
                className="w-full py-3 rounded-2xl bg-gradient-to-b from-[#FDE047] to-[#F59E0B] border-3 border-white shadow-[0_5px_0_#B45309] font-display text-lg font-black text-[#0033AA] cursor-pointer"
              >
                Seguir Jugando
              </button>
              <button
                type="button"
                onClick={startGame}
                className="w-full py-3 rounded-2xl bg-slate-100 hover:bg-slate-200 border-2 border-slate-300 font-display text-base font-extrabold text-slate-800 cursor-pointer inline-flex items-center justify-center gap-2"
              >
                <RotateCcw className="w-4 h-4" />
                Reiniciar Laberinto
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ==================== FINISHED OVERLAY ==================== */}
      {phase === 'FINISHED' && !onGameStateChange && (
        <div className="absolute inset-0 z-30 bg-slate-950/75 flex items-center justify-center p-4">
          <div className="bg-[#FFFDF5] border-[5px] border-[#F59E0B] rounded-[34px] p-6 sm:p-8 max-w-md w-full text-center shadow-[0_12px_0_#B45309] space-y-4">
            <div className="inline-flex items-center justify-center w-16 h-16 rounded-full bg-amber-100 border-4 border-amber-400 text-amber-600 mx-auto">
              <Trophy className="w-9 h-9" />
            </div>

            <div>
              <h2 className="font-display text-2xl sm:text-3xl font-black text-[#0033AA]">
                {winnerText}
              </h2>
              <p className="text-sm font-bold text-slate-600 mt-1">
                Laberintos completados: <span className="text-emerald-600 font-black">{mazesCleared}</span>
              </p>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-2xl bg-sky-50 border-2 border-sky-300 p-3">
                <div className="flex items-center justify-center gap-1.5 text-xs font-extrabold text-sky-700">
                  <BlueHudHead className="w-6 h-6" />
                  Moko Azul
                </div>
                <div className="font-mono tabular-nums text-3xl font-black text-[#0033AA] mt-1">
                  {scoreP1}
                </div>
              </div>
              {playerCount === 2 ? (
                <div className="rounded-2xl bg-rose-50 border-2 border-rose-300 p-3">
                  <div className="flex items-center justify-center gap-1.5 text-xs font-extrabold text-rose-700">
                    <RedHudHead className="w-6 h-6" />
                    Moko Rojo
                  </div>
                  <div className="font-mono tabular-nums text-3xl font-black text-rose-600 mt-1">
                    {scoreP2}
                  </div>
                </div>
              ) : (
                <div className="rounded-2xl bg-amber-50 border-2 border-amber-300 p-3">
                  <div className="text-xs font-extrabold text-amber-800">Récord</div>
                  <div className="font-mono tabular-nums text-3xl font-black text-amber-600 mt-1">
                    {bestScore}
                  </div>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={startGame}
              className="w-full py-3.5 rounded-full bg-gradient-to-b from-[#FDE047] to-[#F59E0B] border-4 border-white shadow-[0_6px_0_#B45309] font-display text-xl font-black text-[#0033AA] hover:brightness-105 cursor-pointer inline-flex items-center justify-center gap-2"
            >
              <RotateCcw className="w-5 h-5 stroke-[2.8]" />
              ¡JUGAR OTRA VEZ!
            </button>
          </div>
        </div>
      )}

      {/* 3-2-1 Countdown Overlay */}
      {isCountingDown && countdownSec !== null && (
        <GameCountdownOverlay seconds={countdownSec} />
      )}
    </div>
  );
}
