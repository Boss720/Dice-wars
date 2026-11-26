import { GAME_CONFIG, type BotDifficulty } from './config.ts';
import { ALL_DIRECTIONS, DIR_DELTA, rollDieFaces } from './dice.ts';
import { getAliveRobotAt, getDieAt, isInBounds } from './rules.ts';
import type { DieEntity, Direction, RobotEntity, SimulationState } from './types.ts';

interface BotTracker {
  thinkTimerMs: number;
  lastDir: Direction | null;
}

const OPPOSITE_DIR: Record<Direction, Direction> = {
  up: 'down',
  down: 'up',
  left: 'right',
  right: 'left',
};

/**
 * Deterministic NPC bot controller.
 * Uses the exact same legal inputs and movement cooldowns as human players,
 * scaling reaction time and lookahead search depth across 3 difficulties.
 */
export class BotController {
  private trackers = new Map<string, BotTracker>();

  reset(): void {
    this.trackers.clear();
  }

  collectBotInputs(state: SimulationState, dtMs: number): Array<{ robotId: string; direction: Direction }> {
    const inputs: Array<{ robotId: string; direction: Direction }> = [];
    if (state.status !== 'playing') return inputs;

    for (const robot of state.robots) {
      if (!robot.isBot || !robot.alive) continue;
      const diff: BotDifficulty = robot.botDifficulty ?? 'operator';
      const cfg = GAME_CONFIG.npcDifficulties[diff];

      let tracker = this.trackers.get(robot.id);
      if (!tracker) {
        // Stagger initial reaction slightly by seat so bots feel organic yet deterministic
        tracker = {
          thinkTimerMs: Math.round(cfg.reactionMs * (0.4 + (robot.seatIndex % 4) * 0.15)),
          lastDir: null,
        };
        this.trackers.set(robot.id, tracker);
      }

      tracker.thinkTimerMs -= dtMs;
      if (tracker.thinkTimerMs > 0 || robot.moveCooldownMs > 0) continue;

      const dir = chooseBestDirection(state, robot, cfg.searchDepth, tracker.lastDir);
      tracker.thinkTimerMs = cfg.reactionMs;
      if (dir) {
        tracker.lastDir = dir;
        inputs.push({ robotId: robot.id, direction: dir });
      }
    }

    return inputs;
  }
}

function countOrthogonalSameFace(
  state: SimulationState,
  x: number,
  y: number,
  face: number,
  ignoreDieId?: number,
): number {
  const visited = new Set<string>([`${x},${y}`]);
  const queue: Array<{ x: number; y: number }> = [{ x, y }];
  let count = 0;

  while (queue.length > 0) {
    const cur = queue.shift()!;
    count += 1;
    for (const dir of ALL_DIRECTIONS) {
      const nx = cur.x + DIR_DELTA[dir].dx;
      const ny = cur.y + DIR_DELTA[dir].dy;
      const key = `${nx},${ny}`;
      if (visited.has(key)) continue;
      const n = getDieAt(state, nx, ny);
      if (n && n.id !== ignoreDieId && n.state === 'active' && n.faces.top === face) {
        visited.add(key);
        queue.push({ x: nx, y: ny });
      }
    }
  }
  return count;
}

function touchesSinkingGroupOfFace(
  state: SimulationState,
  x: number,
  y: number,
  face: number,
  robotId: string,
): { touches: boolean; isSteal: boolean; chainLevel: number } {
  for (const dir of ALL_DIRECTIONS) {
    const nx = x + DIR_DELTA[dir].dx;
    const ny = y + DIR_DELTA[dir].dy;
    const n = getDieAt(state, nx, ny);
    if (n && n.state === 'sinking' && n.groupId !== null) {
      const grp = state.sinkingGroups.find((g) => g.id === n.groupId);
      if (grp && !grp.isOnesClear && grp.faceValue === face) {
        return {
          touches: true,
          isSteal: grp.ownerId !== null && grp.ownerId !== robotId,
          chainLevel: grp.chainLevel,
        };
      }
    }
  }
  return { touches: false, isSteal: false, chainLevel: 0 };
}

