export interface SeededRngState {
  state: number;
}

/**
 * Deterministic Mulberry32 PRNG for reproducible spawns and tests.
 */
export function normalizeSeed(seed: number): number {
  const s = (seed >>> 0) || 0x9e3779b9;
  return s >>> 0;
}

export function nextFloat(rng: SeededRngState): number {
  let t = (rng.state = (rng.state + 0x6d2b79f5) >>> 0);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

export function nextInt(rng: SeededRngState, minInclusive: number, maxInclusive: number): number {
  const span = maxInclusive - minInclusive + 1;
  return minInclusive + Math.floor(nextFloat(rng) * span);
}

export function pickOne<T>(rng: SeededRngState, items: readonly T[]): T {
  return items[nextInt(rng, 0, items.length - 1)];
}
