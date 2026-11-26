import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_DIE_FACES,
  isValidDieFaces,
  makeDieFaces,
  rollDieFaces,
  ALL_VALID_ORIENTATIONS,
} from './dice';
import { createSimulation, getDieAt, stepSimulation } from './rules';
import { createPuzzleSimulation, PUZZLES } from './puzzles';
import { BotController } from './bot';
import { GAME_CONFIG } from './config';
import type { Direction, FaceValue, SimulationState } from './types';

function advanceCooldown(
  state: SimulationState,
  ms = GAME_CONFIG.movementCooldownMs + GAME_CONFIG.tickMs,
): void {
  for (let elapsed = 0; elapsed < ms; elapsed += 50) {
    stepSimulation(state, [], 50);
  }
}

test('die orientation invariants: 24 valid right-handed orientations and opposite faces sum to 7', () => {
  assert.equal(ALL_VALID_ORIENTATIONS.length, 24);
  for (const f of ALL_VALID_ORIENTATIONS) {
    assert.equal(isValidDieFaces(f), true);
    assert.equal(f.top + f.bottom, 7);
    assert.equal(f.north + f.south, 7);
    assert.equal(f.east + f.west, 7);
  }
});

test('known die orientation after rolling in all four directions', () => {
  // Start: top=1, bottom=6, north=2, south=5, east=3, west=4
  const up = rollDieFaces(DEFAULT_DIE_FACES, 'up');
  assert.deepEqual(up, { top: 5, bottom: 2, north: 1, south: 6, east: 3, west: 4 });

  const down = rollDieFaces(DEFAULT_DIE_FACES, 'down');
  assert.deepEqual(down, { top: 2, bottom: 5, north: 6, south: 1, east: 3, west: 4 });

  const right = rollDieFaces(DEFAULT_DIE_FACES, 'right');
  assert.deepEqual(right, { top: 4, bottom: 3, north: 2, south: 5, east: 1, west: 6 });

  const left = rollDieFaces(DEFAULT_DIE_FACES, 'left');
  assert.deepEqual(left, { top: 3, bottom: 4, north: 2, south: 5, east: 6, west: 1 });

  // Rolling and rolling back restores exact orientation
  assert.deepEqual(rollDieFaces(up, 'down'), DEFAULT_DIE_FACES);
  assert.deepEqual(rollDieFaces(right, 'left'), DEFAULT_DIE_FACES);
});

test('stepping across adjacent dice leaves both dice unchanged; pushing preserves face orientation', () => {
  const state = createSimulation({
    mode: 'solo',
    width: 5,
    height: 5,
    spawnsEnabled: false,
    robots: [{ id: 'p1', seatIndex: 0, name: 'VEX', isBot: false, x: 1, y: 2 }],
    initialDice: [
      { x: 1, y: 2, faces: DEFAULT_DIE_FACES },
      { x: 2, y: 2, faces: makeDieFaces(3, 1) },
    ],
  });

  const die1Before = { ...getDieAt(state, 1, 2)!.faces };
  const die2Before = { ...getDieAt(state, 2, 2)!.faces };

  // Step across from (1,2) onto (2,2)
  stepSimulation(state, [{ robotId: 'p1', direction: 'right' }], 50);
  assert.equal(state.robots[0].x, 2);
  assert.equal(state.robots[0].y, 2);
  assert.deepEqual(getDieAt(state, 1, 2)!.faces, die1Before);
  assert.deepEqual(getDieAt(state, 2, 2)!.faces, die2Before);
  assert.equal(state.movesUsed, 0);

  // Now test pushing a standard die from deck level without rotating it
  const pushState = createSimulation({
    mode: 'solo',
    width: 5,
    height: 5,
    spawnsEnabled: false,
    robots: [{ id: 'p1', seatIndex: 0, name: 'VEX', isBot: false, x: 0, y: 2 }],
    initialDice: [{ x: 1, y: 2, faces: makeDieFaces(5, 1) }],
  });
  const beforePush = { ...getDieAt(pushState, 1, 2)!.faces };
  stepSimulation(pushState, [{ robotId: 'p1', direction: 'right' }], 50);
  assert.equal(pushState.robots[0].x, 1);
  assert.equal(getDieAt(pushState, 1, 2), undefined);
  const pushedDie = getDieAt(pushState, 2, 2);
  assert.ok(pushedDie);
  assert.deepEqual(pushedDie.faces, beforePush);
  assert.equal(pushState.movesUsed, 1);
});