function touchesAnySinkingGroup(state: SimulationState, x: number, y: number): boolean {
  for (const dir of ALL_DIRECTIONS) {
    const nx = x + DIR_DELTA[dir].dx;
    const ny = y + DIR_DELTA[dir].dy;
    const n = getDieAt(state, nx, ny);
    if (n && n.state === 'sinking') return true;
  }
  return false;
}

function scoreDiePlacement(
  state: SimulationState,
  robot: RobotEntity,
  dieId: number,
  x: number,
  y: number,
  topFace: number,
  isPushFromDeck: boolean,
): number {
  let score = 0;

  if (topFace === 1) {
    if (touchesAnySinkingGroup(state, x, y)) {
      const eligibleOnes = state.dice.filter(
        (d) =>
          !d.cleared &&
          d.state === 'active' &&
          d.faces.top === 1 &&
          (d.id === dieId ? isPushFromDeck : getAliveRobotAt(state, d.x, d.y) === undefined),
      ).length;
      if (eligibleOnes > 0) {
        score += 180 + eligibleOnes * 45;
      }
    }
    return score;
  }

  // Chain extension / steal check (highest tactical value!)
  const sinkInfo = touchesSinkingGroupOfFace(state, x, y, topFace, robot.id);
  if (sinkInfo.touches) {
    score += 320 + sinkInfo.chainLevel * 80 + (sinkInfo.isSteal ? 180 : 0);
  }

  // Normal match completion check
  const compSize = countOrthogonalSameFace(state, x, y, topFace, dieId);
  if (compSize >= topFace) {
    score += 220 + topFace * 35 + (compSize - topFace) * 30;
  } else if (compSize > 1) {
    // Progress toward a match
    score += compSize * 24 + (topFace <= 3 ? 16 : 8);
  }

  // Proximity to matching active dice or sinking groups
  for (const other of state.dice) {
    if (other.id === dieId || other.cleared) continue;
    const dist = Math.abs(other.x - x) + Math.abs(other.y - y);
    if (other.state === 'sinking' && other.faces.top === topFace) {
      score += Math.max(0, 48 - dist * 10);
    } else if (other.state === 'active' && other.faces.top === topFace) {
      score += Math.max(0, 22 - dist * 4);
    }
  }

  return score;
}

function evaluateRollLookahead(
  state: SimulationState,
  robot: RobotEntity,
  die: DieEntity,
  x: number,
  y: number,
  faces: DieEntity['faces'],
  depthRemaining: number,
  visited: Set<string>,
): number {
  let best = scoreDiePlacement(state, robot, die.id, x, y, faces.top, false);
  if (depthRemaining <= 0) return best;

  for (const dir of ALL_DIRECTIONS) {
    const nx = x + DIR_DELTA[dir].dx;
    const ny = y + DIR_DELTA[dir].dy;
    if (!isInBounds(state, nx, ny)) continue;
    const blocker = getDieAt(state, nx, ny);
    if (blocker && blocker.id !== die.id) continue;
    if (getAliveRobotAt(state, nx, ny, robot.id)) continue;

    const nextFaces = rollDieFaces(faces, dir);
    const key = `${nx},${ny},${nextFaces.top},${nextFaces.north}`;
    if (visited.has(key)) continue;
    visited.add(key);

    const sub =
      evaluateRollLookahead(
        state,
        robot,
        die,
        nx,
        ny,
        nextFaces,
        depthRemaining - 1,
        visited,
      ) * 0.78;
    if (sub > best) best = sub;
  }
  return best;
}

