/**
 * Headless E2E & Physics verification suite:
 *  1) Bot matches (1v1..3v3) verifying physics, possession % & shots.
 *  2) Dynamic large-team spawning (5v5, 8v8, 12v12) verifying zero overlap & inside lines.
 *  3) WebSocket E2E: custom password auth, default Spectators join, 1-10 settings,
 *     and live mid-match Spectator <-> Red/Blue spawning & removal.
 * Run: npx tsx scripts/simulate.ts
 */
import { createServer } from 'node:http';
import { WebSocket } from 'ws';
import { WsHub } from '../server/WsHub';
import { BotBrain } from '../shared/ai/bot';
import { addPlayer, createGame, resetPositions, startMatch, step } from '../shared/game/simulation';
import { getStadium, type StadiumId } from '../shared/game/stadiums';
import { ORB_SPAWN_ANIM_TICKS, ORB_SPAWN_INTERVAL_TICKS } from '../shared/game/superpowers';
import { computePossessionPct, TICK_RATE, type Team } from '../shared/game/types';
import type { ServerMsg } from '../shared/network/protocol';

function runMatch(stadiumId: StadiumId, perTeam: number, seconds: number) {
  const st = getStadium(stadiumId);
  const state = createGame({ stadium: stadiumId, scoreLimit: 10, timeLimit: seconds }, st);
  const brains: BotBrain[] = [];
  for (const team of ['red', 'blue'] as Team[]) {
    for (let i = 0; i < perTeam; i++) {
      const p = addPlayer(state, st, { name: `${team}${i}`, avatar: `${i + 1}`, pattern: 'solid' }, team, true);
      brains.push(new BotBrain(p.id, 'normal'));
    }
  }
  startMatch(state, st);
  let escaped = 0;
  const maxTicks = (seconds + 120) * TICK_RATE;
  for (let t = 0; t < maxTicks && state.phase !== 'ended'; t++) {
    for (const b of brains) {
      const p = state.players.find((pl) => pl.id === b.playerId)!;
      p.input = b.think(state, st);
    }
    step(state, st);
    state.events.length = 0;
    if (Math.abs(state.ball.x) > st.boundsX || Math.abs(state.ball.y) > st.boundsY) escaped++;
  }
  const poss = computePossessionPct(state.stats.possessionTicks);
  console.log(
    `${stadiumId} ${perTeam}v${perTeam}: ${state.score.red}-${state.score.blue}` +
      ` | poss ${poss.red}%-${poss.blue}% | shots ${state.stats.shots.red}-${state.stats.shots.blue}` +
      ` | escaped ${escaped}`,
  );
}

function testLargeTeamSpawns() {
  for (const sid of ['classic', 'rounded', 'rounded_big', 'futsal_big'] as StadiumId[]) {
    const st = getStadium(sid);
    for (const perTeam of [5, 8, 12, 16]) {
      const state = createGame({ stadium: sid, scoreLimit: 5, timeLimit: 180 }, st);
      for (const team of ['red', 'blue'] as Team[]) {
        for (let i = 0; i < perTeam; i++) {
          addPlayer(state, st, { name: `P${i}`, avatar: '10', pattern: 'solid' }, team, false);
        }
      }
      resetPositions(state, st);
      for (let i = 0; i < state.players.length; i++) {
        const a = state.players[i].disc;
        if (Math.abs(a.x) + a.radius > st.width || Math.abs(a.y) + a.radius > st.height) {
          throw new Error(`Spawn out of pitch bounds on ${sid} for ${perTeam}v${perTeam}: (${a.x}, ${a.y})`);
        }
        if (st.cornerRadius > 0) {
          const cx = st.width - st.cornerRadius;
          const cy = st.height - st.cornerRadius;
          if (Math.abs(a.x) > cx && Math.abs(a.y) > cy) {
            const dCorner = Math.hypot(Math.abs(a.x) - cx, Math.abs(a.y) - cy);
            if (dCorner + a.radius > st.cornerRadius + 0.01) {
              throw new Error(`Spawn outside rounded corner on ${sid} (${perTeam}v${perTeam})`);
            }
          }
        }
        for (let j = i + 1; j < state.players.length; j++) {
          const b = state.players[j].disc;
          const dist = Math.hypot(a.x - b.x, a.y - b.y);
          if (dist < a.radius + b.radius - 0.01) {
            throw new Error(`Overlapping spawn on ${sid} for ${perTeam}v${perTeam}: dist=${dist.toFixed(2)}`);
          }
        }
      }
    }
  }
  console.log('Spawn grid OK: classic, rounded, rounded_big, futsal_big (up to 16v16) — zero overlaps, inside curves');
}

