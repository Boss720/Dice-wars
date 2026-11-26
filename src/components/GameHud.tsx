import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Box,
  HelpCircle,
  Pause,
  RotateCcw,
  Sparkles,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useState } from 'react';
import { DIR_DELTA } from '../engine/dice';
import { getDieAt } from '../engine/rules';
import { PUZZLES, TUTORIAL_STEPS } from '../engine/puzzles';
import type { ComboCallout, ComboTone } from '../engine/combo';
import type { Direction, SimulationState } from '../engine/types';
import { DieCompass } from './DieCompass';

const COMBO_TONE_STYLES: Record<
  ComboTone,
  { word: string; mult: string; bar: string; sub: string; glow: string }
> = {
  amber: {
    word: 'text-amber-300',
    mult: 'text-white',
    bar: 'from-transparent via-amber-400 to-transparent',
    sub: 'text-amber-200',
    glow: 'drop-shadow-[0_0_22px_rgba(251,191,36,0.75)]',
  },
  cyan: {
    word: 'text-cyan-300',
    mult: 'text-white',
    bar: 'from-transparent via-cyan-400 to-transparent',
    sub: 'text-cyan-200',
    glow: 'drop-shadow-[0_0_24px_rgba(34,211,238,0.8)]',
  },
  rose: {
    word: 'text-rose-400',
    mult: 'text-white',
    bar: 'from-transparent via-rose-500 to-transparent',
    sub: 'text-rose-200',
    glow: 'drop-shadow-[0_0_24px_rgba(251,113,133,0.85)]',
  },
  violet: {
    word: 'text-fuchsia-300',
    mult: 'text-white',
    bar: 'from-transparent via-fuchsia-400 to-transparent',
    sub: 'text-fuchsia-200',
    glow: 'drop-shadow-[0_0_28px_rgba(217,70,239,0.85)]',
  },
};

interface GameHudProps {
  state: SimulationState;
  myRobotId: string;
  comboCallout: ComboCallout | null;
  tutorialStepIndex: number;
  tutorialStepDone: boolean;
  muted: boolean;
  reducedMotion: boolean;
  debugWireframe: boolean;
  roomCode: string | null;
  connectionStatus: 'disconnected' | 'connecting' | 'connected' | 'reconnecting';
  onMove: (dir: Direction) => void;
  onToggleMute: () => void;
  onToggleReducedMotion: () => void;
  onToggleDebugWireframe: () => void;
  onRestart: () => void;
  onPause: () => void;
  onNextTutorialStep: () => void;
  onExitTutorial: () => void;
}

