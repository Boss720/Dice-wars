import { BotController } from '../engine/bot.ts';
import { GAME_CONFIG, ROBOT_UNITS, type BotDifficulty } from '../engine/config.ts';
import {
  createSimulation,
  forfeitRobot,
  getSpawnPositions,
  stepSimulation,
} from '../engine/rules.ts';
import type {
  Direction,
  PlayerInput,
  RoomLobbyState,
  RoomSeatInfo,
  ServerToClientMessage,
  SimulationState,
} from '../engine/types.ts';

export interface ClientConnection {
  send: (msg: ServerToClientMessage) => void;
}

interface SeatRecord extends RoomSeatInfo {
  token: string;
  connection: ClientConnection | null;
}

interface RoomInstance {
  roomCode: string;
  hostPlayerId: string;
  mode: 'online_versus' | 'online_coop';
  phase: 'lobby' | 'playing' | 'finished';
  maxSeats: number;
  durationSec: number;
  coopTargetScore: number;
  reconnectGraceMs: number;
  seed: number;
  seats: SeatRecord[];
  gameState: SimulationState | null;
  pendingInputs: Map<string, Direction>;
  botController: BotController;
}

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function generateRoomCode(existing: Set<string>): string {
  for (let attempt = 0; attempt < 50; attempt++) {
    let code = '';
    for (let i = 0; i < 5; i++) {
      code += CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)];
    }
    if (!existing.has(code)) return code;
  }
  return `R${Date.now().toString(36).slice(-4).toUpperCase()}`;
}

function generateToken(): string {
  return `tok_${Math.random().toString(36).slice(2)}_${Date.now().toString(36)}`;
}

/**
 * In-memory authoritative multiplayer room manager.
 * Owns lobbies, seats, bots, moves, timers, scores, reconnection grace periods, and rematches.
 */
export class RoomManager {
  private rooms = new Map<string, RoomInstance>();
  private connectionToMember = new Map<ClientConnection, { roomCode: string; playerId: string }>();
  private idCounter = 1;

  getRoomCount(): number {
    return this.rooms.size;
  }

  getRoomLobby(roomCode: string): RoomLobbyState | null {
    const room = this.rooms.get(roomCode.toUpperCase());
    return room ? this.serializeLobby(room) : null;
  }

  getRoomGameState(roomCode: string): SimulationState | null {
    return this.rooms.get(roomCode.toUpperCase())?.gameState ?? null;
  }

  private serializeLobby(room: RoomInstance): RoomLobbyState {
    return {
      roomCode: room.roomCode,
      hostPlayerId: room.hostPlayerId,
      mode: room.mode,
      phase: room.phase,
      maxSeats: room.maxSeats,
      durationSec: room.durationSec,
      coopTargetScore: room.coopTargetScore,
      reconnectGraceMs: room.reconnectGraceMs,
      seed: room.seed,
      seats: room.seats.map((s) => ({
        seatIndex: s.seatIndex,
        playerId: s.playerId,
        name: s.name,
        isBot: s.isBot,
        botDifficulty: s.botDifficulty,
        ready: s.ready,
        connected: s.connected,
        forfeited: s.forfeited,
        disconnectRemainingMs: s.disconnectRemainingMs,
      })),
    };
  }

  private broadcast(room: RoomInstance, msg: ServerToClientMessage): void {
    for (const seat of room.seats) {
      if (!seat.isBot && seat.connected && seat.connection) {
        seat.connection.send(msg);
      }
    }
  }

  private nextPlayerId(prefix = 'p'): string {
    return `${prefix}_${this.idCounter++}`;
  }

