import { useCallback, useEffect, useRef, useState } from 'react';

export type VoiceActionId =
  | 'EXIT_TO_MENU'
  | 'PAUSE_GAME'
  | 'RESUME_GAME'
  | 'START_GAME'
  | 'PLAY_AGAIN_YES'
  | 'PLAY_AGAIN_NO';

interface VoiceCommandRule {
  action: VoiceActionId;
  label: string;
  phrases?: string[];
  regex?: RegExp;
  onlyWhenReady?: boolean;
  onlyWhenFinished?: boolean;
}

export const VOICE_COMMAND_RULES: VoiceCommandRule[] = [
  {
    action: 'EXIT_TO_MENU',
    label: 'Salir del juego',
    phrases: ['salir del juego', 'salir de juego', 'salir al menu', 'volver al menu'],
  },
  {
    action: 'RESUME_GAME',
    label: 'Seguir jugando',
    phrases: [
      'seguir jugando',
      'sigue jugando',
      'continuar jugando',
      'reanudar',
      'quitar pausa',
      'quita la pausa',
    ],
  },
  {
    action: 'PAUSE_GAME',
    label: 'Pausa',
    phrases: ['pausa', 'pausar', 'en pausa', 'pon pausa'],
  },
  {
    action: 'START_GAME',
    label: 'Jugar',
    regex: /\b(jugar|juega|a jugar|empezar|comenzar|iniciar|start|play)\b/,
    onlyWhenReady: true,
  },
  {
    action: 'PLAY_AGAIN_YES',
    label: 'Sí, jugar otra vez',
    regex: /\b(si+|yes|claro|vale|ok|okey|otra vez|jugar otra vez|repetir|venga|dale|volver a jugar)\b/,
    onlyWhenFinished: true,
  },
  {
    action: 'PLAY_AGAIN_NO',
    label: 'No, volver al menú',
    regex: /\b(no|no gracias|salir|menu|volver|terminar)\b/,
    onlyWhenFinished: true,
  },
];

function normalizeSpeech(input: string): string {
  return input
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  length: number;
  [index: number]: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: SpeechRecognitionResultLike;
  };
}

interface SpeechRecognitionErrorEventLike {
  error: string;
}

interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onstart: (() => void) | null;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

interface UseMobileVoiceCommandsOptions {
  active: boolean;
  allowReadyStart?: boolean;
  allowFinishReply?: boolean;
  onAction: (action: VoiceActionId) => void;
}

