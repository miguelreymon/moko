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
    phrases: ['seguir jugando', 'sigue jugando', 'continuar jugando', 'reanudar', 'quitar pausa', 'quita la pausa'],
  },
  {
    action: 'PAUSE_GAME',
    label: 'Pausa',
    phrases: ['pausa', 'pausar', 'en pausa', 'pon pausa'],
  },
  {
    action: 'START_GAME',
    label: 'Jugar',
    regex: /\b(jugar|juega|a jugar|empezar|comenzar|iniciar)\b/,
    onlyWhenReady: true,
  },
  {
    action: 'PLAY_AGAIN_YES',
    label: 'Sí, jugar otra vez',
    regex: /\b(si|claro|vale|otra vez|jugar otra vez|repetir|venga|dale)\b/,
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

    const startRecognizer = () => {
      if (disposed || blockedByPerm) return;
      try {
        recognition = new Ctor();
        recognition.lang = 'es-ES';
        recognition.continuous = true;
        recognition.interimResults = true;
        recognition.maxAlternatives = 1;

        recognition.onstart = () => {
          if (!disposed) {
            setListening(true);
            setError(null);
          }
        };

        recognition.onresult = (event) => {
          if (disposed) return;
          for (let i = event.resultIndex; i < event.results.length; i++) {
            const res = event.results[i];
            const transcript = res[0]?.transcript ?? '';
            const norm = normalizeSpeech(transcript);
            if (!norm) continue;

            setLastHeardText(transcript.trim());

            for (const rule of VOICE_COMMAND_RULES) {
              if (rule.onlyWhenReady && !allowReadyStartRef.current) continue;
              if (rule.onlyWhenFinished && !allowFinishReplyRef.current) continue;
              const matched = rule.regex
                ? rule.regex.test(norm)
                : Boolean(rule.phrases?.some((p) => norm.includes(p)));
              if (matched) {
                triggerMatchedRule(rule);
                break;
              }
            }
          }
        };

        recognition.onerror = (ev) => {
          if (disposed) return;
          if (ev.error === 'not-allowed' || ev.error === 'service-not-allowed') {
            blockedByPerm = true;
            setListening(false);
            setError('Permiso de micrófono denegado para comandos de voz.');
          } else if (ev.error === 'audio-capture') {
            setListening(false);
            setError('No se detectó micrófono disponible.');
          }
        };

        recognition.onend = () => {
          if (disposed) return;
          setListening(false);
          if (!blockedByPerm) {
            restartTimer = window.setTimeout(() => {
              startRecognizer();
            }, 350);
          }
        };

        recognition.start();
      } catch {
        setListening(false);
        if (!disposed && !blockedByPerm) {
          restartTimer = window.setTimeout(() => {
            startRecognizer();
          }, 1000);
        }
      }
    };

    startRecognizer();

    return () => {
      disposed = true;
      if (restartTimer !== null) window.clearTimeout(restartTimer);
      if (matchClearTimerRef.current !== null) {
        window.clearTimeout(matchClearTimerRef.current);
      }
      try {
        recognition?.abort();
      } catch {
        // Ignore cleanup abort errors
      }
      setListening(false);
    };
  }, [active, enabled, triggerMatchedRule]);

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
