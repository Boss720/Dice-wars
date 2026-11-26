import type { DieFaces, Direction, FaceValue } from './types.ts';

/**
 * Standard right-handed die orientation:
 * top=1 (+Y), bottom=6 (-Y), north=2 (-Z), south=5 (+Z), east=3 (+X), west=4 (-X).
 * Opposite faces always sum to 7.
 */
export const DEFAULT_DIE_FACES: DieFaces = {
  top: 1,
  bottom: 6,
  north: 2,
  south: 5,
  east: 3,
  west: 4,
};

export const DIR_DELTA: Record<Direction, { dx: number; dy: number }> = {
  up: { dx: 0, dy: -1 },
  down: { dx: 0, dy: 1 },
  left: { dx: -1, dy: 0 },
  right: { dx: 1, dy: 0 },
};

export const ALL_DIRECTIONS: readonly Direction[] = ['up', 'down', 'left', 'right'];

export function cloneFaces(f: DieFaces): DieFaces {
  return {
    top: f.top,
    bottom: f.bottom,
    north: f.north,
    south: f.south,
    east: f.east,
    west: f.west,
  };
}

/**
 * Validates that a die holds all 6 faces 1..6 and opposite faces sum to 7.
 */
export function isValidDieFaces(f: DieFaces): boolean {
  if (f.top + f.bottom !== 7) return false;
  if (f.north + f.south !== 7) return false;
  if (f.east + f.west !== 7) return false;
  const set = new Set<number>([f.top, f.bottom, f.north, f.south, f.east, f.west]);
  return set.size === 6;
}

/**
 * Rotates a die exactly 90 degrees in the given cardinal grid direction.
 * - up (North, dy=-1): south rolls onto top, top rolls onto north.
 * - down (South, dy=+1): north rolls onto top, top rolls onto south.
 * - right (East, dx=+1): west rolls onto top, top rolls onto east.
 * - left (West, dx=-1): east rolls onto top, top rolls onto west.
 */
export function rollDieFaces(f: DieFaces, direction: Direction): DieFaces {
  switch (direction) {
    case 'up':
      return {
        top: f.south,
        bottom: f.north,
        north: f.top,
        south: f.bottom,
        east: f.east,
        west: f.west,
      };
    case 'down':
      return {
        top: f.north,
        bottom: f.south,
        north: f.bottom,
        south: f.top,
        east: f.east,
        west: f.west,
      };
    case 'right':
      return {
        top: f.west,
        bottom: f.east,
        north: f.north,
        south: f.south,
        east: f.top,
        west: f.bottom,
      };
    case 'left':
      return {
        top: f.east,
        bottom: f.west,
        north: f.north,
        south: f.south,
        east: f.bottom,
        west: f.top,
      };
  }
}

/**
 * Generates all 24 valid right-handed orientations reachable from DEFAULT_DIE_FACES.
 */
export const ALL_VALID_ORIENTATIONS: readonly DieFaces[] = (() => {
  const seen = new Set<string>();
  const queue: DieFaces[] = [cloneFaces(DEFAULT_DIE_FACES)];
  const result: DieFaces[] = [];

  while (queue.length > 0) {
    const cur = queue.shift()!;
    const key = `${cur.top},${cur.north},${cur.east}`;
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(cur);
    for (const dir of ALL_DIRECTIONS) {
      queue.push(rollDieFaces(cur, dir));
    }
  }
  return result;
})();

/**
 * Constructs a valid right-handed die orientation with the requested top face
 * (and optional north face, otherwise picking the first valid orientation).
 */
export function makeDieFaces(top: FaceValue, north?: FaceValue): DieFaces {
  const match = ALL_VALID_ORIENTATIONS.find(
    (o) => o.top === top && (north === undefined || o.north === north),
  );
  if (!match) {
    throw new Error(`Invalid die face specification: top=${top}, north=${north}`);
  }
  return cloneFaces(match);
}

/**
 * Returns the 3x3 column-major rotation basis vectors (right=+X, up=+Y, forward=+Z)
 * that map the canonical cube (east=3, top=1, south=5) to the given DieFaces.
 * Guarantees zero rotational drift between logical faces and 3D Three.js meshes.
 */
export function facesToBasisVectors(f: DieFaces): {
  colX: [number, number, number];
  colY: [number, number, number];
  colZ: [number, number, number];
} {
  const axisForFace = (target: FaceValue): [number, number, number] => {
    if (f.east === target) return [1, 0, 0];
    if (f.west === target) return [-1, 0, 0];
    if (f.top === target) return [0, 1, 0];
    if (f.bottom === target) return [0, -1, 0];
    if (f.south === target) return [0, 0, 1];
    return [0, 0, -1];
  };

  return {
    colX: axisForFace(3),
    colY: axisForFace(1),
    colZ: axisForFace(5),
  };
}
