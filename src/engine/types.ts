import type { BotDifficulty } from './config';
import type { SeededRngState } from './rng';

export type Direction = 'up' | 'down' | 'left' | 'right';

export type FaceValue = 1 | 2 | 3 | 4 | 5 | 6;

export interface DieFaces {
  top: FaceValue;
  bottom: FaceValue;
  north: FaceValue;
  south: FaceValue;
  east: FaceValue;
  west: FaceValue;
}

export type DieState = 'rising' | 'active' | 'sinking';

export type DieMoveKind = 'none' | 'roll' | 'push';

export interface DieAnimation {
  kind: DieMoveKind;
  fromX: number;
  fromY: number;
  direction: Direction | null;
  fromFaces: DieFaces;
  elapsedMs: number;
  durationMs: number;
}

export interface DieEntity {
  id: number;
  x: number;
  y: number;
  faces: DieFaces;
  state: DieState;
  /** 0 -> 1 while rising */
  riseProgress: number;
  /** Group ID when state === 'sinking' */
  groupId: number | null;
  /** Remaining ms before group vanishes (synced from group) */
  sinkRemainingMs: number;
  sinkTotalMs: number;
  /** Ensures a die can clear and score strictly once */
  cleared: boolean;
  /** Last robot that rolled or pushed this die */
  lastMovedBy: string | null;
  lastMovedTick: number;
  /** Visual transition metadata */
  anim: DieAnimation | null;
}

export interface SinkingGroup {
  id: number;
  faceValue: FaceValue;
  dieIds: number[];
  ownerId: string | null;
  chainLevel: number;
  remainingMs: number;
  totalMs: number;
  isOnesClear: boolean;
  pendingPoints: number;
}

export type RobotMoveKind = 'none' | 'walk' | 'step' | 'roll' | 'push' | 'board' | 'bump';

export interface RobotAnimation {
  kind: RobotMoveKind;
  fromX: number;
  fromY: number;
  fromElevated: boolean;
  direction: Direction;
  elapsedMs: number;
  durationMs: number;
}

export interface RobotEntity {
  id: string;
  seatIndex: number;
  name: string;
  chassis: 'rover' | 'dome' | 'wedge' | 'loader' | 'gyro';
  colorHex: string;
  isBot: boolean;
  botDifficulty?: BotDifficulty;
  x: number;
  y: number;
  facing: Direction;
  hp: number;
  maxHp: number;
  alive: boolean;
  score: number;
  diceCleared: number;
  bestChain: number;
  moveCooldownMs: number;
  connected: boolean;
  forfeited: boolean;
  disconnectRemainingMs: number;
  eliminatedAtTick: number | null;
  anim: RobotAnimation | null;
}

export type GameMode =
  | 'solo'
  | 'puzzle'
  | 'tutorial'
  | 'versus_npc'
  | 'online_versus'
  | 'online_coop';

export type GameStatus = 'playing' | 'victory' | 'defeat' | 'draw' | 'finished';

export type SimEventType =
  | 'roll'
  | 'push'
  | 'step'
  | 'walk'
  | 'board'
  | 'bump'
  | 'spawn_start'
  | 'spawn_complete'
  | 'match_start'
  | 'chain_extend'
  | 'chain_steal'
  | 'ones_clear'
  | 'group_clear'
  | 'damage'
  | 'eliminated'
  | 'round_end';

export interface SimEvent {
  type: SimEventType;
  tick: number;
  actorId?: string;
  x?: number;
  y?: number;
  faceValue?: FaceValue;
  count?: number;
  chainLevel?: number;
  points?: number;
  damage?: number;
  previousOwnerId?: string | null;
  detail?: string;
}

export interface SimulationState {
  mode: GameMode;
  status: GameStatus;
  endReason: string;
  winnerId: string | null;
  width: number;
  height: number;
  tick: number;
  elapsedMs: number;
  remainingMs: number | null;
  /** Used in puzzle mode */
  puzzleId?: string;
  movesUsed: number;
  moveBudget: number | null;
  /** Used in co-op mode */
  sharedScore: number;
  coopTargetScore: number | null;
  /** Real-time spawning */
  spawnsEnabled: boolean;
  spawnTimerMs: number;
  nextDieId: number;
  nextGroupId: number;
  rng: SeededRngState;
  dice: DieEntity[];
  sinkingGroups: SinkingGroup[];
  robots: RobotEntity[];
  /** Events emitted on the latest tick (for VFX/audio) */
  events: SimEvent[];
}

export interface PlayerInput {
  robotId: string;
  direction: Direction;
}

export interface CreateGameOptions {
  mode: GameMode;
  seed?: number;
  width?: number;
  height?: number;
  durationSec?: number | null;
  moveBudget?: number | null;
  coopTargetScore?: number | null;
  spawnsEnabled?: boolean;
  puzzleId?: string;
  robots: Array<{
    id: string;
    seatIndex: number;
    name: string;
    isBot: boolean;
    botDifficulty?: BotDifficulty;
    x: number;
    y: number;
    facing?: Direction;
  }>;
  initialDice?: Array<{
    x: number;
    y: number;
    faces: DieFaces;
    state?: DieState;
    riseProgress?: number;
  }>;
  /** Optional config overrides for tests or custom rooms */
  chainDurationMs?: number;
  movementCooldownMs?: number;
  riseDurationMs?: number;
}

export interface RoomSeatInfo {
  seatIndex: number;
  playerId: string;
  name: string;
  isBot: boolean;
  botDifficulty?: BotDifficulty;
  ready: boolean;
  connected: boolean;
  forfeited: boolean;
  disconnectRemainingMs: number;
}

export interface RoomLobbyState {
  roomCode: string;
  hostPlayerId: string;
  mode: 'online_versus' | 'online_coop';
  phase: 'lobby' | 'playing' | 'finished';
  maxSeats: number;
  durationSec: number;
  coopTargetScore: number;
  reconnectGraceMs: number;
  seed: number;
  seats: RoomSeatInfo[];
}

export type ClientToServerMessage =
  | {
      type: 'create_room';
      playerName: string;
      mode: 'online_versus' | 'online_coop';
      durationSec?: number;
      coopTargetScore?: number;
      reconnectGraceMs?: number;
      seed?: number;
    }
  | {
      type: 'join_room';
      roomCode: string;
      playerName: string;
    }
  | {
      type: 'reconnect';
      roomCode: string;
      token: string;
    }
  | {
      type: 'set_ready';
      ready: boolean;
    }
  | {
      type: 'set_mode';
      mode: 'online_versus' | 'online_coop';
    }
  | {
      type: 'add_bot';
      difficulty: BotDifficulty;
    }
  | {
      type: 'remove_bot';
      seatIndex: number;
    }
  | {
      type: 'start_match';
    }
  | {
      type: 'rematch';
    }
  | {
      type: 'input';
      direction: Direction;
      seq?: number;
    }
  | {
      type: 'leave_room';
    };

export type ServerToClientMessage =
  | {
      type: 'room_joined';
      roomCode: string;
      playerId: string;
      seatIndex: number;
      token: string;
      lobby: RoomLobbyState;
      gameState: SimulationState | null;
    }
  | {
      type: 'lobby_update';
      lobby: RoomLobbyState;
    }
  | {
      type: 'state_sync';
      lobby: RoomLobbyState;
      gameState: SimulationState;
    }
  | {
      type: 'error';
      message: string;
    };
