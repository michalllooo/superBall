import type { BotDifficulty } from '@shared/ai/bot';
import type { StadiumId } from '@shared/game/stadiums';
import type { GameMode } from '@shared/game/superpowers';
import type { JerseyPattern, PlayerProfile, Team } from '@shared/game/types';
import type { CameraMode } from '../renderer/Camera';

export interface MenuSettings {
  teamSize: number;
  stadium: StadiumId;
  gameMode: GameMode;
  scoreLimit: number;
  timeLimit: number;
  difficulty: BotDifficulty;
  team: Team;
}

const PROFILE_KEY = 'superball.profile';
const SETTINGS_KEY = 'superball.settings';
const CAMERA_KEY = 'superball.camera';

export const DEFAULT_PROFILE: PlayerProfile = { name: 'Player', avatar: '10', pattern: 'solid' };
export const DEFAULT_SETTINGS: MenuSettings = {
  teamSize: 2,
  stadium: 'classic',
  gameMode: 'classic',
  scoreLimit: 3,
  timeLimit: 180,
  difficulty: 'normal',
  team: 'red',
};

function load<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? { ...fallback, ...JSON.parse(raw) } : fallback;
  } catch {
    return fallback;
  }
}

const VALID_PATTERNS: JerseyPattern[] = ['solid', 'stripes', 'split'];

export function loadProfile(): PlayerProfile {
  const p = load(PROFILE_KEY, DEFAULT_PROFILE);
  return {
    name: typeof p.name === 'string' ? p.name.slice(0, 16) : DEFAULT_PROFILE.name,
    avatar: typeof p.avatar === 'string' ? clampAvatar(p.avatar) : DEFAULT_PROFILE.avatar,
    pattern: VALID_PATTERNS.includes(p.pattern) ? p.pattern : DEFAULT_PROFILE.pattern,
  };
}

export function loadSettings(): MenuSettings {
  const s = load(SETTINGS_KEY, DEFAULT_SETTINGS);
  const scoreLimit = typeof s.scoreLimit === 'number' ? Math.max(1, Math.min(10, Math.round(s.scoreLimit))) : 3;
  const mins = typeof s.timeLimit === 'number' ? Math.max(1, Math.min(10, Math.round(s.timeLimit / 60))) : 3;
  const teamSize = typeof s.teamSize === 'number' ? Math.max(1, Math.min(8, Math.round(s.teamSize))) : 2;
  const gameMode: GameMode = s.gameMode === 'powers' ? 'powers' : 'classic';
  return {
    ...s,
    gameMode,
    scoreLimit,
    timeLimit: mins * 60,
    teamSize,
  };
}

export const saveProfile = (p: PlayerProfile) => localStorage.setItem(PROFILE_KEY, JSON.stringify(p));
export const saveSettings = (s: MenuSettings) => localStorage.setItem(SETTINGS_KEY, JSON.stringify(s));

export function loadCameraMode(): CameraMode {
  try {
    const raw = Number(localStorage.getItem(CAMERA_KEY));
    if (raw === 1 || raw === 2 || raw === 3) return raw;
  } catch {
    // Ignore storage errors.
  }
  return 2;
}

export function saveCameraMode(mode: CameraMode): void {
  try {
    localStorage.setItem(CAMERA_KEY, String(mode));
  } catch {
    // Ignore storage errors.
  }
}

/** Keep at most two user-perceived characters. */
export function clampAvatar(v: string): string {
  const seg = (Intl as unknown as { Segmenter?: typeof Intl.Segmenter }).Segmenter;
  if (seg) {
    const parts = Array.from(new seg(undefined, { granularity: 'grapheme' }).segment(v), (s) => s.segment);
    return parts.slice(0, 2).join('');
  }
  return Array.from(v).slice(0, 2).join('');
}

export function getRoomCodeFromUrl(): string | null {
  const pathMatch = window.location.pathname.match(/^\/room\/([A-Za-z0-9_-]+)\/?$/);
  const raw = pathMatch?.[1] ?? new URLSearchParams(window.location.search).get('room');
  const clean = raw ? raw.trim().toUpperCase().replace(/[^A-Z0-9]/g, '') : '';
  return clean.length >= 3 ? clean : null;
}

export function setRoomCodeInUrl(code: string | null): void {
  const url = new URL(window.location.href);
  url.searchParams.delete('room');
  if (code) {
    url.pathname = `/room/${code.toUpperCase()}`;
  } else if (url.pathname.startsWith('/room/')) {
    url.pathname = '/';
  }
  window.history.replaceState({}, '', url.toString());
}

export function buildRoomInviteUrl(code: string): string {
  return `${window.location.origin}/room/${code.toUpperCase()}`;
}

export async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback below for non-HTTPS LAN origins.
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}
