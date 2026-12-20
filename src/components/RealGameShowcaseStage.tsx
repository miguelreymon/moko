import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import type { GameId, LanePosition, MotionAction, TelemetryPacket } from '../types/game';
import type { ShowcaseRenderStyleId } from '../three/designLab/designLabRenderBridge';
import artWatercolorHybrid from '../assets/images/style_speedrun_watercolor_1797431321838.jpg';

const SpeedRun3DGame = lazy(() =>
  import('./SpeedRun3DGame').then((m) => ({ default: m.SpeedRun3DGame })),
);
const CitySpeedRun3DGame = lazy(() =>
  import('./CitySpeedRun3DGame').then((m) => ({ default: m.CitySpeedRun3DGame })),
);
const WildWestRun3DGame = lazy(() =>
  import('./WildWestRun3DGame').then((m) => ({ default: m.WildWestRun3DGame })),
);
const ActionFitCityGame = lazy(() =>
  import('./ActionFitCityGame').then((m) => ({ default: m.ActionFitCityGame })),
);
const CircusRun3DGame = lazy(() =>
  import('./CircusRun3DGame').then((m) => ({ default: m.CircusRun3DGame })),
);
const JurassicEscapeGame = lazy(() =>
  import('./JurassicEscapeGame').then((m) => ({ default: m.JurassicEscapeGame })),
);
const JurassicJungleEscapeGame = lazy(() =>
  import('./JurassicJungleEscapeGame').then((m) => ({ default: m.JurassicJungleEscapeGame })),
);
const PoseDojo3DGame = lazy(() =>
  import('./PoseDojo3DGame').then((m) => ({ default: m.PoseDojo3DGame })),
);
const PoseDojo2DGame = lazy(() =>
  import('./PoseDojo2DGame').then((m) => ({ default: m.PoseDojo2DGame })),
);
const ArBlocksGame = lazy(() =>
  import('./ArBlocksGame').then((m) => ({ default: m.ArBlocksGame })),
);
const FloorIsLava3DGame = lazy(() =>
  import('./FloorIsLava3DGame').then((m) => ({ default: m.FloorIsLava3DGame })),
);
const Cazafrutas3DGame = lazy(() =>
  import('./Cazafrutas3DGame').then((m) => ({ default: m.Cazafrutas3DGame })),
);
const CazafrutasGame = lazy(() =>
  import('./CazafrutasGame').then((m) => ({ default: m.CazafrutasGame })),
);
const FruitSaberGame = lazy(() =>
  import('./FruitSaberGame').then((m) => ({ default: m.FruitSaberGame })),
);
const SuperPorteroGame = lazy(() =>
  import('./SuperPorteroGame').then((m) => ({ default: m.SuperPorteroGame })),
);
const MokoBasketGame = lazy(() =>
  import('./MokoBasketGame').then((m) => ({ default: m.MokoBasketGame })),
);
const MokoLaberintoGame = lazy(() =>
  import('./MokoLaberintoGame').then((m) => ({ default: m.MokoLaberintoGame })),
);
const TopoLocoGame = lazy(() =>
  import('./TopoLocoGame').then((m) => ({ default: m.TopoLocoGame })),
);
const LimpiaPantallaGame = lazy(() =>
  import('./LimpiaPantallaGame').then((m) => ({ default: m.LimpiaPantallaGame })),
);
const QueNoTePilleGame = lazy(() =>
  import('./QueNoTePilleGame').then((m) => ({ default: m.QueNoTePilleGame })),
);
const MokoDanceGame = lazy(() =>
  import('./MokoDanceGame').then((m) => ({ default: m.MokoDanceGame })),
);
const MokoDiscoGame = lazy(() =>
  import('./MokoDiscoGame').then((m) => ({ default: m.MokoDiscoGame })),
);
const MonkyJumpGame = lazy(() =>
  import('./MonkyJumpGame').then((m) => ({ default: m.MonkyJumpGame })),
);
const JumpContestGame = lazy(() =>
  import('./JumpContestGame').then((m) => ({ default: m.JumpContestGame })),
);
const CartoonJumpGame = lazy(() =>
  import('./CartoonJumpGame').then((m) => ({ default: m.CartoonJumpGame })),
);
const MokoRemoGame = lazy(() =>
  import('./MokoRemoGame').then((m) => ({ default: m.MokoRemoGame })),
);
const EspejoLocoGame = lazy(() =>
  import('./EspejoLocoGame').then((m) => ({ default: m.EspejoLocoGame })),
);

