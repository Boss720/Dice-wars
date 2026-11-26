import { PUZZLES } from '../engine/puzzles';
import type { PlayerProgress } from '../storage/progress';

interface TitleOverlayProps {
  progress: PlayerProgress;
  onStartSolo: () => void;
  onOpenPuzzles: () => void;
  onStartTutorial: () => void;
  onOpenVersus: () => void;
  onOpenOnline: () => void;
}

export function TitleOverlay({
  progress,
  onStartSolo,
  onOpenPuzzles,
  onStartTutorial,
  onOpenVersus,
  onOpenOnline,
}: TitleOverlayProps) {
  const solvedCount = Object.keys(progress.puzzlesCompleted).length;

  return (
    <div className="fixed inset-0 z-20 pointer-events-none flex flex-col justify-between p-6 md:p-10">
      {/* Main Left-Third Negative-Space Lockup */}
      <div className="my-auto max-w-md pointer-events-auto bg-[#0b111c]/88 border border-slate-700/75 rounded-xl p-6 md:p-8 shadow-2xl">
        {/* Bespoke Orbital Pips SVG Emblem */}
        <div className="flex items-center gap-4 mb-5">
          <svg
            width="54"
            height="54"
            viewBox="0 0 64 64"
            aria-hidden="true"
            className="shrink-0"
          >
            <polygon
              points="32,4 58,18 58,46 32,60 6,46 6,18"
              fill="#152030"
              stroke="#f59e0b"
              strokeWidth="2.5"
            />
            <polygon
              points="32,10 52,21 32,32 12,21"
              fill="#e8edf5"
              stroke="#1e293b"
              strokeWidth="1.5"
            />
            <polygon
              points="12,21 32,32 32,54 12,43"
              fill="#94a3b8"
              stroke="#1e293b"
              strokeWidth="1.5"
            />
            <polygon
              points="52,21 32,32 32,54 52,43"
              fill="#475569"
              stroke="#1e293b"
              strokeWidth="1.5"
            />
            {/* Top Face Crimson Target Pip (1) */}
            <circle cx="32" cy="21" r="4.5" fill="#dc2626" />
            {/* Left Face Pips (2) */}
            <circle cx="18" cy="31" r="2.3" fill="#0f172a" />
            <circle cx="26" cy="43" r="2.3" fill="#0f172a" />
            {/* Right Face Pips (3) */}
            <circle cx="38" cy="44" r="2.2" fill="#f8fafc" />
            <circle cx="42" cy="37" r="2.2" fill="#f8fafc" />
            <circle cx="46" cy="30" r="2.2" fill="#f8fafc" />
          </svg>
          <div>
            <h1 className="font-display text-3xl md:text-4xl font-bold tracking-tight text-slate-50 leading-none">
              Orbital Pips
            </h1>
            <p className="text-sm text-slate-400 mt-1.5">
              Cargo deck dice action-puzzle
            </p>
          </div>
        </div>

        {/* Quiet unboxed personal stats */}
        <div className="flex items-center gap-2 text-xs text-slate-400 font-mono-num mb-6">
          <span>Best {progress.soloBestScore.toLocaleString()}</span>
          <span aria-hidden="true">·</span>
          <span>
            {solvedCount}/{PUZZLES.length} Puzzles
          </span>
          {progress.soloBestChain > 1 && (
            <>
              <span aria-hidden="true">·</span>
              <span>Max Chain ×{progress.soloBestChain}</span>
            </>
          )}
        </div>

        {/* Primary CTA */}
        <button
          type="button"
          data-start="true"
          onClick={onStartSolo}
          className="w-full py-3.5 px-5 rounded-lg bg-amber-500 hover:bg-amber-400 active:bg-amber-600 text-slate-950 font-display font-bold text-base tracking-wide transition-colors cursor-pointer mb-3"
        >
          Play Solo Score Attack
        </button>

        {/* Secondary Mode Grid */}
        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={onOpenPuzzles}
            className="py-2.5 px-3.5 rounded-lg bg-slate-800/90 hover:bg-slate-700/90 border border-slate-700 text-slate-100 font-semibold text-sm transition-colors cursor-pointer whitespace-nowrap"
          >
            Puzzles ({solvedCount}/{PUZZLES.length})
          </button>
          <button
            type="button"
            onClick={onStartTutorial}
            className="py-2.5 px-3.5 rounded-lg bg-slate-800/90 hover:bg-slate-700/90 border border-slate-700 text-slate-100 font-semibold text-sm transition-colors cursor-pointer whitespace-nowrap"
          >
            Tutorial
          </button>
          <button
            type="button"
            onClick={onOpenVersus}
            className="py-2.5 px-3.5 rounded-lg bg-slate-800/90 hover:bg-slate-700/90 border border-slate-700 text-slate-100 font-semibold text-sm transition-colors cursor-pointer whitespace-nowrap"
          >
            Versus NPCs
          </button>
          <button
            type="button"
            onClick={onOpenOnline}
            className="py-2.5 px-3.5 rounded-lg bg-teal-600/90 hover:bg-teal-500 border border-teal-500/60 text-slate-950 font-semibold text-sm transition-colors cursor-pointer whitespace-nowrap"
          >
            Online Room
          </button>
        </div>
      </div>

      {/* Single Flat Borderless Control Hint */}
      <div className="text-center md:text-left text-xs text-slate-400 font-mono-num hud-text-shadow">
        WASD / Arrows Move · R Restart · P Pause · M Mute · Enter to Start
      </div>
    </div>
  );
}