function formatClock(ms: number): string {
  const totalSec = Math.max(0, Math.ceil(ms / 1000));
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function GameHud({
  state,
  myRobotId,
  comboCallout,
  tutorialStepIndex,
  tutorialStepDone,
  muted,
  reducedMotion,
  debugWireframe,
  roomCode,
  connectionStatus,
  onMove,
  onToggleMute,
  onToggleReducedMotion,
  onToggleDebugWireframe,
  onRestart,
  onPause,
  onNextTutorialStep,
  onExitTutorial,
}: GameHudProps) {
  const [showPuzzleHint, setShowPuzzleHint] = useState(false);

  const myRobot = state.robots.find((r) => r.id === myRobotId) ?? state.robots[0];
  const standingDie = myRobot ? getDieAt(state, myRobot.x, myRobot.y) ?? null : null;

  // If on deck, preview the adjacent die in front of the robot so players can plan pushes
  let compassDie = standingDie;
  let compassLabel = 'Standing Die';
  if (!compassDie && myRobot) {
    const delta = DIR_DELTA[myRobot.facing];
    const frontDie = getDieAt(state, myRobot.x + delta.dx, myRobot.y + delta.dy);
    if (frontDie) {
      compassDie = frontDie;
      compassLabel = 'Facing Die';
    }
  }

  // Find primary active sinking group for prominent Chain Window display
  const activeChainGroup =
    state.sinkingGroups.length > 0
      ? [...state.sinkingGroups].sort(
          (a, b) => b.chainLevel - a.chainLevel || a.remainingMs - b.remainingMs,
        )[0]
      : null;

  const puzzleSpec =
    state.mode === 'puzzle' ? PUZZLES.find((p) => p.id === state.puzzleId) ?? null : null;
  const tutorialSpec = state.mode === 'tutorial' ? TUTORIAL_STEPS[tutorialStepIndex] ?? null : null;

  const isCompetitive = state.mode === 'versus_npc' || state.mode === 'online_versus';
  const isCoop = state.mode === 'online_coop';
  const isOnline = state.mode === 'online_versus' || state.mode === 'online_coop';

  const movesLeft =
    state.moveBudget !== null ? Math.max(0, state.moveBudget - state.movesUsed) : null;

  const comboTone = comboCallout ? COMBO_TONE_STYLES[comboCallout.tone] : null;

  return (
    <div className="fixed inset-0 z-10 pointer-events-none flex flex-col justify-between p-3 md:p-5">
      {/* DYNAMIC ANIMATED COMBO OVERLAY */}
      {comboCallout && comboTone && (
        <div
          key={comboCallout.id}
          data-testid="combo-overlay"
          data-multiplier={comboCallout.multiplier}
          aria-live="polite"
          className={`fixed left-1/2 top-[15%] -translate-x-1/2 z-20 pointer-events-none flex flex-col items-center select-none ${
            reducedMotion ? '' : 'animate-combo-pop'
          }`}
        >
          <div className={`flex items-baseline gap-2.5 hud-text-shadow ${comboTone.glow}`}>
            <span
              className={`font-display font-black italic uppercase tracking-[0.14em] text-4xl sm:text-5xl md:text-6xl leading-none ${comboTone.word}`}
            >
              COMBO
            </span>
            <span
              className={`font-display font-black italic font-mono-num text-5xl sm:text-6xl md:text-7xl leading-none ${comboTone.mult}`}
            >
              ×{comboCallout.multiplier}
            </span>
          </div>
          <div
            className={`w-56 sm:w-72 h-[2px] mt-1 bg-gradient-to-r ${comboTone.bar} ${
              reducedMotion ? '' : 'animate-combo-bar'
            }`}
          />
          <div className="mt-1 flex items-center gap-2.5 text-xs sm:text-sm font-display font-bold tracking-[0.2em] uppercase hud-text-shadow">
            <span className={comboTone.sub}>{comboCallout.subtitle}</span>
            {comboCallout.points > 0 && (
              <span className="font-mono-num text-white">
                +{comboCallout.points.toLocaleString()}
              </span>
            )}
          </div>
        </div>
      )}

      {/* TOP STRIP */}
      <div className="flex items-start justify-between gap-3">
        {/* Top-Left Primary Readout */}
        <div className="pointer-events-auto bg-[#0e1623]/92 border border-slate-700/80 rounded-lg px-3.5 py-2.5 min-w-[168px]">
          <div className="flex items-center justify-between gap-3 text-[11px] text-slate-400 font-display uppercase tracking-wider">
            <span>
              {state.mode === 'solo'
                ? 'Solo Attack'
                : state.mode === 'puzzle'
                  ? `Puzzle ${puzzleSpec?.index ?? ''}`
                  : state.mode === 'tutorial'
                    ? 'Tutorial'
                    : state.mode === 'online_coop'
                      ? '2P Co-op'
                      : state.mode === 'online_versus'
                        ? 'Online Versus'
                        : 'Versus NPCs'}
            </span>
            {roomCode && <span className="font-mono-num text-teal-400">#{roomCode}</span>}
          </div>

          <div className="flex items-baseline gap-4 mt-1">
            {state.mode === 'puzzle' && movesLeft !== null ? (
              <div>
                <div className="text-[10px] uppercase tracking-wider text-slate-400">Moves Left</div>
                <div
                  data-testid="hud-moves-left"
                  className={`font-display font-bold text-2xl leading-none font-mono-num ${
                    movesLeft === 0 ? 'text-amber-400' : 'text-slate-50'
                  }`}
                >
                  {movesLeft}
                  <span className="text-sm text-slate-500 font-normal">/{state.moveBudget}</span>
                </div>
              </div>
            ) : isCoop ? (
              <div>
                <div className="text-[10px] uppercase tracking-wider text-slate-400">
                  Shared Score
                </div>
                <div
                  data-testid="hud-score"
                  className="font-display font-bold text-2xl leading-none font-mono-num text-teal-300"
                >
                  {state.sharedScore.toLocaleString()}
                  <span className="text-xs text-slate-400 font-normal">
                    {' '}
                    / {(state.coopTargetScore ?? 0).toLocaleString()}
                  </span>
                </div>
              </div>
            ) : (
              <div>
                <div className="text-[10px] uppercase tracking-wider text-slate-400">Score</div>
                <div
                  data-testid="hud-score"
                  className="font-display font-bold text-2xl leading-none font-mono-num text-amber-400"
                >
                  {(myRobot?.score ?? 0).toLocaleString()}
                </div>
              </div>
            )}

            {state.remainingMs !== null && (
              <div className="border-l border-slate-700/80 pl-3">
                <div className="text-[10px] uppercase tracking-wider text-slate-400">Time</div>
                <div
                  data-testid="hud-timer"
                  className={`font-display font-bold text-xl leading-none font-mono-num ${
                    state.remainingMs <= 15000 ? 'text-rose-400' : 'text-slate-100'
                  }`}
                >
                  {formatClock(state.remainingMs)}
                </div>
              </div>
            )}
          </div>

          {puzzleSpec && (
            <div className="mt-1.5 text-xs text-slate-300 flex items-center justify-between gap-2">
              <span className="truncate font-medium">{puzzleSpec.title}</span>
              <button
                type="button"
                onClick={(e) => {
                  e.currentTarget.blur();
                  setShowPuzzleHint((v) => !v);
                }}
                aria-label="Toggle puzzle hint"
                className="text-amber-400 hover:text-amber-300 flex items-center gap-1 text-[11px] cursor-pointer shrink-0"
              >
                <HelpCircle className="w-3.5 h-3.5" />
                Hint
              </button>
            </div>
          )}

          {isOnline && connectionStatus === 'reconnecting' && (
            <div className="mt-1.5 text-[11px] font-semibold text-amber-300">
              Reconnecting to room...
            </div>
          )}
        </div>

        {/* Top-Center Live Chain Window / Tutorial / Puzzle Hint */}
        <div className="flex flex-col items-center gap-2 max-w-md flex-1">
          {activeChainGroup && (
            <div
              data-testid="chain-window-hud"
              className="w-full max-w-[300px] bg-[#161209]/95 border border-amber-500/80 rounded-lg px-3 py-2"
            >
              <div className="flex items-center justify-between text-xs font-display font-bold">
                <span className="text-amber-400">
                  {activeChainGroup.isOnesClear
                    ? 'ONES SWEEP'
                    : `CHAIN ×${activeChainGroup.chainLevel} · ${activeChainGroup.faceValue}s`}
                </span>
                <span className="font-mono-num text-amber-200">
                  +{(activeChainGroup.pendingPoints ?? 0).toLocaleString()} ·{' '}
                  {(activeChainGroup.remainingMs / 1000).toFixed(1)}s
                </span>
              </div>
              <div className="w-full h-2 bg-slate-800 rounded-sm overflow-hidden mt-1.5">
                <div
                  className="h-full bg-amber-400"
                  style={{
                    width: `${Math.max(
                      0,
                      Math.min(100, (activeChainGroup.remainingMs / Math.max(1, activeChainGroup.totalMs)) * 100),
                    )}%`,
                  }}
                />
              </div>
            </div>
          )}

          {puzzleSpec && showPuzzleHint && (
            <div className="pointer-events-auto bg-[#0e1623]/95 border border-amber-500/50 rounded-lg px-3.5 py-2 text-xs text-slate-200 max-w-sm text-center">
              {puzzleSpec.hint}
            </div>
          )}

          {tutorialSpec && (
            <div
              data-testid="tutorial-banner"
              className="pointer-events-auto bg-[#0e1623]/95 border border-teal-500/70 rounded-lg px-4 py-2.5 max-w-md w-full"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-display font-bold text-sm text-teal-300">
                  {tutorialSpec.title}
                </span>
                <span className="text-[11px] font-mono-num text-slate-400">
                  {tutorialStepIndex + 1}/{TUTORIAL_STEPS.length}
                </span>
              </div>
              <p className="text-xs text-slate-200 mt-1 leading-relaxed">
                {tutorialSpec.instruction}
              </p>
              <div className="flex items-center justify-between gap-2 mt-2.5">
                <span className="text-[11px] text-amber-300 font-medium">
                  Goal: {tutorialSpec.goalLabel}
                </span>
                <div className="flex items-center gap-2">
                  {tutorialStepDone ? (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.currentTarget.blur();
                        onNextTutorialStep();
                      }}
                      className="px-3 py-1.5 rounded bg-teal-500 hover:bg-teal-400 text-slate-950 font-semibold text-xs cursor-pointer whitespace-nowrap"
                    >
                      {tutorialStepIndex < TUTORIAL_STEPS.length - 1
                        ? 'Next Step'
                        : 'Finish Tutorial'}
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.currentTarget.blur();
                        onExitTutorial();
                      }}
                      className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs cursor-pointer whitespace-nowrap"
                    >
                      Exit
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Top-Right Compact Utility Controls */}
        <div className="pointer-events-auto flex items-center gap-1.5">
          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onToggleMute();
            }}
            aria-label={muted ? 'Unmute audio' : 'Mute audio'}
            title="Mute [M]"
            className="w-10 h-10 rounded-lg bg-[#0e1623]/92 border border-slate-700/80 hover:border-slate-500 flex items-center justify-center text-slate-200 cursor-pointer"
          >
            {muted ? <VolumeX className="w-4 h-4 text-rose-400" /> : <Volume2 className="w-4 h-4" />}
          </button>

          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onToggleReducedMotion();
            }}
            aria-label={reducedMotion ? 'Disable reduced motion' : 'Enable reduced motion'}
            title={reducedMotion ? 'Reduced motion ON' : 'Reduced motion OFF'}
            className={`w-10 h-10 rounded-lg bg-[#0e1623]/92 border flex items-center justify-center cursor-pointer ${
              reducedMotion
                ? 'border-teal-400 text-teal-300'
                : 'border-slate-700/80 hover:border-slate-500 text-slate-300'
            }`}
          >
            <Sparkles className="w-4 h-4" />
          </button>

          <button
            type="button"
            tabIndex={-1}
            data-testid="debug-wireframe-toggle"
            aria-pressed={debugWireframe}
            onClick={(e) => {
              e.currentTarget.blur();
              onToggleDebugWireframe();
            }}
            aria-label={debugWireframe ? 'Hide wireframe debug bounds' : 'Show wireframe debug bounds'}
            title="Wireframe Debug Bounds [B]"
            className={`w-10 h-10 rounded-lg bg-[#0e1623]/92 border flex items-center justify-center cursor-pointer ${
              debugWireframe
                ? 'border-cyan-400 text-cyan-300'
                : 'border-slate-700/80 hover:border-slate-500 text-slate-300'
            }`}
          >
            <Box className="w-4 h-4" />
          </button>

          {!isOnline && (
            <button
              type="button"
              tabIndex={-1}
              onClick={(e) => {
                e.currentTarget.blur();
                onRestart();
              }}
              aria-label="Restart round"
              title="Restart [R]"
              className="w-10 h-10 rounded-lg bg-[#0e1623]/92 border border-slate-700/80 hover:border-slate-500 flex items-center justify-center text-slate-200 cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" />
            </button>
          )}

          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onPause();
            }}
            aria-label="Pause game"
            title="Pause [P]"
            className="w-10 h-10 rounded-lg bg-[#0e1623]/92 border border-slate-700/80 hover:border-slate-500 flex items-center justify-center text-slate-200 cursor-pointer"
          >
            <Pause className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* BOTTOM STRIP: Left = Die Compass + Roster; Right = Touch D-Pad */}
      <div className="flex items-end justify-between gap-3">
        <div className="pointer-events-auto flex flex-col gap-2">
          {/* Competitive / Co-op Roster */}
          {(isCompetitive || isCoop) && (
            <div
              data-testid="roster-hud"
              className="bg-[#0e1623]/92 border border-slate-700/80 rounded-lg p-2.5 w-[210px] space-y-1.5"
            >
              {state.robots.map((r) => {
                const isMe = r.id === myRobotId;
                return (
                  <div key={r.id} className="text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span
                          className="w-2.5 h-2.5 rounded-xs shrink-0"
                          style={{ backgroundColor: r.colorHex }}
                        />
                        <span
                          className={`truncate ${
                            isMe ? 'font-bold text-slate-50' : 'text-slate-300'
                          } ${!r.alive ? 'line-through text-slate-500' : ''}`}
                        >
                          {r.name}
                          {isMe ? ' (You)' : ''}
                        </span>
                      </div>
                      <span className="font-mono-num text-[11px] text-slate-300 shrink-0">
                        {!r.connected && !r.forfeited
                          ? `DC ${Math.ceil(r.disconnectRemainingMs / 1000)}s`
                          : r.forfeited
                            ? 'Forfeit'
                            : isCoop
                              ? `${r.score}`
                              : `${r.hp} HP`}
                      </span>
                    </div>
                    {isCompetitive && (
                      <div className="w-full h-1.5 bg-slate-800 rounded-xs overflow-hidden mt-0.5">
                        <div
                          className="h-full transition-all"
                          style={{
                            width: `${Math.max(0, Math.min(100, (r.hp / r.maxHp) * 100))}%`,
                            backgroundColor: r.alive ? r.colorHex : '#475569',
                          }}
                        />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          <DieCompass selectedDie={compassDie} contextLabel={compassLabel} />
        </div>

        {/* Touch & Pointer D-Pad (44px+ accessible targets) */}
        <div
          data-testid="touch-dpad"
          aria-label="Directional movement pad"
          className="pointer-events-auto grid grid-cols-3 gap-1.5 p-2 rounded-xl bg-[#0e1623]/88 border border-slate-700/80"
        >
          <div />
          <button
            type="button"
            aria-label="Move Up"
            onPointerDown={(e) => {
              e.preventDefault();
              onMove('up');
            }}
            onClick={() => {}}
            className="w-12 h-12 rounded-lg bg-slate-800 hover:bg-slate-700 active:bg-amber-500 active:text-slate-950 border border-slate-600 flex items-center justify-center text-slate-100 cursor-pointer"
          >
            <ArrowUp className="w-5 h-5" />
          </button>
          <div />

          <button
            type="button"
            aria-label="Move Left"
            onPointerDown={(e) => {
              e.preventDefault();
              onMove('left');
            }}
            onClick={() => {}}
            className="w-12 h-12 rounded-lg bg-slate-800 hover:bg-slate-700 active:bg-amber-500 active:text-slate-950 border border-slate-600 flex items-center justify-center text-slate-100 cursor-pointer"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div className="w-12 h-12 rounded-lg bg-slate-900/70 border border-slate-800 flex items-center justify-center text-[10px] font-mono-num text-slate-500 select-none">
            PAD
          </div>
          <button
            type="button"
            aria-label="Move Right"
            onPointerDown={(e) => {
              e.preventDefault();
              onMove('right');
            }}
            onClick={() => {}}
            className="w-12 h-12 rounded-lg bg-slate-800 hover:bg-slate-700 active:bg-amber-500 active:text-slate-950 border border-slate-600 flex items-center justify-center text-slate-100 cursor-pointer"
          >
            <ArrowRight className="w-5 h-5" />
          </button>

          <div />
          <button
            type="button"
            aria-label="Move Down"
            onPointerDown={(e) => {
              e.preventDefault();
              onMove('down');
            }}
            onClick={() => {}}
            className="w-12 h-12 rounded-lg bg-slate-800 hover:bg-slate-700 active:bg-amber-500 active:text-slate-950 border border-slate-600 flex items-center justify-center text-slate-100 cursor-pointer"
          >
            <ArrowDown className="w-5 h-5" />
          </button>
          <div />
        </div>
      </div>
    </div>
  );
}
