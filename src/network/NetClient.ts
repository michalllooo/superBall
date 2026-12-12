import type { BotDifficulty } from '@shared/ai/bot';
import type { MatchSettings, PlayerInput, PlayerProfile, Team } from '@shared/game/types';
import type {
  ChatMessage,
  ClientMsg,
  RoomSlot,
  RoomStatePayload,
  RoomSummary,
  ServerMsg,
  WorldSnapshot,
} from '@shared/network/protocol';

export type ConnectionStatus = 'connecting' | 'connected' | 'disconnected';

export interface PasswordPromptState {
  code: string;
  roomName: string;
  error: string | null;
}

export interface NetState {
  status: ConnectionStatus;
  clientId: string | null;
  ping: number;
  rooms: RoomSummary[];
  room: RoomStatePayload | null;
  passwordPrompt: PasswordPromptState | null;
  chat: ChatMessage[];
  error: string | null;
}

type SnapshotListener = (snap: WorldSnapshot) => void;

export class NetClient {
  private ws: WebSocket | null = null;
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private listeners = new Set<(s: NetState) => void>();
  private snapListeners = new Set<SnapshotListener>();
  private pendingJoinCode: string | null = null;
  private destroyed = false;
  lastSnapshot: WorldSnapshot | null = null;

  state: NetState = {
    status: 'connecting',
    clientId: null,
    ping: 0,
    rooms: [],
    room: null,
    passwordPrompt: null,
    chat: [],
    error: null,
  };

  constructor(private profile: PlayerProfile, initialRoomCode?: string | null) {
    this.pendingJoinCode = initialRoomCode ? initialRoomCode.trim().toUpperCase() : null;
    this.connect();
  }

  private resolveWsUrl(): string {
    const customBase = (import.meta.env.VITE_SERVER_URL as string | undefined)?.trim();
    if (customBase) {
      const normalized = customBase.replace(/\/+$/, '');
      if (normalized.startsWith('ws://') || normalized.startsWith('wss://')) {
        return normalized.endsWith('/ws') ? normalized : `${normalized}/ws`;
      }
      return `${normalized.replace(/^http/i, 'ws')}/ws`;
    }
    return `${window.location.origin.replace(/^http/i, 'ws')}/ws`;
  }

  connect(): void {
    if (this.destroyed) return;
    this.cleanupSocket();
    this.patch({ status: 'connecting', error: null });

    const ws = new WebSocket(this.resolveWsUrl());
    this.ws = ws;

    ws.onopen = () => {
      this.send({ type: 'hello', profile: this.profile });
      if (this.pendingJoinCode) {
        const code = this.pendingJoinCode;
        this.pendingJoinCode = null;
        this.send({ type: 'join_room', code, profile: this.profile });
      }
      this.startPing();
    };

    ws.onmessage = (ev) => {
      try {
        const msg = JSON.parse(String(ev.data)) as ServerMsg;
        this.handleMessage(msg);
      } catch {
        // Ignore malformed packets.
      }
    };

    ws.onerror = () => {
      // Handled in onclose.
    };

    ws.onclose = () => {
      this.stopPing();
      if (this.destroyed) return;
      this.lastSnapshot = null;
      this.patch({
        status: 'disconnected',
        room: null,
        error: 'Utracono połączenie z serwerem gry.',
      });
    };
  }

  destroy(): void {
    this.destroyed = true;
    this.cleanupSocket();
    this.listeners.clear();
    this.snapListeners.clear();
  }

  private cleanupSocket(): void {
    this.stopPing();
    if (this.ws) {
      this.ws.onopen = null;
      this.ws.onmessage = null;
      this.ws.onerror = null;
      this.ws.onclose = null;
      if (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING) {
        this.ws.close();
      }
      this.ws = null;
    }
  }

  private startPing(): void {
    this.stopPing();
    const fire = () => this.send({ type: 'ping', clientTime: performance.now(), rtt: this.state.ping });
    fire();
    this.pingTimer = setInterval(fire, 1500);
  }

  private stopPing(): void {
    if (this.pingTimer) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }

