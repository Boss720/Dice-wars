import { cloneFaces, DEFAULT_DIE_FACES, makeDieFaces } from './dice.ts';
import { createSimulation } from './rules.ts';
import type { DieFaces, Direction, SimulationState } from './types.ts';

export interface PuzzleDiePlacement {
  x: number;
  y: number;
  faces: DieFaces;
}

export interface PuzzleDefinition {
  id: string;
  index: number;
  title: string;
  subtitle: string;
  hint: string;
  width: number;
  height: number;
  moveBudget: number;
  robotStart: { x: number; y: number };
  dice: PuzzleDiePlacement[];
  /** Verified winning input sequence (each entry is a directional press) */
  solution: Direction[];
}

export const PUZZLES: PuzzleDefinition[] = [
  {
    id: 'docking-pair',
    index: 1,
    title: 'Docking Pair',
    subtitle: 'Two rolls to align matching twos',
    hint: 'Roll down to bring 3 up (keeping 2 on the west side), then roll right to dock a 2 beside its partner.',
    width: 5,
    height: 5,
    moveBudget: 2,
    robotStart: { x: 1, y: 0 },
    dice: [
      {
        x: 1,
        y: 0,
        faces: { top: 1, bottom: 6, north: 3, south: 4, east: 5, west: 2 },
      },
      {
        x: 3,
        y: 1,
        faces: makeDieFaces(2),
      },
    ],
    solution: ['down', 'right'],
  },
  {
    id: 'l-bracket-trio',
    index: 2,
    title: 'L-Bracket Trio',
    subtitle: 'Bent edge-connected groups qualify',
    hint: 'Roll right, then roll up into the elbow of the two waiting threes to form an L-shaped trio.',
    width: 5,
    height: 5,
    moveBudget: 2,
    robotStart: { x: 1, y: 4 },
    dice: [
      {
        x: 1,
        y: 4,
        faces: { top: 2, bottom: 5, north: 4, south: 3, east: 6, west: 1 },
      },
      { x: 2, y: 2, faces: makeDieFaces(3) },
      { x: 3, y: 2, faces: makeDieFaces(3) },
    ],
    solution: ['right', 'up'],
  },
  {
    id: 'cargo-shunt',
    index: 3,
    title: 'Cargo Shunt',
    subtitle: 'Push a die on deck without rotating it',
    hint: 'From deck level, push the two right twice. Pushing slides a die without changing its top face.',
    width: 5,
    height: 5,
    moveBudget: 2,
    robotStart: { x: 0, y: 2 },
    dice: [
      { x: 1, y: 2, faces: makeDieFaces(2) },
      { x: 4, y: 2, faces: makeDieFaces(2) },
    ],
    solution: ['right', 'right'],
  },
  {
    id: 'chain-relay',
    index: 4,
    title: 'Chain Relay',
    subtitle: 'Extend a live sinking match before expiry',
    hint: 'Roll down to match the twos, step across onto the lower die (free move), then roll right into the sinking group.',
    width: 6,
    height: 6,
    moveBudget: 3,
    robotStart: { x: 1, y: 1 },
    dice: [
      { x: 1, y: 1, faces: cloneFaces(DEFAULT_DIE_FACES) },
      { x: 2, y: 2, faces: makeDieFaces(2) },
      {
        x: 1,
        y: 3,
        faces: { top: 3, bottom: 4, north: 6, south: 1, east: 5, west: 2 },
      },
    ],
    solution: ['down', 'down', 'right'],
  },
  {
    id: 'deck-sweep',
    index: 5,
    title: 'Deck Sweep',
    subtitle: 'Trigger a board-wide ones clear',
    hint: 'Push the two right to start a sinking match, walk around on deck, then push the one up into contact.',
    width: 6,
    height: 6,
    moveBudget: 3,
    robotStart: { x: 0, y: 2 },
    dice: [
      { x: 1, y: 2, faces: makeDieFaces(2) },
      { x: 3, y: 2, faces: makeDieFaces(2) },
      { x: 2, y: 4, faces: makeDieFaces(1) },
      { x: 5, y: 0, faces: makeDieFaces(1) },
      { x: 5, y: 5, faces: makeDieFaces(1) },
    ],
    solution: ['right', 'down', 'down', 'down', 'right', 'up'],
  },
  {
    id: 'quad-alignment',
    index: 6,
    title: 'Quad Alignment',
    subtitle: 'Cross existing dice free to reach the key roll',
    hint: 'Stepping across dice costs zero moves. Walk across the threesome of fours to the far left die, then roll down and right.',
    width: 6,
    height: 6,
    moveBudget: 3,
    robotStart: { x: 3, y: 3 },
    dice: [
      {
        x: 1,
        y: 2,
        faces: { top: 5, bottom: 2, north: 1, south: 6, east: 3, west: 4 },
      },
      { x: 2, y: 2, faces: makeDieFaces(4) },
      { x: 3, y: 2, faces: makeDieFaces(4) },
      { x: 3, y: 3, faces: makeDieFaces(4) },
    ],
    solution: ['up', 'left', 'left', 'down', 'right'],
  },
  {
    id: 'step-off-relay',
    index: 7,
    title: 'Step-Off Relay',
    subtitle: 'Escape a sinking die onto the next cluster',
    hint: 'Roll right to start the twos sinking, step down onto the six before dropping, then roll down and right to complete the threes.',
    width: 6,
    height: 6,
    moveBudget: 4,
    robotStart: { x: 1, y: 1 },
    dice: [
      {
        x: 1,
        y: 1,
        faces: { top: 3, bottom: 4, north: 6, south: 1, east: 5, west: 2 },
      },
      { x: 3, y: 1, faces: makeDieFaces(2) },
      {
        x: 2,
        y: 2,
        faces: { top: 6, bottom: 1, north: 2, south: 5, east: 4, west: 3 },
      },
      { x: 4, y: 3, faces: makeDieFaces(3) },
      { x: 4, y: 4, faces: makeDieFaces(3) },
    ],
    solution: ['right', 'down', 'down', 'right'],
  },
  {
    id: 'orbital-vault',
    index: 8,
    title: 'Orbital Vault',
    subtitle: 'Chain a quartet of threes into a full ones sweep',
    hint: 'Roll down for threes, step down and roll right to chain-extend, then step left off the sinking die and push the one into contact.',
    width: 7,
    height: 7,
    moveBudget: 5,
    robotStart: { x: 2, y: 1 },
    dice: [
      {
        x: 2,
        y: 1,
        faces: { top: 1, bottom: 6, north: 3, south: 4, east: 5, west: 2 },
      },
      { x: 3, y: 2, faces: makeDieFaces(3) },
      { x: 4, y: 2, faces: makeDieFaces(3) },
      {
        x: 2,
        y: 3,
        faces: { top: 2, bottom: 5, north: 1, south: 6, east: 4, west: 3 },
      },
      { x: 2, y: 4, faces: makeDieFaces(1) },
      { x: 0, y: 0, faces: makeDieFaces(1) },
      { x: 6, y: 0, faces: makeDieFaces(1) },
      { x: 6, y: 6, faces: makeDieFaces(1) },
    ],
    solution: ['down', 'down', 'right', 'left', 'left', 'down', 'right'],
  },
];

