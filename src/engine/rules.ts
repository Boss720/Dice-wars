import { GAME_CONFIG, ROBOT_UNITS } from './config.ts';
import {
  ALL_DIRECTIONS,
  ALL_VALID_ORIENTATIONS,
  cloneFaces,
  DIR_DELTA,
  rollDieFaces,
} from './dice.ts';
import { nextFloat, nextInt, normalizeSeed, pickOne } from './rng.ts';
import type {
  CreateGameOptions,
  DieEntity,
  Direction,
  FaceValue,
  PlayerInput,
  RobotEntity,
  SimEvent,
  SimulationState,
  SinkingGroup,
} from './types.ts';

export interface SimTimingOptions {
  chainDurationMs?: number;
  movementCooldownMs?: number;
  riseDurationMs?: number;
}

export function getDieAt(state: SimulationState, x: number, y: number): DieEntity | undefined {
  return state.dice.find((d) => !d.cleared && d.x === x && d.y === y);
}

export function getAliveRobotAt(
  state: SimulationState,
  x: number,
  y: number,
  excludeRobotId?: string,
): RobotEntity | undefined {
  return state.robots.find(
    (r) => r.alive && r.id !== excludeRobotId && r.x === x && r.y === y,
  );
}

export function isInBounds(state: SimulationState, x: number, y: number): boolean {
  return x >= 0 && y >= 0 && x < state.width && y < state.height;
}

export function isRobotOnDie(state: SimulationState, robot: RobotEntity): boolean {
  return getDieAt(state, robot.x, robot.y) !== undefined;
}

export function getCurrentSpawnIntervalMs(elapsedMs: number): number {
  const { initialIntervalMs, minIntervalMs, rampDurationSec } = GAME_CONFIG.spawnCadence;
  const t = Math.min(1, Math.max(0, elapsedMs / (rampDurationSec * 1000)));
  return Math.round(initialIntervalMs + (minIntervalMs - initialIntervalMs) * t);
}

function calculateGroupPoints(faceValue: FaceValue, count: number, chainLevel: number): number {
  const basePerDie = faceValue === 1 ? 100 : faceValue * 50;
  const extraCount = faceValue === 1 ? 0 : Math.max(0, count - faceValue);
  return Math.round((count * basePerDie + extraCount * 50) * chainLevel);
}

function calculateGroupDamage(faceValue: FaceValue, count: number, chainLevel: number): number {
  const perDie = faceValue === 1 ? 4 : faceValue + 2;
  return Math.max(6, Math.round(count * perDie * (1 + (chainLevel - 1) * 0.6)));
}

function wouldFormImmediateMatch(
  dice: DieEntity[],
  x: number,
  y: number,
  top: FaceValue,
): boolean {
  if (top === 1) return false;
  const visited = new Set<string>([`${x},${y}`]);
  const queue: Array<{ x: number; y: number }> = [{ x, y }];
  let count = 0;

  while (queue.length > 0) {
    const cur = queue.shift()!;
    count += 1;
    if (count >= top) return true;
    for (const dir of ALL_DIRECTIONS) {
      const nx = cur.x + DIR_DELTA[dir].dx;
      const ny = cur.y + DIR_DELTA[dir].dy;
      const key = `${nx},${ny}`;
      if (visited.has(key)) continue;
      const neighbor = dice.find(
        (d) => !d.cleared && d.state === 'active' && d.x === nx && d.y === ny && d.faces.top === top,
      );
      if (neighbor) {
        visited.add(key);
        queue.push({ x: nx, y: ny });
      }
    }
  }
  return false;
}

function pickSafeOrientation(state: SimulationState, x: number, y: number): DieEntity['faces'] {
  // Slight bias toward 2..5 for brisk action while keeping all 6 faces present
  for (let attempt = 0; attempt < 16; attempt++) {
    const candidate = pickOne(state.rng, ALL_VALID_ORIENTATIONS);
    if (!wouldFormImmediateMatch(state.dice, x, y, candidate.top)) {
      return cloneFaces(candidate);
    }
  }
  return cloneFaces(pickOne(state.rng, ALL_VALID_ORIENTATIONS));
}