  createRoom(
    conn: ClientConnection,
    opts: {
      playerName: string;
      mode: 'online_versus' | 'online_coop';
      durationSec?: number;
      coopTargetScore?: number;
      reconnectGraceMs?: number;
      seed?: number;
    },
  ): { roomCode: string; playerId: string; token: string } {
    this.leaveRoom(conn);

    const existing = new Set(this.rooms.keys());
    const roomCode = generateRoomCode(existing);
    const playerId = this.nextPlayerId('p');
    const token = generateToken();
    const cleanName = opts.playerName.trim().slice(0, 18) || ROBOT_UNITS[0].callsign;
    const mode = opts.mode;

    const hostSeat: SeatRecord = {
      seatIndex: 0,
      playerId,
      name: cleanName,
      isBot: false,
      ready: false,
      connected: true,
      forfeited: false,
      disconnectRemainingMs: 0,
      token,
      connection: conn,
    };

    const room: RoomInstance = {
      roomCode,
      hostPlayerId: playerId,
      mode,
      phase: 'lobby',
      maxSeats: mode === 'online_coop' ? 2 : 5,
      durationSec:
        opts.durationSec ??
        (mode === 'online_coop' ? GAME_CONFIG.coopDurationSec : GAME_CONFIG.versusDurationSec),
      coopTargetScore: opts.coopTargetScore ?? GAME_CONFIG.coopTargetScore,
      reconnectGraceMs: opts.reconnectGraceMs ?? GAME_CONFIG.reconnectGraceMs,
      seed: opts.seed ?? Math.floor(Math.random() * 900000 + 100000),
      seats: [hostSeat],
      gameState: null,
      pendingInputs: new Map(),
      botController: new BotController(),
    };

    this.rooms.set(roomCode, room);
    this.connectionToMember.set(conn, { roomCode, playerId });

    conn.send({
      type: 'room_joined',
      roomCode,
      playerId,
      seatIndex: 0,
      token,
      lobby: this.serializeLobby(room),
      gameState: null,
    });

    return { roomCode, playerId, token };
  }

  joinRoom(
    conn: ClientConnection,
    rawCode: string,
    playerName: string,
  ): { ok: boolean; error?: string; playerId?: string; token?: string } {
    const code = rawCode.trim().toUpperCase();
    const room = this.rooms.get(code);
    if (!room) {
      conn.send({ type: 'error', message: `Room ${code} not found` });
      return { ok: false, error: 'Room not found' };
    }
    if (room.phase !== 'lobby') {
      conn.send({ type: 'error', message: 'Match already in progress' });
      return { ok: false, error: 'Match already in progress' };
    }
    if (room.seats.length >= room.maxSeats) {
      conn.send({ type: 'error', message: 'Room is full' });
      return { ok: false, error: 'Room is full' };
    }

    this.leaveRoom(conn);

    const usedIndices = new Set(room.seats.map((s) => s.seatIndex));
    let seatIndex = 0;
    while (usedIndices.has(seatIndex)) seatIndex += 1;

    const playerId = this.nextPlayerId('p');
    const token = generateToken();
    const cleanName =
      playerName.trim().slice(0, 18) || ROBOT_UNITS[seatIndex % ROBOT_UNITS.length].callsign;

    const seat: SeatRecord = {
      seatIndex,
      playerId,
      name: cleanName,
      isBot: false,
      ready: false,
      connected: true,
      forfeited: false,
      disconnectRemainingMs: 0,
      token,
      connection: conn,
    };

    room.seats.push(seat);
    room.seats.sort((a, b) => a.seatIndex - b.seatIndex);
    this.connectionToMember.set(conn, { roomCode: code, playerId });

    const lobby = this.serializeLobby(room);
    conn.send({
      type: 'room_joined',
      roomCode: code,
      playerId,
      seatIndex,
      token,
      lobby,
      gameState: room.gameState,
    });
    this.broadcast(room, { type: 'lobby_update', lobby });
    return { ok: true, playerId, token };
  }

