import { randomInt } from 'node:crypto';
import type { IncomingMessage, Server as HttpServer } from 'node:http';
import { performance } from 'node:perf_hooks';
import type { Duplex } from 'node:stream';
import { WebSocketServer, type WebSocket } from 'ws';
import {
  MAX_ACTIVE_ROOMS,
  MAX_CONNECTIONS_PER_IP,
  MAX_PLAYERS_PER_ROOM,
  MAX_WS_PAYLOAD_BYTES,
} from '../shared/network/limits';
import type { RoomSummary, ServerMsg } from '../shared/network/protocol';
import { Room, type ClientPeer } from './Room';
import {
  getClientIp,
  isOriginAllowed,
  isPlainObject,
  sanitizeProfile,
  sanitizeRoomCode,
  SlidingWindowLimiter,
} from './security';

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const HEARTBEAT_INTERVAL_MS = 30_000;

export interface WsHubOptions {
  maxConnectionsPerIp?: number;
  maxActiveRooms?: number;
  roomCreateCooldownMs?: number;
}

export class WsHub {
  private readonly wss: WebSocketServer;
  private readonly peers = new Map<string, ClientPeer>();
  private readonly rooms = new Map<string, Room>();
  private readonly ipConnections = new Map<string, number>();
  private nextClientSeq = 1;

  private readonly maxConnectionsPerIp: number;
  private readonly maxActiveRooms: number;

  // Rate limiters
  private readonly chatLimiter = new SlidingWindowLimiter(4, 5_000); // max 4 msgs / 5s
  private readonly createRoomPeerLimiter: SlidingWindowLimiter;
  private readonly createRoomIpLimiter: SlidingWindowLimiter;
  private readonly passwordRoomIpLimiter = new SlidingWindowLimiter(5, 60_000); // max 5 failed / 60s per room+IP
  private readonly passwordGlobalIpLimiter = new SlidingWindowLimiter(12, 60_000); // max 12 failed / 60s per IP
  private readonly controlLimiter = new SlidingWindowLimiter(32, 3_000); // admin & UI control actions
  private readonly errorReplyLimiter = new SlidingWindowLimiter(2, 2_000);
  private readonly pingLimiter = new SlidingWindowLimiter(6, 3_000);
  private readonly inputLimiter = new SlidingWindowLimiter(120, 1_000); // max 120 inputs / 1s
  private readonly floodLimiter = new SlidingWindowLimiter(380, 1_000); // hard abusive packet flood ceiling

  private heartbeatTimer: ReturnType<typeof setInterval> | null = null;

  constructor(opts: WsHubOptions = {}) {
    this.maxConnectionsPerIp = opts.maxConnectionsPerIp ?? MAX_CONNECTIONS_PER_IP;
    this.maxActiveRooms = opts.maxActiveRooms ?? MAX_ACTIVE_ROOMS;
    const createWindow = opts.roomCreateCooldownMs ?? 10_000;
    this.createRoomPeerLimiter = new SlidingWindowLimiter(1, createWindow);
    this.createRoomIpLimiter = new SlidingWindowLimiter(1, createWindow);

    this.wss = new WebSocketServer({
      noServer: true,
      maxPayload: MAX_WS_PAYLOAD_BYTES,
    });

    this.wss.on('error', (err) => {
      console.error('[WsHub] WebSocketServer error:', err);
    });

    this.wss.on('connection', (ws, req) => this.onConnection(ws, req));

    this.heartbeatTimer = setInterval(() => this.sweepDeadConnections(), HEARTBEAT_INTERVAL_MS);
    this.heartbeatTimer.unref?.();
  }