export function chooseBestDirection(
  state: SimulationState,
  robot: RobotEntity,
  searchDepth: 1 | 2 | 3,
  lastDir: Direction | null,
): Direction | null {
  const curDie = getDieAt(state, robot.x, robot.y);
  let bestDir: Direction | null = null;
  let bestScore = -Infinity;

  for (const dir of ALL_DIRECTIONS) {
    const { dx, dy } = DIR_DELTA[dir];
    const tx = robot.x + dx;
    const ty = robot.y + dy;
    if (!isInBounds(state, tx, ty)) continue;
    if (getAliveRobotAt(state, tx, ty, robot.id)) continue;

    const targetDie = getDieAt(state, tx, ty);
    let score = 0;

    // Anti-oscillation penalty so bots don't jitter back and forth
    if (lastDir && dir === OPPOSITE_DIR[lastDir]) {
      score -= 14;
    }

    // Small center-stay preference
    const cx = (state.width - 1) / 2;
    const cy = (state.height - 1) / 2;
    score -= (Math.abs(tx - cx) + Math.abs(ty - cy)) * 1.5;

    if (curDie) {
      if (targetDie) {
        // Step across to another die
        if (targetDie.state === 'active') {
          score += curDie.state === 'sinking' ? 45 : 10;
          if (searchDepth >= 2) {
            const visited = new Set<string>([
              `${tx},${ty},${targetDie.faces.top},${targetDie.faces.north}`,
            ]);
            score +=
              evaluateRollLookahead(
                state,
                robot,
                targetDie,
                tx,
                ty,
                targetDie.faces,
                searchDepth - 1,
                visited,
              ) * 0.65;
          } else {
            // 1-step glance at whether target die can roll into a match
            for (const rdir of ALL_DIRECTIONS) {
              const rx = tx + DIR_DELTA[rdir].dx;
              const ry = ty + DIR_DELTA[rdir].dy;
              if (!isInBounds(state, rx, ry) || getDieAt(state, rx, ry)) continue;
              const rf = rollDieFaces(targetDie.faces, rdir);
              score += scoreDiePlacement(state, robot, targetDie.id, rx, ry, rf.top, false) * 0.25;
            }
          }
        } else if (targetDie.state === 'rising') {
          score += 18;
        }
      } else if (curDie.state === 'active') {
        // Roll current die into empty cell
        const rolledFaces = rollDieFaces(curDie.faces, dir);
        const visited = new Set<string>([
          `${tx},${ty},${rolledFaces.top},${rolledFaces.north}`,
        ]);
        score += evaluateRollLookahead(
          state,
          robot,
          curDie,
          tx,
          ty,
          rolledFaces,
          searchDepth - 1,
          visited,
        );
      } else {
        // Step off a sinking/rising die to empty deck
        score += curDie.state === 'sinking' ? 22 : -8;
      }
    } else {
      // Currently on deck
      if (!targetDie) {
        // Walk toward nearest rising die (to board) or nearest pushable active die
        let bestGoalDist = 99;
        for (const d of state.dice) {
          if (d.cleared) continue;
          const dist = Math.abs(d.x - tx) + Math.abs(d.y - ty);
          const bonus = d.state === 'rising' ? -2 : 0;
          if (dist + bonus < bestGoalDist) bestGoalDist = dist + bonus;
        }
        score += Math.max(0, 40 - bestGoalDist * 7);
      } else if (targetDie.state === 'rising') {
        // Strongly prefer boarding a rising die so bot gets back on top of dice
        score += 110;
      } else if (targetDie.state === 'active') {
        // Check if push is legal
        const px = tx + dx;
        const py = ty + dy;
        if (!isInBounds(state, px, py) || getDieAt(state, px, py) || getAliveRobotAt(state, px, py, robot.id)) {
          continue; // blocked
        }
        score += 15 + scoreDiePlacement(state, robot, targetDie.id, px, py, targetDie.faces.top, true);
      } else {
        // Board sinking die
        score += 5;
      }
    }

    // Deterministic tie-breaker per tick + robot seat
    const tie = ((state.tick * 7 + robot.seatIndex * 13 + ALL_DIRECTIONS.indexOf(dir) * 5) % 9) * 0.1;
    score += tie;

    if (score > bestScore) {
      bestScore = score;
      bestDir = dir;
    }
  }

  return bestDir;
}