test('bent groups qualify, diagonal-only contact is rejected, and thresholds for faces 2..6 hold', () => {
  // Diagonal rejection for 2s
  const diagState = createSimulation({
    mode: 'solo',
    width: 5,
    height: 5,
    spawnsEnabled: false,
    robots: [{ id: 'p1', seatIndex: 0, name: 'VEX', isBot: false, x: 0, y: 0 }],
    initialDice: [
      { x: 1, y: 1, faces: makeDieFaces(2) },
      { x: 2, y: 2, faces: makeDieFaces(2) },
    ],
  });
  stepSimulation(diagState, [], 50);
  assert.equal(diagState.sinkingGroups.length, 0);

  // Threshold N and N-1 for every face N from 2 through 6 (using bent/L-shaped layouts)
  const bentCoords: Array<{ x: number; y: number }> = [
    { x: 1, y: 1 },
    { x: 2, y: 1 },
    { x: 2, y: 2 },
    { x: 3, y: 2 },
    { x: 3, y: 3 },
    { x: 4, y: 3 },
  ];

  for (const face of [2, 3, 4, 5, 6] as FaceValue[]) {
    // N-1 connected dice must NOT qualify
    const underState = createSimulation({
      mode: 'solo',
      width: 6,
      height: 6,
      spawnsEnabled: false,
      robots: [{ id: 'p1', seatIndex: 0, name: 'VEX', isBot: false, x: 0, y: 0 }],
      initialDice: bentCoords.slice(0, face - 1).map((c) => ({
        x: c.x,
        y: c.y,
        faces: makeDieFaces(face),
      })),
    });
    stepSimulation(underState, [], 50);
    assert.equal(
      underState.sinkingGroups.length,
      0,
      `Face ${face} with ${face - 1} connected dice should NOT match`,
    );

    // Exactly N bent connected dice MUST qualify
    const exactState = createSimulation({
      mode: 'solo',
      width: 6,
      height: 6,
      spawnsEnabled: false,
      robots: [{ id: 'p1', seatIndex: 0, name: 'VEX', isBot: false, x: 0, y: 0 }],
      initialDice: bentCoords.slice(0, face).map((c) => ({
        x: c.x,
        y: c.y,
        faces: makeDieFaces(face),
      })),
    });
    stepSimulation(exactState, [], 50);
    assert.equal(
      exactState.sinkingGroups.length,
      1,
      `Face ${face} with ${face} bent connected dice MUST match`,
    );
    assert.equal(exactState.sinkingGroups[0].dieIds.length, face);
  }

  // Four connected threes also qualify
  const fourThrees = createSimulation({
    mode: 'solo',
    width: 6,
    height: 6,
    spawnsEnabled: false,
    robots: [{ id: 'p1', seatIndex: 0, name: 'VEX', isBot: false, x: 0, y: 0 }],
    initialDice: bentCoords.slice(0, 4).map((c) => ({
      x: c.x,
      y: c.y,
      faces: makeDieFaces(3),
    })),
  });
  stepSimulation(fourThrees, [], 50);
  assert.equal(fourThrees.sinkingGroups.length, 1);
  assert.equal(fourThrees.sinkingGroups[0].dieIds.length, 4);
});