interface RealGameShowcaseStageProps {
  gameId: GameId;
  styleId: ShowcaseRenderStyleId;
  autoDemo: boolean;
  stageRef: React.RefObject<HTMLDivElement | null>;
}

function buildSyntheticTelemetry(tSec: number, jumpSeq: number): TelemetryPacket {
  const laneCycle = Math.floor(tSec / 2.2) % 4;
  const lane: LanePosition =
    laneCycle === 1 ? 'MOVE_LEFT' : laneCycle === 3 ? 'MOVE_RIGHT' : 'CENTER';

  const jumpActive = (tSec % 2.4) < 0.35;
  const duckActive = !jumpActive && (tSec % 5.0) > 4.45;
  const punchActive = (tSec % 1.4) < 0.25;
  const handsUp = (tSec % 3.2) > 2.4;

  const actions: MotionAction[] = ['RUN_IN_PLACE'];
  if (lane !== 'CENTER') actions.push(lane);
  if (jumpActive) actions.push('JUMP');
  if (duckActive) actions.push('DUCK');
  if (punchActive) actions.push('PUNCH');
  if (handsUp) actions.push('HANDS_UP');

  // Sweeping left & right arm/hand motion for basket, goalkeeper, slime, saber, topo, maze
  const lwX = 0.26 + Math.sin(tSec * 2.4) * 0.16;
  const lwY = 0.42 + Math.cos(tSec * 3.1) * 0.2;
  const rwX = 0.74 + Math.cos(tSec * 2.2) * 0.16;
  const rwY = 0.42 + Math.sin(tSec * 2.9) * 0.2;

  return {
    ts: Date.now(),
    playerSlot: 1,
    calibrated: true,
    calibrationProgress: 1,
    calibrationStatus: 'READY',
    lane,
    activeActions: actions,
    primaryAction: jumpActive ? 'JUMP' : duckActive ? 'DUCK' : lane !== 'CENTER' ? lane : 'RUN_IN_PLACE',
    jumpSeq,
    energy: 0.85,
    // [nose(0), lShoulder(1), rShoulder(2), lElbow(3), rElbow(4), lWrist(5), rWrist(6), lHip(7), rHip(8), lKnee(9), rKnee(10)]
    skeleton: [
      { x: 0.5 + Math.sin(tSec * 1.4) * 0.08, y: 0.24, v: 0.95 },
      { x: 0.41, y: 0.38, v: 0.95 },
      { x: 0.59, y: 0.38, v: 0.95 },
      { x: (0.41 + lwX) * 0.5, y: (0.38 + lwY) * 0.5 + 0.05, v: 0.92 },
      { x: (0.59 + rwX) * 0.5, y: (0.38 + rwY) * 0.5 + 0.05, v: 0.92 },
      { x: lwX, y: lwY, v: 0.95 },
      { x: rwX, y: rwY, v: 0.95 },
      { x: 0.44, y: 0.65, v: 0.92 },
      { x: 0.56, y: 0.65, v: 0.92 },
      { x: 0.43, y: 0.84, v: 0.9 },
      { x: 0.57, y: 0.84, v: 0.9 },
    ],
  };
}

function getCssFilterForStyle(styleId: ShowcaseRenderStyleId): string | undefined {
  switch (styleId) {
    case '2d-cartoon-vector':
      return 'url(#moko-svg-cartoon) saturate(1.22) contrast(1.08)';
    case '2d-hybrid-art':
      return 'saturate(1.18) contrast(1.05) brightness(1.05)';
    case '2d-pixel-retro':
      return 'url(#moko-svg-pixel) contrast(1.12) saturate(1.18)';
    case '2d-papercraft':
      return 'sepia(0.14) saturate(1.15) contrast(1.04) brightness(1.06)';
    case '2d-neon-minimal':
      return 'contrast(1.32) saturate(1.45) hue-rotate(8deg)';
    case '3d-neon-synthwave':
      return 'saturate(1.35) contrast(1.12)';
    default:
      return undefined;
  }
}