  attach(server: HttpServer, path = '/ws'): void {
    server.on('upgrade', (req: IncomingMessage, socket: Duplex, head: Buffer) => {
      try {
        const url = (req.url ?? '').split('?')[0];
        if (url !== path && !url.startsWith(`${path}/`)) return;

        socket.on('error', () => {
          // Ignore abrupt socket resets during upgrade.
        });

        // Origin / CSWSH protection
        if (!isOriginAllowed(req.headers.origin, req.headers.host)) {
          socket.write('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
          socket.destroy();
          return;
        }

        // Per-IP concurrent connection limit
        const ip = getClientIp(req);
        const current = this.ipConnections.get(ip) ?? 0;
        if (current >= this.maxConnectionsPerIp) {
          socket.write('HTTP/1.1 429 Too Many Requests\r\nConnection: close\r\n\r\n');
          socket.destroy();
          return;
        }

        this.wss.handleUpgrade(req, socket, head, (ws) => {
          this.wss.emit('connection', ws, req);
        });
      } catch (err) {
        console.error('[WsHub] Upgrade error:', err);
        try {
          socket.destroy();
        } catch {
          // Ignore.
        }
      }
    });
  }

  close(): void {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    for (const room of this.rooms.values()) {
      room.destroy();
    }
    this.rooms.clear();
    for (const peer of this.peers.values()) {
      try {
        peer.ws.close();
      } catch {
        // Ignore.
      }
    }
    this.peers.clear();
    this.ipConnections.clear();
    this.wss.close();
  }

  private sweepDeadConnections(): void {
    for (const peer of this.peers.values()) {
      if (!peer.isAlive) {
        try {
          peer.ws.terminate();
        } catch {
          // Ignore.
        }
        continue;
      }
      peer.isAlive = false;
      try {
        if (peer.ws.readyState === 1) peer.ws.ping();
      } catch {
        // Ignore.
      }
    }
  }

  private onConnection(ws: WebSocket, req: IncomingMessage): void {
    const ip = getClientIp(req);
    const activeForIp = (this.ipConnections.get(ip) ?? 0) + 1;
    this.ipConnections.set(ip, activeForIp);

    const id = `p${this.nextClientSeq++}`;
    const peer: ClientPeer = {
      id,
      ip,
      ws,
      profile: { name: 'Player', avatar: '10', pattern: 'solid' },
      ping: 0,
      roomCode: null,
      isAlive: true,
    };
    this.peers.set(id, peer);

    // Must attach an error listener so oversized payload / ECONNRESET errors never crash Node.
    ws.on('error', () => {
      try {
        ws.close();
      } catch {
        // Ignore.
      }
    });

    ws.on('pong', () => {
      peer.isAlive = true;
    });

    let cleanedUp = false;
    const cleanup = () => {
      if (cleanedUp) return;
      cleanedUp = true;
      try {
        this.leaveCurrentRoom(peer);
      } catch (err) {
        console.error('[WsHub] Room leave cleanup error:', err);
      }
      this.peers.delete(peer.id);
      this.chatLimiter.delete(peer.id);
      this.controlLimiter.delete(peer.id);
      this.errorReplyLimiter.delete(peer.id);
      this.pingLimiter.delete(peer.id);
      this.inputLimiter.delete(peer.id);
      this.floodLimiter.delete(peer.id);

      const rem = (this.ipConnections.get(ip) ?? 1) - 1;
      if (rem <= 0) this.ipConnections.delete(ip);
      else this.ipConnections.set(ip, rem);
    };

    ws.on('close', cleanup);

    ws.on('message', (data, isBinary) => {
      peer.isAlive = true;
      if (isBinary) return; // Protocol is strictly UTF-8 JSON text frames.

      // Disconnect sockets attempting an extreme packet-flood DoS.
      if (!this.floodLimiter.allow(peer.id)) {
        try {
          ws.close(1008, 'Rate limit exceeded');
        } catch {
          // Ignore.
        }
        return;
      }

      try {
        const parsed: unknown = JSON.parse(typeof data === 'string' ? data : data.toString('utf8'));
        if (!isPlainObject(parsed) || typeof parsed.type !== 'string') return;
        this.onMessage(peer, parsed);
      } catch {
        // Malformed JSON or unexpected payload — safely ignored without crashing server.
      }
    });

    this.send(peer, { type: 'welcome', clientId: id, rooms: this.allRooms() });
  }

  private allowControl(peer: ClientPeer): boolean {
    if (this.controlLimiter.allow(peer.id)) return true;
    if (this.errorReplyLimiter.allow(peer.id)) {
      this.send(peer, {
        type: 'error',
        message: 'Zbyt wiele akcji w krótkim czasie. Odczekaj chwilę.',
      });
    }
    return false;
  }

  private onMessage(peer: ClientPeer, msg: Record<string, unknown>): void {
    switch (msg.type) {
      case 'input': {
        if (!this.inputLimiter.allow(peer.id)) return;
        this.roomOf(peer)?.setInput(peer.id, msg.input);
        return;
      }

      case 'ping': {
        if (!this.pingLimiter.allow(peer.id)) return;
        if (typeof msg.rtt === 'number') this.roomOf(peer)?.updatePing(peer.id, msg.rtt);
        const clientTime = typeof msg.clientTime === 'number' && Number.isFinite(msg.clientTime) ? msg.clientTime : 0;
        this.send(peer, { type: 'pong', clientTime, serverTime: performance.now() });
        return;
      }

      case 'chat': {
        if (!this.chatLimiter.allow(peer.id)) {
          this.send(peer, {
            type: 'chat',
            msg: {
              id: `rl-${Date.now()}`,
              sender: 'System',
              slot: 'system',
              text: 'Zwolnij — możesz wysłać maks. 4 wiadomości w ciągu 5 sekund.',
              timestamp: Date.now(),
            },
          });
          return;
        }
        this.roomOf(peer)?.handleChat(peer.id, msg.text);
        return;
      }

      case 'hello': {
        if (!this.allowControl(peer)) return;
        peer.profile = sanitizeProfile(msg.profile, peer.profile);
        return;
      }

      case 'list_rooms': {
        if (!this.allowControl(peer)) return;
        this.send(peer, { type: 'rooms', rooms: this.allRooms() });
        return;
      }

      case 'create_room': {
        if (!this.allowControl(peer)) return;
        if (this.rooms.size >= this.maxActiveRooms) {
          this.send(peer, {
            type: 'error',
            message: 'Serwer osiągnął maksymalną liczbę aktywnych pokoi. Spróbuj ponownie za chwilę.',
          });
          return;
        }
        if (!this.createRoomPeerLimiter.allow(peer.id) || !this.createRoomIpLimiter.allow(peer.ip)) {
          this.send(peer, {
            type: 'error',
            message: 'Możesz utworzyć nowy pokój maksymalnie raz na 10 sekund.',
          });
          return;
        }

        this.leaveCurrentRoom(peer);
        peer.profile = sanitizeProfile(msg.profile, peer.profile);
        const code = this.generateCode();
        const room = new Room(
          code,
          msg.name,
          msg.password,
          peer,
          () => this.broadcastRoomList(),
          (c) => {
            this.rooms.delete(c);
            this.broadcastRoomList();
          },
        );
        this.rooms.set(code, room);
        this.broadcastRoomList();
        return;
      }

      case 'join_room': {
        if (!this.allowControl(peer)) return;
        const code = sanitizeRoomCode(msg.code);
        const room = code ? this.rooms.get(code) : undefined;
        if (!room) {
          this.send(peer, {
            type: 'error',
            message: 'Wybrany pokój nie istnieje lub został zamknięty.',
          });
          return;
        }
        if (peer.roomCode === code) {
          peer.profile = sanitizeProfile(msg.profile, peer.profile);
          room.updateProfile(peer.id, peer.profile);
          return;
        }
        if (room.isFull()) {
          this.send(peer, {
            type: 'error',
            message: `Ten pokój osiągnął limit ${MAX_PLAYERS_PER_ROOM} graczy.`,
          });
          return;
        }
        if (room.hasPassword) {
          const bfKey = `${peer.ip}:${room.code}`;
          if (this.passwordRoomIpLimiter.isBlocked(bfKey) || this.passwordGlobalIpLimiter.isBlocked(peer.ip)) {
            this.send(peer, {
              type: 'password_error',
              code: room.code,
              roomName: room.name,
              message: 'Zbyt wiele nieudanych prób hasła. Odczekaj minutę.',
            });
            return;
          }
          if (typeof msg.password !== 'string' || msg.password.trim().length === 0) {
            this.send(peer, {
              type: 'password_required',
              code: room.code,
              roomName: room.name,
            });
            return;
          }
          if (!room.checkPassword(msg.password)) {
            this.passwordRoomIpLimiter.record(bfKey);
            this.passwordGlobalIpLimiter.record(peer.ip);
            this.send(peer, {
              type: 'password_error',
              code: room.code,
              roomName: room.name,
              message: 'Nieprawidłowe hasło. Spróbuj ponownie.',
            });
            return;
          }
        }
        this.leaveCurrentRoom(peer);
        peer.profile = sanitizeProfile(msg.profile, peer.profile);
        room.addPeer(peer);
        return;
      }

      case 'leave_room': {
        if (!this.allowControl(peer)) return;
        this.leaveCurrentRoom(peer);
        this.send(peer, { type: 'room_left' });
        this.send(peer, { type: 'rooms', rooms: this.allRooms() });
        return;
      }

      case 'update_profile': {
        if (!this.allowControl(peer)) return;
        peer.profile = sanitizeProfile(msg.profile, peer.profile);
        this.roomOf(peer)?.updateProfile(peer.id, peer.profile);
        return;
      }

      case 'move_member': {
        if (!this.allowControl(peer)) return;
        this.roomOf(peer)?.moveMember(peer.id, msg.targetId, msg.slot);
        return;
      }

      case 'add_bot': {
        if (!this.allowControl(peer)) return;
        this.roomOf(peer)?.addBot(peer.id, msg.slot);
        return;
      }

      case 'remove_bot': {
        if (!this.allowControl(peer)) return;
        this.roomOf(peer)?.removeBot(peer.id, msg.targetId);
        return;
      }

      case 'update_settings': {
        if (!this.allowControl(peer)) return;
        this.roomOf(peer)?.updateSettings(peer.id, msg.settings, msg.botDifficulty);
        return;
      }

      case 'start_match': {
        if (!this.allowControl(peer)) return;
        this.roomOf(peer)?.startMatchFromLobby(peer.id);
        return;
      }

      case 'rematch': {
        if (!this.allowControl(peer)) return;
        this.roomOf(peer)?.rematch(peer.id);
        return;
      }

      case 'return_to_lobby': {
        if (!this.allowControl(peer)) return;
        this.roomOf(peer)?.returnToLobby(peer.id);
        return;
      }

      default:
        return;
    }
  }

  private roomOf(peer: ClientPeer): Room | undefined {
    return peer.roomCode ? this.rooms.get(peer.roomCode) : undefined;
  }

  private leaveCurrentRoom(peer: ClientPeer): void {
    if (!peer.roomCode) return;
    const room = this.rooms.get(peer.roomCode);
    peer.roomCode = null;
    room?.removePeer(peer.id);
  }

  private generateCode(): string {
    for (let attempt = 0; attempt < 100; attempt++) {
      let code = '';
      for (let i = 0; i < 6; i++) code += CODE_CHARS[randomInt(CODE_CHARS.length)];
      if (!this.rooms.has(code)) return code;
    }
    return `R${Date.now().toString(36).toUpperCase().slice(-5)}`;
  }

  private allRooms(): RoomSummary[] {
    const out: RoomSummary[] = [];
    for (const r of this.rooms.values()) {
      out.push(r.toSummary());
    }
    return out;
  }

  private broadcastRoomList(): void {
    const payload = JSON.stringify({ type: 'rooms', rooms: this.allRooms() } satisfies ServerMsg);
    for (const peer of this.peers.values()) {
      if (!peer.roomCode) this.safeSendRaw(peer.ws, payload);
    }
  }

  private send(peer: ClientPeer, msg: ServerMsg): void {
    this.safeSendRaw(peer.ws, JSON.stringify(msg));
  }

  private safeSendRaw(ws: WebSocket, raw: string): void {
    try {
      if (ws.readyState === 1 && ws.bufferedAmount < 512 * 1024) {
        ws.send(raw);
      }
    } catch {
      // Ignore send errors on closing sockets.
    }
  }
}
