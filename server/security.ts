import { createHash, timingSafeEqual } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import type { BotDifficulty } from '../shared/ai/bot';
import { STADIUM_DEFS, type StadiumId } from '../shared/game/stadiums';
import type { GameMode } from '../shared/game/superpowers';
import type { JerseyPattern, PlayerInput, PlayerProfile, Team } from '../shared/game/types';
import {
  MAX_AVATAR_GRAPHEMES,
  MAX_CHAT_LEN,
  MAX_NICK_LEN,
  MAX_PASSWORD_LEN,
  MAX_ROOM_NAME_LEN,
} from '../shared/network/limits';
import type { RoomSlot } from '../shared/network/protocol';

/**
 * Strips C0/C1 control characters, zero-width characters, and BiDi directional
 * overrides that could spoof names or break UI layout, collapses whitespace,
 * and trims to `maxLen`.
 */
// eslint-disable-next-line no-control-regex
const UNSAFE_CHARS_RE = /[\u0000-\u001F\u007F-\u009F\u200B-\u200F\u2028-\u202F\u2060-\u206F\uFEFF]/g;

export function sanitizeText(raw: unknown, maxLen: number, collapseSpaces = true): string {
  if (typeof raw !== 'string') return '';
  let cleaned = raw.replace(UNSAFE_CHARS_RE, '');
  if (collapseSpaces) {
    cleaned = cleaned.replace(/\s+/g, ' ');
  }
  return cleaned.trim().slice(0, maxLen);
}

export function sanitizePassword(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(UNSAFE_CHARS_RE, '').trim().slice(0, MAX_PASSWORD_LEN);
}

export function sanitizeAvatar(raw: unknown): string {
  const clean = sanitizeText(raw, 16, false);
  if (!clean) return '10';
  const Seg = (Intl as unknown as { Segmenter?: typeof Intl.Segmenter }).Segmenter;
  if (Seg) {
    const parts = Array.from(new Seg(undefined, { granularity: 'grapheme' }).segment(clean), (s) => s.segment);
    return parts.slice(0, MAX_AVATAR_GRAPHEMES).join('') || '10';
  }
  return Array.from(clean).slice(0, MAX_AVATAR_GRAPHEMES).join('') || '10';
}

const VALID_PATTERNS = new Set<JerseyPattern>(['solid', 'stripes', 'split']);
const VALID_SLOTS = new Set<RoomSlot>(['red', 'spec', 'blue']);
const VALID_TEAMS = new Set<Team>(['red', 'blue']);
const VALID_DIFFICULTIES = new Set<BotDifficulty>(['easy', 'normal', 'hard']);
const VALID_GAME_MODES = new Set<GameMode>(['classic', 'powers']);

export function isPlainObject(v: unknown): v is Record<string, unknown> {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return false;
  const proto = Object.getPrototypeOf(v);
  return proto === Object.prototype || proto === null;
}

export function sanitizeProfile(raw: unknown, fallback?: PlayerProfile): PlayerProfile {
  const fb = fallback ?? { name: 'Player', avatar: '10', pattern: 'solid' };
  if (!isPlainObject(raw)) return { ...fb };
  const name = sanitizeText(raw.name, MAX_NICK_LEN) || fb.name || 'Player';
  const avatar = typeof raw.avatar === 'string' ? sanitizeAvatar(raw.avatar) : fb.avatar;
  const pattern =
    typeof raw.pattern === 'string' && VALID_PATTERNS.has(raw.pattern as JerseyPattern)
      ? (raw.pattern as JerseyPattern)
      : fb.pattern;
  return { name, avatar, pattern };
}

export function sanitizeRoomName(raw: unknown, fallbackCode: string): string {
  return sanitizeText(raw, MAX_ROOM_NAME_LEN) || `Arena ${fallbackCode}`;
}

export function sanitizeChatText(raw: unknown): string {
  return sanitizeText(raw, MAX_CHAT_LEN);
}

export function sanitizeRoomCode(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12);
}

export function isValidStadiumId(v: unknown): v is StadiumId {
  return typeof v === 'string' && Object.prototype.hasOwnProperty.call(STADIUM_DEFS, v);
}

export function isValidSlot(v: unknown): v is RoomSlot {
  return typeof v === 'string' && VALID_SLOTS.has(v as RoomSlot);
}

export function isValidTeam(v: unknown): v is Team {
  return typeof v === 'string' && VALID_TEAMS.has(v as Team);
}

export function isValidDifficulty(v: unknown): v is BotDifficulty {
  return typeof v === 'string' && VALID_DIFFICULTIES.has(v as BotDifficulty);
}

export function isValidGameMode(v: unknown): v is GameMode {
  return typeof v === 'string' && VALID_GAME_MODES.has(v as GameMode);
}

/**
 * Normalises client movement packets strictly to discrete boolean key axes
 * `{-1, 0, 1}` so modified clients cannot send analog speed hacks or `NaN`.
 */
export function sanitizePlayerInput(raw: unknown, allowPower: boolean): PlayerInput | null {
  if (!isPlainObject(raw)) return null;
  const rx = typeof raw.x === 'number' && Number.isFinite(raw.x) ? raw.x : 0;
  const ry = typeof raw.y === 'number' && Number.isFinite(raw.y) ? raw.y : 0;
  const x = rx > 0.3 ? 1 : rx < -0.3 ? -1 : 0;
  const y = ry > 0.3 ? 1 : ry < -0.3 ? -1 : 0;
  const kick = raw.kick === true;
  const power = allowPower && raw.power === true;
  return { x, y, kick, power };
}