  private handleMessage(msg: ServerMsg): void {
    switch (msg.type) {
      case 'welcome':
        this.patch({ status: 'connected', clientId: msg.clientId, rooms: msg.rooms });
        break;
      case 'rooms':
        this.patch({ rooms: msg.rooms });
        break;
      case 'room_joined':
        this.lastSnapshot = msg.snapshot ?? null;
        this.patch({ room: msg.room, passwordPrompt: null, chat: [], error: null });
        if (msg.snapshot) this.snapListeners.forEach((fn) => fn(msg.snapshot!));
        break;
      case 'room_state':
        if (msg.room.mode === 'lobby') this.lastSnapshot = null;
        this.patch({ room: msg.room });
        break;
      case 'room_left':
        this.lastSnapshot = null;
        this.patch({ room: null, chat: [] });
        break;
      case 'password_required':
        this.patch({
          passwordPrompt: { code: msg.code, roomName: msg.roomName, error: null },
          error: null,
        });
        break;
      case 'password_error':
        this.patch({
          passwordPrompt: { code: msg.code, roomName: msg.roomName, error: msg.message },
          error: null,
        });
        break;
      case 'error':
        this.patch({ error: msg.message });
        break;
      case 'snapshot':
        this.lastSnapshot = msg.snap;
        this.snapListeners.forEach((fn) => fn(msg.snap));
        break;
      case 'chat': {
        const next = [...this.state.chat, msg.msg].slice(-80);
        this.patch({ chat: next });
        break;
      }
      case 'pong': {
        const rtt = Math.max(1, Math.round(performance.now() - msg.clientTime));
        const smoothed = this.state.ping === 0 ? rtt : Math.round(this.state.ping * 0.7 + rtt * 0.3);
        if (smoothed !== this.state.ping) this.patch({ ping: smoothed });
        break;
      }
    }
  }

  private patch(partial: Partial<NetState>): void {
    this.state = { ...this.state, ...partial };
    this.listeners.forEach((fn) => fn(this.state));
  }

  clearError(): void {
    if (this.state.error) this.patch({ error: null });
  }

  cancelPasswordPrompt(): void {
    if (this.state.passwordPrompt) this.patch({ passwordPrompt: null });
  }

  subscribe(fn: (s: NetState) => void): () => void {
    this.listeners.add(fn);
    fn(this.state);
    return () => {
      this.listeners.delete(fn);
    };
  }

  onSnapshot(fn: SnapshotListener): () => void {
    this.snapListeners.add(fn);
    return () => {
      this.snapListeners.delete(fn);
    };
  }

  send(msg: ClientMsg): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(msg));
    }
  }

  refreshRooms(): void {
    this.send({ type: 'list_rooms' });
  }

  setProfile(profile: PlayerProfile): void {
    this.profile = profile;
    this.send({ type: 'update_profile', profile });
  }

  createRoom(name: string, password?: string): void {
    this.send({ type: 'create_room', name, password, profile: this.profile });
  }

  joinRoom(code: string, password?: string): void {
    const clean = code.trim().toUpperCase();
    if (!clean) return;
    if (this.state.status !== 'connected') {
      this.pendingJoinCode = clean;
      return;
    }
    this.send({ type: 'join_room', code: clean, password, profile: this.profile });
  }

  leaveRoom(): void {
    this.send({ type: 'leave_room' });
  }

  moveMember(targetId: string, slot: RoomSlot): void {
    this.send({ type: 'move_member', targetId, slot });
  }

  addBot(slot: Team): void {
    this.send({ type: 'add_bot', slot });
  }

  removeBot(targetId: string): void {
    this.send({ type: 'remove_bot', targetId });
  }

  updateSettings(settings?: Partial<MatchSettings>, botDifficulty?: BotDifficulty): void {
    this.send({ type: 'update_settings', settings, botDifficulty });
  }

  startMatch(): void {
    this.send({ type: 'start_match' });
  }

  rematch(): void {
    this.send({ type: 'rematch' });
  }

  returnToLobby(): void {
    this.send({ type: 'return_to_lobby' });
  }

  sendInput(input: PlayerInput): void {
    this.send({ type: 'input', input });
  }

  sendChat(text: string): void {
    this.send({ type: 'chat', text });
  }
}