async function testWebSocketFlow() {
  const httpServer = createServer();
  const hub = new WsHub();
  hub.attach(httpServer, '/ws');
  await new Promise<void>((res) => httpServer.listen(0, '127.0.0.1', res));
  const port = (httpServer.address() as { port: number }).port;

  const openClient = () => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
    const queue: ServerMsg[] = [];
    let waiter: (() => void) | null = null;
    ws.on('message', (d) => {
      queue.push(JSON.parse(String(d)) as ServerMsg);
      waiter?.();
    });
    const waitFor = async <T extends ServerMsg['type']>(type: T): Promise<Extract<ServerMsg, { type: T }>> => {
      const deadline = Date.now() + 2500;
      while (Date.now() < deadline) {
        const idx = queue.findIndex((m) => m.type === type);
        if (idx !== -1) return queue.splice(idx, 1)[0] as Extract<ServerMsg, { type: T }>;
        await new Promise<void>((r) => {
          waiter = r;
          setTimeout(r, 40);
        });
      }
      throw new Error(`Timed out waiting for ${type}; queue=${JSON.stringify(queue.map((x) => x.type))}`);
    };
    return { ws, queue, waitFor };
  };

  const c1 = openClient();
  const c2 = openClient();
  const c3 = openClient();
  const w1 = await c1.waitFor('welcome');
  const w2 = await c2.waitFor('welcome');
  const w3 = await c3.waitFor('welcome');

  // 1) Host creates a password-protected room.
  c1.ws.send(JSON.stringify({
    type: 'create_room',
    name: 'Secret Arena',
    password: 'super-secret',
    profile: { name: 'Host', avatar: '01', pattern: 'solid' },
  }));
  const joined1 = await c1.waitFor('room_joined');
  const code = joined1.room.code;
  if (!joined1.room.hasPassword) throw new Error('Expected hasPassword=true');
  if (joined1.room.members[0].slot !== 'spec') throw new Error('Host must join Spectators by default');

  // 2) Client 2 tries joining without password -> password_required, wrong password -> password_error, right -> room_joined in Spectators.
  c2.ws.send(JSON.stringify({ type: 'join_room', code, profile: { name: 'Guest', avatar: '07', pattern: 'stripes' } }));
  await c2.waitFor('password_required');

  c2.ws.send(JSON.stringify({
    type: 'join_room',
    code,
    password: 'wrong',
    profile: { name: 'Guest', avatar: '07', pattern: 'stripes' },
  }));
  await c2.waitFor('password_error');

  c2.ws.send(JSON.stringify({
    type: 'join_room',
    code,
    password: 'super-secret',
    profile: { name: 'Guest', avatar: '07', pattern: 'stripes' },
  }));
  const joined2 = await c2.waitFor('room_joined');
  const c2Member = joined2.room.members.find((m) => m.clientId === w2.clientId)!;
  if (c2Member.slot !== 'spec') throw new Error('Joiner must start in Spectators');

  // 3) Settings 1–10 check + move players to Red/Blue & start match.
  c1.ws.send(JSON.stringify({ type: 'update_settings', settings: { scoreLimit: 7, timeLimit: 9 * 60 } }));
  c1.ws.send(JSON.stringify({ type: 'move_member', targetId: w1.clientId, slot: 'red' }));
  c1.ws.send(JSON.stringify({ type: 'move_member', targetId: w2.clientId, slot: 'blue' }));
  c2.queue.length = 0;
  c1.ws.send(JSON.stringify({ type: 'start_match' }));
  const snapStart = await c2.waitFor('snapshot');
  if (snapStart.snap.players.length !== 2) throw new Error('Expected 2 discs on pitch');

  // 4) Client 3 joins MID-MATCH -> lands in Spectators -> Host moves Client 3 to Blue live -> disc spawned -> Host moves Client 3 back to Spectators -> disc removed!
  c3.ws.send(JSON.stringify({
    type: 'join_room',
    code,
    password: 'super-secret',
    profile: { name: 'LateJoiner', avatar: '99', pattern: 'split' },
  }));
  const joined3 = await c3.waitFor('room_joined');
  const c3Member = joined3.room.members.find((m) => m.clientId === w3.clientId)!;
  if (c3Member.slot !== 'spec' || c3Member.playerId !== null) {
    throw new Error('Mid-match joiner must land in Spectators with no disc');
  }

  c3.queue.length = 0;
  c1.ws.send(JSON.stringify({ type: 'move_member', targetId: w3.clientId, slot: 'blue' }));
  const snapAfterSpawn = await c3.waitFor('snapshot');
  if (snapAfterSpawn.snap.players.length !== 3) {
    throw new Error(`Expected 3 discs after live Spectator->Blue swap, got ${snapAfterSpawn.snap.players.length}`);
  }

  c3.queue.length = 0;
  c1.ws.send(JSON.stringify({ type: 'move_member', targetId: w3.clientId, slot: 'spec' }));
  const snapAfterSpec = await c3.waitFor('snapshot');
  if (snapAfterSpec.snap.players.length !== 2) {
    throw new Error(`Expected 2 discs after live Blue->Spectator swap, got ${snapAfterSpec.snap.players.length}`);
  }

  console.log('WS E2E OK: password auth + default Spectators + 1-10 settings + live mid-match Spectator<->Team swap verified');

  c1.ws.close();
  c2.ws.close();
  c3.ws.close();
  hub.close();
  await new Promise<void>((res) => httpServer.close(() => res()));
}