export function createSimulation(options: CreateGameOptions): SimulationState {
  const width = options.width ?? GAME_CONFIG.defaultBoardWidth;
  const height = options.height ?? GAME_CONFIG.defaultBoardHeight;
  const rng = { state: normalizeSeed(options.seed ?? 1337) };

  const defaultDuration =
    options.mode === 'solo'
      ? GAME_CONFIG.soloDurationSec
      : options.mode === 'versus_npc' || options.mode === 'online_versus'
        ? GAME_CONFIG.versusDurationSec
        : options.mode === 'online_coop'
          ? GAME_CONFIG.coopDurationSec
          : null;

  const durationSec = options.durationSec !== undefined ? options.durationSec : defaultDuration;

  const robots: RobotEntity[] = options.robots.map((r) => {
    const spec = ROBOT_UNITS[r.seatIndex % ROBOT_UNITS.length];
    return {
      id: r.id,
      seatIndex: r.seatIndex,
      name: r.name || spec.callsign,
      chassis: spec.chassis,
      colorHex: spec.colorHex,
      isBot: r.isBot,
      botDifficulty: r.botDifficulty,
      x: r.x,
      y: r.y,
      facing: r.facing ?? 'down',
      hp: GAME_CONFIG.maxHp,
      maxHp: GAME_CONFIG.maxHp,
      alive: true,
      score: 0,
      diceCleared: 0,
      bestChain: 0,
      moveCooldownMs: 0,
      connected: true,
      forfeited: false,
      disconnectRemainingMs: 0,
      eliminatedAtTick: null,
      anim: null,
    };
  });

  const spawnsEnabled =
    options.spawnsEnabled !== undefined
      ? options.spawnsEnabled
      : options.mode !== 'puzzle' && options.mode !== 'tutorial';

  const state: SimulationState = {
    mode: options.mode,
    status: 'playing',
    endReason: '',
    winnerId: null,
    width,
    height,
    tick: 0,
    elapsedMs: 0,
    remainingMs: durationSec !== null ? durationSec * 1000 : null,
    puzzleId: options.puzzleId,
    movesUsed: 0,
    moveBudget: options.moveBudget ?? null,
    sharedScore: 0,
    coopTargetScore:
      options.coopTargetScore !== undefined
        ? options.coopTargetScore
        : options.mode === 'online_coop'
          ? GAME_CONFIG.coopTargetScore
          : null,
    spawnsEnabled,
    spawnTimerMs: GAME_CONFIG.spawnCadence.initialIntervalMs * 0.65,
    nextDieId: 1,
    nextGroupId: 1,
    rng,
    dice: [],
    sinkingGroups: [],
    robots,
    events: [],
  };

  if (options.initialDice) {
    for (const d of options.initialDice) {
      state.dice.push({
        id: state.nextDieId++,
        x: d.x,
        y: d.y,
        faces: cloneFaces(d.faces),
        state: d.state ?? 'active',
        riseProgress: d.state === 'rising' ? (d.riseProgress ?? 0) : 1,
        groupId: null,
        sinkRemainingMs: 0,
        sinkTotalMs: 0,
        cleared: false,
        lastMovedBy: null,
        lastMovedTick: -1,
        anim: null,
      });
    }
  } else {
    // Place one active die under every starting robot so everyone begins elevated and ready to roll
    for (const robot of state.robots) {
      if (!getDieAt(state, robot.x, robot.y)) {
        state.dice.push({
          id: state.nextDieId++,
          x: robot.x,
          y: robot.y,
          faces: pickSafeOrientation(state, robot.x, robot.y),
          state: 'active',
          riseProgress: 1,
          groupId: null,
          sinkRemainingMs: 0,
          sinkTotalMs: 0,
          cleared: false,
          lastMovedBy: null,
          lastMovedTick: -1,
          anim: null,
        });
      }
    }

    const targetCount = Math.min(
      width * height - 4,
      Math.max(GAME_CONFIG.spawnCadence.initialDiceCount, state.robots.length + 6),
    );
    const emptyCells: Array<{ x: number; y: number }> = [];
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        if (!getDieAt(state, x, y)) {
          emptyCells.push({ x, y });
        }
      }
    }

    while (state.dice.length < targetCount && emptyCells.length > 0) {
      const idx = nextInt(state.rng, 0, emptyCells.length - 1);
      const cell = emptyCells.splice(idx, 1)[0];
      state.dice.push({
        id: state.nextDieId++,
        x: cell.x,
        y: cell.y,
        faces: pickSafeOrientation(state, cell.x, cell.y),
        state: 'active',
        riseProgress: 1,
        groupId: null,
        sinkRemainingMs: 0,
        sinkTotalMs: 0,
        cleared: false,
        lastMovedBy: null,
        lastMovedTick: -1,
        anim: null,
      });
    }
  }

  return state;
}

export function getSpawnPositions(count: number, width: number, height: number): Array<{ x: number; y: number }> {
  const cx = Math.floor(width / 2);
  const cy = Math.floor(height / 2);
  if (count === 1) return [{ x: cx, y: cy }];
  const presets: Array<{ x: number; y: number }> = [
    { x: 1, y: 1 },
    { x: width - 2, y: height - 2 },
    { x: width - 2, y: 1 },
    { x: 1, y: height - 2 },
    { x: cx, y: cy },
  ];
  return presets.slice(0, count);
}

interface PlannedIntent {
  robot: RobotEntity;
  direction: Direction;
  action: 'walk' | 'step' | 'roll' | 'push' | 'board' | 'blocked';
  targetX: number;
  targetY: number;
  pushDestX?: number;
  pushDestY?: number;
  targetDieId?: number;
  curDieId?: number;
}

