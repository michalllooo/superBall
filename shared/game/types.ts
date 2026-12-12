import type { Disc } from '../physics/types';
import type { StadiumId } from './stadiums';
import type { GameMode, PowerOrb, PowerType } from './superpowers';

export type Team = 'red' | 'blue';
export type JerseyPattern = 'solid' | 'stripes' | 'split';

export const TICK_RATE = 60;
export const TICK_DT = 1 / TICK_RATE;

export interface PlayerInput {
  /** Movement direction components in [-1, 1]. Normalised by the simulation. */
  x: number;
  y: number;
  kick: boolean;
  /** Activate currently held superpower (E / C / Right Mouse Button). */
  power?: boolean;
}

export const EMPTY_INPUT: PlayerInput = { x: 0, y: 0, kick: false, power: false };

export interface PlayerProfile {
  name: string;
  avatar: string;
  pattern: JerseyPattern;
}

export interface PlayerState extends PlayerProfile {
  id: number;
  team: Team;
  isBot: boolean;
  disc: Disc;
  input: PlayerInput;
  /** Kick button currently held (drives the white outline + slowdown). */
  kicking: boolean;
  /** Becomes false after a kick; re-armed only when the button is released. */
  kickArmed: boolean;
  /** Becomes false after triggering a power; re-armed when power key is released. */
  powerArmed: boolean;
  /** Unactivated superpower held in the player's slot (unlimited hold time). */
  heldPower: PowerType | null;
  overchargeTicks: number;
  phaseTicks: number;
  curveTicks: number;
  turboTicks: number;
  dashTicks: number;
  lastMoveX: number;
  lastMoveY: number;
  lastLateralSign: 1 | -1;
}

export type Phase = 'kickoff' | 'playing' | 'goal' | 'ended';

export interface MatchSettings {
  stadium: StadiumId;
  /** 0 = unlimited. */
  scoreLimit: number;
  /** Seconds. 0 = unlimited. */
  timeLimit: number;
  /** 'classic' (default) or 'powers' (Superpowers mode). */
  gameMode?: GameMode;
}

export interface TouchInfo {
  playerId: number;
  team: Team;
  tick: number;
  shotCounted?: boolean;
}

export interface MatchStats {
  possessionTicks: Record<Team, number>;
  shots: Record<Team, number>;
}

export function computePossessionPct(ticks: Record<Team, number>): Record<Team, number> {
  const total = ticks.red + ticks.blue;
  if (total <= 0) return { red: 50, blue: 50 };
  const red = Math.round((ticks.red / total) * 100);
  return { red, blue: 100 - red };
}

export type GameEvent =
  | { type: 'kick'; playerId: number; x: number; y: number; power: number; dirX: number; dirY: number }
  | { type: 'touch'; playerId: number; x: number; y: number; speed: number }
  | { type: 'post'; x: number; y: number; speed: number }
  | { type: 'wall'; x: number; y: number; speed: number }
  | { type: 'net'; x: number; y: number; speed: number }
  | { type: 'bump'; x: number; y: number; speed: number }
  | { type: 'orb_spawn'; orbId: number; power: PowerType; x: number; y: number }
  | { type: 'power_pickup'; playerId: number; power: PowerType; x: number; y: number }
  | { type: 'power_use'; playerId: number; power: PowerType; x: number; y: number }
  | { type: 'power_kick'; playerId: number; power: 'overcharge' | 'curve'; x: number; y: number; dirX: number; dirY: number }
  | { type: 'freeze_miss'; playerId: number; x: number; y: number; range: number }
  | { type: 'goal'; team: Team; scorerId: number | null; ownGoal: boolean; x: number; y: number }
  | { type: 'kickoff'; team: Team; first: boolean }
  | { type: 'reset' }
  | { type: 'overtime' }
  | { type: 'end'; winner: Team | null };

export interface GoalRecord {
  team: Team;
  scorerId: number | null;
  scorerName: string;
  ownGoal: boolean;
  /** Match clock (seconds) when scored. */
  time: number;
}

export interface GameState {
  tick: number;
  settings: MatchSettings;
  ball: Disc;
  players: PlayerState[];
  orbs: PowerOrb[];
  orbSpawnTicks: number;
  nextOrbId: number;
  ballFreezeTicks: number;
  ballFreezeX: number;
  ballFreezeY: number;
  ballSpin: number;
  ballSuperTicks: number;
  score: Record<Team, number>;
  phase: Phase;
  /** Ticks remaining in the current timed phase (goal celebration). */
  phaseTimer: number;
  /** Ticks of actual play elapsed (clock only runs while playing). */
  clockTicks: number;
  overtime: boolean;
  kickoffTeam: Team;
  lastTouch: TouchInfo | null;
  stats: MatchStats;
  goals: GoalRecord[];
  winner: Team | null;
  /** Events produced during the most recent step(s); consumers drain this. */
  events: GameEvent[];
}