export function RealGameShowcaseStage({
  gameId,
  styleId,
  autoDemo,
  stageRef,
}: RealGameShowcaseStageProps) {
  const [playerCount, setPlayerCount] = useState<1 | 2>(1);
  const [demoTelemetry, setDemoTelemetry] = useState<TelemetryPacket | null>(null);
  const jumpCountRef = useRef(1);
  const lastJumpWindowRef = useRef(-1);
  const autoClickedGameRef = useRef<string | null>(null);

  // Feed simulated motion telemetry while Auto-Demo is ON so real games play actively
  useEffect(() => {
    if (!autoDemo) {
      setDemoTelemetry(null);
      return;
    }
    const startMs = performance.now();
    const id = window.setInterval(() => {
      const tSec = (performance.now() - startMs) / 1000;
      const win = Math.floor(tSec / 2.4);
      if (win !== lastJumpWindowRef.current) {
        lastJumpWindowRef.current = win;
        jumpCountRef.current += 1;
      }
      setDemoTelemetry(buildSyntheticTelemetry(tSec, jumpCountRef.current));
    }, 45);
    return () => window.clearInterval(id);
  }, [autoDemo, gameId]);

  // Gently auto-click the mounted real game's READY Start button when Auto-Demo is active
  useEffect(() => {
    if (!autoDemo) return;
    autoClickedGameRef.current = null;

    const tryAutoStart = () => {
      const host = stageRef.current;
      if (!host || autoClickedGameRef.current === gameId) return;
      const buttons = Array.from(host.querySelectorAll('button'));
      const startBtn = buttons.find((btn) => {
        const txt = (btn.textContent || '').trim();
        if (!txt) return false;
        if (/volver|pausa|reiniciar|1 jugador|2 jugadores|2d|3d|entrenamiento/i.test(txt)) {
          return false;
        }
        return /jugar|correr|empezar|lanzar|parar|bailar|saltar|cortar|limpiar|atr|huir|comenzar|retos|gol/i.test(
          txt,
        );
      });
      if (startBtn && !startBtn.disabled) {
        autoClickedGameRef.current = gameId;
        startBtn.click();
      }
    };

    const t1 = window.setTimeout(tryAutoStart, 450);
    const t2 = window.setTimeout(tryAutoStart, 1100);
    const t3 = window.setTimeout(tryAutoStart, 2000);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      window.clearTimeout(t3);
    };
  }, [autoDemo, gameId, stageRef]);

  const cssFilter = useMemo(() => getCssFilterForStyle(styleId), [styleId]);
  const noop = useMemo(() => () => {}, []);

  const renderRealGame = () => {
    switch (gameId) {
      case 'speed-run-3d':
      case 'youtube-runner':
        return (
          <SpeedRun3DGame
            telemetryP1={demoTelemetry}
            telemetryP2={null}
            playerCount={playerCount}
            onPlayerCountChange={setPlayerCount}
            fullscreenLayout
          />
        );
      case 'speed-run-ciudad':
        return (
          <CitySpeedRun3DGame
            telemetryP1={demoTelemetry}
            telemetryP2={null}
            playerCount={playerCount}
            onPlayerCountChange={setPlayerCount}
            fullscreenLayout
          />
        );
      case 'wild-west-run-3d':
        return (
          <WildWestRun3DGame
            telemetryP1={demoTelemetry}
            telemetryP2={null}
            playerCount={playerCount}
            onPlayerCountChange={setPlayerCount}
            fullscreenLayout
          />
        );
      case 'action-fit-city':
        return (
          <ActionFitCityGame
            telemetryP1={demoTelemetry}
            telemetryP2={null}
            playerCount={playerCount}
            onPlayerCountChange={setPlayerCount}
            fullscreenLayout
          />
        );
      case 'circus-run-3d':
        return (
          <CircusRun3DGame
            telemetryP1={demoTelemetry}
            telemetryP2={null}
            playerCount={playerCount}
            onPlayerCountChange={setPlayerCount}
            initialCircusVariant="classic"
            fullscreenLayout
          />
        );
      case 'circus-bizarre-3d':
        return (
          <CircusRun3DGame
            telemetryP1={demoTelemetry}
            telemetryP2={null}
            playerCount={playerCount}
            onPlayerCountChange={setPlayerCount}
            initialCircusVariant="bizarre-corridor"
            fullscreenLayout
          />
        );
      case 'huida-jurasica':
        return (
          <JurassicEscapeGame
            telemetryP1={demoTelemetry}
            telemetryP2={null}
            playerCount={playerCount}
            onPlayerCountChange={setPlayerCount}
            fullscreenLayout
          />
        );
      case 'huida-jurasica-jungla':
        return (
          <JurassicJungleEscapeGame
            telemetryP1={demoTelemetry}
            telemetryP2={null}
            playerCount={playerCount}
            onPlayerCountChange={setPlayerCount}
            onSwitchToClassic={noop}
            fullscreenLayout
          />
        );
      case 'pose-dojo-3d':
        return (
          <PoseDojo3DGame
            telemetryP1={demoTelemetry}
            telemetryP2={null}
            playerCount={playerCount}
            onPlayerCountChange={setPlayerCount}
            fullscreenLayout
          />
        );
      case 'pose-dojo-2d':
        return (
          <PoseDojo2DGame
            telemetryP1={demoTelemetry}
            telemetryP2={null}
            playerCount={playerCount}
            onPlayerCountChange={setPlayerCount}
            onSwitchTo3D={noop}
            fullscreenLayout
          />
        );
      case 'ar-blocks':
        return (
          <ArBlocksGame
            telemetryP1={demoTelemetry}
            telemetryP2={null}
            playerCount={playerCount}
            onPlayerCountChange={setPlayerCount}
            fullscreenLayout
          />
        );
      case 'fruit-catcher':
        return (
          <CazafrutasGame
            telemetryP1={demoTelemetry}
            telemetryP2={null}
            playerCount={playerCount}
            onPlayerCountChange={setPlayerCount}
            onSwitchTo3D={noop}
            fullscreenLayout
          />
        );
      case 'fruit-catcher-3d':
        return (
          <Cazafrutas3DGame
            telemetryP1={demoTelemetry}
            telemetryP2={null}
            playerCount={playerCount}
            onPlayerCountChange={setPlayerCount}
            onSwitchTo2D={noop}
            fullscreenLayout
          />
        );
      case 'fruit-saber':
        return (
          <FruitSaberGame
            telemetryP1={demoTelemetry}
            telemetryP2={null}
            playerCount={playerCount}
            onPlayerCountChange={setPlayerCount}
            variant="arrows"
            onSwitchVariant={noop}
            fullscreenLayout
          />
        );
      case 'fruit-saber-libre':
        return (
          <FruitSaberGame
            telemetryP1={demoTelemetry}
            telemetryP2={null}
            playerCount={playerCount}
            onPlayerCountChange={setPlayerCount}
            variant="libre"
            onSwitchVariant={noop}
            fullscreenLayout
          />
        );
      case 'super-goalkeeper':
        return (
          <SuperPorteroGame
            telemetryP1={demoTelemetry}
            telemetryP2={null}
            playerCount={playerCount}
            onPlayerCountChange={setPlayerCount}
            variant="3d"
            onSwitchVariant={noop}
            fullscreenLayout
          />
        );
      case 'super-goalkeeper-strikers':
        return (
          <SuperPorteroGame
            telemetryP1={demoTelemetry}
            telemetryP2={null}
            playerCount={playerCount}
            onPlayerCountChange={setPlayerCount}
            variant="strikers"
            onSwitchVariant={noop}
            fullscreenLayout
          />
        );
      case 'super-goalkeeper-2d':
        return (
          <SuperPorteroGame
            telemetryP1={demoTelemetry}
            telemetryP2={null}
            playerCount={playerCount}
            onPlayerCountChange={setPlayerCount}
            variant="2d"
            onSwitchVariant={noop}
            fullscreenLayout
          />
        );
      case 'moko-basket':
        return (
          <MokoBasketGame
            telemetryP1={demoTelemetry}
            telemetryP2={null}
            playerCount={playerCount}
            onPlayerCountChange={setPlayerCount}
            fullscreenLayout
          />
        );
      case 'moko-laberinto':
        return (
          <MokoLaberintoGame
            telemetryP1={demoTelemetry}
            telemetryP2={null}
            playerCount={playerCount}
            onPlayerCountChange={setPlayerCount}
            fullscreenLayout
          />
        );
      case 'topo-loco':
        return (
          <TopoLocoGame
            telemetryP1={demoTelemetry}
            telemetryP2={null}
            playerCount={playerCount}
            onPlayerCountChange={setPlayerCount}
            fullscreenLayout
          />
        );
      case 'limpia-pantalla':
        return (
          <LimpiaPantallaGame
            telemetryP1={demoTelemetry}
            telemetryP2={null}
            playerCount={playerCount}
            onPlayerCountChange={setPlayerCount}
            fullscreenLayout
          />
        );
      case 'dont-get-caught':
        return (
          <QueNoTePilleGame
            telemetryP1={demoTelemetry}
            telemetryP2={null}
            playerCount={playerCount}
            onPlayerCountChange={setPlayerCount}
            fullscreenLayout
          />
        );
      case 'moko-dance':
        return (
          <MokoDanceGame
            telemetryP1={demoTelemetry}
            telemetryP2={null}
            playerCount={playerCount}
            onPlayerCountChange={setPlayerCount}
            fullscreenLayout
          />
        );
      case 'moko-disco':
        return (
          <MokoDiscoGame
            telemetryP1={demoTelemetry}
            telemetryP2={null}
            playerCount={playerCount}
            onPlayerCountChange={setPlayerCount}
            onSwitchTo3D={noop}
            fullscreenLayout
          />
        );
      case 'moko-remo':
        return (
          <MokoRemoGame
            telemetryP1={demoTelemetry}
            telemetryP2={null}
            playerCount={playerCount}
            onPlayerCountChange={setPlayerCount}
            fullscreenLayout
          />
        );
      case 'espejo-loco':
        return (
          <EspejoLocoGame
            telemetryP1={demoTelemetry}
            telemetryP2={null}
            playerCount={playerCount}
            onPlayerCountChange={setPlayerCount}
            fullscreenLayout
          />
        );
      case 'floor-is-lava-3d':
        return (
          <FloorIsLava3DGame
            telemetryP1={demoTelemetry}
            telemetryP2={null}
            playerCount={playerCount}
            onPlayerCountChange={setPlayerCount}
            fullscreenLayout
          />
        );
      case 'monky-jump':
        return (
          <MonkyJumpGame
            telemetryP1={demoTelemetry}
            telemetryP2={null}
            playerCount={playerCount}
            onPlayerCountChange={setPlayerCount}
            fullscreenLayout
          />
        );
      case 'jump-contest':
        return (
          <JumpContestGame
            telemetryP1={demoTelemetry}
            telemetryP2={null}
            playerCount={playerCount}
            onPlayerCountChange={setPlayerCount}
            fullscreenLayout
          />
        );
      case 'cartoon-jump':
      default:
        return (
          <CartoonJumpGame
            telemetry={demoTelemetry}
            fullscreenLayout
          />
        );
    }
  };

  return (
    <div ref={stageRef} className="relative w-full h-full bg-slate-950 overflow-hidden">
      {/* Hidden SVG Filter Definitions for 2D / Pixel / Cartoon real-time passes */}
      <svg className="absolute w-0 h-0 pointer-events-none" aria-hidden="true">
        <defs>
          <filter id="moko-svg-cartoon">
            <feComponentTransfer>
              <feFuncR type="discrete" tableValues="0 0.28 0.58 0.85 1" />
              <feFuncG type="discrete" tableValues="0 0.28 0.58 0.85 1" />
              <feFuncB type="discrete" tableValues="0 0.28 0.58 0.85 1" />
            </feComponentTransfer>
          </filter>
          <filter id="moko-svg-pixel">
            <feComponentTransfer>
              <feFuncR type="discrete" tableValues="0 0.25 0.5 0.75 1" />
              <feFuncG type="discrete" tableValues="0 0.25 0.5 0.75 1" />
              <feFuncB type="discrete" tableValues="0 0.25 0.5 0.75 1" />
            </feComponentTransfer>
          </filter>
        </defs>
      </svg>

      {/* Optional Hybrid Watercolor Backdrop visible subtly for Hybrid Mode */}
      {styleId === '2d-hybrid-art' && (
        <img
          src={artWatercolorHybrid}
          alt=""
          aria-hidden="true"
          className="absolute inset-0 w-full h-full object-cover opacity-20 pointer-events-none"
        />
      )}

      {/* Real Game Mounted Here */}
      <div
        key={gameId}
        className="relative w-full h-full"
        style={{
          filter: cssFilter,
          imageRendering: styleId === '2d-pixel-retro' ? 'pixelated' : 'auto',
        }}
      >
        <Suspense
          fallback={
            <div className="w-full h-full flex items-center justify-center text-sm font-display font-bold text-sky-300 bg-slate-950">
              Cargando juego real...
            </div>
          }
        >
          {renderRealGame()}
        </Suspense>
      </div>

      {/* Subtle Paper Craft Craft-Border Frame when in Paper Craft mode */}
      {styleId === '2d-papercraft' && (
        <div
          className="pointer-events-none absolute inset-0 border-[10px] border-amber-100/80 rounded-[22px] shadow-[inset_0_0_24px_rgba(120,53,15,0.35)]"
          aria-hidden="true"
        />
      )}
    </div>
  );
}
