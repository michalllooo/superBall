/**
 * Adversarial Security & Stability Audit Test Suite.
 * Attacks WsHub, Room, and Physics with fuzz payloads, prototype pollution,
 * privilege escalation, brute-force, bot/room/connection DoS, and NaN states.
 * Run: npx tsx scripts/security-audit.ts
 */
import { createServer } from 'node:http';
import { WebSocket } from 'ws';
import { WsHub } from '../server/WsHub';
import { addPlayer, createGame, startMatch, step } from '../shared/game/simulation';
import { getStadium } from '../shared/game/stadiums';
import { MAX_BOTS_PER_ROOM, MAX_BOTS_PER_TEAM } from '../shared/network/limits';
import type { ServerMsg } from '../shared/network/protocol';

function assert(cond: unknown, message: string): asserts cond {
  if (!cond) throw new Error(`SECURITY ASSERTION FAILED: ${message}`);
}

function openClient(port: number, origin?: string) {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, origin ? { headers: { Origin: origin } } : undefined);
  const queue: ServerMsg[] = [];
  const rawMessages: string[] = [];
  let waiter: (() => void) | null = null;

  ws.on('message', (d) => {
    const str = String(d);
    rawMessages.push(str);
    queue.push(JSON.parse(str) as ServerMsg);
    waiter?.();
  });

  const waitFor = async <T extends ServerMsg['type']>(
    type: T,
    timeoutMs = 2000,
  ): Promise<Extract<ServerMsg, { type: T }>> => {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const idx = queue.findIndex((m) => m.type === type);
      if (idx !== -1) return queue.splice(idx, 1)[0] as Extract<ServerMsg, { type: T }>;
      await new Promise<void>((r) => {
        waiter = r;
        setTimeout(r, 40);
      });
    }
    throw new Error(`Timed out waiting for ${type}`);
  };

  return { ws, queue, rawMessages, waitFor };
}