function evaluateIntent(state: SimulationState, robot: RobotEntity, direction: Direction): PlannedIntent {
  const { dx, dy } = DIR_DELTA[direction];
  const tx = robot.x + dx;
  const ty = robot.y + dy;

  if (!isInBounds(state, tx, ty)) {
    return { robot, direction, action: 'blocked', targetX: tx, targetY: ty };
  }

  const occupyingRobot = getAliveRobotAt(state, tx, ty, robot.id);
  if (occupyingRobot) {
    return { robot, direction, action: 'blocked', targetX: tx, targetY: ty };
  }

  const curDie = getDieAt(state, robot.x, robot.y);
  const targetDie = getDieAt(state, tx, ty);

  if (curDie) {
    if (targetDie) {
      // Stepping across to an adjacent die leaves both dice unchanged
      return {
        robot,
        direction,
        action: 'step',
        targetX: tx,
        targetY: ty,
        curDieId: curDie.id,
        targetDieId: targetDie.id,
      };
    }

    if (curDie.state === 'active') {
      // Roll active die into empty cell, carrying robot with it
      return {
        robot,
        direction,
        action: 'roll',
        targetX: tx,
        targetY: ty,
        curDieId: curDie.id,
      };
    }

    // Riding a rising or sinking die: step off onto empty deck cell
    return {
      robot,
      direction,
      action: 'step',
      targetX: tx,
      targetY: ty,
      curDieId: curDie.id,
    };
  }

  // Robot is on the deck
  if (!targetDie) {
    return { robot, direction, action: 'walk', targetX: tx, targetY: ty };
  }

  if (targetDie.state === 'rising' || targetDie.state === 'sinking') {
    // Board a rising die (or step onto a low sinking die)
    return {
      robot,
      direction,
      action: 'board',
      targetX: tx,
      targetY: ty,
      targetDieId: targetDie.id,
    };
  }

  // Pushing a standard ('active') die one cell without rotating when space permits
  const px = tx + dx;
  const py = ty + dy;
  if (!isInBounds(state, px, py)) {
    return { robot, direction, action: 'blocked', targetX: tx, targetY: ty };
  }
  if (getDieAt(state, px, py) || getAliveRobotAt(state, px, py, robot.id)) {
    return { robot, direction, action: 'blocked', targetX: tx, targetY: ty };
  }
  // Cannot push a die out from under another robot (already caught above by occupyingRobot at tx,ty)
  return {
    robot,
    direction,
    action: 'push',
    targetX: tx,
    targetY: ty,
    pushDestX: px,
    pushDestY: py,
    targetDieId: targetDie.id,
  };
}