/** Constant-time password comparison (hashes both sides to fixed 32 bytes). */
export function verifyPasswordTimingSafe(expected: string, candidate: unknown): boolean {
  if (typeof candidate !== 'string') return false;
  const cleanCandidate = sanitizePassword(candidate);
  const a = createHash('sha256').update(expected, 'utf8').digest();
  const b = createHash('sha256').update(cleanCandidate, 'utf8').digest();
  return timingSafeEqual(a, b);
}

/**
 * Lightweight sliding-window rate limiter with automatic stale-entry cleanup.
 */
export class SlidingWindowLimiter {
  private readonly hits = new Map<string, number[]>();
  private lastSweep = Date.now();

  constructor(
    private readonly maxEvents: number,
    private readonly windowMs: number,
  ) {}

  /** Returns `true` if allowed (and records the event), `false` if rate-limited. */
  allow(key: string, now = Date.now()): boolean {
    this.maybeSweep(now);
    const cutoff = now - this.windowMs;
    const arr = this.hits.get(key);
    if (!arr) {
      this.hits.set(key, [now]);
      return true;
    }
    while (arr.length > 0 && arr[0] <= cutoff) arr.shift();
    if (arr.length >= this.maxEvents) {
      return false;
    }
    arr.push(now);
    return true;
  }

  /** Records a hit unconditionally (used for tracking failed password attempts). */
  record(key: string, now = Date.now()): void {
    this.maybeSweep(now);
    const cutoff = now - this.windowMs;
    const arr = this.hits.get(key) ?? [];
    while (arr.length > 0 && arr[0] <= cutoff) arr.shift();
    arr.push(now);
    this.hits.set(key, arr);
  }

  /** Checks whether `key` has already reached `maxEvents` without recording a new hit. */
  isBlocked(key: string, now = Date.now()): boolean {
    const cutoff = now - this.windowMs;
    const arr = this.hits.get(key);
    if (!arr) return false;
    while (arr.length > 0 && arr[0] <= cutoff) arr.shift();
    if (arr.length === 0) {
      this.hits.delete(key);
      return false;
    }
    return arr.length >= this.maxEvents;
  }

  delete(key: string): void {
    this.hits.delete(key);
  }

  private maybeSweep(now: number): void {
    if (now - this.lastSweep < Math.max(30_000, this.windowMs * 2)) return;
    this.lastSweep = now;
    const cutoff = now - this.windowMs;
    for (const [k, arr] of this.hits) {
      while (arr.length > 0 && arr[0] <= cutoff) arr.shift();
      if (arr.length === 0) this.hits.delete(k);
    }
  }
}

/**
 * Extracts client IP safely. Automatically trusts `X-Forwarded-For` behind
 * Render's reverse proxy (`RENDER=true` / `NODE_ENV=production`) or when
 * `TRUST_PROXY=1` is explicitly set.
 */
export function getClientIp(req: IncomingMessage): string {
  const trustProxy =
    process.env.TRUST_PROXY === '1' ||
    process.env.TRUST_PROXY === 'true' ||
    process.env.RENDER === 'true' ||
    process.env.NODE_ENV === 'production';
  if (trustProxy) {
    const xff = req.headers['x-forwarded-for'];
    const first = (Array.isArray(xff) ? xff[0] : xff)?.split(',')[0]?.trim();
    if (first) return normalizeIp(first);
  }
  return normalizeIp(req.socket.remoteAddress ?? 'unknown');
}

function normalizeIp(ip: string): string {
  if (ip === '::1') return '127.0.0.1';
  if (ip.startsWith('::ffff:')) return ip.slice(7);
  return ip;
}

/**
 * Validates HTTP/WS `Origin` against same-origin (`Host`) and optional
 * `process.env.ALLOWED_ORIGIN` (comma-separated list, trailing `/` stripped,
 * or `*`). In local dev (unset `ALLOWED_ORIGIN`), also allows localhost & LAN.
 */
export function isOriginAllowed(originHeader: string | undefined, hostHeader?: string): boolean {
  const configured = (process.env.ALLOWED_ORIGIN ?? '').trim();
  if (configured === '*') return true;

  // Same-origin requests (frontend served from the exact same host:port) are always valid.
  if (originHeader && hostHeader) {
    try {
      const url = new URL(originHeader);
      if (url.host.toLowerCase() === hostHeader.trim().toLowerCase()) {
        return true;
      }
    } catch {
      return false;
    }
  }

  if (configured.length > 0) {
    if (!originHeader) return false;
    const allowed = configured
      .split(',')
      .map((s) => s.trim().replace(/\/+$/, '').toLowerCase())
      .filter(Boolean);
    const norm = originHeader.trim().replace(/\/+$/, '').toLowerCase();
    return allowed.includes(norm);
  }

  // Default dev/self-hosted mode: allow missing origin (CLI/health checks) or local network.
  if (!originHeader) return true;
  try {
    const url = new URL(originHeader);
    const h = url.hostname.toLowerCase();
    if (
      h === 'localhost' ||
      h === '127.0.0.1' ||
      h === '[::1]' ||
      h.startsWith('192.168.') ||
      h.startsWith('10.') ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(h)
    ) {
      return true;
    }
  } catch {
    return false;
  }
  return false;
}
