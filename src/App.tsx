import { useCallback, useEffect, useRef, useState } from 'react';
import { dispatchSimulationAudio, soundEngine } from './audio/sfx';
import { GameHud } from './components/GameHud';
import {
  OnlineLobbyModal,
  PauseModal,
  PuzzleSelectorModal,
  ResultsModal,
  VersusSetupModal,
} from './components/ModeModals';
import { TitleOverlay } from './components/TitleOverlay';
import { BotController } from './engine/bot';
import {
  createComboTracker,
  evaluateComboEvents,
  type ComboCallout,
  type ComboTrackerState,
} from './engine/combo';
import { GAME_CONFIG, ROBOT_UNITS, type BotDifficulty } from './engine/config';
import {
  createPuzzleSimulation,
  createTutorialSimulation,
  PUZZLES,
  TUTORIAL_STEPS,
  type PuzzleDefinition,
} from './engine/puzzles';
import { createSimulation, getSpawnPositions, stepSimulation } from './engine/rules';
import type {
  Direction,
  GameMode,
  PlayerInput,
  RoomLobbyState,
  SimEvent,
  SimulationState,
} from './engine/types';
import { loadStoredSession, MultiplayerClient } from './net/client';
import { DeckRenderer } from './scene/DeckRenderer';
import { loadProgress, saveProgress, type PlayerProgress } from './storage/progress';

type ShellScreen = 'title' | 'playing' | 'paused' | 'gameover';
type ActiveModal = 'none' | 'puzzles' | 'versus' | 'online';

function createShowcaseState(): SimulationState {
  const spawns = getSpawnPositions(3, 7, 7);
  return createSimulation({
    mode: 'versus_npc',
    seed: 2026,
    width: 7,
    height: 7,
    durationSec: 999,
    spawnsEnabled: true,
    robots: [
      { id: 's0', seatIndex: 0, name: 'VEX-01', isBot: true, botDifficulty: 'operator', ...spawns[0] },
      { id: 's1', seatIndex: 1, name: 'KORA-02', isBot: true, botDifficulty: 'operator', ...spawns[1] },
      { id: 's2', seatIndex: 2, name: 'DART-03', isBot: true, botDifficulty: 'cadet', ...spawns[2] },
    ],
  });
}

function keyToDirection(key: string): Direction | null {
  switch (key) {
    case 'ArrowUp':
    case 'w':
    case 'W':
      return 'up';
    case 'ArrowDown':
    case 's':
    case 'S':
      return 'down';
    case 'ArrowLeft':
    case 'a':
    case 'A':
      return 'left';
    case 'ArrowRight':
    case 'd':
    case 'D':
      return 'right';
    default:
      return null;
  }
}

