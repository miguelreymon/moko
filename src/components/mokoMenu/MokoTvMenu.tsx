import { type CSSProperties, useCallback, useEffect, useRef, useState } from 'react';
import {
  BarChart3,
  CheckCircle2,
  Maximize2,
  Minimize2,
  QrCode,
  RefreshCw,
  Settings,
  Smartphone,
  Star,
  Trash2,
  Users,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { soundFx } from '../../audio/soundEffects';
import type { GameId, RoomPresence } from '../../types/game';
import {
  clearMokoProgress,
  loadMokoProgress,
  MOKO_ACHIEVEMENTS,
  MOKO_GAME_LABELS,
  type MokoProgressState,
} from '../../utils/mokoProgress';

const ART_W = 1672;
const ART_H = 941;

type MenuItemKind = 'tile' | 'btn' | 'cloud';
type ActiveModal = 'none' | 'settings' | 'records' | 'achievements' | 'fruit-picker';

interface StageItem {
  key: string;
  label: string;
  kind: MenuItemKind;
  x: number;
  y: number;
  w: number;
  h: number;
  gameId?: GameId;
  modalTarget?: Exclude<ActiveModal, 'none'>;
  animationDelay?: string;
}

const STAGE_ITEMS: StageItem[] = [
  // Juegos (fila 1)
  { key: 'speed-run', label: 'Speed Run', kind: 'tile', x: 112, y: 298, w: 400, h: 312, gameId: 'speed-run-3d' },
  { key: 'fruit-catcher', label: 'Cazafrutas', kind: 'tile', x: 535, y: 308, w: 380, h: 292, gameId: 'fruit-catcher' },
  { key: 'super-goalkeeper', label: 'Súper Portero', kind: 'tile', x: 925, y: 310, w: 380, h: 292, gameId: 'super-goalkeeper' },
  // Juegos (fila 2)
  { key: 'dont-get-caught', label: 'Que no te pille', kind: 'tile', x: 95, y: 605, w: 430, h: 268, gameId: 'dont-get-caught' },
  { key: 'moko-dance', label: 'Moko Dance', kind: 'tile', x: 535, y: 603, w: 385, h: 268, gameId: 'moko-dance' },
  { key: 'tournaments', label: 'Torneos', kind: 'tile', x: 925, y: 600, w: 375, h: 265, gameId: 'tournaments' },
  // Botones laterales
  { key: 'settings', label: 'Ajustes', kind: 'btn', x: 1350, y: 365, w: 275, h: 90, modalTarget: 'settings', animationDelay: '0s' },
  { key: 'records', label: 'Récords', kind: 'btn', x: 1350, y: 460, w: 275, h: 90, modalTarget: 'records', animationDelay: '-0.8s' },
  { key: 'achievements', label: 'Logros', kind: 'btn', x: 1350, y: 553, w: 275, h: 92, modalTarget: 'achievements', animationDelay: '-1.6s' },
  // Nube "¡Disfruta de Moko!" (animación suave, no seleccionable)
  { key: 'cloud', label: '¡Disfruta de Moko!', kind: 'cloud', x: 1365, y: 685, w: 290, h: 205 },
];

const TILE_GRID: number[][] = [
  [0, 1, 2],
  [3, 4, 5],
];
const SIDE_BTNS: number[] = [6, 7, 8];

type NavDir = 'left' | 'right' | 'up' | 'down';

interface MokoTvMenuProps {
  roomCode: string;
  transport: 'ws' | 'p2p';
  presence: RoomPresence;
  qrDataUrl: string;
  mobileJoinUrl: string;
  playerCount: 1 | 2;
  muted: boolean;
  isFullscreen: boolean;
  onPlayerCountChange: (count: 1 | 2) => void;
  onToggleMute: () => void;
  onToggleFullscreen: () => void;
  onRecalibrateMobile: () => void;
  onLaunchGame: (gameId: GameId) => void;
  onBackHome: () => void;
}

export function MokoTvMenu({
  roomCode,
  transport,
  presence,
  qrDataUrl,
  mobileJoinUrl,
  playerCount,
  muted,
  isFullscreen,
  onPlayerCountChange,
  onToggleMute,
  onToggleFullscreen,
  onRecalibrateMobile,
  onLaunchGame,
  onBackHome,
}: MokoTvMenuProps) {
  const [focusedIdx, setFocusedIdx] = useState(0);
  const [pressedIdx, setPressedIdx] = useState<number | null>(null);
  const [modal, setModal] = useState<ActiveModal>('none');
  const [progress, setProgress] = useState<MokoProgressState>(() => loadMokoProgress());

  const pressTimerRef = useRef<number | null>(null);
  const launchTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (modal === 'records' || modal === 'achievements') {
      setProgress(loadMokoProgress());
    }
  }, [modal]);

  useEffect(() => {
    return () => {
      if (pressTimerRef.current) window.clearTimeout(pressTimerRef.current);
      if (launchTimerRef.current) window.clearTimeout(launchTimerRef.current);
    };
  }, []);

  const selectIndex = useCallback((idx: number) => {
    const target = STAGE_ITEMS[idx];
    if (!target || target.kind === 'cloud') return;
    setFocusedIdx(idx);
  }, []);

  const moveFocus = useCallback(
    (dir: NavDir) => {
      setFocusedIdx((cur) => {
        const item = STAGE_ITEMS[cur];
        if (!item) return 0;

        if (item.kind === 'tile') {
          const r = cur < 3 ? 0 : 1;
          const c = cur % 3;
          if (dir === 'left') return TILE_GRID[r][Math.max(0, c - 1)];
          if (dir === 'right') return c < 2 ? TILE_GRID[r][c + 1] : SIDE_BTNS[r === 0 ? 0 : 2];
          if (dir === 'up') return TILE_GRID[Math.max(0, r - 1)][c];
          if (dir === 'down') return TILE_GRID[Math.min(1, r + 1)][c];
        } else if (item.kind === 'btn') {
          const b = SIDE_BTNS.indexOf(cur);
          if (dir === 'up') return SIDE_BTNS[Math.max(0, b - 1)];
          if (dir === 'down') return SIDE_BTNS[Math.min(2, b + 1)];
          if (dir === 'left') return b === 2 ? 5 : 2;
        }
        return cur;
      });
    },
    [],
  );

  const activateIndex = useCallback(
    (idx: number) => {
      const item = STAGE_ITEMS[idx];
      if (!item || item.kind === 'cloud') return;

      setFocusedIdx(idx);
      setPressedIdx(null);
      requestAnimationFrame(() => {
        setPressedIdx(idx);
      });

      if (pressTimerRef.current) window.clearTimeout(pressTimerRef.current);
      pressTimerRef.current = window.setTimeout(() => {
        setPressedIdx((current) => (current === idx ? null : current));
      }, 280);

      soundFx.playHit();

      if (item.modalTarget) {
        setModal(item.modalTarget);
        return;
      }

      if (item.gameId) {
        if (item.gameId === 'fruit-catcher') {
          setModal('fruit-picker');
          return;
        }
        const targetGame = item.gameId;
        if (launchTimerRef.current) window.clearTimeout(launchTimerRef.current);
        launchTimerRef.current = window.setTimeout(() => {
          onLaunchGame(targetGame);
        }, 160);
      }
    },
    [onLaunchGame],
  );

  // Smart TV D-Pad, Keyboard Arrows & WASD navigation
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (modal !== 'none') {
        if (e.code === 'Escape' || e.code === 'Backspace' || e.key === 'Escape') {
          e.preventDefault();
          setModal('none');
        }
        return;
      }

      const keyMap: Record<string, NavDir> = {
        ArrowLeft: 'left',
        ArrowRight: 'right',
        ArrowUp: 'up',
        ArrowDown: 'down',
        a: 'left',
        d: 'right',
        w: 'up',
        s: 'down',
        A: 'left',
        D: 'right',
        W: 'up',
        S: 'down',
      };

      const dir = keyMap[e.key] || keyMap[e.code];
      if (dir) {
        e.preventDefault();
        moveFocus(dir);
        return;
      }

      if (e.code === 'Enter' || e.code === 'Space' || e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        activateIndex(focusedIdx);
        return;
      }

      if (e.key === 'f' || e.key === 'F') {
        e.preventDefault();
        onToggleFullscreen();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activateIndex, focusedIdx, modal, moveFocus, onToggleFullscreen]);

  // Gamepad polling (D-pad / stick + A button)
  useEffect(() => {
    if (modal !== 'none' || typeof navigator.getGamepads !== 'function') return;

    let rafId = 0;
    let padLast = 0;
    let padPrev = { left: false, right: false, up: false, down: false, ok: false };

    const pollPad = () => {
      const pads = navigator.getGamepads();
      const pad = pads ? Array.from(pads).find(Boolean) : undefined;
      if (pad) {
        const now = performance.now();
        const st = {
          left: Boolean(pad.buttons[14]?.pressed || (pad.axes[0] ?? 0) < -0.6),
          right: Boolean(pad.buttons[15]?.pressed || (pad.axes[0] ?? 0) > 0.6),
          up: Boolean(pad.buttons[12]?.pressed || (pad.axes[1] ?? 0) < -0.6),
          down: Boolean(pad.buttons[13]?.pressed || (pad.axes[1] ?? 0) > 0.6),
          ok: Boolean(pad.buttons[0]?.pressed),
        };

        (['left', 'right', 'up', 'down'] as const).forEach((dir) => {
          if (st[dir] && (!padPrev[dir] || now - padLast > 350)) {
            moveFocus(dir);
            padLast = now;
          }
        });

        if (st.ok && !padPrev.ok) {
          activateIndex(focusedIdx);
        }

        padPrev = st;
      }
      rafId = requestAnimationFrame(pollPad);
    };

    rafId = requestAnimationFrame(pollPad);
    return () => cancelAnimationFrame(rafId);
  }, [activateIndex, focusedIdx, modal, moveFocus]);

  const unlockedCount = progress.unlockedAchievementIds.length;

  return (
    <div className="w-screen h-screen bg-[#061529] flex items-center justify-center overflow-hidden select-none">
      <div className="moko-stage shadow-2xl">
        {STAGE_ITEMS.map((item, idx) => {
          const isSelected = item.kind !== 'cloud' && focusedIdx === idx;
          const isPressed = isSelected && pressedIdx === idx;
          const best =
            item.gameId === 'fruit-catcher'
              ? Math.max(
                  progress.records['fruit-catcher']?.bestScore ?? 0,
                  progress.records['fruit-catcher-3d']?.bestScore ?? 0,
                )
              : item.gameId
                ? (progress.records[item.gameId]?.bestScore ?? 0)
                : 0;

          const bgWidthPct = (ART_W / item.w) * 100;
          const bgHeightPct = (ART_H / item.h) * 100;
          const bgPosXPct = (item.x / (ART_W - item.w)) * 100;
          const bgPosYPct = (item.y / (ART_H - item.h)) * 100;

          const baseStyle: CSSProperties = {
            left: `${(item.x / ART_W) * 100}%`,
            top: `${(item.y / ART_H) * 100}%`,
            width: `${(item.w / ART_W) * 100}%`,
            height: `${(item.h / ART_H) * 100}%`,
            backgroundSize: `${bgWidthPct}% ${bgHeightPct}%`,
            backgroundPosition: `${bgPosXPct}% ${bgPosYPct}%`,
            animationDelay: item.animationDelay,
          };

          if (item.kind === 'cloud') {
            return (
              <div
                key={item.key}
                className="moko-item moko-cloud"
                style={baseStyle}
                aria-hidden="true"
              />
            );
          }

          return (
            <button
              key={item.key}
              type="button"
              aria-label={item.label}
              onMouseEnter={() => selectIndex(idx)}
              onFocus={() => selectIndex(idx)}
              onClick={() => activateIndex(idx)}
              className={`moko-item ${
                item.kind === 'tile' ? 'moko-tile' : 'moko-btn'
              }${isSelected ? ' is-sel' : ''}${isPressed ? ' is-pressed' : ''}`}
              style={baseStyle}
            >
              {item.kind === 'tile' && best > 0 && (
                <span
                  className="pointer-events-none absolute top-[5%] right-[5%] bg-slate-950/80 text-amber-300 font-mono tabular-nums font-extrabold px-[0.55em] py-[0.18em] rounded-[0.6em] border border-amber-300/60 shadow"
                  style={{ fontSize: '0.95em', lineHeight: 1.2 }}
                >
                  ★ {best}
                </span>
              )}
            </button>
          );
        })}

        {/* Discreet Live Room & Mobile Status Chip (1 click opens Ajustes / QR) */}
        <button
          type="button"
          onClick={() => setModal('settings')}
          title="Abrir ajustes y código QR del móvil"
          className="absolute left-[1.6%] bottom-[1.6%] z-10 inline-flex items-center gap-[0.55em] px-[0.95em] py-[0.42em] rounded-full bg-slate-950/75 hover:bg-slate-950/90 text-white border border-white/35 shadow-lg transition-colors cursor-pointer"
          style={{ fontSize: '1.15em', lineHeight: 1 }}
        >
          <span
            className={`w-[0.65em] h-[0.65em] rounded-full shrink-0 ${
              presence.mobileConnected ? 'bg-emerald-400' : 'bg-amber-400'
            }`}
          />
          <Smartphone className="w-[1.05em] h-[1.05em] text-sky-300 shrink-0" />
          <span className="font-mono font-bold tracking-wider">
            {presence.mobileConnected ? `Móvil listo (${roomCode})` : `Sala ${roomCode}`}
          </span>
          <span className="opacity-75 font-semibold">· {playerCount}P</span>
        </button>

        {/* Quick 1-click launch badge for the new Dojo Pose 3D game */}
        <button
          type="button"
          onClick={() => {
            soundFx.playHit();
            onLaunchGame('pose-dojo-3d');
          }}
          className="absolute left-[22%] bottom-[1.6%] z-10 inline-flex items-center gap-[0.5em] px-[1.05em] py-[0.42em] rounded-full bg-gradient-to-b from-[#1D6BFF] to-[#0044CC] hover:brightness-110 text-white border-[0.16em] border-[#FACC15] shadow-[0_0.25em_0_#002280] font-cartoon font-bold transition-transform hover:scale-105 cursor-pointer"
          style={{ fontSize: '1.14em', lineHeight: 1 }}
        >
          <span aria-hidden="true">🥋</span>
          <span>¡Imita las Poses!</span>
        </button>

        {/* Quick 1-click launch badge for the new AR Camera Blocks game */}
        <button
          type="button"
          onClick={() => {
            soundFx.playHit();
            onLaunchGame('ar-blocks');
          }}
          className="absolute left-[43.5%] bottom-[1.6%] z-10 inline-flex items-center gap-[0.5em] px-[1.05em] py-[0.42em] rounded-full bg-gradient-to-b from-[#FF453A] to-[#C81E1E] hover:brightness-110 text-white border-[0.16em] border-[#FFFFFF] shadow-[0_0.25em_0_#7F1D1D] font-cartoon font-bold transition-transform hover:scale-105 cursor-pointer"
          style={{ fontSize: '1.14em', lineHeight: 1 }}
        >
          <span aria-hidden="true">🧱</span>
          <span>¡No Toques los Bloques!</span>
          <span className="px-[0.45em] py-[0.12em] rounded-full bg-[#FACC15] text-[#0F172A] text-[0.72em] font-extrabold">
            NUEVO
          </span>
        </button>
      </div>

      {/* AJUSTES MODAL (Código para el móvil + QR + Calibración + 1P/2P + Sonido + Más) */}
      {modal === 'settings' && (
        <div className="fixed inset-0 z-50 bg-slate-950/80 flex items-center justify-center p-4">
          <div className="bg-white text-slate-900 border-4 border-purple-500 rounded-[32px] p-6 sm:p-8 max-w-2xl w-full shadow-2xl space-y-5 max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-2xl bg-purple-600 text-white flex items-center justify-center">
                  <Settings className="w-6 h-6" />
                </div>
                <div>
                  <h2 className="font-display text-2xl font-extrabold text-slate-900">
                    Ajustes y Código Móvil
                  </h2>
                  <p className="text-xs text-slate-500 font-semibold">
                    Vincula tu móvil como cámara para jugar en la Smart TV ({transport === 'p2p' ? 'WebRTC P2P' : 'Wi-Fi WebSocket'})
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setModal('none')}
                aria-label="Cerrar ajustes"
                className="w-10 h-10 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-700 flex items-center justify-center cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Pairing Box */}
            <div className="bg-gradient-to-br from-purple-50 to-sky-50 border-2 border-purple-200 rounded-3xl p-5 flex flex-col sm:flex-row items-center gap-6">
              {qrDataUrl && (
                <div className="bg-white p-3 rounded-2xl border-2 border-slate-200 shrink-0 shadow-sm">
                  <img
                    src={qrDataUrl}
                    alt="Código QR para vincular el móvil"
                    className="w-36 h-36 block"
                  />
                </div>
              )}

              <div className="flex-1 text-center sm:text-left space-y-2">
                <div className="text-xs font-extrabold text-purple-700 uppercase tracking-wide">
                  Código de sala para el móvil
                </div>
                <div className="font-mono tabular-nums text-5xl sm:text-6xl font-extrabold tracking-widest text-purple-950">
                  {roomCode}
                </div>
                <p className="text-xs text-slate-600 leading-relaxed">
                  En tu móvil abre esta web en horizontal, pulsa <strong>Cámara Móvil</strong> e
                  introduce este código de 4 dígitos o escanea el QR.
                </p>

                <div className="pt-1 flex flex-wrap items-center justify-center sm:justify-start gap-2">
                  {presence.mobileConnected ? (
                    <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-100 text-emerald-800 text-xs font-extrabold">
                      <CheckCircle2 className="w-4 h-4" />
                      Móvil vinculado y listo
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-100 text-amber-800 text-xs font-extrabold">
                      <QrCode className="w-4 h-4" />
                      Esperando cámara del móvil...
                    </span>
                  )}

                  {presence.mobileConnected && (
                    <button
                      type="button"
                      onClick={onRecalibrateMobile}
                      className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-purple-600 hover:bg-purple-700 text-white text-xs font-bold cursor-pointer"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      Recalibrar móvil
                    </button>
                  )}
                </div>
              </div>
            </div>

            {mobileJoinUrl && (
              <div className="text-[11px] font-mono text-slate-500 bg-slate-100 border border-slate-200 rounded-xl px-3 py-2 break-all text-center">
                {mobileJoinUrl}
              </div>
            )}

            {/* Quick TV Options */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <button
                type="button"
                onClick={() => onPlayerCountChange(playerCount === 1 ? 2 : 1)}
                className="h-12 px-4 rounded-2xl border-2 border-slate-200 hover:border-blue-400 bg-slate-50 text-slate-800 font-bold text-sm inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                <Users className="w-4 h-4 text-blue-600" />
                {playerCount === 1 ? '1 Jugador (Solo)' : '2 Jugadores'}
              </button>

              <button
                type="button"
                onClick={onToggleMute}
                className="h-12 px-4 rounded-2xl border-2 border-slate-200 hover:border-purple-400 bg-slate-50 text-slate-800 font-bold text-sm inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                {muted ? (
                  <>
                    <VolumeX className="w-4 h-4 text-red-500" />
                    Sonido: Silencio
                  </>
                ) : (
                  <>
                    <Volume2 className="w-4 h-4 text-emerald-600" />
                    Sonido: Activado
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={onToggleFullscreen}
                className="h-12 px-4 rounded-2xl border-2 border-slate-200 hover:border-sky-400 bg-slate-50 text-slate-800 font-bold text-sm inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                {isFullscreen ? (
                  <>
                    <Minimize2 className="w-4 h-4 text-sky-600" />
                    Salir pantalla TV
                  </>
                ) : (
                  <>
                    <Maximize2 className="w-4 h-4 text-sky-600" />
                    Pantalla completa
                  </>
                )}
              </button>
            </div>

            <div className="flex items-center justify-between gap-3 pt-1">
              <button
                type="button"
                onClick={onBackHome}
                className="h-11 px-4 rounded-2xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-sm cursor-pointer"
              >
                Cambiar modo (Inicio)
              </button>
              <button
                type="button"
                onClick={() => setModal('none')}
                className="h-11 px-6 rounded-2xl bg-purple-600 hover:bg-purple-700 text-white font-display font-extrabold text-sm cursor-pointer"
              >
                ¡Listo para jugar!
              </button>
            </div>
          </div>
        </div>
      )}

      {/* RÉCORDS MODAL */}
      {modal === 'records' && (
        <div className="fixed inset-0 z-50 bg-slate-950/80 flex items-center justify-center p-4">
          <div className="bg-white text-slate-900 border-4 border-emerald-500 rounded-[32px] p-6 sm:p-8 max-w-xl w-full shadow-2xl space-y-5 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-2xl bg-emerald-600 text-white flex items-center justify-center">
                  <BarChart3 className="w-6 h-6" />
                </div>
                <div>
                  <h2 className="font-display text-2xl font-extrabold text-slate-900">
                    Récords de Moko
                  </h2>
                  <p className="text-xs text-slate-500 font-semibold">
                    Total acumulado: {progress.totalPointsEarned} pts en {progress.totalGamesPlayed} partidas
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setModal('none')}
                aria-label="Cerrar récords"
                className="w-10 h-10 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-700 flex items-center justify-center cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-2.5">
              {(Object.keys(MOKO_GAME_LABELS) as GameId[]).map((gId) => {
                const meta = MOKO_GAME_LABELS[gId];
                const rec = progress.records[gId];
                return (
                  <div
                    key={gId}
                    className="flex items-center justify-between gap-3 bg-slate-50 border border-slate-200 rounded-2xl px-4 py-3"
                  >
                    <div>
                      <div className="font-display font-bold text-slate-900 text-sm">
                        {meta.title}
                      </div>
                      <div className="text-xs text-slate-500">
                        {rec ? `${rec.plays} partidas · Última: ${rec.lastScore} ${meta.unit}` : 'Sin partidas aún'}
                      </div>
                    </div>
                    <div className="text-right">
                      <span className="font-mono tabular-nums font-extrabold text-lg text-emerald-700">
                        {rec ? rec.bestScore : 0}
                      </span>
                      <span className="text-xs text-slate-500 ml-1">{meta.unit}</span>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="flex items-center justify-between pt-2">
              <button
                type="button"
                onClick={() => setProgress(clearMokoProgress())}
                className="h-10 px-3 rounded-xl text-xs font-bold text-red-600 hover:bg-red-50 inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Trash2 className="w-4 h-4" />
                Reiniciar récords
              </button>
              <button
                type="button"
                onClick={() => setModal('none')}
                className="h-11 px-6 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white font-display font-extrabold text-sm cursor-pointer"
              >
                Cerrar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* LOGROS MODAL */}
      {modal === 'achievements' && (
        <div className="fixed inset-0 z-50 bg-slate-950/80 flex items-center justify-center p-4">
          <div className="bg-white text-slate-900 border-4 border-orange-500 rounded-[32px] p-6 sm:p-8 max-w-2xl w-full shadow-2xl space-y-5 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-2xl bg-orange-500 text-white flex items-center justify-center">
                  <Star className="w-6 h-6 fill-white" />
                </div>
                <div>
                  <h2 className="font-display text-2xl font-extrabold text-slate-900">
                    Logros de Moko
                  </h2>
                  <p className="text-xs text-slate-500 font-semibold">
                    {unlockedCount} de {MOKO_ACHIEVEMENTS.length} medallas conseguidas
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setModal('none')}
                aria-label="Cerrar logros"
                className="w-10 h-10 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-700 flex items-center justify-center cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {MOKO_ACHIEVEMENTS.map((ach) => {
                const unlocked = progress.unlockedAchievementIds.includes(ach.id);
                return (
                  <div
                    key={ach.id}
                    className={`rounded-2xl border-2 p-4 flex items-start gap-3 ${
                      unlocked
                        ? 'bg-amber-50 border-amber-400'
                        : 'bg-slate-50 border-slate-200 opacity-75'
                    }`}
                  >
                    <div
                      className="w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 text-white font-bold"
                      style={{
                        backgroundColor: unlocked ? ach.badgeColor : '#94A3B8',
                      }}
                    >
                      <Star className={`w-6 h-6 ${unlocked ? 'fill-white' : ''}`} />
                    </div>
                    <div className="min-w-0">
                      <div className="font-display font-extrabold text-sm text-slate-900">
                        {ach.title}
                      </div>
                      <p className="text-xs text-slate-600 mt-0.5 leading-snug">
                        {ach.description}
                      </p>
                      <div className="mt-1.5 text-[11px] font-extrabold">
                        {unlocked ? (
                          <span className="text-emerald-700">Desbloqueado ✅</span>
                        ) : (
                          <span className="text-slate-500">Meta: {ach.targetText}</span>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setModal('none')}
                className="h-11 px-6 rounded-2xl bg-orange-500 hover:bg-orange-600 text-white font-display font-extrabold text-sm cursor-pointer"
              >
                Cerrar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* CAZAFRUTAS 2D / 3D PICKER MODAL */}
      {modal === 'fruit-picker' && (
        <div className="fixed inset-0 z-50 bg-slate-950/80 flex items-center justify-center p-4">
          <div className="bg-[#FFFDF5] text-slate-900 border-4 border-[#0044CC] rounded-[32px] p-6 sm:p-8 max-w-xl w-full shadow-[0_12px_0_#002B80] space-y-5">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-2xl sm:text-3xl font-extrabold text-slate-900">
                  🍎 Elige Cazafrutas
                </h2>
                <p className="text-xs sm:text-sm text-slate-600 font-semibold mt-0.5">
                  Dos versiones completas para jugar frente a la cámara
                </p>
              </div>
              <button
                type="button"
                onClick={() => setModal('none')}
                aria-label="Cerrar selector de Cazafrutas"
                className="w-10 h-10 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-700 flex items-center justify-center cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <button
                type="button"
                onClick={() => {
                  setModal('none');
                  onLaunchGame('fruit-catcher');
                }}
                className="text-left rounded-3xl border-4 border-[#0044CC] bg-gradient-to-b from-sky-100 to-lime-100 hover:brightness-105 p-5 shadow-[0_6px_0_#002B80] transition-transform hover:scale-[1.02] cursor-pointer space-y-2"
              >
                <span className="inline-block px-2.5 py-0.5 rounded-full bg-[#0055FF] text-white text-[11px] font-extrabold">
                  2D CARTOON
                </span>
                <div className="font-display text-xl font-extrabold text-slate-900">
                  Cazafrutas 2D
                </div>
                <p className="text-xs text-slate-700 leading-relaxed">
                  Mismo diseño colorido y personajes animados que Concurso de Saltos 2D.
                </p>
                <div className="pt-1 font-display font-extrabold text-sm text-[#0044CC]">
                  Jugar en 2D →
                </div>
              </button>

              <button
                type="button"
                onClick={() => {
                  setModal('none');
                  onLaunchGame('fruit-catcher-3d');
                }}
                className="text-left rounded-3xl border-4 border-red-500 bg-gradient-to-b from-amber-100 to-rose-100 hover:brightness-105 p-5 shadow-[0_6px_0_#991B1B] transition-transform hover:scale-[1.02] cursor-pointer space-y-2"
              >
                <span className="inline-block px-2.5 py-0.5 rounded-full bg-[#F03A17] text-white text-[11px] font-extrabold">
                  3D WEBGL
                </span>
                <div className="font-display text-xl font-extrabold text-slate-900">
                  Cazafrutas 3D
                </div>
                <p className="text-xs text-slate-700 leading-relaxed">
                  Escenario 3D en el prado con frutas volumétricas al estilo Speed Run 3D.
                </p>
                <div className="pt-1 font-display font-extrabold text-sm text-[#DC2626]">
                  Jugar en 3D →
                </div>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
