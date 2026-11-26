# Orbital Pips

An original sci-fi dice action-puzzle web application built with TypeScript, React, Three.js, Express, and WebSockets (`ws`). Pilot maintenance robots across an orbital cargo deck, rolling oversized six-sided dice to match groups, extend live chains, trigger board-wide ones sweeps, solve handcrafted puzzles, battle NPCs, or compete and cooperate online.

## Local Run & Test Commands

```bash
# Install dependencies
npm install

# Run the unified Express + WebSocket + Vite dev server on port 3000
npm run dev

# Run deterministic unit tests (rules engine, all 8 puzzles, bots, multiplayer rooms)
npm test

# Type-check and build production bundle
npm run lint
npm run build
```

## Centralized Tuning (`src/engine/config.ts`)

Spawn cadence (`initialIntervalMs`, `minIntervalMs`, `rampDurationSec`), movement cooldown, roll/push animation timing, rising duration, chain window duration, match timers, reconnection grace period, and NPC difficulty presets (`reactionMs`, `searchDepth`) are all defined in `src/engine/config.ts`.
