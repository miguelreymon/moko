import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, Play } from 'lucide-react';
import { loadYouTubeIframeApi, type YTPlayerInstance } from '../utils/youtube';

interface YouTubePlayerBoxProps {
  videoId: string;
  playerRef: React.MutableRefObject<YTPlayerInstance | null>;
  onPlayingChange: (playing: boolean) => void;
  onDurationReady?: (durationMs: number) => void;
  className?: string;
}

export function YouTubePlayerBox({
  videoId,
  playerRef,
  onPlayingChange,
  onDurationReady,
  className = '',
}: YouTubePlayerBoxProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [embedError, setEmbedError] = useState<string | null>(null);
  const [isReady, setIsReady] = useState(false);

  const onPlayingChangeRef = useRef(onPlayingChange);
  onPlayingChangeRef.current = onPlayingChange;
  const onDurationReadyRef = useRef(onDurationReady);
  onDurationReadyRef.current = onDurationReady;

  useEffect(() => {
    let mounted = true;
    let createdPlayer: YTPlayerInstance | null = null;
    setEmbedError(null);
    setIsReady(false);

    loadYouTubeIframeApi().then(() => {
      if (!mounted || !containerRef.current || !window.YT?.Player) return;

      containerRef.current.innerHTML = '';
      const mountNode = document.createElement('div');
      mountNode.style.width = '100%';
      mountNode.style.height = '100%';
      containerRef.current.appendChild(mountNode);

      createdPlayer = new window.YT.Player(mountNode, {
        videoId,
        width: '100%',
        height: '100%',
        playerVars: {
          autoplay: 0,
          controls: 1,
          modestbranding: 1,
          rel: 0,
          playsinline: 1,
          enablejsapi: 1,
          origin: window.location.origin,
        },
        events: {
          onReady: (ev) => {
            if (!mounted) return;
            playerRef.current = ev.target;
            setIsReady(true);
            const dur = ev.target.getDuration();
            if (Number.isFinite(dur) && dur > 0) {
              onDurationReadyRef.current?.(Math.round(dur * 1000));
            }
          },
          onStateChange: (ev) => {
            if (!mounted) return;
            const playingState = window.YT?.PlayerState?.PLAYING ?? 1;
            onPlayingChangeRef.current(ev.data === playingState);
            if (ev.data === playingState) {
              const dur = ev.target.getDuration();
              if (Number.isFinite(dur) && dur > 0) {
                onDurationReadyRef.current?.(Math.round(dur * 1000));
              }
            }
          },
          onError: (ev) => {
            if (!mounted) return;
            const code = ev.data;
            if (code === 101 || code === 150) {
              setEmbedError(
                'El autor de este vídeo deshabilitó su reproducción embebida. Prueba otro enlace de YouTube o elige uno de los ejemplos.',
              );
            } else {
              setEmbedError(
                'No se pudo cargar este vídeo de YouTube. Comprueba la URL o prueba otro vídeo.',
              );
            }
            onPlayingChangeRef.current(false);
          },
        },
      });
    });

    return () => {
      mounted = false;
      onPlayingChangeRef.current(false);
      if (playerRef.current === createdPlayer) {
        playerRef.current = null;
      }
      try {
        createdPlayer?.destroy();
      } catch {
        // Ignore cleanup errors
      }
    };
  }, [videoId, playerRef]);

  return (
    <div className={`relative w-full h-full bg-black overflow-hidden ${className}`}>
      <div ref={containerRef} className="w-full h-full" />

      {!isReady && !embedError && (
        <div className="absolute inset-0 flex flex-col items-center justify-center bg-slate-950/90 text-slate-300 gap-3 pointer-events-none">
          <div className="w-12 h-12 rounded-2xl bg-slate-900 border border-slate-800 flex items-center justify-center">
            <Play className="w-5 h-5 text-emerald-400" />
          </div>
          <p className="text-sm font-medium">Cargando reproductor de YouTube...</p>
        </div>
      )}

      {embedError && (
        <div className="absolute inset-0 flex flex-col items-center justify-center bg-slate-950/95 p-6 text-center gap-3">
          <AlertTriangle className="w-10 h-10 text-amber-400" />
          <p className="text-base font-semibold text-white max-w-md">{embedError}</p>
        </div>
      )}
    </div>
  );
}