export default function App() {
  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const rendererRef = useRef<DeckRenderer | null>(null);

  const [progress, setProgress] = useState<PlayerProgress>(() => {
    const p = loadProgress();
    soundEngine.setMuted(p.muted);
    return p;
  });

  const [screen, setScreen] = useState<ShellScreen>('title');
  const [modal, setModal] = useState<ActiveModal>('none');
  const [simState, setSimState] = useState<SimulationState>(() => createShowcaseState());
  const [myRobotId, setMyRobotId] = useState<string>('player');

  const [activePuzzle, setActivePuzzle] = useState<PuzzleDefinition | null>(null);
  const [tutorialStepIndex, setTutorialStepIndex] = useState(0);
  const [tutorialStepDone, setTutorialStepDone] = useState(false);
  const [comboCallout, setComboCallout] = useState<ComboCallout | null>(null);
  const [debugWireframe, setDebugWireframe] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return new URLSearchParams(window.location.search).get('debug') === '1';
  });

  const [lastVersusConfig, setLastVersusConfig] = useState<{
    rivalCount: number;
    difficulty: BotDifficulty;
    durationSec: number;
  }>({ rivalCount: 2, difficulty: 'operator', durationSec: 180 });

  // Online multiplayer state
  const [mpLobby, setMpLobby] = useState<RoomLobbyState | null>(null);
  const [mpPlayerId, setMpPlayerId] = useState<string | null>(null);
  const [mpError, setMpError] = useState<string | null>(null);
  const [mpConnStatus, setMpConnStatus] = useState<
    'disconnected' | 'connecting' | 'connected' | 'reconnecting'
  >('disconnected');
  const [initialRoomCode, setInitialRoomCode] = useState<string>('');

  // Mutable refs for 20Hz deterministic simulation loop without tearing down WebGL
  const stateRef = useRef<SimulationState>(simState);
  const screenRef = useRef<ShellScreen>(screen);
  const myRobotIdRef = useRef<string>(myRobotId);
  const isOnlineRef = useRef<boolean>(false);
  const pendingLocalDirRef = useRef<Direction | null>(null);
  const heldKeysRef = useRef<Set<Direction>>(new Set());
  const botCtrlRef = useRef<BotController>(new BotController());
  const showcaseBotRef = useRef<BotController>(new BotController());
  const mpClientRef = useRef<MultiplayerClient | null>(null);
  const lastEndRecordedRef = useRef<number>(-1);
  const lastOnlineAudioTickRef = useRef<number>(-1);
  const tutorialStepRef = useRef<number>(0);
  const tutorialStepDoneRef = useRef<boolean>(false);
  const comboTrackerRef = useRef<ComboTrackerState>(createComboTracker());
  const comboTimeoutRef = useRef<number | null>(null);

  screenRef.current = screen;
  myRobotIdRef.current = myRobotId;
  tutorialStepRef.current = tutorialStepIndex;
  tutorialStepDoneRef.current = tutorialStepDone;

  const resetComboState = useCallback(() => {
    comboTrackerRef.current = createComboTracker();
    if (comboTimeoutRef.current !== null) {
      window.clearTimeout(comboTimeoutRef.current);
      comboTimeoutRef.current = null;
    }
    setComboCallout(null);
  }, []);

  const handleComboEvents = useCallback(
    (events: readonly SimEvent[], mode: GameMode, localRobotId: string) => {
      if (events.length === 0) return;
      const { tracker, callout } = evaluateComboEvents(
        comboTrackerRef.current,
        events,
        mode,
        localRobotId,
        Date.now(),
      );
      comboTrackerRef.current = tracker;
      if (callout) {
        setComboCallout(callout);
        if (comboTimeoutRef.current !== null) {
          window.clearTimeout(comboTimeoutRef.current);
        }
        comboTimeoutRef.current = window.setTimeout(() => {
          comboTimeoutRef.current = null;
          setComboCallout(null);
        }, 2200);
      }
    },
    [],
  );

  useEffect(() => {
    return () => {
      if (comboTimeoutRef.current !== null) {
        window.clearTimeout(comboTimeoutRef.current);
      }
    };
  }, []);

  // Mirror game shell state on document.body.dataset.state
  useEffect(() => {
    document.body.dataset.state = screen;
  }, [screen]);

  const updateProgress = useCallback((updater: (prev: PlayerProgress) => PlayerProgress) => {
    setProgress((prev) => {
      const next = updater(prev);
      saveProgress(next);
      return next;
    });
  }, []);

  const recordOutcomeProgress = useCallback(
    (ended: SimulationState) => {
      if (lastEndRecordedRef.current === ended.tick) return;
      lastEndRecordedRef.current = ended.tick;

      const me = ended.robots.find((r) => r.id === myRobotIdRef.current) ?? ended.robots[0];
      if (!me) return;

      if (ended.mode === 'solo') {
        updateProgress((prev) => ({
          ...prev,
          soloBestScore: Math.max(prev.soloBestScore, me.score),
          soloBestChain: Math.max(prev.soloBestChain, me.bestChain),
          soloBestCleared: Math.max(prev.soloBestCleared, me.diceCleared),
        }));
      } else if (ended.mode === 'puzzle' && ended.status === 'victory' && ended.puzzleId) {
        const pid = ended.puzzleId;
        updateProgress((prev) => {
          const prevBest = prev.puzzlesCompleted[pid]?.bestMoves;
          const nextBest = prevBest !== undefined ? Math.min(prevBest, ended.movesUsed) : ended.movesUsed;
          return {
            ...prev,
            puzzlesCompleted: {
              ...prev.puzzlesCompleted,
              [pid]: { bestMoves: nextBest },
            },
          };
        });
      }
    },
    [updateProgress],
  );

  // Mount Three.js DeckRenderer exactly once
  useEffect(() => {
    const container = canvasMountRef.current;
    if (!container) return;
    const deck = new DeckRenderer(container);
    deck.setReducedMotion(progress.reducedMotion);
    deck.setDebugMode(debugWireframe);
    deck.setViewMode(true);
    deck.updateState(stateRef.current, myRobotIdRef.current);
    rendererRef.current = deck;

    return () => {
      deck.dispose();
      rendererRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Sync reduced motion, wireframe debug mode, and title camera showcase mode
  useEffect(() => {
    rendererRef.current?.setReducedMotion(progress.reducedMotion);
  }, [progress.reducedMotion]);

  useEffect(() => {
    rendererRef.current?.setDebugMode(debugWireframe);
  }, [debugWireframe]);

  useEffect(() => {
    rendererRef.current?.setViewMode(screen === 'title');
  }, [screen]);

  // Mode starters
  const startSolo = useCallback((durationOverrideSec?: number) => {
    soundEngine.unlock();
    const params = new URLSearchParams(window.location.search);
    const qsDur = Number(params.get('duration'));
    const dur =
      durationOverrideSec ??
      (Number.isFinite(qsDur) && qsDur >= 5 ? qsDur : GAME_CONFIG.soloDurationSec);

    isOnlineRef.current = false;
    heldKeysRef.current.clear();
    pendingLocalDirRef.current = null;
    lastEndRecordedRef.current = -1;
    resetComboState();
    setActivePuzzle(null);
    setModal('none');

    const spawns = getSpawnPositions(1, GAME_CONFIG.defaultBoardWidth, GAME_CONFIG.defaultBoardHeight);
    const next = createSimulation({
      mode: 'solo',
      seed: Math.floor(Math.random() * 900000 + 10000),
      durationSec: dur,
      spawnsEnabled: true,
      robots: [
        {
          id: 'player',
          seatIndex: 0,
          name: 'VEX-01',
          isBot: false,
          x: spawns[0].x,
          y: spawns[0].y,
        },
      ],
    });
    stateRef.current = next;
    setMyRobotId('player');
    myRobotIdRef.current = 'player';
    setSimState(next);
    setScreen('playing');
    document.body.dataset.state = 'playing';
    rendererRef.current?.setViewMode(false);
    rendererRef.current?.updateState(next, 'player');
  }, [resetComboState]);

  const startPuzzle = useCallback(
    (puzzle: PuzzleDefinition) => {
      soundEngine.unlock();
      isOnlineRef.current = false;
      heldKeysRef.current.clear();
      pendingLocalDirRef.current = null;
      lastEndRecordedRef.current = -1;
      resetComboState();
      setActivePuzzle(puzzle);
      setModal('none');

      const next = createPuzzleSimulation(puzzle);
      stateRef.current = next;
      setMyRobotId('player');
      myRobotIdRef.current = 'player';
      setSimState(next);
      setScreen('playing');
      document.body.dataset.state = 'playing';
      rendererRef.current?.setViewMode(false);
      rendererRef.current?.updateState(next, 'player');
    },
    [resetComboState],
  );

  const startTutorial = useCallback(
    (stepIdx = 0) => {
      soundEngine.unlock();
      isOnlineRef.current = false;
      heldKeysRef.current.clear();
      pendingLocalDirRef.current = null;
      lastEndRecordedRef.current = -1;
      resetComboState();
      setActivePuzzle(null);
      setModal('none');
      setTutorialStepIndex(stepIdx);
      setTutorialStepDone(false);

      const next = createTutorialSimulation(stepIdx);
      stateRef.current = next;
      setMyRobotId('player');
      myRobotIdRef.current = 'player';
      setSimState(next);
      setScreen('playing');
      document.body.dataset.state = 'playing';
      rendererRef.current?.setViewMode(false);
      rendererRef.current?.updateState(next, 'player');
    },
    [resetComboState],
  );

  const startVersus = useCallback(
    (opts: { rivalCount: number; difficulty: BotDifficulty; durationSec: number }) => {
      soundEngine.unlock();
      isOnlineRef.current = false;
      heldKeysRef.current.clear();
      pendingLocalDirRef.current = null;
      lastEndRecordedRef.current = -1;
      resetComboState();
      botCtrlRef.current.reset();
      setActivePuzzle(null);
      setLastVersusConfig(opts);
      setModal('none');

      const total = 1 + Math.max(1, Math.min(4, opts.rivalCount));
      const spawns = getSpawnPositions(
        total,
        GAME_CONFIG.defaultBoardWidth,
        GAME_CONFIG.defaultBoardHeight,
      );
      const robots = [
        {
          id: 'player',
          seatIndex: 0,
          name: ROBOT_UNITS[0].callsign,
          isBot: false,
          x: spawns[0].x,
          y: spawns[0].y,
        },
        ...Array.from({ length: total - 1 }, (_, i) => ({
          id: `npc_${i + 1}`,
          seatIndex: i + 1,
          name: ROBOT_UNITS[(i + 1) % ROBOT_UNITS.length].callsign,
          isBot: true,
          botDifficulty: opts.difficulty,
          x: spawns[i + 1].x,
          y: spawns[i + 1].y,
        })),
      ];

      const next = createSimulation({
        mode: 'versus_npc',
        seed: Math.floor(Math.random() * 900000 + 10000),
        durationSec: opts.durationSec,
        spawnsEnabled: true,
        robots,
      });

      stateRef.current = next;
      setMyRobotId('player');
      myRobotIdRef.current = 'player';
      setSimState(next);
      setScreen('playing');
      document.body.dataset.state = 'playing';
      rendererRef.current?.setViewMode(false);
      rendererRef.current?.updateState(next, 'player');
    },
    [resetComboState],
  );

  const returnToTitle = useCallback(() => {
    if (isOnlineRef.current || mpLobby) {
      mpClientRef.current?.leaveRoom();
      setMpLobby(null);
      setMpPlayerId(null);
    }
    isOnlineRef.current = false;
    heldKeysRef.current.clear();
    pendingLocalDirRef.current = null;
    resetComboState();
    setModal('none');
    setActivePuzzle(null);
    const showcase = createShowcaseState();
    showcaseBotRef.current.reset();
    stateRef.current = showcase;
    setSimState(showcase);
    setScreen('title');
    document.body.dataset.state = 'title';
    rendererRef.current?.setViewMode(true);
    rendererRef.current?.updateState(showcase, 's0');
  }, [mpLobby, resetComboState]);

  const handleRestartCurrent = useCallback(() => {
    if (isOnlineRef.current) return;
    const cur = stateRef.current;
    if (cur.mode === 'puzzle' && activePuzzle) {
      startPuzzle(activePuzzle);
    } else if (cur.mode === 'tutorial') {
      startTutorial(tutorialStepRef.current);
    } else if (cur.mode === 'versus_npc') {
      startVersus(lastVersusConfig);
    } else {
      startSolo();
    }
  }, [activePuzzle, lastVersusConfig, startPuzzle, startSolo, startTutorial, startVersus]);

  // Setup WebSocket multiplayer client once
  useEffect(() => {
    const client = new MultiplayerClient({
      onJoined: (payload) => {
        setMpError(null);
        setMpLobby(payload.lobby);
        setMpPlayerId(payload.playerId);
        setMyRobotId(payload.playerId);
        myRobotIdRef.current = payload.playerId;

        if (payload.gameState) {
          isOnlineRef.current = true;
          stateRef.current = payload.gameState;
          setSimState(payload.gameState);
          setModal('none');
          const nextScreen: ShellScreen =
            payload.gameState.status === 'playing' ? 'playing' : 'gameover';
          setScreen(nextScreen);
          document.body.dataset.state = nextScreen;
          rendererRef.current?.setViewMode(false);
          rendererRef.current?.updateState(payload.gameState, payload.playerId);
        } else {
          setModal('online');
        }
      },
      onLobbyUpdate: (lobby) => {
        setMpLobby(lobby);
        if (lobby.phase === 'lobby') {
          isOnlineRef.current = false;
          setScreen('title');
          setModal('online');
        }
      },
      onStateSync: (lobby, gameState) => {
        setMpLobby(lobby);
        isOnlineRef.current = true;
        const prevStatus = stateRef.current.status;
        const isFreshTick = gameState.tick !== lastOnlineAudioTickRef.current;
        if (gameState.tick < lastOnlineAudioTickRef.current) {
          // Rematch reset tick counter
          lastEndRecordedRef.current = -1;
        }
        stateRef.current = gameState;
        setSimState(gameState);
        rendererRef.current?.updateState(gameState, myRobotIdRef.current);

        if (isFreshTick) {
          lastOnlineAudioTickRef.current = gameState.tick;
          dispatchSimulationAudio(
            soundEngine,
            prevStatus,
            gameState,
            gameState.events,
            myRobotIdRef.current,
          );
          handleComboEvents(gameState.events, gameState.mode, myRobotIdRef.current);
        }

        if (gameState.status === 'playing') {
          setModal('none');
          if (screenRef.current !== 'paused') {
            setScreen('playing');
            document.body.dataset.state = 'playing';
            rendererRef.current?.setViewMode(false);
          }
        } else {
          setModal('none');
          setScreen('gameover');
          document.body.dataset.state = 'gameover';
          recordOutcomeProgress(gameState);
        }
      },
      onError: (message) => {
        setMpError(message);
      },
      onConnectionChange: (status) => {
        setMpConnStatus(status);
      },
    });

    mpClientRef.current = client;

    // Handle ?autostart=1, ?room=CODE, or reconnect session on load
    const params = new URLSearchParams(window.location.search);
    const roomParam = params.get('room');
    const stored = loadStoredSession();

    if (stored && (!roomParam || stored.roomCode === roomParam.toUpperCase())) {
      client.reconnectWithStoredSession(stored);
    } else if (roomParam) {
      setInitialRoomCode(roomParam.toUpperCase());
      setModal('online');
    } else if (params.get('autostart') === '1') {
      startSolo();
    }

    return () => {
      client.dispose();
      mpClientRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Local deterministic 20Hz simulation loop (Solo, Puzzles, Tutorial, Versus NPC, and Title Showcase)
  useEffect(() => {
    const interval = window.setInterval(() => {
      const curScreen = screenRef.current;

      if (curScreen === 'title') {
        const sc = stateRef.current;
        if (sc.status === 'playing') {
          const botInputs = showcaseBotRef.current.collectBotInputs(sc, GAME_CONFIG.tickMs);
          stepSimulation(sc, botInputs, GAME_CONFIG.tickMs);
          rendererRef.current?.updateState(sc, 's0');
        } else {
          const fresh = createShowcaseState();
          showcaseBotRef.current.reset();
          stateRef.current = fresh;
          rendererRef.current?.updateState(fresh, 's0');
        }
        return;
      }

      if (curScreen !== 'playing') return;

      // Online play: server owns the simulation; client only forwards held directional input if active
      if (isOnlineRef.current) {
        if (heldKeysRef.current.size > 0) {
          const lastHeld = Array.from(heldKeysRef.current).at(-1);
          if (lastHeld) mpClientRef.current?.sendInput(lastHeld);
        }
        return;
      }

      const cur = stateRef.current;
      const inputs: PlayerInput[] = [];

      const dir =
        pendingLocalDirRef.current ??
        (heldKeysRef.current.size > 0 ? Array.from(heldKeysRef.current).at(-1) ?? null : null);
      pendingLocalDirRef.current = null;

      if (dir) {
        inputs.push({ robotId: myRobotIdRef.current, direction: dir });
      }

      if (cur.mode === 'versus_npc') {
        const botInputs = botCtrlRef.current.collectBotInputs(cur, GAME_CONFIG.tickMs);
        inputs.push(...botInputs);
      }

      const prevStatus = cur.status;
      const events = stepSimulation(cur, inputs, GAME_CONFIG.tickMs);
      dispatchSimulationAudio(soundEngine, prevStatus, cur, events, myRobotIdRef.current);
      handleComboEvents(events, cur.mode, myRobotIdRef.current);
      rendererRef.current?.updateState(cur, myRobotIdRef.current);

      if (cur.mode === 'tutorial') {
        const spec = TUTORIAL_STEPS[tutorialStepRef.current];
        if (spec && !tutorialStepDoneRef.current && spec.checkComplete(cur)) {
          tutorialStepDoneRef.current = true;
          setTutorialStepDone(true);
          soundEngine.playVictory();
        }
      }

      if (cur.status !== 'playing') {
        setScreen('gameover');
        document.body.dataset.state = 'gameover';
        recordOutcomeProgress(cur);
      }

      // Shallow-clone reference so React HUD updates cleanly at 20Hz only for active gameplay
      setSimState({ ...cur });
    }, GAME_CONFIG.tickMs);

    return () => window.clearInterval(interval);
  }, [handleComboEvents, recordOutcomeProgress]);

  const submitDirection = useCallback((dir: Direction) => {
    if (screenRef.current !== 'playing') return;
    soundEngine.unlock();
    if (isOnlineRef.current) {
      mpClientRef.current?.sendInput(dir);
    } else {
      pendingLocalDirRef.current = dir;
    }
  }, []);

  // Global keyboard bindings (WASD, Arrows, Enter/Space on Title, P/Esc Pause, R Restart, M Mute)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')) {
        return;
      }

      if (screenRef.current === 'title' && modal === 'none') {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          startSolo();
          return;
        }
      }

      if (e.key === 'm' || e.key === 'M') {
        e.preventDefault();
        updateProgress((prev) => {
          const muted = !prev.muted;
          soundEngine.setMuted(muted);
          return { ...prev, muted };
        });
        return;
      }

      if (e.key === 'b' || e.key === 'B') {
        e.preventDefault();
        setDebugWireframe((prev) => !prev);
        return;
      }

      if (screenRef.current === 'playing') {
        if (e.key === 'p' || e.key === 'P' || e.key === 'Escape') {
          e.preventDefault();
          heldKeysRef.current.clear();
          setScreen('paused');
          return;
        }
        if ((e.key === 'r' || e.key === 'R') && !isOnlineRef.current) {
          e.preventDefault();
          handleRestartCurrent();
          return;
        }
        const dir = keyToDirection(e.key);
        if (dir) {
          e.preventDefault();
          heldKeysRef.current.add(dir);
          if (!e.repeat) {
            submitDirection(dir);
          }
        }
      } else if (screenRef.current === 'paused') {
        if (e.key === 'p' || e.key === 'P' || e.key === 'Escape') {
          e.preventDefault();
          setScreen('playing');
        }
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      const dir = keyToDirection(e.key);
      if (dir) heldKeysRef.current.delete(dir);
    };

    const clearHeld = () => {
      heldKeysRef.current.clear();
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', clearHeld);
    document.addEventListener('visibilitychange', clearHeld);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', clearHeld);
      document.removeEventListener('visibilitychange', clearHeld);
    };
  }, [handleRestartCurrent, modal, startSolo, submitDirection, updateProgress]);

  const handleToggleMute = useCallback(() => {
    updateProgress((prev) => {
      const muted = !prev.muted;
      soundEngine.setMuted(muted);
      return { ...prev, muted };
    });
  }, [updateProgress]);

  const handleToggleReducedMotion = useCallback(() => {
    updateProgress((prev) => ({ ...prev, reducedMotion: !prev.reducedMotion }));
  }, [updateProgress]);

  const nextPuzzleSpec =
    activePuzzle !== null
      ? PUZZLES.find((p) => p.index === activePuzzle.index + 1) ?? null
      : null;

  return (
    <div className="relative w-full h-full overflow-hidden bg-[#0b1018] select-none">
      {/* Dedicated Isolated WebGL Canvas Container */}
      <div ref={canvasMountRef} className="fixed inset-0 w-full h-full z-0" />

      {/* Title Screen */}
      {screen === 'title' && modal === 'none' && (
        <TitleOverlay
          progress={progress}
          onStartSolo={() => startSolo()}
          onOpenPuzzles={() => setModal('puzzles')}
          onStartTutorial={() => startTutorial(0)}
          onOpenVersus={() => setModal('versus')}
          onOpenOnline={() => {
            setMpError(null);
            setModal('online');
          }}
        />
      )}

      {/* Active Gameplay HUD */}
      {(screen === 'playing' || screen === 'paused') && (
        <GameHud
          state={simState}
          myRobotId={myRobotId}
          comboCallout={comboCallout}
          tutorialStepIndex={tutorialStepIndex}
          tutorialStepDone={tutorialStepDone}
          muted={progress.muted}
          reducedMotion={progress.reducedMotion}
          debugWireframe={debugWireframe}
          roomCode={mpLobby?.roomCode ?? null}
          connectionStatus={mpConnStatus}
          onMove={submitDirection}
          onToggleMute={handleToggleMute}
          onToggleReducedMotion={handleToggleReducedMotion}
          onToggleDebugWireframe={() => setDebugWireframe((v) => !v)}
          onRestart={handleRestartCurrent}
          onPause={() => setScreen('paused')}
          onNextTutorialStep={() => {
            if (tutorialStepIndex < TUTORIAL_STEPS.length - 1) {
              startTutorial(tutorialStepIndex + 1);
            } else {
              updateProgress((prev) => ({ ...prev, tutorialCompleted: true }));
              startSolo();
            }
          }}
          onExitTutorial={returnToTitle}
        />
      )}

      {/* Mode Setup Modals */}
      {modal === 'puzzles' && (
        <PuzzleSelectorModal
          progress={progress}
          onSelectPuzzle={startPuzzle}
          onClose={() => setModal('none')}
        />
      )}

      {modal === 'versus' && (
        <VersusSetupModal
          onStartVersus={startVersus}
          onClose={() => setModal('none')}
        />
      )}

      {modal === 'online' && (
        <OnlineLobbyModal
          initialRoomCode={initialRoomCode}
          defaultPlayerName={progress.playerName}
          lobby={mpLobby}
          myPlayerId={mpPlayerId}
          errorMessage={mpError}
          connectionStatus={mpConnStatus}
          onCreateRoom={(opts) => {
            setMpError(null);
            updateProgress((prev) => ({ ...prev, playerName: opts.playerName || prev.playerName }));
            mpClientRef.current?.createRoom(opts);
          }}
          onJoinRoom={(code, name) => {
            setMpError(null);
            updateProgress((prev) => ({ ...prev, playerName: name || prev.playerName }));
            mpClientRef.current?.joinRoom(code, name);
          }}
          onSetReady={(ready) => mpClientRef.current?.setReady(ready)}
          onSetMode={(mode) => mpClientRef.current?.setMode(mode)}
          onAddBot={(diff) => mpClientRef.current?.addBot(diff)}
          onRemoveBot={(seatIdx) => mpClientRef.current?.removeBot(seatIdx)}
          onStartMatch={() => mpClientRef.current?.startMatch()}
          onLeaveRoom={() => {
            mpClientRef.current?.leaveRoom();
            setMpLobby(null);
            setMpPlayerId(null);
          }}
          onClose={() => setModal('none')}
        />
      )}

      {/* Pause Modal */}
      {screen === 'paused' && (
        <PauseModal
          isOnline={isOnlineRef.current}
          muted={progress.muted}
          reducedMotion={progress.reducedMotion}
          onResume={() => setScreen('playing')}
          onRestart={handleRestartCurrent}
          onToggleMute={handleToggleMute}
          onToggleReducedMotion={handleToggleReducedMotion}
          onExitToTitle={returnToTitle}
        />
      )}

      {/* Results / Victory / Game Over Modal */}
      {screen === 'gameover' && (
        <ResultsModal
          state={simState}
          myRobotId={myRobotId}
          progress={progress}
          onPlayAgain={handleRestartCurrent}
          onNextPuzzle={nextPuzzleSpec ? () => startPuzzle(nextPuzzleSpec) : null}
          onRematch={
            isOnlineRef.current
              ? () => {
                  mpClientRef.current?.rematch();
                }
              : null
          }
          onExitToTitle={returnToTitle}
        />
      )}
    </div>
  );
}
