import type { GameMode, SimEvent } from './types';

export type ComboTone = 'amber' | 'cyan' | 'rose' | 'violet';

export interface ComboCallout {
  id: number;
  multiplier: number;
  streak: number;
  points: number;
  subtitle: string;
  tone: ComboTone;
}

export interface ComboTrackerState {
  streak: number;
  lastClearTimeMs: number | null;
  nextId: number;
}

/** Rolling time window (ms) in which consecutive chain clears extend the combo streak. */
export const COMBO_STREAK_WINDOW_MS = 6500;

export function createComboTracker(): ComboTrackerState {
  return {
    streak: 0,
    lastClearTimeMs: null,
    nextId: 1,
  };
}

function pickTone(multiplier: number, isOnes: boolean): ComboTone {
  if (isOnes) return 'rose';
  if (multiplier >= 5) return 'violet';
  if (multiplier >= 3) return 'cyan';
  return 'amber';
}

function pickSubtitle(
  eventType: SimEvent['type'],
  multiplier: number,
  consecutiveClears: number,
): string {
  if (eventType === 'ones_clear') return 'ONES SWEEP';
  if (eventType === 'chain_steal') return 'CHAIN STEAL';
  if (multiplier >= 5) return 'SUPERNOVA CHAIN';
  if (multiplier >= 4) return 'OVERDRIVE CHAIN';
  if (consecutiveClears >= 2 && eventType === 'group_clear') {
    return `${consecutiveClears}× CONSECUTIVE CLEAR`;
  }
  return 'CHAIN MULTIPLIER';
}

function belongsToLocalPlayer(
  ev: SimEvent,
  mode: GameMode,
  localRobotId: string,
): boolean {
  if (mode === 'online_coop') return true;
  return !ev.actorId || ev.actorId === localRobotId;
}

/**
 * Processes a tick's simulation events and returns a new ComboCallout when the player
 * extends a chain, steals a chain, executes a Ones sweep, or lands consecutive chain clears.
 */
export function evaluateComboEvents(
  tracker: ComboTrackerState,
  events: readonly SimEvent[],
  mode: GameMode,
  localRobotId: string,
  nowMs: number,
): { tracker: ComboTrackerState; callout: ComboCallout | null } {
  let streak = tracker.streak;
  let lastClearTimeMs = tracker.lastClearTimeMs;
  let nextId = tracker.nextId;
  let bestCallout: ComboCallout | null = null;

  for (const ev of events) {
    if (!belongsToLocalPlayer(ev, mode, localRobotId)) continue;

    if (ev.type === 'group_clear') {
      const withinWindow =
        lastClearTimeMs !== null && nowMs - lastClearTimeMs <= COMBO_STREAK_WINDOW_MS;
      streak = withinWindow ? streak + 1 : 1;
      lastClearTimeMs = nowMs;

      const chainLevel = ev.chainLevel ?? 1;
      const multiplier = Math.max(chainLevel, streak);
      if (multiplier >= 2) {
        const callout: ComboCallout = {
          id: nextId++,
          multiplier,
          streak,
          points: ev.points ?? 0,
          subtitle: pickSubtitle('group_clear', multiplier, streak),
          tone: pickTone(multiplier, false),
        };
        if (!bestCallout || callout.multiplier >= bestCallout.multiplier) {
          bestCallout = callout;
        }
      }
    } else if (ev.type === 'chain_extend' || ev.type === 'chain_steal') {
      const chainLevel = ev.chainLevel ?? 2;
      const withinWindow =
        lastClearTimeMs !== null && nowMs - lastClearTimeMs <= COMBO_STREAK_WINDOW_MS;
      const activeStreak = withinWindow ? streak : 0;
      const multiplier = Math.max(2, chainLevel, activeStreak + 1);
      const callout: ComboCallout = {
        id: nextId++,
        multiplier,
        streak: Math.max(1, activeStreak),
        points: ev.points ?? 0,
        subtitle: pickSubtitle(ev.type, multiplier, activeStreak),
        tone: pickTone(multiplier, false),
      };
      if (!bestCallout || callout.multiplier >= bestCallout.multiplier) {
        bestCallout = callout;
      }
    } else if (ev.type === 'ones_clear') {
      const withinWindow =
        lastClearTimeMs !== null && nowMs - lastClearTimeMs <= COMBO_STREAK_WINDOW_MS;
      const activeStreak = withinWindow ? streak : 0;
      const multiplier = Math.max(2, ev.chainLevel ?? 2, activeStreak + 1);
      const callout: ComboCallout = {
        id: nextId++,
        multiplier,
        streak: Math.max(1, activeStreak),
        points: ev.points ?? 0,
        subtitle: pickSubtitle('ones_clear', multiplier, activeStreak),
        tone: pickTone(multiplier, true),
      };
      if (!bestCallout || callout.multiplier >= bestCallout.multiplier) {
        bestCallout = callout;
      }
    }
  }

  return {
    tracker: {
      streak,
      lastClearTimeMs,
      nextId,
    },
    callout: bestCallout,
  };
}