test('chain extension before expiry succeeds and boosts multiplier; same move after expiry does not chain', () => {
  // Setup: Die at (1,1) rolls down to (1,2) with top=2 matching (2,2).
  // Die at (1,3) has west=2 so rolling right to (2,3) gives top=2 adjacent to (2,2).
  const makeChainState = () =>
    createSimulation({
      mode: 'solo',
      width: 6,
      height: 6,
      spawnsEnabled: false,
      robots: [{ id: 'p1', seatIndex: 0, name: 'VEX', isBot: false, x: 1, y: 1 }],
      initialDice: [
        { x: 1, y: 1, faces: DEFAULT_DIE_FACES },
        { x: 2, y: 2, faces: makeDieFaces(2) },
        {
          x: 1,
          y: 3,
          faces: { top: 3, bottom: 4, north: 6, south: 1, east: 5, west: 2 },
        },
      ],
    });

  // Case A: Extend BEFORE expiry
  const beforeExpiry = makeChainState();
  stepSimulation(beforeExpiry, [{ robotId: 'p1', direction: 'down' }], 50);
  assert.equal(beforeExpiry.sinkingGroups.length, 1);
  assert.equal(beforeExpiry.sinkingGroups[0].chainLevel, 1);

  advanceCooldown(beforeExpiry);
  stepSimulation(beforeExpiry, [{ robotId: 'p1', direction: 'down' }], 50); // step onto (1,3)
  advanceCooldown(beforeExpiry);
  const events = stepSimulation(beforeExpiry, [{ robotId: 'p1', direction: 'right' }], 50);
  assert.ok(events.some((e) => e.type === 'chain_extend'));
  assert.equal(beforeExpiry.sinkingGroups.length, 1);
  assert.equal(beforeExpiry.sinkingGroups[0].chainLevel, 2);
  assert.equal(beforeExpiry.sinkingGroups[0].dieIds.length, 3);

  // Let sinking complete and verify each die cleared & scored once
  advanceCooldown(beforeExpiry, GAME_CONFIG.chainDurationMs + 300);
  assert.equal(beforeExpiry.dice.length, 0);
  assert.equal(beforeExpiry.robots[0].diceCleared, 3);
  assert.equal(beforeExpiry.robots[0].bestChain, 2);

  // Case B: Perform exact same move AFTER expiry
  const afterExpiry = makeChainState();
  stepSimulation(afterExpiry, [{ robotId: 'p1', direction: 'down' }], 50);
  advanceCooldown(afterExpiry);
  stepSimulation(afterExpiry, [{ robotId: 'p1', direction: 'down' }], 50); // step onto (1,3)
  // Wait past chainDurationMs so the sinking 2s vanish
  advanceCooldown(afterExpiry, GAME_CONFIG.chainDurationMs + 300);
  assert.equal(afterExpiry.sinkingGroups.length, 0);
  assert.equal(afterExpiry.dice.length, 1);

  // Now perform the same roll right to (2,3) with top=2 — alone, it must NOT clear!
  const lateEvents = stepSimulation(afterExpiry, [{ robotId: 'p1', direction: 'right' }], 50);
  assert.equal(lateEvents.some((e) => e.type === 'chain_extend'), false);
  assert.equal(afterExpiry.sinkingGroups.length, 0);
  assert.equal(afterExpiry.dice.length, 1);
  assert.equal(getDieAt(afterExpiry, 2, 3)!.state, 'active');
});

