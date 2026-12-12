import { BotBrain, type BotDifficulty } from '@shared/ai/bot';
import { addPlayer, createGame, startMatch, step } from '@shared/game/simulation';
import { getStadium, type Stadium } from '@shared/game/stadiums';
import {
  getPrimaryPlayerEffect,
  type ActivePlayerEffect,
  type GameMode,
  type PowerType,
} from '@shared/game/superpowers';
import {
  TICK_RATE,
  type GameEvent,
  type GameState,
  type GoalRecord,
  type MatchSettings,
  type MatchStats,
  type Phase,
  type PlayerProfile,
  type Team,
} from '@shared/game/types';
import { audio } from '../audio/AudioEngine';
import { Keyboard } from '../input/Keyboard';
import type { CameraMode } from '../renderer/Camera';
import { Renderer } from '../renderer/Renderer';
import { loadCameraMode, saveCameraMode } from '../ui/storage';
import { GameLoop } from './GameLoop';
import { capturePositions, type PositionSnapshot } from './snapshot';

export interface LocalGameConfig {
  settings: MatchSettings;
  teamSize: number;
  humanTeam: Team;
  profile: PlayerProfile;
  difficulty: BotDifficulty;
}

export interface UiSnapshot {
  score: Record<Team, number>;
  clock: number;
  timeLimit: number;
  scoreLimit: number;
  gameMode: GameMode;
  localHeldPower: PowerType | null;
  localActiveEffect: ActivePlayerEffect | null;
  phase: Phase;
  overtime: boolean;
  paused: boolean;
  winner: Team | null;
  humanTeam: Team | null;
  stats: MatchStats;
  ping?: number | null;
  cameraMode: CameraMode;
  cameraSeq: number;
  goals: GoalRecord[];
  /** Increments with every goal so the UI can trigger the banner. */
  goalSeq: number;
  lastGoal: GoalRecord | null;
  kickoffTeam: Team;
  players: Array<{ id: number; name: string; team: Team; avatar: string; isBot: boolean }>;
}

const BOT_NAMES = ['Nova', 'Bolt', 'Vega', 'Rex', 'Echo', 'Kai', 'Zed', 'Juno', 'Orbit'];

/** Wires simulation + bots + input + renderer + audio for an offline match. */
export class LocalGame {
  private stadium: Stadium;
  private state!: GameState;
  private prev: PositionSnapshot = { bx: 0, by: 0, players: new Map() };
  private bots: BotBrain[] = [];
  private humanId = 0;
  private renderer: Renderer;
  private keyboard = new Keyboard();
  private loop: GameLoop;
  private listeners = new Set<(s: UiSnapshot) => void>();
  private slowmo = 0;
  private goalSeq = 0;
  private cameraSeq = 0;
  private lastClockSec = -1;
  private ui!: UiSnapshot;

  constructor(canvas: HTMLCanvasElement, private cfg: LocalGameConfig) {
    this.stadium = getStadium(cfg.settings.stadium);
    this.renderer = new Renderer(canvas);
    this.renderer.camera.setMode(loadCameraMode());
    this.loop = new GameLoop(() => this.tick(), (a, dt, gdt) => this.draw(a, dt, gdt));
    this.keyboard.onEscape = () => this.setPaused(!this.loop.paused);
    this.keyboard.onCameraMode = (mode) => this.setCameraMode(mode);
    this.setup();
  }

  setCameraMode(mode: CameraMode): void {
    this.renderer.camera.setMode(mode);
    saveCameraMode(mode);
    this.cameraSeq++;
    audio.ui();
    this.emit();
  }

  private setup(): void {
    const { cfg, stadium: st } = this;
    this.state = createGame(cfg.settings, st);
    this.bots = [];
    const names = [...BOT_NAMES].sort(() => Math.random() - 0.5);
    const human = addPlayer(this.state, st, cfg.profile, cfg.humanTeam, false);
    this.humanId = human.id;
    let n = 0;
    for (const team of ['red', 'blue'] as Team[]) {
      const count = team === cfg.humanTeam ? cfg.teamSize - 1 : cfg.teamSize;
      for (let i = 0; i < count; i++) {
        const name = names[n++ % names.length];
        const p = addPlayer(this.state, st, {
          name,
          avatar: String(n + 1 + (team === 'blue' ? 10 : 0)).slice(0, 2),
          pattern: team === 'red' ? 'solid' : 'stripes',
        }, team, true);
        this.bots.push(new BotBrain(p.id, cfg.difficulty));
      }
    }
    startMatch(this.state, st, 'red');
    capturePositions(this.state, this.prev);
    this.renderer.camera.reset();
    this.renderer.particles.clear();
    this.goalSeq = 0;
    this.slowmo = 0;
    this.loop.timeScale = 1;
    this.processEvents();
    this.emit();
  }

  start(): void {
    this.loop.start();
  }

  destroy(): void {
    this.loop.stop();
    this.keyboard.destroy();
    this.renderer.destroy();
    this.listeners.clear();
  }

  restart(): void {
    this.setup();
    this.setPaused(false);
  }

  setPaused(p: boolean): void {
    this.loop.paused = p;
    this.keyboard.enabled = !p;
    this.emit();
  }

