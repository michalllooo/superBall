import type { BotDifficulty } from '../ai/bot';
import type { StadiumId } from '../game/stadiums';
import type { GameMode, PowerOrb, PowerType } from '../game/superpowers';
import type {
  GameEvent,
  GoalRecord,
  JerseyPattern,
  MatchSettings,
  MatchStats,
  Phase,
  PlayerInput,
  PlayerProfile,
  Team,
} from '../game/types';

export type RoomSlot = 'red' | 'spec' | 'blue';

export interface RoomSummary {
  code: string;
  name: string;
  hasPassword: boolean;
  players: number;
  stadium: StadiumId;
  gameMode: GameMode;
  mode: 'lobby' | 'playing';
}

export interface RoomMember {
  clientId: string;
  /** Physics disc ID while active on Red/Blue in a match; null otherwise. */
  playerId: number | null;
  name: string;
  avatar: string;
  pattern: JerseyPattern;
  slot: RoomSlot;
  isHost: boolean;
  isBot: boolean;
  ping: number;
}

export interface RoomStatePayload {
  code: string;
  name: string;
  hasPassword: boolean;
  hostId: string;
  mode: 'lobby' | 'playing';
  settings: MatchSettings;
  botDifficulty: BotDifficulty;
  members: RoomMember[];
}

export interface WorldPlayerSnap {
  id: number;
  team: Team;
  name: string;
  avatar: string;
  pattern: JerseyPattern;
  isBot: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  kicking: boolean;
  kickArmed: boolean;
  heldPower: PowerType | null;
  overchargeTicks: number;
  phaseTicks: number;
  curveTicks: number;
  turboTicks: number;
  dashTicks: number;
  lastLateralSign: 1 | -1;
}

export interface WorldSnapshot {
  tick: number;
  serverTime: number;
  ball: { x: number; y: number; vx: number; vy: number };
  players: WorldPlayerSnap[];
  orbs: PowerOrb[];
  ballFreezeTicks: number;
  ballSpin: number;
  ballSuperTicks: number;
  score: Record<Team, number>;
  phase: Phase;
  clockTicks: number;
  overtime: boolean;
  kickoffTeam: Team;
  winner: Team | null;
  stats: MatchStats;
  goals?: GoalRecord[];
  events?: GameEvent[];
}

export interface ChatMessage {
  id: string;
  sender: string;
  slot: RoomSlot | 'system';
  text: string;
  timestamp: number;
}

export type ClientMsg =
  | { type: 'hello'; profile: PlayerProfile }
  | { type: 'list_rooms' }
  | { type: 'create_room'; name: string; password?: string; profile: PlayerProfile }
  | { type: 'join_room'; code: string; password?: string; profile: PlayerProfile }
  | { type: 'leave_room' }
  | { type: 'update_profile'; profile: PlayerProfile }
  | { type: 'move_member'; targetId: string; slot: RoomSlot }
  | { type: 'add_bot'; slot: Team }
  | { type: 'remove_bot'; targetId: string }
  | { type: 'update_settings'; settings?: Partial<MatchSettings>; botDifficulty?: BotDifficulty }
  | { type: 'start_match' }
  | { type: 'rematch' }
  | { type: 'return_to_lobby' }
  | { type: 'input'; input: PlayerInput }
  | { type: 'chat'; text: string }
  | { type: 'ping'; clientTime: number; rtt?: number };

export type ServerMsg =
  | { type: 'welcome'; clientId: string; rooms: RoomSummary[] }
  | { type: 'rooms'; rooms: RoomSummary[] }
  | { type: 'room_joined'; room: RoomStatePayload; snapshot?: WorldSnapshot }
  | { type: 'room_state'; room: RoomStatePayload }
  | { type: 'room_left' }
  | { type: 'password_required'; code: string; roomName: string }
  | { type: 'password_error'; code: string; roomName: string; message: string }
  | { type: 'error'; message: string }
  | { type: 'snapshot'; snap: WorldSnapshot }
  | { type: 'chat'; msg: ChatMessage }
  | { type: 'pong'; clientTime: number; serverTime: number };