test('ones never start a normal match; bringing a 1 into contact with a sinking group clears unoccupied 1s only', () => {
  // Four connected 1s never start a match on their own
  const onesOnly = createSimulation({
    mode: 'solo',
    width: 6,
    height: 6,
    spawnsEnabled: false,
    robots: [{ id: 'p1', seatIndex: 0, name: 'VEX', isBot: false, x: 0, y: 0 }],
    initialDice: [
      { x: 1, y: 1, faces: makeDieFaces(1) },
      { x: 2, y: 1, faces: makeDieFaces(1) },
      { x: 1, y: 2, faces: makeDieFaces(1) },
      { x: 2, y: 2, faces: makeDieFaces(1) },
    ],
  });
  stepSimulation(onesOnly, [], 50);
  assert.equal(onesOnly.sinkingGroups.length, 0);

  // Now test board-wide clear excluding any 1 currently carrying a robot
  const state = createSimulation({
    mode: 'versus_npc',
    width: 6,
    height: 6,
    spawnsEnabled: false,
    robots: [
      { id: 'p1', seatIndex: 0, name: 'VEX', isBot: false, x: 0, y: 2 },
      { id: 'p2', seatIndex: 1, name: 'KORA', isBot: true, x: 5, y: 5 },
    ],
    initialDice: [
      { x: 1, y: 2, faces: makeDieFaces(2) },
      { x: 3, y: 2, faces: makeDieFaces(2) },
      { x: 2, y: 4, faces: makeDieFaces(1) }, // will be pushed to (2,3) unoccupied
      { x: 5, y: 0, faces: makeDieFaces(1) }, // distant unoccupied 1 -> MUST clear
      { x: 5, y: 5, faces: makeDieFaces(1) }, // carrying robot p2 -> MUST BE EXCLUDED
    ],
  });

  // Push (1,2) right to (2,2) to start sinking 2s
  stepSimulation(state, [{ robotId: 'p1', direction: 'right' }], 50);
  assert.equal(state.sinkingGroups.length, 1);

  // Walk around to (2,5) and push the 1 at (2,4) up to (2,3) touching sinking (2,2)
  const path: Direction[] = ['down', 'down', 'down', 'right', 'up'];
  let onesClearedEvent = false;
  for (const dir of path) {
    advanceCooldown(state);
    const evs = stepSimulation(state, [{ robotId: 'p1', direction: dir }], 50);
    if (evs.some((e) => e.type === 'ones_clear')) onesClearedEvent = true;
  }

  assert.equal(onesClearedEvent, true);
  // Wait for sinking groups to finish
  advanceCooldown(state, GAME_CONFIG.chainDurationMs + 300);
  // Only the 1 carrying p2 at (5,5) should survive!
  assert.equal(state.dice.length, 1);
  assert.equal(state.dice[0].x, 5);
  assert.equal(state.dice[0].y, 5);
  assert.equal(state.dice[0].faces.top, 1);
});

test('simultaneous moves into the same cell resolve deterministically without overlap', () => {
  const state = createSimulation({
    mode: 'online_versus',
    width: 5,
    height: 5,
    spawnsEnabled: false,
    robots: [
      { id: 'p1', seatIndex: 0, name: 'VEX', isBot: false, x: 1, y: 2 },
      { id: 'p2', seatIndex: 1, name: 'KORA', isBot: false, x: 3, y: 2 },
    ],
    initialDice: [],
  });

  // Both try to step into (2,2) simultaneously on tick 1
  stepSimulation(
    state,
    [
      { robotId: 'p1', direction: 'right' },
      { robotId: 'p2', direction: 'left' },
    ],
    50,
  );

  const p1 = state.robots[0];
  const p2 = state.robots[1];
  // Exactly one entered (2,2), the other stayed put (no overlap!)
  const inCenter = [p1, p2].filter((r) => r.x === 2 && r.y === 2);
  assert.equal(inCenter.length, 1);
  assert.notEqual(`${p1.x},${p1.y}`, `${p2.x},${p2.y}`);
});

