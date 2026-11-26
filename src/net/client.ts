import type { BotDifficulty } from '../engine/config';
import type {
  ClientToServerMessage,
  Direction,
  RoomLobbyState,
  ServerToClientMessage,
  SimulationState,
} from '../engine/types';

export interface MultiplayerCallbacks {
  onJoined: (payload: {
    roomCode: string;
    playerId: string;
    seatIndex: number;
    token: string;
    lobby: RoomLobbyState;
    gameState: SimulationState | null;
  }) => void;
  onLobbyUpdate: (lobby: RoomLobbyState) => void;
  onStateSync: (lobby: RoomLobbyState, gameState: SimulationState) => void;
  onError: (message: string) => void;
  onConnectionChange: (status: 'disconnected' | 'connecting' | 'connected' | 'reconnecting') => void;
}

const SESSION_KEY = 'orbital_pips_mp_session';

export interface StoredSession {
  roomCode: string;
  token: string;
  playerId: string;
}

export function loadStoredSession(): StoredSession | null {
  try {
    const raw = sessionStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredSession;
    if (parsed && parsed.roomCode && parsed.token) return parsed;
  } catch {
    // ignore
  }
  return null;
}

export function saveStoredSession(session: StoredSession | null): void {
  try {
    if (!session) sessionStorage.removeItem(SESSION_KEY);
    else sessionStorage.setItem(SESSION_KEY, JSON.stringify(session));
  } catch {
    // ignore
  }
}

export class MultiplayerClient {
  private ws: WebSocket | null = null;
  private callbacks: MultiplayerCallbacks;
  private pendingOnOpen: ClientToServerMessage | null = null;
  private intentionalClose = false;
  private reconnectTimer: number | null = null;
  private seq = 1;

  constructor(callbacks: MultiplayerCallbacks) {
    this.callbacks = callbacks;
  }

  private getWsUrl(): string {
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${proto}//${window.location.host}/ws`;
  }

  private ensureSocket(initialMessage?: ClientToServerMessage): void {
    this.intentionalClose = false;
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }

    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      if (initialMessage) this.send(initialMessage);
      return;
    }

    if (this.ws) {
      try {
        this.ws.onclose = null;
        this.ws.close();
      } catch {
        // ignore
      }
      this.ws = null;
    }

    this.pendingOnOpen = initialMessage ?? null;
    this.callbacks.onConnectionChange('connecting');

    const ws = new WebSocket(this.getWsUrl());
    this.ws = ws;

    ws.onopen = () => {
      this.callbacks.onConnectionChange('connected');
      if (this.pendingOnOpen) {
        const msg = this.pendingOnOpen;
        this.pendingOnOpen = null;
        this.send(msg);
      }
    };

    ws.onmessage = (evt) => {
      let msg: ServerToClientMessage;
      try {
        msg = JSON.parse(String(evt.data)) as ServerToClientMessage;
      } catch {
        return;
      }
      switch (msg.type) {
        case 'room_joined':
          saveStoredSession({
            roomCode: msg.roomCode,
            token: msg.token,
            playerId: msg.playerId,
          });
          this.callbacks.onJoined({
            roomCode: msg.roomCode,
            playerId: msg.playerId,
            seatIndex: msg.seatIndex,
            token: msg.token,
            lobby: msg.lobby,
            gameState: msg.gameState,
          });
          break;
        case 'lobby_update':
          this.callbacks.onLobbyUpdate(msg.lobby);
          break;
        case 'state_sync':
          this.callbacks.onStateSync(msg.lobby, msg.gameState);
          break;
        case 'error':
          if (/no longer exists|invalid or expired|forfeited|not found/i.test(msg.message)) {
            saveStoredSession(null);
          }
          this.callbacks.onError(msg.message);
          break;
      }
    };

    ws.onclose = () => {
      this.ws = null;
      if (this.intentionalClose) {
        this.callbacks.onConnectionChange('disconnected');
        return;
      }
      const saved = loadStoredSession();
      if (saved) {
        this.callbacks.onConnectionChange('reconnecting');
        this.reconnectTimer = window.setTimeout(() => {
          this.ensureSocket({
            type: 'reconnect',
            roomCode: saved.roomCode,
            token: saved.token,
          });
        }, 900);
      } else {
        this.callbacks.onConnectionChange('disconnected');
      }
    };

    ws.onerror = () => {
      // onclose handles reconnect
    };
  }

  private send(msg: ClientToServerMessage): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(msg));
    }
  }

  createRoom(opts: {
    playerName: string;
    mode: 'online_versus' | 'online_coop';
    durationSec?: number;
    coopTargetScore?: number;
    reconnectGraceMs?: number;
  }): void {
    saveStoredSession(null);
    this.ensureSocket({
      type: 'create_room',
      playerName: opts.playerName,
      mode: opts.mode,
      durationSec: opts.durationSec,
      coopTargetScore: opts.coopTargetScore,
      reconnectGraceMs: opts.reconnectGraceMs,
    });
  }

  joinRoom(roomCode: string, playerName: string): void {
    saveStoredSession(null);
    this.ensureSocket({
      type: 'join_room',
      roomCode: roomCode.trim().toUpperCase(),
      playerName,
    });
  }

  reconnectWithStoredSession(session: StoredSession): void {
    this.ensureSocket({
      type: 'reconnect',
      roomCode: session.roomCode,
      token: session.token,
    });
  }

  setReady(ready: boolean): void {
    this.send({ type: 'set_ready', ready });
  }

  setMode(mode: 'online_versus' | 'online_coop'): void {
    this.send({ type: 'set_mode', mode });
  }

  addBot(difficulty: BotDifficulty): void {
    this.send({ type: 'add_bot', difficulty });
  }

  removeBot(seatIndex: number): void {
    this.send({ type: 'remove_bot', seatIndex });
  }

  startMatch(): void {
    this.send({ type: 'start_match' });
  }

  rematch(): void {
    this.send({ type: 'rematch' });
  }

  sendInput(direction: Direction): void {
    this.send({ type: 'input', direction, seq: this.seq++ });
  }

  leaveRoom(): void {
    this.intentionalClose = true;
    saveStoredSession(null);
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.send({ type: 'leave_room' });
      this.ws.close();
    }
    this.ws = null;
    this.callbacks.onConnectionChange('disconnected');
  }

  dispose(): void {
    this.intentionalClose = true;
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      this.ws.onclose = null;
      this.ws.close();
      this.ws = null;
    }
  }
}
