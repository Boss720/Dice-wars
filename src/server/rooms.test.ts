import test from 'node:test';
import assert from 'node:assert/strict';
import { RoomManager, type ClientConnection } from './rooms';
import type { ServerToClientMessage } from '../engine/types';

function createMockConn(): { conn: ClientConnection; messages: ServerToClientMessage[] } {
  const messages: ServerToClientMessage[] = [];
  return {
    messages,
    conn: {
      send: (msg) => messages.push(JSON.parse(JSON.stringify(msg))),
    },
  };
}

test('two players join by room code, ready up, play with identical synced results, and reconnect to same seat', () => {
  const rooms = new RoomManager();
  const a = createMockConn();
  const b = createMockConn();

  const created = rooms.createRoom(a.conn, {
    playerName: 'Alpha',
    mode: 'online_versus',
    durationSec: 15,
    reconnectGraceMs: 2000,
    seed: 9001,
  });

  const joined = rooms.joinRoom(b.conn, created.roomCode, 'Beta');
  assert.equal(joined.ok, true);

  rooms.setReady(a.conn, true);
  rooms.setReady(b.conn, true);
  const started = rooms.startMatch(a.conn);
  assert.equal(started.ok, true);

  // Submit simultaneous directional inputs
  rooms.submitInput(a.conn, 'right');
  rooms.submitInput(b.conn, 'left');
  rooms.tickAll(50);

  // Disconnect player B mid-match and tick 500ms (< 2000ms grace)
  rooms.handleDisconnect(b.conn);
  for (let i = 0; i < 10; i++) rooms.tickAll(50);

  const stateDuringGrace = rooms.getRoomGameState(created.roomCode)!;
  const seatB = stateDuringGrace.robots.find((r) => r.id === joined.playerId)!;
  assert.equal(seatB.connected, false);
  assert.equal(seatB.forfeited, false);
  assert.ok(seatB.disconnectRemainingMs > 0);

  // Reconnect player B on a brand new connection using saved token
  const bReconnected = createMockConn();
  const rec = rooms.reconnect(bReconnected.conn, created.roomCode, joined.token!);
  assert.equal(rec.ok, true);

  const afterRec = rooms.getRoomGameState(created.roomCode)!;
  assert.equal(afterRec.robots.find((r) => r.id === joined.playerId)!.connected, true);

  // Advance until match finishes
  for (let i = 0; i < 400; i++) {
    rooms.tickAll(50);
    if (rooms.getRoomLobby(created.roomCode)?.phase === 'finished') break;
  }

  assert.equal(rooms.getRoomLobby(created.roomCode)?.phase, 'finished');
  const lastA = [...a.messages].reverse().find((m) => m.type === 'state_sync');
  const lastB = [...bReconnected.messages].reverse().find((m) => m.type === 'state_sync');
  assert.ok(lastA && lastB);
  assert.deepEqual(lastA.gameState, lastB.gameState);
});

test('competitive room supports 5 occupied seats (humans + bots) and forfeits expired disconnects', () => {
  const rooms = new RoomManager();
  const host = createMockConn();
  const guest = createMockConn();

  const { roomCode } = rooms.createRoom(host.conn, {
    playerName: 'Host',
    mode: 'online_versus',
    durationSec: 20,
    reconnectGraceMs: 300,
    seed: 777,
  });
  rooms.joinRoom(guest.conn, roomCode, 'Guest');
  rooms.addBot(host.conn, 'cadet');
  rooms.addBot(host.conn, 'operator');
  rooms.addBot(host.conn, 'chief');

  const lobby = rooms.getRoomLobby(roomCode)!;
  assert.equal(lobby.seats.length, 5);

  rooms.setReady(host.conn, true);
  rooms.setReady(guest.conn, true);
  assert.equal(rooms.startMatch(host.conn).ok, true);

  // Disconnect guest and let grace expire
  rooms.handleDisconnect(guest.conn);
  for (let i = 0; i < 10; i++) rooms.tickAll(50);

  const gs = rooms.getRoomGameState(roomCode)!;
  const guestRobot = gs.robots.find((r) => r.name === 'Guest')!;
  assert.equal(guestRobot.forfeited, true);
  assert.equal(guestRobot.alive, false);
});

test('two-player co-op ends cleanly when partner disconnects past grace period', () => {
  const rooms = new RoomManager();
  const p1 = createMockConn();
  const p2 = createMockConn();

  const { roomCode } = rooms.createRoom(p1.conn, {
    playerName: 'Pilot1',
    mode: 'online_coop',
    durationSec: 60,
    coopTargetScore: 1000,
    reconnectGraceMs: 250,
    seed: 555,
  });
  rooms.joinRoom(p2.conn, roomCode, 'Pilot2');
  rooms.setReady(p1.conn, true);
  rooms.setReady(p2.conn, true);
  assert.equal(rooms.startMatch(p1.conn).ok, true);

  rooms.handleDisconnect(p2.conn);
  for (let i = 0; i < 8; i++) rooms.tickAll(50);

  const gs = rooms.getRoomGameState(roomCode)!;
  assert.equal(gs.status, 'defeat');
  assert.match(gs.endReason, /disconnected/i);
  assert.equal(rooms.getRoomLobby(roomCode)?.phase, 'finished');
});