test('rival can steal credit by adding a matching die to an existing sinking group', () => {
  const state = createSimulation({
    mode: 'versus_npc',
    width: 6,
    height: 6,
    spawnsEnabled: false,
    robots: [
      { id: 'p1', seatIndex: 0, name: 'VEX', isBot: false, x: 1, y: 1 },
      { id: 'p2', seatIndex: 1, name: 'KORA', isBot: false, x: 3, y: 3 },
    ],
    initialDice: [
      { x: 1, y: 1, faces: DEFAULT_DIE_FACES }, // roll down -> (1,2) top=2
      { x: 2, y: 2, faces: makeDieFaces(2) },
      { x: 3, y: 3, faces: { top: 5, bottom: 2, north: 1, south: 6, east: 2, west: 5 } }, // roll left -> (2,3) top=2? Wait: left makes top=east=2!
    ],
  });

  // Fix third die to valid faces with east=2: { top: 4, bottom: 3, north: 1, south: 6, east: 2, west: 5 }
  state.dice[2].faces = { top: 4, bottom: 3, north: 1, south: 6, east: 2, west: 5 };
  assert.equal(isValidDieFaces(state.dice[2].faces), true);

  // p1 rolls down to match 2s
  stepSimulation(state, [{ robotId: 'p1', direction: 'down' }], 50);
  assert.equal(state.sinkingGroups[0].ownerId, 'p1');

  // p2 rolls left into (2,3) with top=2 -> STEALS credit from p1!
  advanceCooldown(state);
  const events = stepSimulation(state, [{ robotId: 'p2', direction: 'left' }], 50);
  assert.ok(events.some((e) => e.type === 'chain_steal'));
  assert.equal(state.sinkingGroups[0].ownerId, 'p2');

  // After sinking finishes, p1 takes damage and p2 stays at full HP!
  advanceCooldown(state, GAME_CONFIG.chainDurationMs + 300);
  assert.ok(state.robots[0].hp < 100);
  assert.equal(state.robots[1].hp, 100);
});

test('every shipped handcrafted puzzle has a verified winning solution within its move budget', () => {
  assert.ok(PUZZLES.length >= 8);

  for (const puzzle of PUZZLES) {
    // Validate all initial dice have legal opposite-sum-to-7 faces
    for (const d of puzzle.dice) {
      assert.equal(
        isValidDieFaces(d.faces),
        true,
        `Puzzle "${puzzle.id}" has invalid initial die faces`,
      );
    }

    const state = createPuzzleSimulation(puzzle);
    for (const dir of puzzle.solution) {
      stepSimulation(state, [{ robotId: 'player', direction: dir }], 50);
      advanceCooldown(state);
    }

    // Let any active sinking groups finish clearing
    const settleTicks = Math.ceil((GAME_CONFIG.chainDurationMs + 500) / 50);
    for (let i = 0; i < settleTicks && state.status === 'playing'; i++) {
      stepSimulation(state, [], 50);
    }

    assert.equal(
      state.status,
      'victory',
      `Puzzle "${puzzle.id}" (${puzzle.title}) did not reach victory; status=${state.status}, remainingDice=${state.dice.length}, movesUsed=${state.movesUsed}/${puzzle.moveBudget}`,
    );
    assert.ok(
      state.movesUsed <= puzzle.moveBudget,
      `Puzzle "${puzzle.id}" exceeded move budget: ${state.movesUsed} > ${puzzle.moveBudget}`,
    );
  }
});

test('NPC bot controller produces legal moves and can complete a match against another bot', () => {
  const state = createSimulation({
    mode: 'versus_npc',
    seed: 4242,
    durationSec: 25,
    robots: [
      { id: 'b1', seatIndex: 0, name: 'VEX', isBot: true, botDifficulty: 'chief', x: 1, y: 1 },
      { id: 'b2', seatIndex: 1, name: 'KORA', isBot: true, botDifficulty: 'cadet', x: 5, y: 5 },
    ],
  });

  const bots = new BotController();
  let totalInputs = 0;
  for (let i = 0; i < 600 && state.status === 'playing'; i++) {
    const inputs = bots.collectBotInputs(state, 50);
    totalInputs += inputs.length;
    stepSimulation(state, inputs, 50);
  }

  assert.ok(totalInputs > 20, 'Bots should emit regular legal inputs');
  assert.notEqual(state.status, 'playing', 'Match should reach a clear finished/draw state');
});
