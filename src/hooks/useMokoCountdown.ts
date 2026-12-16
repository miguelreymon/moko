import { useCallback, useEffect, useRef, useState } from 'react';
import { soundFx } from '../audio/soundEffects';

interface UseMokoCountdownOptions {
  onComplete: () => void;
  externalPaused?: boolean;
  stepMs?: number;
}

export function useMokoCountdown({
  onComplete,
  externalPaused = false,
  stepMs = 850,
}: UseMokoCountdownOptions) {
  const [countdownSec, setCountdownSec] = useState<number | null>(null);
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;
  const pausedRef = useRef(externalPaused);
  pausedRef.current = externalPaused;

  const beginCountdown = useCallback(() => {
    setCountdownSec(3);
    soundFx.playCountdownTick();
  }, []);

  const cancelCountdown = useCallback(() => {
    setCountdownSec(null);
  }, []);

  useEffect(() => {
    if (countdownSec === null) return;
    if (externalPaused) return;

    const timer = window.setTimeout(() => {
      if (pausedRef.current) return;
      if (countdownSec > 1) {
        soundFx.playCountdownTick();
        setCountdownSec(countdownSec - 1);
      } else {
        setCountdownSec(null);
        soundFx.playResumeSuccess();
        onCompleteRef.current();
      }
    }, stepMs);

    return () => window.clearTimeout(timer);
  }, [countdownSec, externalPaused, stepMs]);

  return {
    countdownSec,
    isCountingDown: countdownSec !== null,
    beginCountdown,
    cancelCountdown,
  };
}