async function runSecuritySuite() {
  // 1) Physics Watchdog: NaN / Infinity / tunnel escape recovery
  const st = getStadium('classic');
  const gs = createGame({ stadium: 'classic', scoreLimit: 3, timeLimit: 180 }, st);
  const pl = addPlayer(gs, st, { name: 'Test', avatar: '10', pattern: 'solid' }, 'red', false);
  startMatch(gs, st);
  gs.phase = 'playing';
  gs.ball.x = Number.NaN;
  gs.ball.vx = Number.POSITIVE_INFINITY;
  pl.disc.x = 999999;
  pl.disc.vy = -999999;
  step(gs, st);
  assert(Number.isFinite(gs.ball.x) && gs.ball.x === 0, 'Ball NaN position must recover to 0');
  assert(Number.isFinite(gs.ball.vx) && gs.ball.vx === 0, 'Ball Infinity velocity must recover to 0');
  assert(Math.abs(pl.disc.x) <= st.boundsX, 'Player out-of-bounds position must clamp inside stadium');
  assert(Math.hypot(pl.disc.vx, pl.disc.vy) <= 25, 'Player runaway velocity must be capped');
  console.log('[OK] Physics Watchdog: NaN, Infinity & out-of-bounds recovery');

  // 2) Start test server
  const httpServer = createServer();
  const hub = new WsHub({ maxConnectionsPerIp: 5, roomCreateCooldownMs: 2000 });
  hub.attach(httpServer, '/ws');
  await new Promise<void>((res) => httpServer.listen(0, '127.0.0.1', res));
  const port = (httpServer.address() as { port: number }).port;

  const host = openClient(port);
  const guest = openClient(port);
  const attacker = openClient(port);
  await host.waitFor('welcome');
  const wGuest = await guest.waitFor('welcome');
  await attacker.waitFor('welcome');

  // 3) Fuzz / malformed packets + control characters + prototype pollution
  host.ws.send('{{{malformed-json');
  host.ws.send('null');
  host.ws.send('12345');
  host.ws.send('["array"]');
  host.ws.send(JSON.stringify({ type: 'hello', profile: null }));
  host.ws.send(
    JSON.stringify({
      type: 'create_room',
      name: '  Sala\u0000\u202E Testowa  '.repeat(5),
      password: 'UltraSecretPassword123',
      profile: { name: 'Host\u0007\u200BNameThatIsWayTooLong12345', avatar: 'ABCD', pattern: '__proto__' },
    }),
  );
  const joinedHost = await host.waitFor('room_joined');
  const code = joinedHost.room.code;
  assert(joinedHost.room.name.length <= 32 && !joinedHost.room.name.includes('\u202E'), 'Room name sanitized & capped at 32');
  assert(joinedHost.room.members[0].name.length <= 16, 'Nick sanitized & capped at 16');
  assert(joinedHost.room.members[0].avatar.length <= 2, 'Avatar capped at 2 chars');
  assert(joinedHost.room.members[0].pattern === 'solid', 'Invalid pattern rejected to solid');

  // 4) Verify password NEVER leaks in any room_joined / rooms / room_state JSON
  attacker.ws.send(JSON.stringify({ type: 'list_rooms' }));
  await attacker.waitFor('rooms');
  for (const raw of [...host.rawMessages, ...attacker.rawMessages]) {
    assert(!raw.includes('UltraSecretPassword123'), 'Password leaked in WebSocket payload!');
  }
  console.log('[OK] Fuzzing, sanitization & zero password leakage');

  // 5) Room creation rate-limit (2nd room within cooldown rejected)
  host.ws.send(JSON.stringify({ type: 'create_room', name: 'SpamRoom2', profile: { name: 'H', avatar: '1', pattern: 'solid' } }));
  const createRlErr = await host.waitFor('error');
  assert(createRlErr.message.includes('10 sekund'), 'Room creation cooldown enforced');

  // 6) Password brute-force protection (5 wrong tries -> 6th locked out even if password were right!)
  for (let i = 0; i < 5; i++) {
    attacker.ws.send(JSON.stringify({ type: 'join_room', code, password: `wrong-${i}`, profile: null }));
    await attacker.waitFor('password_error');
  }
  attacker.ws.send(JSON.stringify({ type: 'join_room', code, password: 'UltraSecretPassword123', profile: null }));
  const lockoutErr = await attacker.waitFor('password_error');
  assert(lockoutErr.message.includes('Zbyt wiele'), 'Password brute-force lockout enforced');
  attacker.ws.close();
  await new Promise((r) => setTimeout(r, 40));
  console.log('[OK] Room creation rate-limit & password brute-force lockout');

  // Note: password lockout is per IP+room, so create a fresh public room after cooldown or use another room
  // Wait 2.05s for our test 2000ms createRoomCooldown to expire, then test privilege escalation, bots, etc.
  await new Promise((r) => setTimeout(r, 2100));
  host.ws.send(JSON.stringify({ type: 'create_room', name: 'MatchArena', profile: { name: 'Host', avatar: '10', pattern: 'solid' } }));
  const pubJoin = await host.waitFor('room_joined');
  const pubCode = pubJoin.room.code;

  guest.ws.send(JSON.stringify({ type: 'join_room', code: pubCode, profile: { name: 'Guest', avatar: '07', pattern: 'stripes' } }));
  await guest.waitFor('room_joined');
  await new Promise((r) => setTimeout(r, 30));
  host.queue.length = 0;

  // 7) Prototype pollution on stadium/botDifficulty + out-of-range settings
  host.ws.send(
    JSON.stringify({
      type: 'update_settings',
      settings: { stadium: '__proto__', scoreLimit: 99999, timeLimit: -5000, gameMode: 'constructor' },
      botDifficulty: 'toString',
    }),
  );
  const safeState = await host.waitFor('room_state');
  assert(safeState.room.settings.stadium === 'classic', 'Prototype pollution on stadium blocked');
  assert(safeState.room.settings.scoreLimit === 10, 'Score limit clamped to max 10');
  assert(safeState.room.settings.timeLimit === 60, 'Time limit clamped to min 1m (60s)');
  assert(safeState.room.botDifficulty === 'normal', 'Prototype pollution on botDifficulty blocked');

  // 8) Unauthorized non-host admin actions must all be rejected
  guest.ws.send(JSON.stringify({ type: 'move_member', targetId: wGuest.clientId, slot: 'blue' }));
  guest.ws.send(JSON.stringify({ type: 'add_bot', slot: 'red' }));
  guest.ws.send(JSON.stringify({ type: 'update_settings', settings: { scoreLimit: 7 } }));
  guest.ws.send(JSON.stringify({ type: 'start_match' }));
  await new Promise((r) => setTimeout(r, 80));
  host.queue.length = 0;
  host.ws.send(JSON.stringify({ type: 'update_profile', profile: { name: 'Host', avatar: '10', pattern: 'solid' } }));
  const afterGuestHack = await host.waitFor('room_state');
  assert(afterGuestHack.room.settings.scoreLimit === 10, 'Guest could not change settings');
  assert(afterGuestHack.room.members.every((m) => !m.isBot && m.slot === 'spec'), 'Guest could not move self or add bots');
  assert(afterGuestHack.room.mode === 'lobby', 'Guest could not start match');
  console.log('[OK] Prototype pollution blocked & strict host-only authorization verified');

  // 9) Hard Bot Limits (max 5 per team, max 10 per room)
  for (let i = 0; i < 8; i++) {
    host.ws.send(JSON.stringify({ type: 'add_bot', slot: 'red' }));
    host.ws.send(JSON.stringify({ type: 'add_bot', slot: 'blue' }));
  }
  await new Promise((r) => setTimeout(r, 100));
  let latestRoom = pubJoin.room;
  for (const m of host.queue) {
    if (m.type === 'room_state') latestRoom = m.room;
  }
  const redBots = latestRoom.members.filter((m) => m.isBot && m.slot === 'red').length;
  const blueBots = latestRoom.members.filter((m) => m.isBot && m.slot === 'blue').length;
  assert(redBots <= MAX_BOTS_PER_TEAM && blueBots <= MAX_BOTS_PER_TEAM, `Per-team bot limit enforced (${redBots}, ${blueBots})`);
  assert(redBots + blueBots <= MAX_BOTS_PER_ROOM, 'Per-room bot limit enforced');
  console.log(`[OK] Bot DoS limits enforced: red=${redBots}, blue=${blueBots}, total=${redBots + blueBots}`);

  // 10) Chat spam rate-limiter (max 4 / 5s)
  guest.queue.length = 0;
  for (let i = 0; i < 6; i++) {
    guest.ws.send(JSON.stringify({ type: 'chat', text: `msg-${i}` }));
  }
  await new Promise((r) => setTimeout(r, 80));
  const guestChats = guest.queue.filter((m): m is Extract<ServerMsg, { type: 'chat' }> => m.type === 'chat');
  const rlNotice = guestChats.some((c) => c.msg.slot === 'system' && c.msg.text.includes('Zwolnij'));
  assert(rlNotice, 'Chat spammer received rate-limit notice without disconnect');
  console.log('[OK] Chat rate-limiter verified');

  // 11) Per-IP simultaneous connection limit (set to 5 in test hub; host + guest = 2 open)
  const extras = [openClient(port), openClient(port), openClient(port)];
  await Promise.all(extras.map((c) => c.waitFor('welcome')));
  const sixth = new WebSocket(`ws://127.0.0.1:${port}/ws`);
  const sixthBlocked = await new Promise<boolean>((resolve) => {
    sixth.on('unexpected-response', (_req, res) => resolve(res.statusCode === 429));
    sixth.on('error', () => resolve(true));
    sixth.on('open', () => resolve(false));
  });
  assert(sixthBlocked, '6th simultaneous connection from same IP rejected with 429');
  for (const c of extras) c.ws.close();
  await new Promise((r) => setTimeout(r, 50));
  console.log('[OK] Per-IP connection ceiling (HTTP 429) verified');

  // 12) Oversized WebSocket payload (> 16 KB) rejected safely without crashing server
  const bigClient = openClient(port);
  await bigClient.waitFor('welcome');
  const closedOnBig = new Promise<boolean>((resolve) => {
    bigClient.ws.on('close', () => resolve(true));
    setTimeout(() => resolve(false), 1000);
  });
  bigClient.ws.send(JSON.stringify({ type: 'chat', text: 'A'.repeat(30_000) }));
  assert(await closedOnBig, 'Oversized >16KB WebSocket payload terminated socket cleanly');
  console.log('[OK] maxPayload (16 KB) oversized packet rejection verified');

  // 13) ALLOWED_ORIGIN CSWSH protection
  process.env.ALLOWED_ORIGIN = 'https://superball.app';
  const evilWs = new WebSocket(`ws://127.0.0.1:${port}/ws`, { headers: { Origin: 'https://evil.attacker.com' } });
  const evilBlocked = await new Promise<boolean>((resolve) => {
    evilWs.on('unexpected-response', (_req, res) => resolve(res.statusCode === 403));
    evilWs.on('error', () => resolve(true));
    evilWs.on('open', () => resolve(false));
  });
  delete process.env.ALLOWED_ORIGIN;
  assert(evilBlocked, 'Disallowed Origin rejected with HTTP 403');
  console.log('[OK] ALLOWED_ORIGIN CSWSH check verified');

  // 14) Host migration (never to a bot!) & zero-human room teardown (even with 10 bots!)
  host.ws.send(JSON.stringify({ type: 'start_match' }));
  await guest.waitFor('snapshot');
  guest.queue.length = 0;
  host.ws.close(); // Host disconnects mid-match while bots + guest are in room!
  let migrated = false;
  for (let i = 0; i < 10 && !migrated; i++) {
    const stMsg = await guest.waitFor('room_state');
    if (stMsg.room.hostId === wGuest.clientId) migrated = true;
  }
  assert(migrated, 'Host migrated automatically to next human player (never to a bot)');

  // Now last human (guest) leaves while bots are still playing -> room must be destroyed immediately!
  guest.ws.close();
  await new Promise((r) => setTimeout(r, 60));
  const observer = openClient(port);
  const wObs = await observer.waitFor('welcome');
  assert(!wObs.rooms.some((r) => r.code === pubCode), 'Bot-only room destroyed immediately when last human left');
  observer.ws.close();
  console.log('[OK] Host migration & zero-human bot-room cleanup verified');

  hub.close();
  await new Promise<void>((res) => httpServer.close(() => res()));
  console.log('ALL SECURITY AUDIT TESTS PASSED!');
}

await runSecuritySuite();