function resolveSimultaneousInputs(
  state: SimulationState,
  inputs: PlayerInput[],
  movementCooldownMs: number,
  events: SimEvent[],
): void {
  if (inputs.length === 0) return;

  // Deduplicate: keep last input per robot for this tick
  const byRobot = new Map<string, Direction>();
  for (const inp of inputs) {
    byRobot.set(inp.robotId, inp.direction);
  }

  const robotCount = Math.max(1, state.robots.length);
  const candidates: Array<{ robot: RobotEntity; direction: Direction; priority: number }> = [];

  for (const [robotId, direction] of byRobot.entries()) {
    const robot = state.robots.find((r) => r.id === robotId);
    if (!robot || !robot.alive || robot.moveCooldownMs > 0) continue;
    // Rotating deterministic priority so no seat has a permanent tie-break advantage
    const priority = (robot.seatIndex + state.tick) % robotCount;
    candidates.push({ robot, direction, priority });
  }

  if (candidates.length === 0) return;

  candidates.sort((a, b) => a.priority - b.priority || a.robot.seatIndex - b.robot.seatIndex);

  const claimedCells = new Set<string>();
  const claimedDice = new Set<number>();

  for (const { robot, direction } of candidates) {
    robot.facing = direction;
    const intent = evaluateIntent(state, robot, direction);

    if (intent.action === 'blocked') {
      robot.anim = {
        kind: 'bump',
        fromX: robot.x,
        fromY: robot.y,
        fromElevated: isRobotOnDie(state, robot),
        direction,
        elapsedMs: 0,
        durationMs: 150,
      };
      robot.moveCooldownMs = Math.min(movementCooldownMs, 150);
      events.push({ type: 'bump', tick: state.tick, actorId: robot.id, x: robot.x, y: robot.y });
      continue;
    }

    const targetCellKey = `${intent.targetX},${intent.targetY}`;
    const pushCellKey =
      intent.pushDestX !== undefined && intent.pushDestY !== undefined
        ? `${intent.pushDestX},${intent.pushDestY}`
        : null;

    let conflict = claimedCells.has(targetCellKey);
    if (pushCellKey && claimedCells.has(pushCellKey)) conflict = true;
    if (intent.targetDieId !== undefined && claimedDice.has(intent.targetDieId)) conflict = true;
    if (intent.curDieId !== undefined && intent.action === 'roll' && claimedDice.has(intent.curDieId)) {
      conflict = true;
    }

    // Re-check live occupancy in case a higher-priority move placed an entity in our way
    if (!conflict) {
      if (getAliveRobotAt(state, intent.targetX, intent.targetY, robot.id)) conflict = true;
      if (intent.action === 'roll' && getDieAt(state, intent.targetX, intent.targetY)) conflict = true;
      if (
        intent.action === 'push' &&
        (getDieAt(state, intent.pushDestX!, intent.pushDestY!) ||
          getAliveRobotAt(state, intent.pushDestX!, intent.pushDestY!, robot.id))
      ) {
        conflict = true;
      }
    }

    if (conflict) {
      robot.anim = {
        kind: 'bump',
        fromX: robot.x,
        fromY: robot.y,
        fromElevated: isRobotOnDie(state, robot),
        direction,
        elapsedMs: 0,
        durationMs: 150,
      };
      robot.moveCooldownMs = Math.min(movementCooldownMs, 150);
      events.push({ type: 'bump', tick: state.tick, actorId: robot.id, x: robot.x, y: robot.y });
      continue;
    }

    const fromX = robot.x;
    const fromY = robot.y;
    const fromElevated = isRobotOnDie(state, robot);

    claimedCells.add(targetCellKey);
    if (pushCellKey) claimedCells.add(pushCellKey);

    if (intent.action === 'roll') {
      const die = state.dice.find((d) => d.id === intent.curDieId)!;
      claimedDice.add(die.id);
      const prevFaces = cloneFaces(die.faces);
      die.faces = rollDieFaces(die.faces, direction);
      die.x = intent.targetX;
      die.y = intent.targetY;
      die.lastMovedBy = robot.id;
      die.lastMovedTick = state.tick;
      die.anim = {
        kind: 'roll',
        fromX,
        fromY,
        direction,
        fromFaces: prevFaces,
        elapsedMs: 0,
        durationMs: GAME_CONFIG.rollAnimMs,
      };

      robot.x = intent.targetX;
      robot.y = intent.targetY;
      robot.moveCooldownMs = movementCooldownMs;
      robot.anim = {
        kind: 'roll',
        fromX,
        fromY,
        fromElevated: true,
        direction,
        elapsedMs: 0,
        durationMs: GAME_CONFIG.rollAnimMs,
      };
      state.movesUsed += 1;
      events.push({
        type: 'roll',
        tick: state.tick,
        actorId: robot.id,
        x: die.x,
        y: die.y,
        faceValue: die.faces.top,
      });
    } else if (intent.action === 'push') {
      const die = state.dice.find((d) => d.id === intent.targetDieId)!;
      claimedDice.add(die.id);
      const dieFromX = die.x;
      const dieFromY = die.y;
      die.x = intent.pushDestX!;
      die.y = intent.pushDestY!;
      // Pushing preserves exact face orientation without rotating
      die.lastMovedBy = robot.id;
      die.lastMovedTick = state.tick;
      die.anim = {
        kind: 'push',
        fromX: dieFromX,
        fromY: dieFromY,
        direction,
        fromFaces: cloneFaces(die.faces),
        elapsedMs: 0,
        durationMs: GAME_CONFIG.pushAnimMs,
      };

      robot.x = intent.targetX;
      robot.y = intent.targetY;
      robot.moveCooldownMs = movementCooldownMs;
      robot.anim = {
        kind: 'push',
        fromX,
        fromY,
        fromElevated: false,
        direction,
        elapsedMs: 0,
        durationMs: GAME_CONFIG.pushAnimMs,
      };
      state.movesUsed += 1;
      events.push({
        type: 'push',
        tick: state.tick,
        actorId: robot.id,
        x: die.x,
        y: die.y,
        faceValue: die.faces.top,
      });
    } else {
      // walk, step, or board (none of these move a die)
      robot.x = intent.targetX;
      robot.y = intent.targetY;
      robot.moveCooldownMs = Math.max(160, movementCooldownMs - 30);
      robot.anim = {
        kind: intent.action,
        fromX,
        fromY,
        fromElevated,
        direction,
        elapsedMs: 0,
        durationMs: GAME_CONFIG.stepAnimMs,
      };
      events.push({
        type: intent.action,
        tick: state.tick,
        actorId: robot.id,
        x: robot.x,
        y: robot.y,
      });
    }
  }
}

function getOrthogonalActiveComponent(
  state: SimulationState,
  start: DieEntity,
  visited: Set<number>,
): DieEntity[] {
  const face = start.faces.top;
  const comp: DieEntity[] = [];
  const queue: DieEntity[] = [start];
  visited.add(start.id);

  while (queue.length > 0) {
    const cur = queue.shift()!;
    comp.push(cur);
    for (const dir of ALL_DIRECTIONS) {
      const nx = cur.x + DIR_DELTA[dir].dx;
      const ny = cur.y + DIR_DELTA[dir].dy;
      const neighbor = getDieAt(state, nx, ny);
      if (
        neighbor &&
        neighbor.state === 'active' &&
        !neighbor.cleared &&
        neighbor.faces.top === face &&
        !visited.has(neighbor.id)
      ) {
        visited.add(neighbor.id);
        queue.push(neighbor);
      }
    }
  }
  return comp;
}

function pickGroupOwner(state: SimulationState, dice: DieEntity[]): string | null {
  let bestTick = -2;
  let owner: string | null = null;
  for (const d of dice) {
    if (d.lastMovedBy && d.lastMovedTick >= bestTick) {
      bestTick = d.lastMovedTick;
      owner = d.lastMovedBy;
    }
  }
  if (owner) return owner;
  return state.robots.find((r) => r.alive)?.id ?? state.robots[0]?.id ?? null;
}