  reconnect(
    conn: ClientConnection,
    rawCode: string,
    token: string,
  ): { ok: boolean; error?: string } {
    const code = rawCode.trim().toUpperCase();
    const room = this.rooms.get(code);
    if (!room) {
      conn.send({ type: 'error', message: `Room ${code} no longer exists` });
      return { ok: false, error: 'Room not found' };
    }

    const seat = room.seats.find((s) => !s.isBot && s.token === token);
    if (!seat) {
      conn.send({ type: 'error', message: 'Reconnect token invalid or expired' });
      return { ok: false, error: 'Invalid token' };
    }
    if (seat.forfeited) {
      conn.send({ type: 'error', message: 'Seat already forfeited after grace period' });
      return { ok: false, error: 'Seat forfeited' };
    }

    // Detach any old connection map entry
    if (seat.connection) {
      this.connectionToMember.delete(seat.connection);
    }

    seat.connection = conn;
    seat.connected = true;
    seat.disconnectRemainingMs = 0;

    if (room.gameState) {
      const robot = room.gameState.robots.find((r) => r.id === seat.playerId);
      if (robot) {
        robot.connected = true;
        robot.disconnectRemainingMs = 0;
      }
    }

    this.connectionToMember.set(conn, { roomCode: code, playerId: seat.playerId });

    const lobby = this.serializeLobby(room);
    conn.send({
      type: 'room_joined',
      roomCode: code,
      playerId: seat.playerId,
      seatIndex: seat.seatIndex,
      token: seat.token,
      lobby,
      gameState: room.gameState,
    });

    if (room.gameState) {
      this.broadcast(room, { type: 'state_sync', lobby, gameState: room.gameState });
    } else {
      this.broadcast(room, { type: 'lobby_update', lobby });
    }
    return { ok: true };
  }

  handleDisconnect(conn: ClientConnection): void {
    const member = this.connectionToMember.get(conn);
    if (!member) return;
    this.connectionToMember.delete(conn);

    const room = this.rooms.get(member.roomCode);
    if (!room) return;

    const seat = room.seats.find((s) => s.playerId === member.playerId);
    if (!seat || seat.connection !== conn) return;

    seat.connection = null;
    seat.connected = false;

    if (room.phase === 'lobby') {
      // Remove disconnected player cleanly in lobby
      room.seats = room.seats.filter((s) => s.playerId !== seat.playerId);
      this.cleanupOrPromoteHost(room);
      return;
    }

    if (room.phase === 'playing') {
      // Start reconnection grace countdown
      seat.disconnectRemainingMs = room.reconnectGraceMs;
      if (room.gameState) {
        const robot = room.gameState.robots.find((r) => r.id === seat.playerId);
        if (robot) {
          robot.connected = false;
          robot.disconnectRemainingMs = room.reconnectGraceMs;
        }
        this.broadcast(room, {
          type: 'state_sync',
          lobby: this.serializeLobby(room),
          gameState: room.gameState,
        });
      }
      return;
    }

    // Finished phase
    this.broadcast(room, { type: 'lobby_update', lobby: this.serializeLobby(room) });
    if (room.seats.every((s) => s.isBot || !s.connected)) {
      this.rooms.delete(room.roomCode);
    }
  }

  leaveRoom(conn: ClientConnection): void {
    const member = this.connectionToMember.get(conn);
    if (!member) return;
    this.connectionToMember.delete(conn);

    const room = this.rooms.get(member.roomCode);
    if (!room) return;

    const seat = room.seats.find((s) => s.playerId === member.playerId);
    if (!seat) return;

    seat.connection = null;
    seat.connected = false;

    if (room.phase === 'playing' && room.gameState) {
      seat.forfeited = true;
      forfeitRobot(room.gameState, seat.playerId);
      if (room.gameState.status !== 'playing') {
        room.phase = 'finished';
      }
      this.broadcast(room, {
        type: 'state_sync',
        lobby: this.serializeLobby(room),
        gameState: room.gameState,
      });
    } else {
      room.seats = room.seats.filter((s) => s.playerId !== seat.playerId);
      this.cleanupOrPromoteHost(room);
    }
  }

  private cleanupOrPromoteHost(room: RoomInstance): void {
    const humans = room.seats.filter((s) => !s.isBot);
    if (humans.length === 0) {
      this.rooms.delete(room.roomCode);
      return;
    }
    if (!humans.some((h) => h.playerId === room.hostPlayerId)) {
      room.hostPlayerId = humans[0].playerId;
    }
    this.broadcast(room, { type: 'lobby_update', lobby: this.serializeLobby(room) });
  }

  setReady(conn: ClientConnection, ready: boolean): void {
    const ctx = this.getContext(conn);
    if (!ctx || ctx.room.phase !== 'lobby') return;
    ctx.seat.ready = ready;
    this.broadcast(ctx.room, { type: 'lobby_update', lobby: this.serializeLobby(ctx.room) });
  }

