import { Bot, Check, Copy, Plus, Trash2, Users, X } from 'lucide-react';
import { useState } from 'react';
import { GAME_CONFIG, ROBOT_UNITS, type BotDifficulty } from '../engine/config';
import { PUZZLES, type PuzzleDefinition } from '../engine/puzzles';
import type { RoomLobbyState, SimulationState } from '../engine/types';
import type { PlayerProgress } from '../storage/progress';

/* ------------------------- PUZZLE SELECTOR MODAL ------------------------- */

export function PuzzleSelectorModal({
  progress,
  onSelectPuzzle,
  onClose,
}: {
  progress: PlayerProgress;
  onSelectPuzzle: (puzzle: PuzzleDefinition) => void;
  onClose: () => void;
}) {
  return (
    <div className="fixed inset-0 z-30 flex items-center justify-center p-4 bg-[#070b12]/80">
      <div
        role="dialog"
        aria-label="Handcrafted Puzzles"
        className="w-full max-w-2xl max-h-[86vh] flex flex-col bg-[#0f1724] border border-slate-700 rounded-xl shadow-2xl overflow-hidden"
      >
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-800">
          <div>
            <h2 className="font-display text-xl font-bold text-slate-50">
              Handcrafted Deck Puzzles
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Clear every die within the dice-moving action budget. Walking on deck or stepping across dice is free.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close puzzle selector"
            className="w-9 h-9 rounded-lg bg-slate-800 hover:bg-slate-700 flex items-center justify-center text-slate-300 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-3">
          {PUZZLES.map((p) => {
            const record = progress.puzzlesCompleted[p.id];
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => onSelectPuzzle(p)}
                className="text-left p-4 rounded-lg bg-[#162032] hover:bg-[#1d2a41] border border-slate-700/80 hover:border-amber-500/70 transition-colors cursor-pointer"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-display font-bold text-sm text-slate-50">
                    {String(p.index).padStart(2, '0')}. {p.title}
                  </span>
                  {record ? (
                    <span className="text-xs font-mono-num text-teal-400 flex items-center gap-1">
                      <Check className="w-3.5 h-3.5" />
                      {record.bestMoves}m
                    </span>
                  ) : (
                    <span className="text-xs font-mono-num text-amber-400">
                      Budget {p.moveBudget}
                    </span>
                  )}
                </div>
                <p className="text-xs text-slate-400 mt-1.5 leading-snug">{p.subtitle}</p>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

/* ------------------------- VERSUS NPC SETUP MODAL ------------------------- */

export function VersusSetupModal({
  onStartVersus,
  onClose,
}: {
  onStartVersus: (opts: { rivalCount: number; difficulty: BotDifficulty; durationSec: number }) => void;
  onClose: () => void;
}) {
  const [rivalCount, setRivalCount] = useState(2);
  const [difficulty, setDifficulty] = useState<BotDifficulty>('operator');
  const [durationSec, setDurationSec] = useState(180);

  return (
    <div className="fixed inset-0 z-30 flex items-center justify-center p-4 bg-[#070b12]/80">
      <div
        role="dialog"
        aria-label="Versus NPC Match Setup"
        className="w-full max-w-md bg-[#0f1724] border border-slate-700 rounded-xl shadow-2xl p-6"
      >
        <div className="flex items-center justify-between mb-4">
          <h2 className="font-display text-xl font-bold text-slate-50">Versus NPCs</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close versus setup"
            className="w-9 h-9 rounded-lg bg-slate-800 hover:bg-slate-700 flex items-center justify-center text-slate-300 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="text-xs text-slate-400 mb-5 leading-relaxed">
          Cleared groups deal damage to rival robots when they vanish. Extend a rival’s sinking group to steal full credit.
        </p>

        <div className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-2">
              Rival Robots ({rivalCount})
            </label>
            <div className="grid grid-cols-4 gap-2">
              {[1, 2, 3, 4].map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => setRivalCount(n)}
                  className={`py-2 rounded-lg text-sm font-mono-num font-semibold border cursor-pointer ${
                    rivalCount === n
                      ? 'bg-amber-500 text-slate-950 border-amber-400'
                      : 'bg-slate-800 text-slate-200 border-slate-700 hover:bg-slate-700'
                  }`}
                >
                  {n}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-2">
              NPC Difficulty (Reaction & Search Depth)
            </label>
            <div className="grid grid-cols-3 gap-2">
              {(['cadet', 'operator', 'chief'] as BotDifficulty[]).map((d) => {
                const cfg = GAME_CONFIG.npcDifficulties[d];
                return (
                  <button
                    key={d}
                    type="button"
                    onClick={() => setDifficulty(d)}
                    className={`py-2 px-2 rounded-lg text-xs font-semibold border cursor-pointer ${
                      difficulty === d
                        ? 'bg-amber-500 text-slate-950 border-amber-400'
                        : 'bg-slate-800 text-slate-200 border-slate-700 hover:bg-slate-700'
                    }`}
                  >
                    <div>{cfg.label}</div>
                    <div className="text-[10px] opacity-80 font-mono-num">
                      {cfg.reactionMs}ms · D{cfg.searchDepth}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-2">
              Time Limit
            </label>
            <div className="grid grid-cols-3 gap-2">
              {[
                { label: '3 Min', sec: 180 },
                { label: '2 Min', sec: 120 },
                { label: '45s Quick', sec: 45 },
              ].map((opt) => (
                <button
                  key={opt.sec}
                  type="button"
                  onClick={() => setDurationSec(opt.sec)}
                  className={`py-2 rounded-lg text-xs font-semibold border cursor-pointer ${
                    durationSec === opt.sec
                      ? 'bg-amber-500 text-slate-950 border-amber-400'
                      : 'bg-slate-800 text-slate-200 border-slate-700 hover:bg-slate-700'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={() => onStartVersus({ rivalCount, difficulty, durationSec })}
          className="w-full mt-6 py-3 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-display font-bold text-sm tracking-wide cursor-pointer"
        >
          Launch Versus Match
        </button>
      </div>
    </div>
  );
}

/* ------------------------- ONLINE MULTIPLAYER MODAL ------------------------- */

export function OnlineLobbyModal({
  initialRoomCode,
  defaultPlayerName,
  lobby,
  myPlayerId,
  errorMessage,
  connectionStatus,
  onCreateRoom,
  onJoinRoom,
  onSetReady,
  onSetMode,
  onAddBot,
  onRemoveBot,
  onStartMatch,
  onLeaveRoom,
  onClose,
}: {
  initialRoomCode: string;
  defaultPlayerName: string;
  lobby: RoomLobbyState | null;
  myPlayerId: string | null;
  errorMessage: string | null;
  connectionStatus: 'disconnected' | 'connecting' | 'connected' | 'reconnecting';
  onCreateRoom: (opts: {
    playerName: string;
    mode: 'online_versus' | 'online_coop';
    durationSec: number;
    coopTargetScore: number;
  }) => void;
  onJoinRoom: (roomCode: string, playerName: string) => void;
  onSetReady: (ready: boolean) => void;
  onSetMode: (mode: 'online_versus' | 'online_coop') => void;
  onAddBot: (difficulty: BotDifficulty) => void;
  onRemoveBot: (seatIndex: number) => void;
  onStartMatch: () => void;
  onLeaveRoom: () => void;
  onClose: () => void;
}) {
  const [playerName, setPlayerName] = useState(defaultPlayerName || 'Pilot');
  const [joinCode, setJoinCode] = useState(initialRoomCode);
  const [createMode, setCreateMode] = useState<'online_versus' | 'online_coop'>('online_versus');
  const [durationSec, setDurationSec] = useState(120);
  const [coopTarget, setCoopTarget] = useState(2000);
  const [botDiff, setBotDiff] = useState<BotDifficulty>('operator');
  const [copied, setCopied] = useState(false);

  const isHost = lobby !== null && myPlayerId === lobby.hostPlayerId;
  const mySeat = lobby?.seats.find((s) => s.playerId === myPlayerId) ?? null;

  const canStart =
    lobby !== null &&
    isHost &&
    lobby.seats.length >= 2 &&
    (lobby.mode !== 'online_coop' || lobby.seats.filter((s) => !s.isBot).length === 2) &&
    lobby.seats.every((s) => s.isBot || s.ready);

  const handleCopyInvite = () => {
    if (!lobby) return;
    const url = `${window.location.origin}/?room=${lobby.roomCode}`;
    navigator.clipboard?.writeText(url).catch(() => {});
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="fixed inset-0 z-30 flex items-center justify-center p-4 bg-[#070b12]/80">
      <div
        role="dialog"
        aria-label="Online Multiplayer Room"
        className="w-full max-w-lg max-h-[90vh] overflow-y-auto bg-[#0f1724] border border-slate-700 rounded-xl shadow-2xl p-6"
      >
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2">
            <Users className="w-5 h-5 text-teal-400" />
            <h2 className="font-display text-xl font-bold text-slate-50">
              {lobby ? `Room ${lobby.roomCode}` : 'Online Multiplayer'}
            </h2>
          </div>
          <button
            type="button"
            onClick={() => {
              if (lobby) onLeaveRoom();
              onClose();
            }}
            aria-label="Close online lobby"
            className="w-9 h-9 rounded-lg bg-slate-800 hover:bg-slate-700 flex items-center justify-center text-slate-300 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {errorMessage && (
          <div
            role="alert"
            className="mb-4 px-3.5 py-2.5 rounded-lg bg-rose-950/80 border border-rose-500/70 text-rose-200 text-xs"
          >
            {errorMessage}
          </div>
        )}

        {!lobby ? (
          <div className="space-y-5">
            <div>
              <label htmlFor="mp-pilot-name" className="block text-xs font-semibold text-slate-300 mb-1.5">
                Pilot Callsign
              </label>
              <input
                id="mp-pilot-name"
                type="text"
                maxLength={18}
                value={playerName}
                onChange={(e) => setPlayerName(e.target.value)}
                placeholder="VEX-01"
                className="w-full px-3.5 py-2.5 rounded-lg bg-slate-900 border border-slate-700 text-slate-100 text-sm"
              />
            </div>

            {/* Join Existing Room */}
            <div className="p-4 rounded-lg bg-[#152033] border border-slate-800 space-y-3">
              <div className="font-display font-semibold text-sm text-slate-100">
                Join by Room Code
              </div>
              <div className="flex gap-2">
                <input
                  id="mp-join-code"
                  type="text"
                  maxLength={6}
                  aria-label="Room Code"
                  value={joinCode}
                  onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                  placeholder="Enter code (e.g. K7M2P)"
                  className="flex-1 px-3.5 py-2 rounded-lg bg-slate-900 border border-slate-700 text-slate-100 font-mono-num uppercase text-sm"
                />
                <button
                  type="button"
                  disabled={!joinCode.trim() || connectionStatus === 'connecting'}
                  onClick={() => onJoinRoom(joinCode.trim(), playerName)}
                  className="px-4 py-2 rounded-lg bg-teal-500 hover:bg-teal-400 disabled:opacity-50 text-slate-950 font-semibold text-sm cursor-pointer whitespace-nowrap"
                >
                  Join Room
                </button>
              </div>
            </div>

            {/* Create New Private Room */}
            <div className="p-4 rounded-lg bg-[#152033] border border-slate-800 space-y-3.5">
              <div className="font-display font-semibold text-sm text-slate-100">
                Create Private Room
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setCreateMode('online_versus')}
                  className={`py-2 px-3 rounded-lg text-xs font-semibold border cursor-pointer ${
                    createMode === 'online_versus'
                      ? 'bg-amber-500 text-slate-950 border-amber-400'
                      : 'bg-slate-800 text-slate-200 border-slate-700'
                  }`}
                >
                  Competitive (2–5P)
                </button>
                <button
                  type="button"
                  onClick={() => setCreateMode('online_coop')}
                  className={`py-2 px-3 rounded-lg text-xs font-semibold border cursor-pointer ${
                    createMode === 'online_coop'
                      ? 'bg-teal-500 text-slate-950 border-teal-400'
                      : 'bg-slate-800 text-slate-200 border-slate-700'
                  }`}
                >
                  2P Co-op Attack
                </button>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="mp-duration" className="block text-[11px] text-slate-400 mb-1">
                    Round Timer
                  </label>
                  <select
                    id="mp-duration"
                    value={durationSec}
                    onChange={(e) => setDurationSec(Number(e.target.value))}
                    className="w-full px-2.5 py-2 rounded-lg bg-slate-900 border border-slate-700 text-slate-100 text-xs"
                  >
                    <option value={180}>3 Minutes</option>
                    <option value={120}>2 Minutes</option>
                    <option value={45}>45s Quick</option>
                    <option value={20}>20s Sprint</option>
                  </select>
                </div>

                {createMode === 'online_coop' && (
                  <div>
                    <label htmlFor="mp-target" className="block text-[11px] text-slate-400 mb-1">
                      Shared Score Target
                    </label>
                    <select
                      id="mp-target"
                      value={coopTarget}
                      onChange={(e) => setCoopTarget(Number(e.target.value))}
                      className="w-full px-2.5 py-2 rounded-lg bg-slate-900 border border-slate-700 text-slate-100 text-xs"
                    >
                      <option value={3000}>3,000 pts</option>
                      <option value={2000}>2,000 pts</option>
                      <option value={800}>800 pts (Quick)</option>
                    </select>
                  </div>
                )}
              </div>

              <button
                type="button"
                disabled={connectionStatus === 'connecting'}
                onClick={() =>
                  onCreateRoom({
                    playerName,
                    mode: createMode,
                    durationSec,
                    coopTargetScore: coopTarget,
                  })
                }
                className="w-full py-2.5 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-slate-950 font-display font-bold text-sm cursor-pointer"
              >
                Create Room
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            {/* Room Code & Invite Link */}
            <div className="flex items-center justify-between gap-3 p-3.5 rounded-lg bg-[#152033] border border-slate-700">
              <div>
                <div className="text-[11px] text-slate-400 uppercase tracking-wider">Room Code</div>
                <div
                  data-testid="lobby-room-code"
                  className="font-mono-num text-2xl font-bold tracking-widest text-amber-400"
                >
                  {lobby.roomCode}
                </div>
              </div>
              <button
                type="button"
                onClick={handleCopyInvite}
                className="px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-600 text-xs font-semibold text-slate-100 flex items-center gap-1.5 cursor-pointer"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-teal-400" /> : <Copy className="w-3.5 h-3.5" />}
                {copied ? 'Link Copied' : 'Copy Invite Link'}
              </button>
            </div>

            {/* Host Mode Toggle */}
            <div className="flex items-center justify-between text-xs text-slate-300">
              <span>
                Mode:{' '}
                <strong className="text-slate-100">
                  {lobby.mode === 'online_coop'
                    ? `2P Co-op (Target ${lobby.coopTargetScore.toLocaleString()})`
                    : `Competitive (${lobby.seats.length}/${lobby.maxSeats} seats)`}
                </strong>
              </span>
              {isHost && (
                <button
                  type="button"
                  onClick={() =>
                    onSetMode(lobby.mode === 'online_versus' ? 'online_coop' : 'online_versus')
                  }
                  className="text-amber-400 hover:text-amber-300 font-semibold cursor-pointer"
                >
                  Switch to {lobby.mode === 'online_versus' ? '2P Co-op' : 'Competitive'}
                </button>
              )}
            </div>

            {/* Seat Roster */}
            <div data-testid="lobby-seat-list" className="space-y-2">
              {lobby.seats.map((seat) => {
                const spec = ROBOT_UNITS[seat.seatIndex % ROBOT_UNITS.length];
                const isSelf = seat.playerId === myPlayerId;
                return (
                  <div
                    key={seat.playerId}
                    className="flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-lg bg-slate-900/90 border border-slate-800"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        className="w-3 h-3 rounded-xs shrink-0"
                        style={{ backgroundColor: spec.colorHex }}
                      />
                      <span className="text-sm font-semibold text-slate-100 truncate">
                        {seat.name}
                        {isSelf ? ' (You)' : ''}
                      </span>
                      {seat.playerId === lobby.hostPlayerId && (
                        <span className="text-[11px] font-mono-num text-amber-400">Host</span>
                      )}
                      {seat.isBot && (
                        <span className="text-[11px] font-mono-num text-slate-400 flex items-center gap-1">
                          <Bot className="w-3 h-3" />
                          {seat.botDifficulty}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span
                        className={`text-xs font-mono-num font-semibold ${
                          seat.ready ? 'text-teal-400' : 'text-slate-500'
                        }`}
                      >
                        {seat.ready ? 'Ready' : 'Waiting'}
                      </span>
                      {isHost && seat.isBot && (
                        <button
                          type="button"
                          onClick={() => onRemoveBot(seat.seatIndex)}
                          aria-label={`Remove bot ${seat.name}`}
                          className="p-1 rounded bg-slate-800 hover:bg-rose-900/60 text-slate-400 hover:text-rose-200 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Host Optional Bots */}
            {isHost && lobby.mode === 'online_versus' && lobby.seats.length < lobby.maxSeats && (
              <div className="flex items-center justify-between gap-2 pt-1">
                <select
                  aria-label="Bot Difficulty"
                  value={botDiff}
                  onChange={(e) => setBotDiff(e.target.value as BotDifficulty)}
                  className="px-2.5 py-2 rounded-lg bg-slate-900 border border-slate-700 text-xs text-slate-200"
                >
                  <option value="cadet">Cadet Bot</option>
                  <option value="operator">Operator Bot</option>
                  <option value="chief">Chief Bot</option>
                </select>
                <button
                  type="button"
                  onClick={() => onAddBot(botDiff)}
                  className="flex-1 py-2 px-3 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-semibold text-slate-100 flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Fill Seat with Bot ({lobby.seats.length}/{lobby.maxSeats})
                </button>
              </div>
            )}

            {/* Ready & Start Actions */}
            <div className="flex gap-2.5 pt-2">
              {mySeat && (
                <button
                  type="button"
                  onClick={() => onSetReady(!mySeat.ready)}
                  className={`flex-1 py-2.5 rounded-lg font-display font-bold text-sm cursor-pointer border ${
                    mySeat.ready
                      ? 'bg-teal-600/90 hover:bg-teal-500 text-slate-950 border-teal-400'
                      : 'bg-slate-800 hover:bg-slate-700 text-slate-100 border-slate-600'
                  }`}
                >
                  {mySeat.ready ? 'Ready ✓' : 'Ready Up'}
                </button>
              )}

              {isHost && (
                <button
                  type="button"
                  disabled={!canStart}
                  onClick={onStartMatch}
                  className="flex-1 py-2.5 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-45 text-slate-950 font-display font-bold text-sm cursor-pointer"
                >
                  Start Match
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={onLeaveRoom}
              className="w-full py-2 text-xs text-slate-400 hover:text-slate-200 cursor-pointer"
            >
              Leave Room
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

/* ------------------------- PAUSE MODAL ------------------------- */

export function PauseModal({
  isOnline,
  muted,
  reducedMotion,
  onResume,
  onRestart,
  onToggleMute,
  onToggleReducedMotion,
  onExitToTitle,
}: {
  isOnline: boolean;
  muted: boolean;
  reducedMotion: boolean;
  onResume: () => void;
  onRestart: () => void;
  onToggleMute: () => void;
  onToggleReducedMotion: () => void;
  onExitToTitle: () => void;
}) {
  return (
    <div className="fixed inset-0 z-30 flex items-center justify-center p-4 bg-[#070b12]/80">
      <div
        role="dialog"
        aria-label="Game Paused"
        className="w-full max-w-sm bg-[#0f1724] border border-slate-700 rounded-xl shadow-2xl p-6 space-y-3"
      >
        <h2 className="font-display text-2xl font-bold text-slate-50">
          {isOnline ? 'Match Menu' : 'Paused'}
        </h2>
        {isOnline && (
          <p className="text-xs text-slate-400">
            Online matches stay live on the server while this menu is open.
          </p>
        )}

        <button
          type="button"
          onClick={onResume}
          className="w-full py-3 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-display font-bold text-sm cursor-pointer"
        >
          Resume
        </button>

        {!isOnline && (
          <button
            type="button"
            onClick={onRestart}
            className="w-full py-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-100 font-semibold text-sm cursor-pointer"
          >
            Restart Round
          </button>
        )}

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={onToggleMute}
            className="py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-semibold text-slate-200 cursor-pointer"
          >
            Audio: {muted ? 'Muted' : 'On'}
          </button>
          <button
            type="button"
            onClick={onToggleReducedMotion}
            className="py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-semibold text-slate-200 cursor-pointer"
          >
            Motion: {reducedMotion ? 'Reduced' : 'Full'}
          </button>
        </div>

        <button
          type="button"
          onClick={onExitToTitle}
          className="w-full py-2.5 rounded-lg bg-transparent hover:bg-slate-800 border border-slate-700 text-slate-300 text-sm cursor-pointer"
        >
          {isOnline ? 'Leave Match & Title' : 'Return to Title'}
        </button>
      </div>
    </div>
  );
}

/* ------------------------- RESULTS / GAME OVER MODAL ------------------------- */

export function ResultsModal({
  state,
  myRobotId,
  progress,
  onPlayAgain,
  onNextPuzzle,
  onRematch,
  onExitToTitle,
}: {
  state: SimulationState;
  myRobotId: string;
  progress: PlayerProgress;
  onPlayAgain: () => void;
  onNextPuzzle: (() => void) | null;
  onRematch: (() => void) | null;
  onExitToTitle: () => void;
}) {
  const myRobot = state.robots.find((r) => r.id === myRobotId) ?? state.robots[0];
  const isCompetitive = state.mode === 'versus_npc' || state.mode === 'online_versus';
  const isCoop = state.mode === 'online_coop';
  const isOnline = state.mode === 'online_versus' || state.mode === 'online_coop';

  let heading = 'Round Complete';
  let tone = 'text-amber-400';

  if (state.mode === 'puzzle') {
    if (state.status === 'victory') {
      heading = 'Deck Cleared';
      tone = 'text-teal-400';
    } else {
      heading = 'Out of Moves';
      tone = 'text-rose-400';
    }
  } else if (state.mode === 'solo') {
    heading = state.status === 'defeat' ? 'Cargo Deck Full' : 'Score Attack Complete';
    tone = state.status === 'defeat' ? 'text-rose-400' : 'text-amber-400';
  } else if (isCoop) {
    heading = state.status === 'victory' ? 'Co-op Mission Cleared' : 'Co-op Mission Ended';
    tone = state.status === 'victory' ? 'text-teal-400' : 'text-rose-400';
  } else if (isCompetitive) {
    if (state.status === 'draw') {
      heading = 'Match Draw';
      tone = 'text-amber-300';
    } else if (state.winnerId === myRobotId) {
      heading = 'Victory';
      tone = 'text-teal-400';
    } else {
      heading = 'Defeat';
      tone = 'text-rose-400';
    }
  }

  const sortedRobots = [...state.robots].sort((a, b) => {
    if (a.id === state.winnerId) return -1;
    if (b.id === state.winnerId) return 1;
    if (b.hp !== a.hp) return b.hp - a.hp;
    return b.score - a.score;
  });

  return (
    <div className="fixed inset-0 z-30 flex items-center justify-center p-4 bg-[#070b12]/80">
      <div
        role="dialog"
        aria-label="Match Results"
        data-testid="results-modal"
        className="w-full max-w-md bg-[#0f1724] border border-slate-700 rounded-xl shadow-2xl p-6"
      >
        <h2 className={`font-display text-3xl font-bold ${tone}`}>{heading}</h2>
        <p data-testid="results-reason" className="text-xs text-slate-300 mt-1">
          {state.endReason}
        </p>

        {/* Key Stat Tiles */}
        <div className="grid grid-cols-3 gap-2.5 my-5">
          <div className="p-3 rounded-lg bg-[#162032] border border-slate-800">
            <div className="text-[10px] uppercase tracking-wider text-slate-400">
              {isCoop ? 'Shared' : 'Score'}
            </div>
            <div className="font-display font-bold text-lg font-mono-num text-slate-50 mt-0.5">
              {(isCoop ? state.sharedScore : (myRobot?.score ?? 0)).toLocaleString()}
            </div>
          </div>

          <div className="p-3 rounded-lg bg-[#162032] border border-slate-800">
            <div className="text-[10px] uppercase tracking-wider text-slate-400">
              {state.mode === 'puzzle' ? 'Moves' : 'Cleared'}
            </div>
            <div className="font-display font-bold text-lg font-mono-num text-slate-50 mt-0.5">
              {state.mode === 'puzzle'
                ? `${state.movesUsed}/${state.moveBudget}`
                : myRobot?.diceCleared ?? 0}
            </div>
          </div>

          <div className="p-3 rounded-lg bg-[#162032] border border-slate-800">
            <div className="text-[10px] uppercase tracking-wider text-slate-400">
              {state.mode === 'solo' ? 'Personal Best' : 'Max Chain'}
            </div>
            <div className="font-display font-bold text-lg font-mono-num text-amber-400 mt-0.5">
              {state.mode === 'solo'
                ? progress.soloBestScore.toLocaleString()
                : `×${Math.max(1, myRobot?.bestChain ?? 1)}`}
            </div>
          </div>
        </div>

        {/* Standings for Competitive / Co-op */}
        {(isCompetitive || isCoop) && (
          <div data-testid="results-standings" className="mb-5 space-y-1.5">
            {sortedRobots.map((r, idx) => (
              <div
                key={r.id}
                className="flex items-center justify-between px-3 py-2 rounded-lg bg-slate-900/90 border border-slate-800 text-xs"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span className="font-mono-num text-slate-500">#{idx + 1}</span>
                  <span
                    className="w-2.5 h-2.5 rounded-xs shrink-0"
                    style={{ backgroundColor: r.colorHex }}
                  />
                  <span className="font-semibold text-slate-100 truncate">
                    {r.name}
                    {r.id === myRobotId ? ' (You)' : ''}
                  </span>
                </div>
                <div className="font-mono-num text-slate-300 shrink-0">
                  {isCompetitive ? `${r.hp} HP · ` : ''}
                  {r.score.toLocaleString()} pts
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Primary Actions */}
        <div className="flex gap-2.5">
          {state.mode === 'puzzle' && state.status === 'victory' && onNextPuzzle ? (
            <button
              type="button"
              data-start="true"
              onClick={onNextPuzzle}
              className="flex-1 py-3 rounded-lg bg-teal-500 hover:bg-teal-400 text-slate-950 font-display font-bold text-sm cursor-pointer"
            >
              Next Puzzle
            </button>
          ) : isOnline && onRematch ? (
            <button
              type="button"
              data-start="true"
              onClick={onRematch}
              className="flex-1 py-3 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-display font-bold text-sm cursor-pointer"
            >
              Rematch in Lobby
            </button>
          ) : (
            <button
              type="button"
              data-start="true"
              onClick={onPlayAgain}
              className="flex-1 py-3 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-display font-bold text-sm cursor-pointer"
            >
              Play Again
            </button>
          )}

          <button
            type="button"
            onClick={onExitToTitle}
            className="px-4 py-3 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 font-semibold text-sm cursor-pointer"
          >
            Main Menu
          </button>
        </div>
      </div>
    </div>
  );
}
