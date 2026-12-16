import { useEffect, useRef } from 'react';
import type { RemoteCommand } from '../types/game';
import { remoteCommandBus } from '../utils/remoteCommandBus';

interface UseRemoteGameCommandsOptions {
  onStartGame?: () => void;
  onSetLevel?: (level: number) => void;
}

export function useRemoteGameCommands({
  onStartGame,
  onSetLevel,
}: UseRemoteGameCommandsOptions): void {
  const onStartRef = useRef(onStartGame);
  const onSetLevelRef = useRef(onSetLevel);
  onStartRef.current = onStartGame;
  onSetLevelRef.current = onSetLevel;

  useEffect(() => {
    return remoteCommandBus.subscribe((cmd: RemoteCommand) => {
      if (cmd.type === 'START_GAME') {
        onStartRef.current?.();
      } else if (cmd.type === 'SET_LEVEL') {
        onSetLevelRef.current?.(cmd.level);
      }
    });
  }, []);
}
