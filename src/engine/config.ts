export type BotDifficulty = 'cadet' | 'operator' | 'chief';

export interface SpawnCadenceConfig {
  /** Initial interval between dice spawns at t=0 (ms) */
  initialIntervalMs: number;
  /** Minimum interval between dice spawns at peak pressure (ms) */
  minIntervalMs: number;
  /** Seconds over which spawn pressure ramps from initial to minimum */
  rampDurationSec: number;
  /** Number of starting active dice placed on real-time boards */
  initialDiceCount: number;
  /** Maximum dice simultaneously in the rising state */
  maxConcurrentRising: number;
}

export interface DifficultyConfig {
  label: string;
  reactionMs: number;
  searchDepth: 1 | 2 | 3;
}

export interface OrbitalPipsConfig {
  /** Deterministic simulation tick interval (ms) */
  tickMs: number;
  /** Standard board dimensions for real-time modes */
  defaultBoardWidth: number;
  defaultBoardHeight: number;
  /** Cooldown between consecutive directional moves for a robot (ms) */
  movementCooldownMs: number;
  /** Visual animation durations (ms) */
  rollAnimMs: number;
  pushAnimMs: number;
  stepAnimMs: number;
  /** Time a newly spawning die takes to rise from the deck hatch (ms) */
  riseDurationMs: number;
  /** Duration of the sinking chain window before a matched group vanishes (ms) */
  chainDurationMs: number;
  /** Solo score attack round duration (seconds) */
  soloDurationSec: number;
  /** Versus NPC & Online competitive round duration (seconds) */
  versusDurationSec: number;
  /** 2-player online cooperative score attack duration (seconds) */
  coopDurationSec: number;
  /** Shared score target to win 2-player co-op */
  coopTargetScore: number;
  /** Starting & maximum HP in competitive modes */
  maxHp: number;
  /** Grace period for a disconnected online player to reclaim their seat (ms) */
  reconnectGraceMs: number;
  /** Spawn cadence and pressure curve */
  spawnCadence: SpawnCadenceConfig;
  /** NPC difficulty presets (same legal inputs & cooldowns as humans) */
  npcDifficulties: Record<BotDifficulty, DifficultyConfig>;
}

/**
 * Single centralized configuration for tuning spawn cadence, movement timing,
 * chain duration, match timers, and bot difficulty across solo, NPC, and online play.
 */
export const GAME_CONFIG: OrbitalPipsConfig = {
  tickMs: 50,
  defaultBoardWidth: 7,
  defaultBoardHeight: 7,
  movementCooldownMs: 240,
  rollAnimMs: 230,
  pushAnimMs: 215,
  stepAnimMs: 190,
  riseDurationMs: 2200,
  chainDurationMs: 3600,
  soloDurationSec: 180,
  versusDurationSec: 180,
  coopDurationSec: 180,
  coopTargetScore: 3000,
  maxHp: 100,
  reconnectGraceMs: 20000,
  spawnCadence: {
    initialIntervalMs: 4600,
    minIntervalMs: 1850,
    rampDurationSec: 170,
    initialDiceCount: 11,
    maxConcurrentRising: 2,
  },
  npcDifficulties: {
    cadet: {
      label: 'Cadet',
      reactionMs: 920,
      searchDepth: 1,
    },
    operator: {
      label: 'Operator',
      reactionMs: 540,
      searchDepth: 2,
    },
    chief: {
      label: 'Chief',
      reactionMs: 300,
      searchDepth: 3,
    },
  },
};

export interface RobotUnitSpec {
  id: string;
  callsign: string;
  chassis: 'rover' | 'dome' | 'wedge' | 'loader' | 'gyro';
  colorHex: string;
  accentHex: string;
  colorInt: number;
  accentInt: number;
}

export const ROBOT_UNITS: RobotUnitSpec[] = [
  {
    id: 'vex',
    callsign: 'VEX-01',
    chassis: 'rover',
    colorHex: '#f59e0b',
    accentHex: '#fef3c7',
    colorInt: 0xf59e0b,
    accentInt: 0xfef3c7,
  },
  {
    id: 'kora',
    callsign: 'KORA-02',
    chassis: 'dome',
    colorHex: '#38bdf8',
    accentHex: '#e0f2fe',
    colorInt: 0x38bdf8,
    accentInt: 0xe0f2fe,
  },
  {
    id: 'dart',
    callsign: 'DART-03',
    chassis: 'wedge',
    colorHex: '#f43f5e',
    accentHex: '#ffe4e6',
    colorInt: 0xf43f5e,
    accentInt: 0xffe4e6,
  },
  {
    id: 'mule',
    callsign: 'MULE-04',
    chassis: 'loader',
    colorHex: '#10b981',
    accentHex: '#d1fae5',
    colorInt: 0x10b981,
    accentInt: 0xd1fae5,
  },
  {
    id: 'lyra',
    callsign: 'LYRA-05',
    chassis: 'gyro',
    colorHex: '#a78bfa',
    accentHex: '#ede9fe',
    colorInt: 0xa78bfa,
    accentInt: 0xede9fe,
  },
];
