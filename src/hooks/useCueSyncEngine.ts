import { useCallback, useEffect, useRef, useState } from 'react';
import { soundFx } from '../audio/soundEffects';
import type { YTPlayerInstance } from '../utils/youtube';
import type {
  CueRuntimeStatus,
  TelemetryPacket,
  VideoCue,
} from '../types/game';
import { liveTelemetryBus } from '../utils/telemetryBus';

export interface FeedbackBanner {
  text: string;
  subtext?: string;
  tone: 'hit' | 'resume' | 'skip';
}

export interface CueSyncState {
  currentMs: number;
  score: number;
  streak: number;
  cueStatuses: Record<string, CueRuntimeStatus>;
  upcomingCue: { cue: VideoCue; remainingMs: number } | null;
  waitingCue: VideoCue | null;
  feedbackBanner: FeedbackBanner | null;
  completedCount: number;
  totalCount: number;
  skipWaitingCue: () => void;
  resetProgress: () => void;
}

const UPCOMING_LEAD_MS = 1100;
const HIT_LATE_WINDOW_MS = 1100;
const PAUSE_TRIGGER_DELAY_MS = 700;

export function useCueSyncEngine(options: {
  playerRef: React.RefObject<YTPlayerInstance | null>;
  cues: VideoCue[];
  telemetry: TelemetryPacket | null;
  isPlaying: boolean;
}): CueSyncState {
  const { playerRef, cues, telemetry, isPlaying } = options;

  const [currentMs, setCurrentMs] = useState(0);
  const [score, setScore] = useState(0);
  const [streak, setStreak] = useState(0);
  const [cueStatuses, setCueStatuses] = useState<Record<string, CueRuntimeStatus>>({});
  const [upcomingCue, setUpcomingCue] = useState<{
    cue: VideoCue;
    remainingMs: number;
  } | null>(null);
  const [waitingCue, setWaitingCue] = useState<VideoCue | null>(null);
  const [feedbackBanner, setFeedbackBanner] = useState<FeedbackBanner | null>(null);

  const telemetryRef = useRef<TelemetryPacket | null>(
    telemetry ?? liveTelemetryBus.getLatest(1),
  );
  if (telemetry) {
    telemetryRef.current = telemetry;
  }

  useEffect(() => {
    return liveTelemetryBus.subscribeTelemetry((pkt) => {
      if (pkt.playerSlot !== 2) {
        telemetryRef.current = pkt;
      }
    });
  }, []);

  const cuesRef = useRef<VideoCue[]>(cues);
  cuesRef.current = cues;

  const statusesRef = useRef<Record<string, CueRuntimeStatus>>({});
  const waitingCueRef = useRef<VideoCue | null>(null);
  const streakRef = useRef(0);
  const announcedCueIdsRef = useRef<Set<string>>(new Set());
  const feedbackTimerRef = useRef<number | null>(null);
  const lastTimeMsRef = useRef(0);

  const showFeedback = useCallback((banner: FeedbackBanner, durationMs = 1250) => {
    if (feedbackTimerRef.current !== null) {
      window.clearTimeout(feedbackTimerRef.current);
    }
    setFeedbackBanner(banner);
    feedbackTimerRef.current = window.setTimeout(() => {
      setFeedbackBanner(null);
      feedbackTimerRef.current = null;
    }, durationMs);
  }, []);

  const resetProgress = useCallback(() => {
    statusesRef.current = {};
    waitingCueRef.current = null;
    streakRef.current = 0;
    announcedCueIdsRef.current.clear();
    lastTimeMsRef.current = 0;
    setCueStatuses({});
    setWaitingCue(null);
    setUpcomingCue(null);
    setScore(0);
    setStreak(0);
    setFeedbackBanner(null);
  }, []);

  const skipWaitingCue = useCallback(() => {
    const active = waitingCueRef.current;
    if (!active) return;
    statusesRef.current = { ...statusesRef.current, [active.id]: 'skipped' };
    setCueStatuses({ ...statusesRef.current });
    waitingCueRef.current = null;
    setWaitingCue(null);
    streakRef.current = 0;
    setStreak(0);
    showFeedback({ text: 'Reto saltado', tone: 'skip' }, 900);
    playerRef.current?.playVideo();
  }, [playerRef, showFeedback]);

  // Prune statuses when cue list changes dramatically (e.g. new video loaded)
  useEffect(() => {
    const validIds = new Set(cues.map((c) => c.id));
    let changed = false;
    const next: Record<string, CueRuntimeStatus> = {};
    for (const [id, st] of Object.entries(statusesRef.current)) {
      if (validIds.has(id)) {
        next[id] = st;
      } else {
        changed = true;
      }
    }
    if (changed) {
      statusesRef.current = next;
      setCueStatuses(next);
    }
  }, [cues]);

  // 50ms precision synchronization loop
  useEffect(() => {
    const intervalId = window.setInterval(() => {
      const player = playerRef.current;
      if (!player) return;

      let timeMs = lastTimeMsRef.current;
      try {
        const secs = player.getCurrentTime();
        if (Number.isFinite(secs)) {
          timeMs = Math.round(secs * 1000);
        }
      } catch {
        return;
      }

      // If user manually scrubbed backwards significantly, reset cues ahead of playhead
      if (timeMs < lastTimeMsRef.current - 2500) {
        const updated: Record<string, CueRuntimeStatus> = { ...statusesRef.current };
        let scrubbedReset = false;
        for (const cue of cuesRef.current) {
          if (cue.triggerMs > timeMs + 1500 && updated[cue.id]) {
            delete updated[cue.id];
            announcedCueIdsRef.current.delete(cue.id);
            scrubbedReset = true;
          }
        }
        if (scrubbedReset) {
          statusesRef.current = updated;
          setCueStatuses(updated);
          if (waitingCueRef.current && waitingCueRef.current.triggerMs > timeMs + 1500) {
            waitingCueRef.current = null;
            setWaitingCue(null);
          }
        }
      }

      lastTimeMsRef.current = timeMs;
      setCurrentMs(timeMs);

      const currentTelemetry = telemetryRef.current;
      const isActionMatched = (action: VideoCue['action']) =>
        Boolean(
          currentTelemetry &&
            currentTelemetry.calibrated &&
            currentTelemetry.activeActions.includes(action),
        );

      // Case 1: Video is paused waiting for child to perform the missed move
      if (waitingCueRef.current) {
        const pendingWait = waitingCueRef.current;
        if (isActionMatched(pendingWait.action)) {
          statusesRef.current = {
            ...statusesRef.current,
            [pendingWait.id]: 'completed',
          };
          setCueStatuses({ ...statusesRef.current });
          waitingCueRef.current = null;
          setWaitingCue(null);
          setUpcomingCue(null);
          setScore((prev) => prev + 50);
          soundFx.playResumeSuccess();
          showFeedback(
            { text: '¡GENIAL! ▶ CONTINÚA', subtext: '+50 pts', tone: 'resume' },
            1350,
          );
          player.playVideo();
        }
        return;
      }

      if (!isPlaying) {
        return;
      }

      // Case 2: Inspect pending cues during active playback
      const sorted = cuesRef.current;
      let nextUpcoming: { cue: VideoCue; remainingMs: number } | null = null;

      for (const cue of sorted) {
        const st = statusesRef.current[cue.id] ?? 'pending';
        if (st !== 'pending') continue;

        const inHitWindow =
          timeMs >= cue.triggerMs - UPCOMING_LEAD_MS &&
          timeMs <= cue.triggerMs + HIT_LATE_WINDOW_MS;

        // Clean hit without pausing video
        if (inHitWindow && isActionMatched(cue.action)) {
          statusesRef.current = { ...statusesRef.current, [cue.id]: 'completed' };
          setCueStatuses({ ...statusesRef.current });
          const nextStreak = streakRef.current + 1;
          streakRef.current = nextStreak;
          setStreak(nextStreak);
          const earned = 100 + (nextStreak - 1) * 25;
          setScore((prev) => prev + earned);
          setUpcomingCue(null);
          soundFx.playHit();
          showFeedback(
            {
              text: '¡CLAVADO!',
              subtext: `+${earned} pts · Racha x${nextStreak}`,
              tone: 'hit',
            },
            1200,
          );
          return;
        }

        // Missed cue past +700ms -> pause video and wait for child
        if (timeMs >= cue.triggerMs + PAUSE_TRIGGER_DELAY_MS) {
          waitingCueRef.current = cue;
          setWaitingCue(cue);
          setUpcomingCue(null);
          streakRef.current = 0;
          setStreak(0);
          soundFx.playPausePrompt();
          player.pauseVideo();
          return;
        }

        // Upcoming warning ~1.1s before triggerMs
        if (
          timeMs >= cue.triggerMs - UPCOMING_LEAD_MS &&
          timeMs < cue.triggerMs + PAUSE_TRIGGER_DELAY_MS
        ) {
          nextUpcoming = {
            cue,
            remainingMs: Math.max(0, cue.triggerMs - timeMs),
          };
          if (!announcedCueIdsRef.current.has(cue.id)) {
            announcedCueIdsRef.current.add(cue.id);
            soundFx.playUpcoming();
          }
          break;
        }
      }

      setUpcomingCue(nextUpcoming);
    }, 50);

    return () => {
      window.clearInterval(intervalId);
    };
  }, [isPlaying, playerRef, showFeedback]);

  useEffect(() => {
    return () => {
      if (feedbackTimerRef.current !== null) {
        window.clearTimeout(feedbackTimerRef.current);
      }
    };
  }, []);

  const completedCount = cues.filter(
    (c) => cueStatuses[c.id] === 'completed',
  ).length;

  return {
    currentMs,
    score,
    streak,
    cueStatuses,
    upcomingCue,
    waitingCue,
    feedbackBanner,
    completedCount,
    totalCount: cues.length,
    skipWaitingCue,
    resetProgress,
  };
}