function evaluateMatchesAndChains(
  state: SimulationState,
  chainDurationMs: number,
  events: SimEvent[],
): void {
  // 1. Chain Extensions: any active die (faces 2..6) in orthogonal edge contact with a sinking group of the same face
  let extendedAny = true;
  while (extendedAny) {
    extendedAny = false;
    const activeNonOnes = state.dice.filter(
      (d) => !d.cleared && d.state === 'active' && d.faces.top >= 2,
    );

    for (const die of activeNonOnes) {
      if (die.state !== 'active') continue;
      const adjacentGroups: SinkingGroup[] = [];

      for (const dir of ALL_DIRECTIONS) {
        const nx = die.x + DIR_DELTA[dir].dx;
        const ny = die.y + DIR_DELTA[dir].dy;
        const neighbor = getDieAt(state, nx, ny);
        if (neighbor && neighbor.state === 'sinking' && neighbor.groupId !== null) {
          const grp = state.sinkingGroups.find((g) => g.id === neighbor.groupId);
          if (grp && !grp.isOnesClear && grp.faceValue === die.faces.top) {
            if (!adjacentGroups.some((g) => g.id === grp.id)) {
              adjacentGroups.push(grp);
            }
          }
        }
      }

      if (adjacentGroups.length === 0) continue;

      // Collect the entire edge-connected active component of matching face touching the sinking group
      const visited = new Set<number>();
      const joining = getOrthogonalActiveComponent(state, die, visited);

      // Merge into primary group (highest chainLevel, then lowest id)
      adjacentGroups.sort((a, b) => b.chainLevel - a.chainLevel || a.id - b.id);
      const primary = adjacentGroups[0];
      const previousOwnerId = primary.ownerId;

      for (let i = 1; i < adjacentGroups.length; i++) {
        const other = adjacentGroups[i];
        for (const id of other.dieIds) {
          if (!primary.dieIds.includes(id)) {
            primary.dieIds.push(id);
          }
          const d = state.dice.find((item) => item.id === id);
          if (d) d.groupId = primary.id;
        }
        primary.chainLevel = Math.max(primary.chainLevel, other.chainLevel);
        state.sinkingGroups = state.sinkingGroups.filter((g) => g.id !== other.id);
      }

      for (const jd of joining) {
        jd.state = 'sinking';
        jd.groupId = primary.id;
        jd.sinkRemainingMs = chainDurationMs;
        jd.sinkTotalMs = chainDurationMs;
        if (!primary.dieIds.includes(jd.id)) {
          primary.dieIds.push(jd.id);
        }
      }

      primary.chainLevel += 1;
      primary.remainingMs = chainDurationMs;
      primary.totalMs = chainDurationMs;

      for (const id of primary.dieIds) {
        const member = state.dice.find((item) => item.id === id);
        if (member) {
          member.sinkRemainingMs = chainDurationMs;
          member.sinkTotalMs = chainDurationMs;
        }
      }

      const extenderOwner = pickGroupOwner(state, joining);
      if (extenderOwner) {
        primary.ownerId = extenderOwner;
      }

      primary.pendingPoints = calculateGroupPoints(
        primary.faceValue,
        primary.dieIds.length,
        primary.chainLevel,
      );

      if (previousOwnerId && primary.ownerId && previousOwnerId !== primary.ownerId) {
        events.push({
          type: 'chain_steal',
          tick: state.tick,
          actorId: primary.ownerId,
          previousOwnerId,
          x: die.x,
          y: die.y,
          faceValue: primary.faceValue,
          count: joining.length,
          chainLevel: primary.chainLevel,
          points: primary.pendingPoints,
        });
      } else {
        events.push({
          type: 'chain_extend',
          tick: state.tick,
          actorId: primary.ownerId ?? undefined,
          x: die.x,
          y: die.y,
          faceValue: primary.faceValue,
          count: joining.length,
          chainLevel: primary.chainLevel,
          points: primary.pendingPoints,
        });
      }

      extendedAny = true;
    }
  }

  // 2. Ones Special Rule:
  // Bringing a 1 into edge contact with a sinking group triggers a board-wide clear
  // of all eligible active top-face 1s (excluding any 1 currently carrying a robot).
  const movedOnes = state.dice.filter(
    (d) =>
      !d.cleared &&
      d.state === 'active' &&
      d.faces.top === 1 &&
      d.lastMovedTick === state.tick,
  );

  for (const triggerOne of movedOnes) {
    if (triggerOne.state !== 'active') continue;
    let touchingGroup: SinkingGroup | null = null;
    for (const dir of ALL_DIRECTIONS) {
      const nx = triggerOne.x + DIR_DELTA[dir].dx;
      const ny = triggerOne.y + DIR_DELTA[dir].dy;
      const neighbor = getDieAt(state, nx, ny);
      if (neighbor && neighbor.state === 'sinking' && neighbor.groupId !== null) {
        const grp = state.sinkingGroups.find((g) => g.id === neighbor.groupId);
        if (grp && !grp.isOnesClear) {
          touchingGroup = grp;
          break;
        }
      }
    }

    if (!touchingGroup) continue;

    // Collect all eligible active top-face 1s on the board, EXCLUDING any carrying an alive robot
    const eligibleOnes = state.dice.filter(
      (d) =>
        !d.cleared &&
        d.state === 'active' &&
        d.faces.top === 1 &&
        getAliveRobotAt(state, d.x, d.y) === undefined,
    );

    if (eligibleOnes.length === 0) continue;

    const groupId = state.nextGroupId++;
    const chainLevel = Math.max(2, touchingGroup.chainLevel + 1);
    const ownerId = triggerOne.lastMovedBy ?? touchingGroup.ownerId;
    const pendingPoints = calculateGroupPoints(1, eligibleOnes.length, chainLevel);

    const onesGroup: SinkingGroup = {
      id: groupId,
      faceValue: 1,
      dieIds: eligibleOnes.map((d) => d.id),
      ownerId,
      chainLevel,
      remainingMs: chainDurationMs,
      totalMs: chainDurationMs,
      isOnesClear: true,
      pendingPoints,
    };

    for (const od of eligibleOnes) {
      od.state = 'sinking';
      od.groupId = groupId;
      od.sinkRemainingMs = chainDurationMs;
      od.sinkTotalMs = chainDurationMs;
    }

    state.sinkingGroups.push(onesGroup);
    events.push({
      type: 'ones_clear',
      tick: state.tick,
      actorId: ownerId ?? undefined,
      x: triggerOne.x,
      y: triggerOne.y,
      faceValue: 1,
      count: eligibleOnes.length,
      chainLevel,
      points: pendingPoints,
    });
  }

  // 3. Normal Matches (faces 2..6): edge-connected component of >= N dice showing N on top
  const visited = new Set<number>();
  for (const die of state.dice) {
    if (die.cleared || die.state !== 'active' || die.faces.top < 2 || visited.has(die.id)) {
      continue;
    }
    const comp = getOrthogonalActiveComponent(state, die, visited);
    if (comp.length >= die.faces.top) {
      const groupId = state.nextGroupId++;
      const ownerId = pickGroupOwner(state, comp);
      const pendingPoints = calculateGroupPoints(die.faces.top, comp.length, 1);

      const group: SinkingGroup = {
        id: groupId,
        faceValue: die.faces.top,
        dieIds: comp.map((d) => d.id),
        ownerId,
        chainLevel: 1,
        remainingMs: chainDurationMs,
        totalMs: chainDurationMs,
        isOnesClear: false,
        pendingPoints,
      };

      for (const cd of comp) {
        cd.state = 'sinking';
        cd.groupId = groupId;
        cd.sinkRemainingMs = chainDurationMs;
        cd.sinkTotalMs = chainDurationMs;
      }

      state.sinkingGroups.push(group);
      events.push({
        type: 'match_start',
        tick: state.tick,
        actorId: ownerId ?? undefined,
        x: die.x,
        y: die.y,
        faceValue: die.faces.top,
        count: comp.length,
        chainLevel: 1,
        points: pendingPoints,
      });
    }
  }
}

