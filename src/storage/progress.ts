export interface PlayerProgress {
  soloBestScore: number;
  soloBestChain: number;
  soloBestCleared: number;
  puzzlesCompleted: Record<string, { bestMoves: number }>;
  tutorialCompleted: boolean;
  muted: boolean;
  reducedMotion: boolean;
  playerName: string;
}

const STORAGE_KEY = 'orbital_pips_progress_v1';

const DEFAULT_PROGRESS: PlayerProgress = {
  soloBestScore: 0,
  soloBestChain: 0,
  soloBestCleared: 0,
  puzzlesCompleted: {},
  tutorialCompleted: false,
  muted: false,
  reducedMotion: false,
  playerName: 'VEX-01',
};

export function loadProgress(): PlayerProgress {
  if (typeof window === 'undefined') return { ...DEFAULT_PROGRESS };
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const prefersReduced =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!raw) {
      return { ...DEFAULT_PROGRESS, reducedMotion: prefersReduced };
    }
    const parsed = JSON.parse(raw) as Partial<PlayerProgress>;
    return {
      ...DEFAULT_PROGRESS,
      ...parsed,
      puzzlesCompleted: parsed.puzzlesCompleted ?? {},
    };
  } catch {
    return { ...DEFAULT_PROGRESS };
  }
}

export function saveProgress(progress: PlayerProgress): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(progress));
  } catch {
    // ignore storage quota errors
  }
}
