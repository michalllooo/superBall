import { performance } from 'node:perf_hooks';
import type { WebSocket } from 'ws';
import { BotBrain, type BotDifficulty } from '../shared/ai/bot';
import {
  addPlayer,
  createGame,
  findSafeSpawnPosition,
  removePlayer,
  startMatch,
  step,
} from '../shared/game/simulation';
import { getStadium, type Stadium } from '../shared/game/stadiums';
import {
  EMPTY_INPUT,
  TICK_DT,
  type GameState,
  type MatchSettings,
  type PlayerInput,
  type PlayerProfile,
} from '../shared/game/types';
import {
  MAX_BOTS_PER_ROOM,
  MAX_BOTS_PER_TEAM,
  MAX_PLAYERS_PER_ROOM,
} from '../shared/network/limits';
import type {
  ChatMessage,
  RoomMember,
  RoomStatePayload,
  RoomSummary,
  ServerMsg,
  WorldSnapshot,
} from '../shared/network/protocol';
import {
  isPlainObject,
  isValidDifficulty,
  isValidGameMode,
  isValidSlot,
  isValidStadiumId,
  isValidTeam,
  sanitizeChatText,
  sanitizePassword,
  sanitizePlayerInput,
  sanitizeProfile,
  sanitizeRoomName,
  verifyPasswordTimingSafe,
} from './security';

export interface ClientPeer {
  id: string;
  ip: string;
  ws: WebSocket;
  profile: PlayerProfile;
  ping: number;
  roomCode: string | null;
  isAlive: boolean;
}

const BOT_POOL = ['Nova', 'Bolt', 'Vega', 'Rex', 'Echo', 'Kai', 'Zed', 'Juno', 'Orbit', 'Pulse'];
const LIFECYCLE_COOLDOWN_MS = 500;

export class Room {
  readonly code: string;
  name: string;
  private readonly password: string;
  hostId: string;
  mode: 'lobby' | 'playing' = 'lobby';
  settings: MatchSettings = { stadium: 'classic', scoreLimit: 3, timeLimit: 180, gameMode: 'classic' };
  botDifficulty: BotDifficulty = 'normal';

  private peers = new Map<string, ClientPeer>();
  private members: RoomMember[] = [];
  private inputs = new Map<string, PlayerInput>();
  private bots = new Map<string, BotBrain>();
  private botCounter = 0;

  private stadium: Stadium = getStadium('classic');
  private game: GameState | null = null;
  private lastGoalCount = 0;

  private timer: ReturnType<typeof setInterval> | null = null;
  private lastTime = 0;
  private acc = 0;
  private lastLifecycleAt = -Infinity;
  private destroyed = false;

  constructor(
    code: string,
    rawName: unknown,
    rawPassword: unknown,
    host: ClientPeer,
    private readonly onChanged: () => void,
    private readonly onEmpty: (code: string) => void,
  ) {
    this.code = code;
    this.name = sanitizeRoomName(rawName, code);
    this.password = sanitizePassword(rawPassword);
    this.hostId = host.id;
    this.addPeer(host, true);
  }

  get hasPassword(): boolean {
    return this.password.length > 0;
  }

  isFull(): boolean {
    return this.peers.size >= MAX_PLAYERS_PER_ROOM;
  }

  checkPassword(candidate: unknown): boolean {
    if (!this.hasPassword) return true;
    return verifyPasswordTimingSafe(this.password, candidate);
  }