  subscribe(fn: (s: UiSnapshot) => void): () => void {
    this.listeners.add(fn);
    fn(this.ui);
    return () => this.listeners.delete(fn);
  }

  private tick(): void {
    const st = this.state;
    capturePositions(st, this.prev);
    const human = st.players.find((p) => p.id === this.humanId);
    if (human) human.input = this.keyboard.sample();
    for (const b of this.bots) {
      const p = st.players.find((pl) => pl.id === b.playerId);
      if (p) p.input = b.think(st, this.stadium);
    }
    step(st, this.stadium);
    this.processEvents();
    const sec = Math.floor(st.clockTicks / TICK_RATE);
    const activeFx = human ? getPrimaryPlayerEffect(human) : null;
    if (sec !== this.lastClockSec || (activeFx !== null && st.tick % 4 === 0)) {
      this.lastClockSec = sec;
      this.emit();
    }
  }

  private processEvents(): void {
    const st = this.state;
    const evs = st.events;
    if (evs.length === 0) return;
    this.renderer.handleEvents(evs, st);
    let uiDirty = false;
    for (const e of evs) {
      this.playSound(e);
      switch (e.type) {
        case 'reset':
          capturePositions(st, this.prev); // no interpolation across teleports
          break;
        case 'goal':
          this.goalSeq++;
          this.slowmo = 0.5;
          uiDirty = true;
          break;
        case 'kickoff':
        case 'overtime':
        case 'end':
        case 'power_pickup':
        case 'power_use':
        case 'power_kick':
          uiDirty = true;
          break;
        default:
          break;
      }
    }
    evs.length = 0;
    if (uiDirty) this.emit();
  }

  private pan(x: number): number {
    const cam = this.renderer.camera;
    return Math.max(-0.8, Math.min(0.8, ((x - cam.x) * cam.zoom) / (window.innerWidth / 2)));
  }

  private playSound(e: GameEvent): void {
    switch (e.type) {
      case 'kick': audio.kick(e.power, this.pan(e.x)); break;
      case 'touch': audio.touch(e.speed, this.pan(e.x)); break;
      case 'post': audio.post(e.speed, this.pan(e.x)); break;
      case 'wall': audio.wall(e.speed, this.pan(e.x)); break;
      case 'net': audio.net(e.speed, this.pan(e.x)); break;
      case 'bump': audio.bump(e.speed, this.pan(e.x)); break;
      case 'power_pickup': audio.powerPickup(this.pan(e.x)); break;
      case 'power_use': audio.powerUse(e.power, this.pan(e.x)); break;
      case 'power_kick': audio.powerKick(e.power, this.pan(e.x)); break;
      case 'freeze_miss':
        if (e.playerId === this.humanId) audio.freezeMiss(this.pan(e.x));
        break;
      case 'goal': audio.goal(e.team === this.cfg.humanTeam); break;
      case 'kickoff': audio.whistle(1, e.first); break;
      case 'overtime': audio.whistle(2); break;
      case 'end': audio.whistle(3); break;
      default: break;
    }
  }

  private draw(alpha: number, realDt: number, gameDt: number): void {
    // Goal slow-motion: brief near-freeze (hit-stop) easing back to normal.
    if (this.slowmo > 0) {
      this.slowmo -= realDt;
      const t = Math.max(0, this.slowmo) / 0.5; // 1 → 0
      this.loop.timeScale = t > 0.85 ? 0.06 : 1 - 0.75 * Math.min(1, t / 0.85);
      if (this.slowmo <= 0) this.loop.timeScale = 1;
    }
    this.renderer.render({
      state: this.state,
      stadium: this.stadium,
      prev: this.prev,
      alpha,
      localPlayerId: this.humanId,
      dt: realDt,
      gameDt,
    });
  }

  private emit(): void {
    const s = this.state;
    const lastGoal = s.goals.length ? s.goals[s.goals.length - 1] : null;
    const human = s.players.find((p) => p.id === this.humanId) ?? null;
    this.ui = {
      score: { ...s.score },
      clock: s.clockTicks / TICK_RATE,
      timeLimit: s.settings.timeLimit,
      scoreLimit: s.settings.scoreLimit,
      gameMode: s.settings.gameMode ?? 'classic',
      localHeldPower: human?.heldPower ?? null,
      localActiveEffect: human ? getPrimaryPlayerEffect(human) : null,
      phase: s.phase,
      overtime: s.overtime,
      paused: this.loop.paused,
      winner: s.winner,
      humanTeam: this.cfg.humanTeam,
      stats: {
        possessionTicks: { ...s.stats.possessionTicks },
        shots: { ...s.stats.shots },
      },
      cameraMode: this.renderer.camera.mode,
      cameraSeq: this.cameraSeq,
      goals: [...s.goals],
      goalSeq: this.goalSeq,
      lastGoal,
      kickoffTeam: s.kickoffTeam,
      players: s.players.map((p) => ({ id: p.id, name: p.name, team: p.team, avatar: p.avatar, isBot: p.isBot })),
    };
    this.listeners.forEach((l) => l(this.ui));
  }
}