  setMode(conn: ClientConnection, mode: 'online_versus' | 'online_coop'): void {
    const ctx = this.getContext(conn);
    if (!ctx || ctx.room.phase !== 'lobby' || ctx.seat.playerId !== ctx.room.hostPlayerId) return;
    ctx.room.mode = mode;
    ctx.room.maxSeats = mode === 'online_coop' ? 2 : 5;

    if (mode === 'online_coop') {
      // Co-op is strictly 2-player: drop bots beyond 2 seats
      ctx.room.seats = ctx.room.seats.filter((s) => !s.isBot).slice(0, 2);
      ctx.room.seats.forEach((s, idx) => {
        s.seatIndex = idx;
      });
    }
    this.broadcast(ctx.room, { type: 'lobby_update', lobby: this.serializeLobby(ctx.room) });
  }

  addBot(conn: ClientConnection, difficulty: BotDifficulty): void {
    const ctx = this.getContext(conn);
    if (!ctx || ctx.room.phase !== 'lobby' || ctx.seat.playerId !== ctx.room.hostPlayerId) return;
    if (ctx.room.mode === 'online_coop') {
      conn.send({ type: 'error', message: 'Bots are available in Competitive rooms only' });
      return;
    }
    if (ctx.room.seats.length >= ctx.room.maxSeats) {
      conn.send({ type: 'error', message: 'All 5 seats are already occupied' });
      return;
    }

    const usedIndices = new Set(ctx.room.seats.map((s) => s.seatIndex));
    let seatIndex = 0;
    while (usedIndices.has(seatIndex)) seatIndex += 1;
    const spec = ROBOT_UNITS[seatIndex % ROBOT_UNITS.length];

    ctx.room.seats.push({
      seatIndex,
      playerId: this.nextPlayerId('bot'),
      name: `${spec.callsign} [Bot]`,
      isBot: true,
      botDifficulty: difficulty,
      ready: true,
      connected: true,
      forfeited: false,
      disconnectRemainingMs: 0,
      token: '',
      connection: null,
    });
    ctx.room.seats.sort((a, b) => a.seatIndex - b.seatIndex);
    this.broadcast(ctx.room, { type: 'lobby_update', lobby: this.serializeLobby(ctx.room) });
  }

  removeBot(conn: ClientConnection, seatIndex: number): void {
    const ctx = this.getContext(conn);
    if (!ctx || ctx.room.phase !== 'lobby' || ctx.seat.playerId !== ctx.room.hostPlayerId) return;
    ctx.room.seats = ctx.room.seats.filter((s) => !(s.isBot && s.seatIndex === seatIndex));
    this.broadcast(ctx.room, { type: 'lobby_update', lobby: this.serializeLobby(ctx.room) });
  }

  startMatch(conn: ClientConnection): { ok: boolean; error?: string } {
    const ctx = this.getContext(conn);
    if (!ctx) return { ok: false, error: 'Not in room' };
    const { room, seat } = ctx;
    if (seat.playerId !== room.hostPlayerId) {
      conn.send({ type: 'error', message: 'Only the host can start the match' });
      return { ok: false, error: 'Host only' };
    }
    if (room.phase !== 'lobby') {
      return { ok: false, error: 'Already started' };
    }
    if (room.seats.length < 2) {
      conn.send({ type: 'error', message: 'At least 2 seats are required to start' });
      return { ok: false, error: 'Need at least 2 seats' };
    }
    if (room.mode === 'online_coop' && room.seats.filter((s) => !s.isBot).length !== 2) {
      conn.send({ type: 'error', message: 'Co-op requires 2 human players' });
      return { ok: false, error: 'Co-op requires 2 players' };
    }
    const unready = room.seats.filter((s) => !s.isBot && !s.ready);
    if (unready.length > 0) {
      conn.send({ type: 'error', message: 'All players must ready up before starting' });
      return { ok: false, error: 'Players not ready' };
    }

    const spawns = getSpawnPositions(
      room.seats.length,
      GAME_CONFIG.defaultBoardWidth,
      GAME_CONFIG.defaultBoardHeight,
    );

    room.seats.forEach((s) => {
      s.forfeited = false;
      s.disconnectRemainingMs = 0;
    });

    room.botController.reset();
    room.pendingInputs.clear();
    room.phase = 'playing';

    room.gameState = createSimulation({
      mode: room.mode,
      seed: room.seed,
      width: GAME_CONFIG.defaultBoardWidth,
      height: GAME_CONFIG.defaultBoardHeight,
      durationSec: room.durationSec,
      coopTargetScore: room.coopTargetScore,
      spawnsEnabled: true,
      robots: room.seats.map((s, idx) => ({
        id: s.playerId,
        seatIndex: s.seatIndex,
        name: s.name,
        isBot: s.isBot,
        botDifficulty: s.botDifficulty,
        x: spawns[idx].x,
        y: spawns[idx].y,
      })),
    });

    this.broadcast(room, {
      type: 'state_sync',
      lobby: this.serializeLobby(room),
      gameState: room.gameState,
    });
    return { ok: true };
  }