  /** Unconditionally stops all timers and releases references. */
  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.stopLoop();
    this.game = null;
    this.bots.clear();
    this.inputs.clear();
    this.members.length = 0;
    this.peers.clear();
  }

  toSummary(): RoomSummary {
    return {
      code: this.code,
      name: this.name,
      hasPassword: this.hasPassword,
      players: this.peers.size,
      stadium: this.settings.stadium,
      gameMode: this.settings.gameMode ?? 'classic',
      mode: this.mode,
    };
  }

  toStatePayload(): RoomStatePayload {
    return {
      code: this.code,
      name: this.name,
      hasPassword: this.hasPassword,
      hostId: this.hostId,
      mode: this.mode,
      settings: { ...this.settings },
      botDifficulty: this.botDifficulty,
      members: this.members.map((m) => ({
        ...m,
        isHost: !m.isBot && m.clientId === this.hostId,
        ping: m.isBot ? 0 : (this.peers.get(m.clientId)?.ping ?? m.ping),
      })),
    };
  }

  addPeer(peer: ClientPeer, initial = false): void {
    if (this.destroyed) return;
    peer.profile = sanitizeProfile(peer.profile);
    peer.roomCode = this.code;
    this.peers.set(peer.id, peer);
    this.inputs.delete(peer.id);

    // Every player joining (in lobby or mid-match) always starts in Spectators.
    const member: RoomMember = {
      clientId: peer.id,
      playerId: null,
      name: peer.profile.name,
      avatar: peer.profile.avatar,
      pattern: peer.profile.pattern,
      slot: 'spec',
      isHost: peer.id === this.hostId,
      isBot: false,
      ping: peer.ping,
    };
    this.members.push(member);

    this.send(peer, {
      type: 'room_joined',
      room: this.toStatePayload(),
      snapshot: this.game ? this.buildSnapshot(true) : undefined,
    });

    if (!initial) {
      this.broadcastState();
      this.systemChat(`${member.name} dołączył(a) jako widz.`);
      this.onChanged();
    }
  }

  removePeer(clientId: string): void {
    if (this.destroyed) return;
    const peer = this.peers.get(clientId);
    if (!peer) return;
    peer.roomCode = null;
    this.peers.delete(clientId);
    this.inputs.delete(clientId);

    const idx = this.members.findIndex((m) => m.clientId === clientId && !m.isBot);
    const removed = idx !== -1 ? this.members.splice(idx, 1)[0] : null;

    // Zero humans left (even if bots remain) -> destroy room & kill physics timer immediately.
    if (this.peers.size === 0) {
      const code = this.code;
      this.destroy();
      this.onEmpty(code);
      return;
    }

    // Migrate host exclusively to a connected human peer (never a bot).
    if (this.hostId === clientId) {
      const nextHuman = this.members.find((m) => !m.isBot && this.peers.has(m.clientId));
      if (nextHuman) {
        this.hostId = nextHuman.clientId;
        this.systemChat(`${nextHuman.name} przejął(a) rolę hosta.`);
      } else {
        const code = this.code;
        this.destroy();
        this.onEmpty(code);
        return;
      }
    }

    if (this.mode === 'playing' && this.game) {
      this.syncGamePlayers();
      this.broadcastSnapshot(false);
    }

    if (removed) {
      this.systemChat(`${removed.name} opuścił(a) pokój.`);
    }
    this.broadcastState();
    this.onChanged();
  }

  updateProfile(clientId: string, raw: unknown): void {
    if (this.destroyed) return;
    const peer = this.peers.get(clientId);
    if (!peer) return;
    const p = sanitizeProfile(raw, peer.profile);
    peer.profile = p;
    const m = this.members.find((x) => x.clientId === clientId && !x.isBot);
    if (!m) return;
    m.name = p.name;
    m.avatar = p.avatar;
    m.pattern = p.pattern;
    if (this.game && m.playerId !== null) {
      const gp = this.game.players.find((pl) => pl.id === m.playerId);
      if (gp) {
        gp.name = p.name;
        gp.avatar = p.avatar;
        gp.pattern = p.pattern;
      }
    }
    this.broadcastState();
  }

  updatePing(clientId: string, rtt: unknown): void {
    if (typeof rtt !== 'number' || !Number.isFinite(rtt)) return;
    const clamped = Math.max(0, Math.min(999, Math.round(rtt)));
    const peer = this.peers.get(clientId);
    if (peer) peer.ping = clamped;
    const m = this.members.find((x) => x.clientId === clientId);
    if (m) m.ping = clamped;
  }

  private requireHost(actorId: string): ClientPeer | null {
    if (this.destroyed || actorId !== this.hostId) return null;
    return this.peers.get(actorId) ?? null;
  }

  moveMember(actorId: string, targetId: unknown, slot: unknown): void {
    const hostPeer = this.requireHost(actorId);
    if (!hostPeer) return;
    if (typeof targetId !== 'string' || !isValidSlot(slot)) return;

    const target = this.members.find((m) => m.clientId === targetId);
    if (!target || target.slot === slot) return;

    // Prevent moving bots into Spectators or exceeding per-team bot cap.
    if (target.isBot) {
      if (slot === 'spec') return;
      const teamBots = this.members.filter((m) => m.isBot && m.slot === slot).length;
      if (teamBots >= MAX_BOTS_PER_TEAM) {
        this.send(hostPeer, {
          type: 'error',
          message: `Maksymalnie ${MAX_BOTS_PER_TEAM} botów w jednej drużynie.`,
        });
        return;
      }
    }

    target.slot = slot;
    if (slot === 'spec') {
      this.inputs.delete(target.clientId);
    }
    if (this.mode === 'playing' && this.game) {
      this.syncGamePlayers();
      this.broadcastSnapshot(false);
    }
    this.broadcastState();
  }

  addBot(actorId: string, team: unknown): void {
    const hostPeer = this.requireHost(actorId);
    if (!hostPeer || !isValidTeam(team)) return;

    const totalBots = this.members.filter((m) => m.isBot).length;
    if (totalBots >= MAX_BOTS_PER_ROOM) {
      this.send(hostPeer, {
        type: 'error',
        message: `Osiągnięto limit ${MAX_BOTS_PER_ROOM} botów w jednym pokoju.`,
      });
      return;
    }
    const teamBots = this.members.filter((m) => m.isBot && m.slot === team).length;
    if (teamBots >= MAX_BOTS_PER_TEAM) {
      this.send(hostPeer, {
        type: 'error',
        message: `Maksymalnie ${MAX_BOTS_PER_TEAM} botów w jednej drużynie.`,
      });
      return;
    }

    const n = this.botCounter++;
    const name = `${BOT_POOL[n % BOT_POOL.length]} [BOT]`;
    const num = String((n % 99) + 1).padStart(2, '0');
    const clientId = `bot-${n + 1}`;
    const member: RoomMember = {
      clientId,
      playerId: null,
      name,
      avatar: num,
      pattern: team === 'red' ? 'solid' : 'stripes',
      slot: team,
      isHost: false,
      isBot: true,
      ping: 0,
    };
    this.members.push(member);
    if (this.mode === 'playing' && this.game) {
      this.syncGamePlayers();
      this.broadcastSnapshot(false);
    }
    this.broadcastState();
  }

  removeBot(actorId: string, targetId: unknown): void {
    if (!this.requireHost(actorId) || typeof targetId !== 'string') return;
    const idx = this.members.findIndex((m) => m.clientId === targetId && m.isBot);
    if (idx === -1) return;
    this.members.splice(idx, 1);
    this.bots.delete(targetId);
    if (this.mode === 'playing' && this.game) {
      this.syncGamePlayers();
      this.broadcastSnapshot(false);
    }
    this.broadcastState();
  }

  updateSettings(actorId: string, rawPatch: unknown, rawBotDifficulty: unknown): void {
    if (!this.requireHost(actorId)) return;

    if (isPlainObject(rawPatch)) {
      if (isValidStadiumId(rawPatch.stadium)) {
        this.settings.stadium = rawPatch.stadium;
      }
      if (typeof rawPatch.scoreLimit === 'number' && Number.isFinite(rawPatch.scoreLimit)) {
        this.settings.scoreLimit = Math.max(1, Math.min(10, Math.round(rawPatch.scoreLimit)));
      }
      if (typeof rawPatch.timeLimit === 'number' && Number.isFinite(rawPatch.timeLimit)) {
        const mins = Math.max(1, Math.min(10, Math.round(rawPatch.timeLimit / 60)));
        this.settings.timeLimit = mins * 60;
      }
      if (isValidGameMode(rawPatch.gameMode)) {
        this.settings.gameMode = rawPatch.gameMode;
      }
    }
    if (isValidDifficulty(rawBotDifficulty)) {
      this.botDifficulty = rawBotDifficulty;
    }
    this.broadcastState();
    this.onChanged();
  }

  private allowLifecycleTransition(): boolean {
    const now = performance.now();
    if (now - this.lastLifecycleAt < LIFECYCLE_COOLDOWN_MS) return false;
    this.lastLifecycleAt = now;
    return true;
  }

  startMatchFromLobby(actorId: string): void {
    const hostPeer = this.requireHost(actorId);
    if (!hostPeer || !this.allowLifecycleTransition()) return;

    const active = this.members.filter((m) => m.slot === 'red' || m.slot === 'blue');
    if (active.length === 0) {
      this.send(hostPeer, {
        type: 'error',
        message: 'Przenieś co najmniej jednego zawodnika z Widzów do drużyny Red lub Blue.',
      });
      return;
    }
    this.launchNewMatch();
  }

  rematch(actorId: string): void {
    const hostPeer = this.requireHost(actorId);
    if (!hostPeer || !this.allowLifecycleTransition()) return;

    const active = this.members.filter((m) => m.slot === 'red' || m.slot === 'blue');
    if (active.length === 0) return;
    this.launchNewMatch();
    const actor = this.members.find((m) => m.clientId === actorId);
    if (actor) this.systemChat(`${actor.name} rozpoczął(a) rewanż.`);
  }

  returnToLobby(actorId: string): void {
    if (!this.requireHost(actorId) || !this.allowLifecycleTransition()) return;
    this.returnToLobbyInternal();
    this.broadcastState();
    this.onChanged();
  }

  private returnToLobbyInternal(): void {
    this.stopLoop();
    this.mode = 'lobby';
    this.game = null;
    this.bots.clear();
    this.inputs.clear();
    for (const m of this.members) m.playerId = null;
  }

  private launchNewMatch(): void {
    this.stopLoop();
    this.stadium = getStadium(this.settings.stadium);
    this.game = createGame({ ...this.settings }, this.stadium);
    this.bots.clear();
    this.inputs.clear();
    for (const m of this.members) m.playerId = null;

    this.syncGamePlayers();
    startMatch(this.game, this.stadium, 'red');
    this.lastGoalCount = 0;
    this.mode = 'playing';

    this.broadcastState();
    this.broadcastSnapshot(true);
    this.onChanged();
    this.startLoop();
  }

  private syncGamePlayers(): void {
    const g = this.game;
    if (!g) return;

    const activePlayerIds = new Set<number>();
    for (const m of this.members) {
      if (m.slot === 'spec') {
        if (m.playerId !== null) {
          removePlayer(g, m.playerId);
          m.playerId = null;
        }
        this.bots.delete(m.clientId);
        this.inputs.delete(m.clientId);
      } else if (m.playerId !== null) {
        activePlayerIds.add(m.playerId);
      }
    }
    for (const p of [...g.players]) {
      if (!activePlayerIds.has(p.id)) removePlayer(g, p.id);
    }

    for (const m of this.members) {
      if (m.slot === 'spec') continue;
      const existing = m.playerId !== null ? g.players.find((p) => p.id === m.playerId) : undefined;
      if (existing) {
        if (existing.team !== m.slot) {
          existing.team = m.slot;
          const pos = findSafeSpawnPosition(g, this.stadium, m.slot);
          existing.disc.x = pos.x;
          existing.disc.y = pos.y;
          existing.disc.vx = 0;
          existing.disc.vy = 0;
          existing.kickArmed = false;
        }
        existing.name = m.name;
        existing.avatar = m.avatar;
        existing.pattern = m.pattern;
      } else {
        const pos = findSafeSpawnPosition(g, this.stadium, m.slot);
        const created = addPlayer(
          g,
          this.stadium,
          { name: m.name, avatar: m.avatar, pattern: m.pattern },
          m.slot,
          m.isBot,
        );
        created.disc.x = pos.x;
        created.disc.y = pos.y;
        created.disc.vx = 0;
        created.disc.vy = 0;
        created.kickArmed = false;
        m.playerId = created.id;
        if (m.isBot) {
          this.bots.set(m.clientId, new BotBrain(created.id, this.botDifficulty));
        }
      }
    }
  }

  /**
   * Authoritative input handler: ignores spectators and non-playing rooms,
   * quantizes axes to discrete key flags `{-1, 0, 1}`, and blocks superpowers
   * in Classic mode.
   */
  setInput(clientId: string, raw: unknown): void {
    if (this.destroyed || this.mode !== 'playing' || !this.game) return;
    const member = this.members.find((m) => m.clientId === clientId && !m.isBot);
    if (!member || member.slot === 'spec' || member.playerId === null) {
      this.inputs.delete(clientId);
      return;
    }
    const clean = sanitizePlayerInput(raw, this.settings.gameMode === 'powers');
    if (!clean) return;
    this.inputs.set(clientId, clean);
  }

  handleChat(clientId: string, rawText: unknown): void {
    if (this.destroyed) return;
    const text = sanitizeChatText(rawText);
    if (!text) return;
    const m = this.members.find((x) => x.clientId === clientId && !x.isBot);
    if (!m) return;
    const msg: ChatMessage = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      sender: m.name,
      slot: m.slot,
      text,
      timestamp: Date.now(),
    };
    this.broadcast({ type: 'chat', msg });
  }

  private systemChat(text: string): void {
    const msg: ChatMessage = {
      id: `sys-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      sender: 'System',
      slot: 'system',
      text,
      timestamp: Date.now(),
    };
    this.broadcast({ type: 'chat', msg });
  }

  private startLoop(): void {
    // Always clear any prior interval defensively so timers can never duplicate.
    this.stopLoop();
    this.lastTime = performance.now();
    this.acc = 0;
    this.timer = setInterval(() => {
      try {
        this.tickLoop();
      } catch (err) {
        console.error(`[Room ${this.code}] Physics loop error recovered:`, err);
        this.returnToLobbyInternal();
        this.broadcastState();
        this.systemChat('Wystąpił błąd symulacji — pokój powrócił bezpiecznie do lobby.');
      }
    }, 1000 / 60);
  }

  private stopLoop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  private tickLoop(): void {
    if (this.destroyed || !this.game || this.mode !== 'playing') return;
    if (this.peers.size === 0) {
      const code = this.code;
      this.destroy();
      this.onEmpty(code);
      return;
    }

    const now = performance.now();
    const dt = Math.min(0.1, Math.max(0, (now - this.lastTime) / 1000));
    this.lastTime = now;
    this.acc += dt;

    let stepped = false;
    let guard = 0;
    while (this.acc >= TICK_DT && guard < 6) {
      this.stepOnce();
      this.acc -= TICK_DT;
      stepped = true;
      guard++;
    }
    if (guard === 6) this.acc = 0;

    if (stepped && this.game) {
      const includeGoals =
        this.game.goals.length !== this.lastGoalCount ||
        this.game.events.some((e) => e.type === 'end' || e.type === 'goal');
      this.lastGoalCount = this.game.goals.length;
      this.broadcastSnapshot(includeGoals);
      this.game.events.length = 0;
    }
  }

  private stepOnce(): void {
    const g = this.game!;
    for (const m of this.members) {
      if (m.playerId === null || m.slot === 'spec') continue;
      const p = g.players.find((pl) => pl.id === m.playerId);
      if (!p) continue;
      if (m.isBot) {
        let brain = this.bots.get(m.clientId);
        if (!brain || brain.playerId !== p.id) {
          brain = new BotBrain(p.id, this.botDifficulty);
          this.bots.set(m.clientId, brain);
        }
        p.input = brain.think(g, this.stadium);
      } else {
        p.input = this.inputs.get(m.clientId) ?? EMPTY_INPUT;
      }
    }
    step(g, this.stadium);
  }

  private buildSnapshot(includeGoals: boolean): WorldSnapshot {
    const g = this.game!;
    return {
      tick: g.tick,
      serverTime: performance.now(),
      ball: { x: round2(g.ball.x), y: round2(g.ball.y), vx: round3(g.ball.vx), vy: round3(g.ball.vy) },
      players: g.players.map((p) => ({
        id: p.id,
        team: p.team,
        name: p.name,
        avatar: p.avatar,
        pattern: p.pattern,
        isBot: p.isBot,
        x: round2(p.disc.x),
        y: round2(p.disc.y),
        vx: round3(p.disc.vx),
        vy: round3(p.disc.vy),
        kicking: p.kicking,
        kickArmed: p.kickArmed,
        heldPower: p.heldPower,
        overchargeTicks: p.overchargeTicks,
        phaseTicks: p.phaseTicks,
        curveTicks: p.curveTicks,
        turboTicks: p.turboTicks,
        dashTicks: p.dashTicks,
        lastLateralSign: p.lastLateralSign,
      })),
      orbs: g.orbs.map((o) => ({ ...o })),
      ballFreezeTicks: g.ballFreezeTicks,
      ballSpin: round3(g.ballSpin),
      ballSuperTicks: g.ballSuperTicks,
      score: { ...g.score },
      phase: g.phase,
      clockTicks: g.clockTicks,
      overtime: g.overtime,
      kickoffTeam: g.kickoffTeam,
      winner: g.winner,
      stats: {
        possessionTicks: { ...g.stats.possessionTicks },
        shots: { ...g.stats.shots },
      },
      goals: includeGoals ? [...g.goals] : undefined,
      events: g.events.length > 0 ? [...g.events] : undefined,
    };
  }

  private broadcastSnapshot(includeGoals = false): void {
    if (!this.game || this.destroyed) return;
    const payload = JSON.stringify({ type: 'snapshot', snap: this.buildSnapshot(includeGoals) } satisfies ServerMsg);
    for (const peer of this.peers.values()) {
      this.safeRawSend(peer.ws, payload);
    }
  }

  broadcastState(): void {
    if (this.destroyed) return;
    this.broadcast({ type: 'room_state', room: this.toStatePayload() });
  }

  private broadcast(msg: ServerMsg): void {
    const raw = JSON.stringify(msg);
    for (const peer of this.peers.values()) {
      this.safeRawSend(peer.ws, raw);
    }
  }

  private send(peer: ClientPeer, msg: ServerMsg): void {
    this.safeRawSend(peer.ws, JSON.stringify(msg));
  }

  private safeRawSend(ws: WebSocket, raw: string): void {
    try {
      if (ws.readyState === 1 && ws.bufferedAmount < 512 * 1024) {
        ws.send(raw);
      }
    } catch {
      // Ignore send errors on closing sockets.
    }
  }
}

function round2(n: number): number {
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0;
}

function round3(n: number): number {
  return Number.isFinite(n) ? Math.round(n * 1000) / 1000 : 0;
}
