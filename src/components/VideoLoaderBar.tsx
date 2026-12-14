import { useState } from 'react';
import { Loader2, Search, Youtube } from 'lucide-react';
import { PRESET_VIDEOS } from '../data/presets';
import type { AnalyzeYouTubeResponse } from '../types/game';
import { extractYouTubeIdClient, loadSavedCues } from '../utils/youtube';

interface VideoLoaderBarProps {
  activeVideoId: string;
  activeTitle: string;
  analysisSource: string;
  onSelectVideo: (data: AnalyzeYouTubeResponse) => void;
}

export function VideoLoaderBar({
  activeVideoId,
  activeTitle,
  analysisSource,
  onSelectVideo,
}: VideoLoaderBarProps) {
  const [urlInput, setUrlInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleLoadUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    const raw = urlInput.trim();
    if (!raw) return;

    const extracted = extractYouTubeIdClient(raw);
    if (!extracted) {
      setError('Pega una URL válida de YouTube (ej. youtube.com/watch?v=...)');
      return;
    }

    setError(null);
    setLoading(true);
    try {
      const res = await fetch('/api/analyze-youtube', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: raw }),
      });
      const json = (await res.json()) as AnalyzeYouTubeResponse & { error?: string };
      if (!res.ok) {
        throw new Error(json.error || 'No se pudo analizar el vídeo.');
      }

      const saved = loadSavedCues(json.videoId);
      onSelectVideo(saved ? { ...json, cues: saved } : json);
      setUrlInput('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error cargando el vídeo.');
    } finally {
      setLoading(false);
    }
  };

  const handlePickPreset = (presetIndex: number) => {
    const preset = PRESET_VIDEOS[presetIndex];
    if (!preset) return;
    setError(null);
    const saved = loadSavedCues(preset.videoId);
    onSelectVideo({
      videoId: preset.videoId,
      title: preset.title,
      author: 'Preset Brain Break',
      durationMs: preset.durationMs,
      hasTranscript: false,
      source: 'preset',
      cues: saved ?? preset.cues,
    });
  };

  return (
    <div className="bg-slate-900 border border-slate-800 rounded-2xl p-3.5 sm:p-4 space-y-3">
      <div className="flex flex-col lg:flex-row lg:items-center gap-3">
        <form onSubmit={handleLoadUrl} className="flex-1 flex items-center gap-2">
          <div className="relative flex-1">
            <Youtube className="w-4 h-4 text-rose-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={urlInput}
              onChange={(e) => setUrlInput(e.target.value)}
              placeholder="Pega cualquier URL de YouTube (Grinch Run, Mario Speedrun, Brain Break...)"
              className="w-full h-11 pl-10 pr-3 rounded-xl bg-slate-950 border border-slate-700 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-emerald-400"
            />
          </div>
          <button
            type="submit"
            disabled={loading}
            className="h-11 px-4 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-60 text-slate-950 font-semibold text-sm inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {loading ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Search className="w-4 h-4" />
            )}
            Cargar vídeo
          </button>
        </form>

        <div className="flex items-center gap-2 flex-wrap">
          {PRESET_VIDEOS.map((preset, idx) => {
            const isSelected = activeVideoId === preset.videoId;
            return (
              <button
                key={preset.videoId}
                type="button"
                onClick={() => handlePickPreset(idx)}
                className={`h-11 px-3.5 rounded-xl text-xs font-semibold border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  isSelected
                    ? 'bg-amber-400 text-slate-950 border-amber-300'
                    : 'bg-slate-800 hover:bg-slate-700 text-slate-200 border-slate-700'
                }`}
              >
                {preset.title.split(' — ')[0]}
              </button>
            );
          })}
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
        <div className="truncate max-w-full">
          <span className="text-slate-200 font-medium">{activeTitle}</span>
          <span className="mx-2" aria-hidden="true">·</span>
          <span>
            {analysisSource === 'anthropic'
              ? 'Retos detectados con Claude'
              : analysisSource === 'gemini'
                ? 'Retos detectados con Gemini'
                : analysisSource === 'transcript-parser'
                  ? 'Retos extraídos de subtítulos'
                  : 'Secuencia Brain Break lista'}
          </span>
        </div>
        {error && <span className="text-rose-400 font-medium">{error}</span>}
      </div>
    </div>
  );
}