function advanceSinkingGroups(
  state: SimulationState,
  dtMs: number,
  events: SimEvent[],
): void {
  const remainingGroups: SinkingGroup[] = [];

  for (const group of state.sinkingGroups) {
    group.remainingMs = Math.max(0, group.remainingMs - dtMs);

    if (group.remainingMs > 0) {
      for (const id of group.dieIds) {
        const die = state.dice.find((d) => d.id === id);
        if (die) {
          die.sinkRemainingMs = group.remainingMs;
          die.sinkTotalMs = group.totalMs;
        }
      }
      remainingGroups.push(group);
      continue;
    }

    // Expire & clear this group: each die clears and scores strictly once
    const clearingDice = state.dice.filter(
      (d) => !d.cleared && group.dieIds.includes(d.id),
    );
    if (clearingDice.length === 0) continue;

    for (const d of clearingDice) {
      d.cleared = true;
    }

    const clearedIds = new Set(clearingDice.map((d) => d.id));
    state.dice = state.dice.filter((d) => !clearedIds.has(d.id));

    const points = calculateGroupPoints(group.faceValue, clearingDice.length, group.chainLevel);
    const owner = state.robots.find((r) => r.id === group.ownerId);

    if (owner) {
      owner.score += points;
      owner.diceCleared += clearingDice.length;
      if (group.chainLevel > owner.bestChain) {
        owner.bestChain = group.chainLevel;
      }
    }

    if (state.mode === 'online_coop') {
      state.sharedScore += points;
    }

    const avgX = Math.round(
      clearingDice.reduce((acc, d) => acc + d.x, 0) / clearingDice.length,
    );
    const avgY = Math.round(
      clearingDice.reduce((acc, d) => acc + d.y, 0) / clearingDice.length,
    );

    events.push({
      type: 'group_clear',
      tick: state.tick,
      actorId: group.ownerId ?? undefined,
      x: avgX,
      y: avgY,
      faceValue: group.faceValue,
      count: clearingDice.length,
      chainLevel: group.chainLevel,
      points,
    });

    // In competitive modes, clearing deals damage to rival robots once the dice disappear
    if (state.mode === 'versus_npc' || state.mode === 'online_versus') {
      const damage = calculateGroupDamage(group.faceValue, clearingDice.length, group.chainLevel);
      for (const rival of state.robots) {
        if (!rival.alive || rival.id === group.ownerId) continue;
        rival.hp = Math.max(0, rival.hp - damage);
        events.push({
          type: 'damage',
          tick: state.tick,
          actorId: rival.id,
          damage,
          x: rival.x,
          y: rival.y,
        });
        if (rival.hp <= 0) {
          rival.alive = false;
          rival.eliminatedAtTick = state.tick;
          events.push({
            type: 'eliminated',
            tick: state.tick,
            actorId: rival.id,
            x: rival.x,
            y: rival.y,
          });
        }
      }
    }
  }

  state.sinkingGroups = remainingGroups;
}

