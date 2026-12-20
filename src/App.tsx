import { Suspense } from 'react';
import { MokoLoadingScreen } from './components/MokoLoadingScreen';
import type { GameId } from './types/game';
import { lazyWithRetry } from './utils/lazyWithRetry';
import {
  buildTvUrl,
  cleanNavigateTo,
  getStoredMuted,
  getStoredPlayerCount,
  getStoredRoomCode,
} from './utils/memoryCleanup';

const TvScreenMode = lazyWithRetry(() =>
  import('./components/TvScreenMode').then((m) => ({ default: m.TvScreenMode })),
);
const MobileControllerMode = lazyWithRetry(() =>
  import('./components/MobileControllerMode').then((m) => ({ default: m.MobileControllerMode })),
);
const SingleScreenMode = lazyWithRetry(() =>
  import('./components/SingleScreenMode').then((m) => ({ default: m.SingleScreenMode })),
);

type AppMode = 'tv' | 'mobile' | 'single';

function readInitialRoute(): {
  mode: AppMode;
  room: string;
  game: GameId;
  tvView: 'menu' | 'playing';
  players: 1 | 2;
  muted: boolean;
} {
  if (typeof window === 'undefined') {
    return {
      mode: 'tv',
      room: '',
      game: 'speed-run-3d',
      tvView: 'menu',
      players: 1,
      muted: false,
    };
  }
  const params = new URLSearchParams(window.location.search);
  const m = params.get('mode');
  const room = params.get('room') ?? getStoredRoomCode();
  const tvView = params.get('view') === 'play' ? 'playing' : 'menu';
  const players: 1 | 2 =
    params.get('players') === '2'
      ? 2
      : params.get('players') === '1'
        ? 1
        : getStoredPlayerCount();
  const muted =
    params.get('muted') === '1'
      ? true
      : params.get('muted') === '0'
        ? false
        : getStoredMuted();
  const g = params.get('game');
  const game: GameId =
    g === 'youtube-runner'
      ? 'youtube-runner'
      : g === 'cartoon-jump'
        ? 'cartoon-jump'
        : g === 'floor-is-lava-3d'
          ? 'floor-is-lava-3d'
          : g === 'fruit-catcher'
            ? 'fruit-catcher'
            : g === 'fruit-catcher-3d'
              ? 'fruit-catcher-3d'
              : g === 'fruit-saber'
                ? 'fruit-saber'
                : g === 'fruit-saber-libre'
                  ? 'fruit-saber-libre'
                  : g === 'super-goalkeeper'
                ? 'super-goalkeeper'
                : g === 'super-goalkeeper-2d'
                  ? 'super-goalkeeper-2d'
                  : g === 'super-goalkeeper-strikers'
                    ? 'super-goalkeeper-strikers'
                    : g === 'moko-basket'
                      ? 'moko-basket'
                      : g === 'moko-laberinto'
                        ? 'moko-laberinto'
                        : g === 'topo-loco'
                  ? 'topo-loco'
                  : g === 'limpia-pantalla'
                    ? 'limpia-pantalla'
                    : g === 'dont-get-caught'
                    ? 'dont-get-caught'
                    : g === 'moko-dance'
                      ? 'moko-dance'
                      : g === 'moko-disco'
                        ? 'moko-disco'
                        : g === 'moko-remo'
                          ? 'moko-remo'
                          : g === 'espejo-loco'
                            ? 'espejo-loco'
                            : g === 'tournaments'
                        ? 'tournaments'
                        : g === 'speed-run-3d'
                          ? 'speed-run-3d'
                          : g === 'wild-west-run-3d'
                            ? 'wild-west-run-3d'
                            : g === 'speed-run-ciudad'
                              ? 'speed-run-ciudad'
                            : g === 'action-fit-city'
                              ? 'action-fit-city'
                              : g === 'circus-run-3d'
                                ? 'circus-run-3d'
                                : g === 'circus-bizarre-3d'
                                  ? 'circus-bizarre-3d'
                                  : g === 'huida-jurasica'
                            ? 'huida-jurasica'
                            : g === 'huida-jurasica-jungla'
                              ? 'huida-jurasica-jungla'
                              : g === 'pose-dojo-3d'
                            ? 'pose-dojo-3d'
                            : g === 'pose-dojo-2d'
                              ? 'pose-dojo-2d'
                              : g === 'ar-blocks'
                              ? 'ar-blocks'
                              : g === 'jump-contest'
                                ? 'jump-contest'
                                : g === 'monky-jump'
                                  ? 'monky-jump'
                                  : 'speed-run-3d';
  if (m === 'mobile' || m === 'single') {
    return { mode: m, room, game, tvView, players, muted };
  }
  return { mode: 'tv', room, game, tvView, players, muted };
}

export default function App() {
  const initial = readInitialRoute();

  const goMenu = () => {
    cleanNavigateTo(
      buildTvUrl({
        view: 'menu',
        room: initial.room,
        playerCount: initial.players,
        muted: initial.muted,
      }),
    );
  };

  const suspenseFallback = <MokoLoadingScreen />;

  if (initial.mode === 'mobile') {
    return (
      <Suspense fallback={suspenseFallback}>
        <MobileControllerMode initialRoomCode={initial.room} onBack={goMenu} />
      </Suspense>
    );
  }

  if (initial.mode === 'single') {
    return (
      <Suspense fallback={suspenseFallback}>
        <SingleScreenMode
          initialGame={initial.game}
          initialPlayers={initial.players}
          initialMuted={initial.muted}
          onBack={goMenu}
        />
      </Suspense>
    );
  }

  return (
    <Suspense fallback={suspenseFallback}>
      <TvScreenMode
        initialGame={initial.game}
        initialRoom={initial.room}
        initialPlayers={initial.players}
        initialMuted={initial.muted}
        startInMenu={initial.tvView !== 'playing'}
        onBack={goMenu}
      />
    </Suspense>
  );
}