export function useMobileVoiceCommands({
  active,
  allowReadyStart = false,
  allowFinishReply = false,
  onAction,
}: UseMobileVoiceCommandsOptions) {
  const isSupported = getSpeechRecognitionCtor() !== null;
  const [enabled, setEnabled] = useState(true);
  const [listening, setListening] = useState(false);
  const [lastHeardText, setLastHeardText] = useState<string>('');
  const [lastMatchedLabel, setLastMatchedLabel] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const onActionRef = useRef(onAction);
  onActionRef.current = onAction;
  const allowReadyStartRef = useRef(allowReadyStart);
  allowReadyStartRef.current = allowReadyStart;
  const allowFinishReplyRef = useRef(allowFinishReply);
  allowFinishReplyRef.current = allowFinishReply;
  const lastFiredAtRef = useRef<Record<string, number>>({});
  const matchClearTimerRef = useRef<number | null>(null);
  const ensureWakeRef = useRef<() => void>(() => {});

  const triggerMatchedRule = useCallback((rule: VoiceCommandRule) => {
    const now = Date.now();
    const prev = lastFiredAtRef.current[rule.action] ?? 0;
    if (now - prev < 1500) return;
    lastFiredAtRef.current[rule.action] = now;
    setLastMatchedLabel(rule.label);
    if (matchClearTimerRef.current !== null) {
      window.clearTimeout(matchClearTimerRef.current);
    }
    matchClearTimerRef.current = window.setTimeout(() => {
      setLastMatchedLabel(null);
    }, 2200);
    onActionRef.current(rule.action);
  }, []);

  useEffect(() => {
    if (!active || !enabled) {
      setListening(false);
      return;
    }

    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      setError('Tu navegador no soporta comandos de voz.');
      return;
    }

    let disposed = false;
    let restartTimer: number | null = null;
    let recognition: SpeechRecognitionLike | null = null;
    let blockedByPerm = false;
    let isRecognizing = false;

    const scheduleRestart = (delayMs: number) => {
      if (disposed || blockedByPerm || restartTimer !== null) return;
      restartTimer = window.setTimeout(() => {
        restartTimer = null;
        startRecognizer();
      }, delayMs);
    };

    const startRecognizer = () => {
      if (disposed || blockedByPerm || isRecognizing) return;
      try {
        const rec = new Ctor();
        recognition = rec;
        rec.lang = 'es-ES';
        rec.continuous = true;
        rec.interimResults = true;
        rec.maxAlternatives = 3;

        rec.onstart = () => {
          if (disposed || recognition !== rec) return;
          isRecognizing = true;
          setListening(true);
          setError(null);
        };

        rec.onresult = (event) => {
          if (disposed || recognition !== rec) return;
          for (let i = event.resultIndex; i < event.results.length; i++) {
            const res = event.results[i];
            const altCount = Math.min(3, res.length || 1);

            for (let alt = 0; alt < altCount; alt++) {
              const transcript = res[alt]?.transcript ?? '';
              const norm = normalizeSpeech(transcript);
              if (!norm) continue;

              if (alt === 0) {
                setLastHeardText(transcript.trim());
              }

              let matchedAny = false;
              for (const rule of VOICE_COMMAND_RULES) {
                if (rule.onlyWhenReady && !allowReadyStartRef.current) continue;
                if (rule.onlyWhenFinished && !allowFinishReplyRef.current) continue;
                const matched = rule.regex
                  ? rule.regex.test(norm)
                  : Boolean(rule.phrases?.some((p) => norm.includes(p)));
                if (matched) {
                  triggerMatchedRule(rule);
                  matchedAny = true;
                  break;
                }
              }
              if (matchedAny) break;
            }
          }
        };

        rec.onerror = (ev) => {
          if (disposed || recognition !== rec) return;
          isRecognizing = false;
          setListening(false);
          if (ev.error === 'not-allowed' || ev.error === 'service-not-allowed') {
            blockedByPerm = true;
            setError('Permiso de micrófono denegado para comandos de voz.');
          } else if (ev.error === 'audio-capture') {
            setError('No se detectó micrófono disponible.');
            scheduleRestart(1200);
          } else if (ev.error === 'network') {
            scheduleRestart(900);
          }
        };

        rec.onend = () => {
          if (disposed || recognition !== rec) return;
          isRecognizing = false;
          setListening(false);
          if (!blockedByPerm) {
            scheduleRestart(260);
          }
        };

        rec.start();
      } catch {
        isRecognizing = false;
        setListening(false);
        scheduleRestart(900);
      }
    };

    const handleUserGestureRetry = () => {
      if (disposed) return;
      if (blockedByPerm) {
        blockedByPerm = false;
        setError(null);
      }
      if (!isRecognizing) {
        scheduleRestart(80);
      }
    };

    ensureWakeRef.current = () => {
      if (!disposed && !blockedByPerm && !isRecognizing) {
        scheduleRestart(60);
      }
    };

    // Keep Chrome Android SpeechRecognition alive across long rounds & finish transitions
    const watchdogId = window.setInterval(() => {
      if (!disposed && !blockedByPerm && !isRecognizing && restartTimer === null) {
        startRecognizer();
      }
    }, 2400);

    window.addEventListener('pointerdown', handleUserGestureRetry, { passive: true });
    startRecognizer();

    return () => {
      disposed = true;
      ensureWakeRef.current = () => {};
      window.clearInterval(watchdogId);
      window.removeEventListener('pointerdown', handleUserGestureRetry);
      if (restartTimer !== null) window.clearTimeout(restartTimer);
      if (matchClearTimerRef.current !== null) {
        window.clearTimeout(matchClearTimerRef.current);
      }
      try {
        recognition?.abort();
      } catch {
        // Ignore cleanup abort errors
      }
      recognition = null;
      setListening(false);
    };
  }, [active, enabled, triggerMatchedRule]);

  // Wake recognizer immediately when game enters READY or FINISHED states
  useEffect(() => {
    if (active && enabled && (allowReadyStart || allowFinishReply)) {
      ensureWakeRef.current();
    }
  }, [active, enabled, allowReadyStart, allowFinishReply]);

  const toggleEnabled = useCallback(() => {
    setError(null);
    setEnabled((v) => !v);
  }, []);

  return {
    isSupported,
    enabled,
    listening,
    lastHeardText,
    lastMatchedLabel,
    error,
    toggleEnabled,
  };
}