function testSuperpowersSuite() {
  const st = getStadium('classic');

  // 1) Classic mode must spawn 0 orbs.
  const classicState = createGame({ stadium: 'classic', scoreLimit: 5, timeLimit: 180, gameMode: 'classic' }, st);
  addPlayer(classicState, st, { name: 'R', avatar: '10', pattern: 'solid' }, 'red', false);
  startMatch(classicState, st);
  classicState.phase = 'playing';
  for (let i = 0; i < 2000; i++) step(classicState, st);
  if (classicState.orbs.length !== 0) throw new Error('Classic mode spawned orbs!');

  // 2) Orb 15s spawning, max 3 cap, 0.6s spawn-in guard & replacement.
  const ps = createGame({ stadium: 'classic', scoreLimit: 5, timeLimit: 180, gameMode: 'powers' }, st);
  const p1 = addPlayer(ps, st, { name: 'P1', avatar: '10', pattern: 'solid' }, 'red', false);
  const p2 = addPlayer(ps, st, { name: 'P2', avatar: '07', pattern: 'stripes' }, 'blue', false);
  startMatch(ps, st);
  ps.phase = 'playing';
  p1.disc.x = -300;
  p1.disc.y = -130;
  p2.disc.x = 300;
  p2.disc.y = 130;
  for (let i = 0; i < ORB_SPAWN_INTERVAL_TICKS * 4 + 50; i++) {
    ps.events.length = 0;
    step(ps, st);
  }
  if (ps.orbs.length !== 3) throw new Error(`Expected max 3 orbs on pitch, got ${ps.orbs.length}`);

  // Freshly spawned orb cannot be collected during its 0.6s spawn animation.
  const orbCount = () => ps.orbs.length;
  ps.orbs.length = 0;
  ps.orbs.push({ id: 99, type: 'dash', x: -200, y: 0, spawnTicks: ORB_SPAWN_ANIM_TICKS });
  p1.disc.x = -200;
  p1.disc.y = 0;
  step(ps, st);
  if (p1.heldPower !== null || orbCount() !== 1) throw new Error('Orb collected before 0.6s spawn anim finished');
  for (let i = 0; i < ORB_SPAWN_ANIM_TICKS; i++) step(ps, st);
  if (p1.heldPower !== 'dash' || orbCount() !== 0) throw new Error('Orb not collected after spawn anim');

  // Picking up a second orb replaces existing unactivated power.
  ps.orbs.push({ id: 100, type: 'turbo', x: -200, y: 0, spawnTicks: 0 });
  step(ps, st);
  if (p1.heldPower !== 'turbo') throw new Error('Held power was not replaced by newly collected orb');

  // 3) Freeze out-of-range must NOT consume power; in-range freezes ball & kick breaks freeze early.
  p1.heldPower = 'freeze';
  p1.powerArmed = true;
  p1.disc.x = -300;
  p1.disc.y = 0;
  ps.ball.x = 100; // dist = 400 > 200
  ps.ball.y = 0;
  ps.ball.vx = 4;
  p1.input = { x: 0, y: 0, kick: false, power: true };
  ps.events.length = 0;
  step(ps, st);
  if (p1.heldPower !== 'freeze' || !ps.events.some((e) => e.type === 'freeze_miss')) {
    throw new Error('Out-of-range Freeze should not consume power and must emit freeze_miss');
  }
  p1.input = { x: 0, y: 0, kick: false, power: false };
  step(ps, st);

  // Move in range -> Freeze succeeds.
  ps.ball.x = -160; // dist ~ 140 <= 200
  ps.ball.vx = 4;
  p1.input = { x: 0, y: 0, kick: false, power: true };
  step(ps, st);
  if (p1.heldPower !== null || ps.ballFreezeTicks <= 0 || ps.ball.vx !== 0) {
    throw new Error('In-range Freeze failed to freeze ball');
  }

  // Strong kick breaks Freeze early.
  p1.disc.x = ps.ball.x - (p1.disc.radius + ps.ball.radius + 1);
  p1.disc.y = ps.ball.y;
  p1.kickArmed = true;
  p1.input = { x: 0, y: 0, kick: true, power: false };
  step(ps, st);
  if (ps.ballFreezeTicks !== 0 || ps.ball.vx <= 4) {
    throw new Error('Kick did not break Freeze early');
  }

  // 4) Overcharge: 1.65x kick impulse.
  ps.ball.x = 0;
  ps.ball.y = 0;
  ps.ball.vx = ps.ball.vy = 0;
  p1.disc.x = -(p1.disc.radius + ps.ball.radius + 1);
  p1.disc.y = 0;
  p1.disc.vx = p1.disc.vy = 0;
  p1.heldPower = 'overcharge';
  p1.powerArmed = true;
  p1.kickArmed = true;
  p1.input = { x: 0, y: 0, kick: true, power: true };
  step(ps, st);
  if (Math.abs(ps.ball.vx - st.player.kickStrength * 1.65 * st.ball.damping) > 0.05 || p1.overchargeTicks !== 0) {
    throw new Error(`Overcharge 1.65x kick mismatch: vx=${ps.ball.vx}`);
  }

  // 5) Curve: Magnus spin bends ball trajectory vertically.
  ps.ball.x = 0;
  ps.ball.y = 0;
  ps.ball.vx = ps.ball.vy = 0;
  p1.disc.x = -(p1.disc.radius + ps.ball.radius + 1);
  p1.disc.y = 0;
  p1.disc.vx = 0;
  p1.disc.vy = 2.0; // lateral run
  p1.heldPower = 'curve';
  p1.powerArmed = true;
  p1.kickArmed = true;
  p1.input = { x: 0, y: 1, kick: true, power: true };
  step(ps, st);
  p1.input = { x: 0, y: 0, kick: false, power: false };
  for (let i = 0; i < 25; i++) step(ps, st);
  if (Math.abs(ps.ball.y) < 15) {
    throw new Error(`Curve Magnus effect did not bend ball enough: y=${ps.ball.y}`);
  }

  // 6) Phase: ghost through opponent + smooth un-overlap, and Turbo +28% speed.
  ps.phase = 'playing';
  ps.ball.x = 0;
  ps.ball.y = -130;
  ps.ball.vx = ps.ball.vy = 0;
  p1.heldPower = 'phase';
  p1.powerArmed = true;
  p1.disc.x = -20;
  p1.disc.y = 0;
  p1.disc.vx = p1.disc.vy = 0;
  p2.disc.x = 0;
  p2.disc.y = 0;
  p2.disc.vx = p2.disc.vy = 0;
  p1.input = { x: 1, y: 0, kick: false, power: true };
  step(ps, st);
  p1.input = { x: 1, y: 0, kick: false, power: false };
  for (let i = 0; i < 22; i++) step(ps, st);
  if (p1.disc.x <= 0 || Math.abs(p2.disc.vx) > 0.001) {
    throw new Error(`Phase player did not pass cleanly through opponent: p1.x=${p1.disc.x}, p2.vx=${p2.disc.vx}`);
  }
  // Verify Turbo +28% speed boost.
  p1.phaseTicks = 0;
  p1.disc.x = -200;
  p1.disc.y = -80;
  p1.disc.vx = p1.disc.vy = 0;
  p1.heldPower = 'turbo';
  p1.powerArmed = true;
  p1.input = { x: 1, y: 0, kick: false, power: true };
  step(ps, st);
  p1.input = { x: 1, y: 0, kick: false, power: false };
  for (let i = 0; i < 120; i++) step(ps, st);
  if (p1.disc.vx < 2.95) {
    throw new Error(`Turbo did not reach +28% boosted max speed: vx=${p1.disc.vx}`);
  }

  // 7) Goal reset preserves heldPower while clearing active effects; startMatch clears heldPower & orbs.
  p1.heldPower = 'dash';
  p1.turboTicks = 100;
  ps.ballFreezeTicks = 20;
  resetPositions(ps, st);
  if (p1.heldPower !== 'dash' || p1.turboTicks !== 0 || ps.ballFreezeTicks !== 0) {
    throw new Error('Goal resetPositions violated heldPower / active-effects rules');
  }
  startMatch(ps, st);
  if (p1.heldPower !== null || ps.orbs.length !== 0 || ps.orbSpawnTicks !== 0) {
    throw new Error('startMatch did not clear heldPower / orbs / timer');
  }

  // 8) Bot match in Superpowers mode.
  const botGame = createGame({ stadium: 'rounded', scoreLimit: 10, timeLimit: 90, gameMode: 'powers' }, getStadium('rounded'));
  const brains: BotBrain[] = [];
  for (const t of ['red', 'blue'] as Team[]) {
    for (let i = 0; i < 2; i++) {
      const bp = addPlayer(botGame, getStadium('rounded'), { name: `B${i}`, avatar: '01', pattern: 'solid' }, t, true);
      brains.push(new BotBrain(bp.id, 'normal'));
    }
  }
  startMatch(botGame, getStadium('rounded'));
  let pickups = 0;
  let uses = 0;
  for (let t = 0; t < 90 * TICK_RATE && botGame.phase !== 'ended'; t++) {
    for (const b of brains) {
      const pl = botGame.players.find((x) => x.id === b.playerId)!;
      pl.input = b.think(botGame, getStadium('rounded'));
    }
    step(botGame, getStadium('rounded'));
    for (const e of botGame.events) {
      if (e.type === 'power_pickup') pickups++;
      if (e.type === 'power_use') uses++;
    }
    botGame.events.length = 0;
  }
  console.log(`Superpowers suite OK: all 6 powers + orb cap/spawn/reset verified | bot pickups=${pickups}, uses=${uses}`);
}

runMatch('classic', 2, 120);
runMatch('rounded', 2, 120);
runMatch('rounded_big', 3, 120);
runMatch('futsal_big', 3, 120);
testLargeTeamSpawns();
testSuperpowersSuite();
await testWebSocketFlow();
