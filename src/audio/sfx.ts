import type { GameStatus, SimEvent, SimulationState } from '../engine/types';

export interface AudioPlaybackSink {
  playEvents(events: readonly SimEvent[], myRobotId: string): void;
  playVictory(): void;
  playDefeat(): void;
}

/**
 * Dispatches per-tick simulation events and terminal game outcomes to the sound engine.
 * Designed to be called directly from the core simulation loop (local 20Hz or online state sync).
 */
export function dispatchSimulationAudio(
  audio: AudioPlaybackSink,
  prevStatus: GameStatus,
  state: Pick<SimulationState, 'mode' | 'status' | 'winnerId'>,
  events: readonly SimEvent[],
  myRobotId: string,
): void {
  if (events.length > 0) {
    audio.playEvents(events, myRobotId);
  }

  const endedThisTick =
    state.status !== 'playing' &&
    (prevStatus === 'playing' || events.some((ev) => ev.type === 'round_end'));

  if (!endedThisTick) return;

  const isVictory =
    state.status === 'victory' ||
    (state.status === 'finished' &&
      (state.winnerId === myRobotId || state.mode === 'solo'));

  if (isVictory) {
    audio.playVictory();
  } else {
    audio.playDefeat();
  }
}

/**
 * 100% procedural Web Audio synthesizer for Orbital Pips.
 * Zero external audio files, pitch-varied mechanical foley, and ascending chain harmonics.
 */
export class SoundEngine implements AudioPlaybackSink {
  private ctx: AudioContext | null = null;
  private muted = false;

  setMuted(muted: boolean): void {
    this.muted = muted;
  }

  isMuted(): boolean {
    return this.muted;
  }

  /** Resumes or initializes Web Audio on a user gesture so early movement/outcome cues never drop. */
  unlock(): void {
    this.ensureContext();
  }

  private ensureContext(): AudioContext | null {
    if (this.muted) return null;
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      try {
        this.ctx = new AudioCtx();
      } catch {
        return null;
      }
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private tone(
    freq: number,
    endFreq: number,
    duration: number,
    type: OscillatorType,
    volume: number,
    delay = 0,
  ): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (endFreq !== freq) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + duration);
    }

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(volume, now + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  playRoll(): void {
    const jitter = 0.94 + Math.random() * 0.12;
    this.tone(175 * jitter, 78 * jitter, 0.1, 'triangle', 0.14);
    this.tone(420 * jitter, 240 * jitter, 0.05, 'square', 0.035, 0.02);
  }

  playPush(): void {
    const jitter = 0.95 + Math.random() * 0.1;
    this.tone(130 * jitter, 95 * jitter, 0.11, 'sawtooth', 0.06);
  }

  playStep(): void {
    const jitter = 0.92 + Math.random() * 0.16;
    this.tone(520 * jitter, 380 * jitter, 0.04, 'sine', 0.05);
  }

  playBoard(): void {
    const jitter = 0.95 + Math.random() * 0.1;
    this.tone(320 * jitter, 580 * jitter, 0.09, 'triangle', 0.08);
    this.tone(640 * jitter, 740 * jitter, 0.06, 'sine', 0.05, 0.04);
  }

  playBump(): void {
    this.tone(110, 62, 0.08, 'square', 0.06);
  }

  playMatch(chainLevel: number): void {
    const base = 330 * Math.pow(1.12246, Math.min(10, (chainLevel - 1) * 2));
    this.tone(base, base * 1.02, 0.22, 'triangle', 0.12, 0);
    this.tone(base * 1.25, base * 1.26, 0.24, 'sine', 0.09, 0.05);
    this.tone(base * 1.5, base * 1.52, 0.28, 'sine', 0.08, 0.1);
  }

  playSteal(): void {
    this.tone(587, 784, 0.14, 'sawtooth', 0.08, 0);
    this.tone(784, 1046, 0.18, 'triangle', 0.1, 0.09);
  }

  playOnesClear(): void {
    const notes = [440, 554, 659, 880, 1108];
    notes.forEach((f, idx) => {
      this.tone(f, f * 1.04, 0.26, 'triangle', 0.09, idx * 0.045);
    });
  }

  playClearBurst(chainLevel: number): void {
    const boost = 1 + Math.min(4, chainLevel - 1) * 0.12;
    this.tone(240 * boost, 640 * boost, 0.18, 'sine', 0.11);
    this.tone(120, 55, 0.18, 'triangle', 0.12);
  }

  playDamage(): void {
    this.tone(220, 75, 0.22, 'sawtooth', 0.1);
  }

  playEliminated(): void {
    this.tone(260, 58, 0.34, 'sawtooth', 0.1);
    this.tone(150, 42, 0.36, 'triangle', 0.09, 0.06);
  }

  playVictory(): void {
    const notes = [392, 494, 587, 784];
    notes.forEach((f, idx) => {
      this.tone(f, f, 0.28, 'triangle', 0.11, idx * 0.09);
    });
  }

  playDefeat(): void {
    const notes = [330, 294, 247, 196];
    notes.forEach((f, idx) => {
      this.tone(f, f * 0.96, 0.25, 'sawtooth', 0.07, idx * 0.1);
    });
  }

  playEvents(events: readonly SimEvent[], myRobotId: string): void {
    if (this.muted || events.length === 0) return;
    let rolled = false;
    let stepped = false;
    let boarded = false;
    for (const ev of events) {
      const isLocalActor = !ev.actorId || ev.actorId === myRobotId;
      switch (ev.type) {
        case 'roll':
          if (!rolled && isLocalActor) {
            rolled = true;
            this.playRoll();
          }
          break;
        case 'push':
          if (isLocalActor) this.playPush();
          break;
        case 'board':
          if (!boarded && isLocalActor) {
            boarded = true;
            this.playBoard();
          }
          break;
        case 'step':
        case 'walk':
          if (!stepped && isLocalActor) {
            stepped = true;
            this.playStep();
          }
          break;
        case 'bump':
          if (isLocalActor) this.playBump();
          break;
        case 'match_start':
        case 'chain_extend':
          this.playMatch(ev.chainLevel ?? 1);
          break;
        case 'chain_steal':
          this.playSteal();
          break;
        case 'ones_clear':
          this.playOnesClear();
          break;
        case 'group_clear':
          this.playClearBurst(ev.chainLevel ?? 1);
          break;
        case 'damage':
          if (isLocalActor) this.playDamage();
          break;
        case 'eliminated':
          this.playEliminated();
          break;
      }
    }
  }
}

export const soundEngine = new SoundEngine();
