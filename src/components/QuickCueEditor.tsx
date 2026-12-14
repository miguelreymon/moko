import { Plus, RotateCcw, Trash2 } from 'lucide-react';
import {
  ACTION_META,
  type CueRuntimeStatus,
  type MotionAction,
  type VideoCue,
} from '../types/game';
import { formatMs } from '../utils/youtube';

interface QuickCueEditorProps {
  cues: VideoCue[];
  cueStatuses: Record<string, CueRuntimeStatus>;
  currentMs: number;
  onAddCueAtNow: (action: MotionAction) => void;
  onDeleteCue: (id: string) => void;
  onSeekTo: (ms: number) => void;
  onResetToAuto: () => void;
}

const QUICK_BUTTONS: Array<{ action: MotionAction; label: string }> = [
  { action: 'MOVE_LEFT', label: '+ Izq' },
  { action: 'MOVE_RIGHT', label: '+ Der' },
  { action: 'JUMP', label: '+ Salta' },
  { action: 'DUCK', label: '+ Agáchate' },
  { action: 'PUNCH', label: '+ Puño' },
  { action: 'HANDS_UP', label: '+ Manos' },
  { action: 'RUN_IN_PLACE', label: '+ Corre' },
  { action: 'FREEZE', label: '+ Freeze' },
];

export function QuickCueEditor({
  cues,
  cueStatuses,
  currentMs,
  onAddCueAtNow,
  onDeleteCue,
  onSeekTo,
  onResetToAuto,
}: QuickCueEditorProps) {
  return (
    <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="font-display text-base font-bold text-white">
            Editor rápido de 1 clic
          </h3>
          <p className="text-xs text-slate-400">
            Pulsa un botón mientras suena el vídeo para añadir el reto en{' '}
            <span className="font-mono tabular-nums text-emerald-300">
              {formatMs(currentMs)}
            </span>
          </p>
        </div>

        <button
          type="button"
          onClick={onResetToAuto}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-300 bg-slate-800 hover:bg-slate-700 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          Restaurar preset
        </button>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2">
        {QUICK_BUTTONS.map((btn) => {
          const meta = ACTION_META[btn.action];
          return (
            <button
              key={btn.action}
              type="button"
              onClick={() => onAddCueAtNow(btn.action)}
              className="flex items-center justify-center gap-1.5 min-h-[42px] px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 active:scale-[0.97] border border-slate-700 text-xs font-semibold text-white transition-all whitespace-nowrap cursor-pointer"
            >
              <span aria-hidden="true">{meta.emoji}</span>
              <span>{btn.label}</span>
            </button>
          );
        })}
      </div>

      <div className="border-t border-slate-800 pt-3">
        <div className="flex items-center justify-between text-xs text-slate-400 mb-2">
          <span>Secuencia de retos ({cues.length})</span>
          <span>Haz clic en un tiempo para saltar</span>
        </div>

        {cues.length === 0 ? (
          <div className="text-center py-6 text-xs text-slate-500 border border-dashed border-slate-800 rounded-xl">
            No hay retos todavía. Dale al play y usa los botones de arriba.
          </div>
        ) : (
          <div className="max-h-56 overflow-y-auto space-y-1.5 pr-1">
            {cues.map((cue) => {
              const meta = ACTION_META[cue.action];
              const status = cueStatuses[cue.id] ?? 'pending';
              return (
                <div
                  key={cue.id}
                  className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-slate-950/70 border border-slate-800/80 text-xs"
                >
                  <button
                    type="button"
                    onClick={() => onSeekTo(cue.triggerMs)}
                    className="flex items-center gap-2.5 text-left flex-1 min-w-0 hover:text-emerald-300 transition-colors cursor-pointer"
                  >
                    <span className="font-mono tabular-nums text-emerald-400 font-semibold shrink-0">
                      {formatMs(cue.triggerMs)}
                    </span>
                    <span aria-hidden="true" className="text-base shrink-0">
                      {meta.emoji}
                    </span>
                    <span className="font-medium text-slate-100 truncate">
                      {cue.title}
                    </span>
                  </button>

                  <div className="flex items-center gap-2 shrink-0">
                    <span
                      className={`text-[11px] font-medium ${
                        status === 'completed'
                          ? 'text-emerald-400'
                          : status === 'skipped'
                            ? 'text-amber-400'
                            : 'text-slate-500'
                      }`}
                    >
                      {status === 'completed'
                        ? 'Hecho'
                        : status === 'skipped'
                          ? 'Saltado'
                          : 'Pendiente'}
                    </span>

                    <button
                      type="button"
                      onClick={() => onDeleteCue(cue.id)}
                      aria-label={`Eliminar reto ${cue.title}`}
                      className="p-1.5 text-slate-500 hover:text-rose-400 rounded-lg hover:bg-slate-800 transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