  rematch(conn: ClientConnection): void {
    const ctx = this.getContext(conn);
    if (!ctx || ctx.room.phase !== 'finished') return;
    const { room } = ctx;

    // Remove disconnected humans that forfeited
    room.seats = room.seats.filter((s) => s.isBot || s.connected);
    if (room.seats.filter((s) => !s.isBot).length === 0) {
      this.rooms.delete(room.roomCode);
      return;
    }

    room.phase = 'lobby';
    room.gameState = null;
    room.seed = (room.seed + 7919) % 999999;
    room.pendingInputs.clear();
    for (const s of room.seats) {
      s.ready = s.isBot;
      s.forfeited = false;
      s.disconnectRemainingMs = 0;
    }

    this.cleanupOrPromoteHost(room);
  }

  submitInput(conn: ClientConnection, direction: Direction): void {
    const ctx = this.getContext(conn);
    if (!ctx || ctx.room.phase !== 'playing' || !ctx.room.gameState) return;
    if (!ctx.seat.connected || ctx.seat.forfeited) return;
    ctx.room.pendingInputs.set(ctx.seat.playerId, direction);
  }

  /**
   * Advances every active room by one authoritative simulation tick (`dtMs`).
   */
  tickAll(dtMs: number = GAME_CONFIG.tickMs): void {
    for (const room of this.rooms.values()) {
      if (room.phase !== 'playing' || !room.gameState) continue;

      // Update disconnect grace timers
      for (const seat of room.seats) {
        if (seat.isBot || seat.connected || seat.forfeited) continue;
        seat.disconnectRemainingMs = Math.max(0, seat.disconnectRemainingMs - dtMs);
        const robot = room.gameState.robots.find((r) => r.id === seat.playerId);
        if (robot) {
          robot.disconnectRemainingMs = seat.disconnectRemainingMs;
        }
        if (seat.disconnectRemainingMs <= 0) {
          seat.forfeited = true;
          forfeitRobot(room.gameState, seat.playerId);
        }
      }

      if (room.gameState.status === 'playing') {
        const inputs: PlayerInput[] = [];
        for (const [robotId, direction] of room.pendingInputs.entries()) {
          inputs.push({ robotId, direction });
        }
        room.pendingInputs.clear();

        const botInputs = room.botController.collectBotInputs(room.gameState, dtMs);
        for (const bi of botInputs) {
          inputs.push(bi);
        }

        stepSimulation(room.gameState, inputs, dtMs);
      }

      if (room.gameState.status !== 'playing') {
        room.phase = 'finished';
      }

      this.broadcast(room, {
        type: 'state_sync',
        lobby: this.serializeLobby(room),
        gameState: room.gameState,
      });
    }
  }

  private getContext(conn: ClientConnection): { room: RoomInstance; seat: SeatRecord } | null {
    const member = this.connectionToMember.get(conn);
    if (!member) return null;
    const room = this.rooms.get(member.roomCode);
    if (!room) return null;
    const seat = room.seats.find((s) => s.playerId === member.playerId);
    if (!seat) return null;
    return { room, seat };
  }
}