export function createPuzzleSimulation(puzzle: PuzzleDefinition): SimulationState {
  return createSimulation({
    mode: 'puzzle',
    puzzleId: puzzle.id,
    width: puzzle.width,
    height: puzzle.height,
    durationSec: null,
    moveBudget: puzzle.moveBudget,
    spawnsEnabled: false,
    robots: [
      {
        id: 'player',
        seatIndex: 0,
        name: 'VEX-01',
        isBot: false,
        x: puzzle.robotStart.x,
        y: puzzle.robotStart.y,
        facing: 'down',
      },
    ],
    initialDice: puzzle.dice.map((d) => ({
      x: d.x,
      y: d.y,
      faces: cloneFaces(d.faces),
      state: 'active',
    })),
  });
}

export interface TutorialStepSpec {
  step: number;
  title: string;
  instruction: string;
  goalLabel: string;
  width: number;
  height: number;
  robotStart: { x: number; y: number };
  dice: PuzzleDiePlacement[];
  checkComplete: (state: SimulationState) => boolean;
}

export const TUTORIAL_STEPS: TutorialStepSpec[] = [
  {
    step: 1,
    title: 'Step 1 of 3 — Roll a Die',
    instruction:
      'Use Arrow keys, WASD, or the D-pad to roll your die downward (S / Down). Watch the North face (2) rotate onto the top!',
    goalLabel: 'Roll the die so 2 faces upward',
    width: 5,
    height: 5,
    robotStart: { x: 2, y: 1 },
    dice: [{ x: 2, y: 1, faces: cloneFaces(DEFAULT_DIE_FACES) }],
    checkComplete: (state) => state.dice.some((d) => d.faces.top === 2),
  },
  {
    step: 2,
    title: 'Step 2 of 3 — Form a Match',
    instruction:
      'Connect at least N edge-adjacent dice showing N on top. Roll Down to bring 2 on top right beside the waiting 2.',
    goalLabel: 'Match two edge-connected 2s',
    width: 5,
    height: 5,
    robotStart: { x: 1, y: 1 },
    dice: [
      { x: 1, y: 1, faces: cloneFaces(DEFAULT_DIE_FACES) },
      { x: 2, y: 2, faces: makeDieFaces(2) },
    ],
    checkComplete: (state) => state.sinkingGroups.length > 0 || state.dice.length === 0,
  },
  {
    step: 3,
    title: 'Step 3 of 3 — Extend a Live Chain',
    instruction:
      'Roll Down to start the 2s sinking, then step Down onto the lower die and roll Right into the sinking group before the timer runs out!',
    goalLabel: 'Extend the sinking chain to ×2',
    width: 6,
    height: 6,
    robotStart: { x: 1, y: 1 },
    dice: [
      { x: 1, y: 1, faces: cloneFaces(DEFAULT_DIE_FACES) },
      { x: 2, y: 2, faces: makeDieFaces(2) },
      {
        x: 1,
        y: 3,
        faces: { top: 3, bottom: 4, north: 6, south: 1, east: 5, west: 2 },
      },
    ],
    checkComplete: (state) =>
      state.sinkingGroups.some((g) => g.chainLevel >= 2) ||
      state.robots.some((r) => r.bestChain >= 2),
  },
];

export function createTutorialSimulation(stepIndex: number): SimulationState {
  const spec = TUTORIAL_STEPS[Math.min(TUTORIAL_STEPS.length - 1, Math.max(0, stepIndex))];
  return createSimulation({
    mode: 'tutorial',
    width: spec.width,
    height: spec.height,
    durationSec: null,
    moveBudget: null,
    spawnsEnabled: false,
    robots: [
      {
        id: 'player',
        seatIndex: 0,
        name: 'VEX-01',
        isBot: false,
        x: spec.robotStart.x,
        y: spec.robotStart.y,
        facing: 'down',
      },
    ],
    initialDice: spec.dice.map((d) => ({
      x: d.x,
      y: d.y,
      faces: cloneFaces(d.faces),
      state: 'active',
    })),
  });
}