function advanceRisingDiceAndSpawns(
  state: SimulationState,
  dtMs: number,
  riseDurationMs: number,
  events: SimEvent[],
): boolean {
  let completedRise = false;

  for (const die of state.dice) {
    if (die.state !== 'rising') continue;
    die.riseProgress = Math.min(1, die.riseProgress + dtMs / riseDurationMs);
    if (die.riseProgress >= 1) {
      die.state = 'active';
      die.riseProgress = 1;
      completedRise = true;
      events.push({
        type: 'spawn_complete',
        tick: state.tick,
        x: die.x,
        y: die.y,
        faceValue: die.faces.top,
      });
    }
  }

  if (!state.spawnsEnabled) return completedRise;

  state.spawnTimerMs -= dtMs;
  if (state.spawnTimerMs <= 0) {
    const risingCount = state.dice.filter((d) => d.state === 'rising').length;
    if (risingCount < GAME_CONFIG.spawnCadence.maxConcurrentRising) {
      // Find free deck cells (no die AND no alive robot standing on empty deck cell?
      // Wait: new dice rise from free deck cells — empty cells without a die or robot)
      const freeCells: Array<{ x: number; y: number }> = [];
      for (let y = 0; y < state.height; y++) {
        for (let x = 0; x < state.width; x++) {
          if (!getDieAt(state, x, y) && !getAliveRobotAt(state, x, y)) {
            freeCells.push({ x, y });
          }
        }
      }

      if (freeCells.length > 0) {
        const cell = pickOne(state.rng, freeCells);
        const faces = pickSafeOrientation(state, cell.x, cell.y);
        state.dice.push({
          id: state.nextDieId++,
          x: cell.x,
          y: cell.y,
          faces,
          state: 'rising',
          riseProgress: 0,
          groupId: null,
          sinkRemainingMs: 0,
          sinkTotalMs: 0,
          cleared: false,
          lastMovedBy: null,
          lastMovedTick: -1,
          anim: null,
        });
        events.push({
          type: 'spawn_start',
          tick: state.tick,
          x: cell.x,
          y: cell.y,
          faceValue: faces.top,
        });
      }
    }

    // Small deterministic jitter ±10% around current cadence curve
    const baseInterval = getCurrentSpawnIntervalMs(state.elapsedMs);
    const jitter = 0.9 + nextFloat(state.rng) * 0.2;
    state.spawnTimerMs = Math.round(baseInterval * jitter);
  }

  return completedRise;
}

function checkEndConditions(state: SimulationState, events: SimEvent[]): void {
  if (state.status !== 'playing') return;

  if (state.mode === 'puzzle') {
    if (state.dice.length === 0) {
      state.status = 'victory';
      state.winnerId = state.robots[0]?.id ?? null;
      state.endReason = 'Deck cleared within move budget';
      events.push({ type: 'round_end', tick: state.tick, detail: state.endReason });
      return;
    }
    if (
      state.moveBudget !== null &&
      state.movesUsed >= state.moveBudget &&
      state.sinkingGroups.length === 0
    ) {
      state.status = 'defeat';
      state.endReason = 'Move budget exhausted with dice remaining';
      events.push({ type: 'round_end', tick: state.tick, detail: state.endReason });
      return;
    }
    return;
  }

  if (state.mode === 'tutorial') {
    return;
  }

  if (state.mode === 'solo') {
    if (state.remainingMs !== null && state.remainingMs <= 0) {
      state.status = 'finished';
      state.winnerId = state.robots[0]?.id ?? null;
      state.endReason = 'Time expired';
      events.push({ type: 'round_end', tick: state.tick, detail: state.endReason });
      return;
    }
    if (state.dice.length >= state.width * state.height && state.sinkingGroups.length === 0) {
      state.status = 'defeat';
      state.endReason = 'Cargo deck filled with no pending clear';
      events.push({ type: 'round_end', tick: state.tick, detail: state.endReason });
      return;
    }
    return;
  }

  if (state.mode === 'online_coop') {
    if (state.coopTargetScore !== null && state.sharedScore >= state.coopTargetScore) {
      state.status = 'victory';
      state.endReason = 'Shared score target reached';
      events.push({ type: 'round_end', tick: state.tick, detail: state.endReason });
      return;
    }
    if (state.remainingMs !== null && state.remainingMs <= 0) {
      state.status = 'defeat';
      state.endReason = 'Time expired before reaching shared target';
      events.push({ type: 'round_end', tick: state.tick, detail: state.endReason });
      return;
    }
    if (state.dice.length >= state.width * state.height && state.sinkingGroups.length === 0) {
      state.status = 'defeat';
      state.endReason = 'Cargo deck filled with no pending clear';
      events.push({ type: 'round_end', tick: state.tick, detail: state.endReason });
      return;
    }
    return;
  }

  // Competitive: versus_npc & online_versus
  const alive = state.robots.filter((r) => r.alive);
  if (alive.length === 1) {
    state.status = 'finished';
    state.winnerId = alive[0].id;
    state.endReason = `${alive[0].name} is last robot standing`;
    events.push({ type: 'round_end', tick: state.tick, detail: state.endReason });
    return;
  }
  if (alive.length === 0) {
    state.status = 'draw';
    state.winnerId = null;
    state.endReason = 'Simultaneous knockout — Draw';
    events.push({ type: 'round_end', tick: state.tick, detail: state.endReason });
    return;
  }

  if (state.remainingMs !== null && state.remainingMs <= 0) {
    const maxHp = Math.max(...alive.map((r) => r.hp));
    const leaders = alive.filter((r) => r.hp === maxHp);
    if (leaders.length === 1) {
      state.status = 'finished';
      state.winnerId = leaders[0].id;
      state.endReason = `Time limit — ${leaders[0].name} leads on hull integrity (${maxHp} HP)`;
    } else {
      state.status = 'draw';
      state.winnerId = null;
      state.endReason = `Time limit — Equal hull integrity (${maxHp} HP) draw`;
    }
    events.push({ type: 'round_end', tick: state.tick, detail: state.endReason });
  }
}

/**
 * Advances the deterministic simulation by one fixed tick (`dtMs`).
 * Shared verbatim across Solo, Puzzles, Tutorial, Versus NPCs, and Online Server.
 */
export function stepSimulation(
  state: SimulationState,
  inputs: PlayerInput[],
  dtMs: number = GAME_CONFIG.tickMs,
  timing?: SimTimingOptions,
): SimEvent[] {
  const events: SimEvent[] = [];
  state.events = events;

  if (state.status !== 'playing') {
    return events;
  }

  const chainDurationMs = timing?.chainDurationMs ?? GAME_CONFIG.chainDurationMs;
  const movementCooldownMs = timing?.movementCooldownMs ?? GAME_CONFIG.movementCooldownMs;
  const riseDurationMs = timing?.riseDurationMs ?? GAME_CONFIG.riseDurationMs;

  state.tick += 1;
  state.elapsedMs += dtMs;
  if (state.remainingMs !== null) {
    state.remainingMs = Math.max(0, state.remainingMs - dtMs);
  }

  // Advance cooldowns and visual animation clocks
  for (const robot of state.robots) {
    if (robot.moveCooldownMs > 0) {
      robot.moveCooldownMs = Math.max(0, robot.moveCooldownMs - dtMs);
    }
    if (robot.anim) {
      robot.anim.elapsedMs += dtMs;
      if (robot.anim.elapsedMs >= robot.anim.durationMs) {
        robot.anim = null;
      }
    }
  }

  for (const die of state.dice) {
    if (die.anim) {
      die.anim.elapsedMs += dtMs;
      if (die.anim.elapsedMs >= die.anim.durationMs) {
        die.anim = null;
      }
    }
  }

  // 1. Resolve directional inputs simultaneously and deterministically
  resolveSimultaneousInputs(state, inputs, movementCooldownMs, events);

  // 2. Evaluate chain extensions, ones clears, and new 2..6 matches
  evaluateMatchesAndChains(state, chainDurationMs, events);

  // 3. Advance sinking groups and expire completed clears
  advanceSinkingGroups(state, dtMs, events);

  // 4. Advance rising dice & spawn new dice with escalating cadence
  const anyRose = advanceRisingDiceAndSpawns(state, dtMs, riseDurationMs, events);
  if (anyRose) {
    evaluateMatchesAndChains(state, chainDurationMs, events);
  }

  // 5. Evaluate mode-specific victory / defeat / draw conditions
  checkEndConditions(state, events);

  state.events = events;
  return events;
}

/**
 * Forces a player forfeit (used by online server when reconnect grace expires).
 */
export function forfeitRobot(state: SimulationState, robotId: string): void {
  const robot = state.robots.find((r) => r.id === robotId);
  if (!robot) return;
  robot.forfeited = true;
  robot.connected = false;
  robot.alive = false;
  robot.hp = 0;
  robot.eliminatedAtTick = state.tick;

  if (state.status !== 'playing') return;

  if (state.mode === 'online_coop') {
    state.status = 'defeat';
    state.endReason = `${robot.name} disconnected — Co-op round ended`;
    state.events = [{ type: 'round_end', tick: state.tick, detail: state.endReason }];
    return;
  }

  const events: SimEvent[] = [];
  checkEndConditions(state, events);
  if (events.length > 0) {
    state.events = [...state.events, ...events];
  }
}

export function cloneSimulationState(state: SimulationState): SimulationState {
  return JSON.parse(JSON.stringify(state)) as SimulationState;
}
