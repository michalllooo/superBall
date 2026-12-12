import { createGame } from '@shared/game/simulation';
import { getStadium, type Stadium } from '@shared/game/stadiums';
import { getPrimaryPlayerEffect } from '@shared/game/superpowers';
import {
  CollisionGroup,
  makeDisc,
} from '@shared/physics/types';
import {
  EMPTY_INPUT,
  TICK_RATE,
  type GameEvent,
  type GameState,
  type GoalRecord,
  type PlayerInput,
  type PlayerState,
  type Team,
} from '@shared/game/types';
import type { RoomStatePayload, WorldSnapshot } from '@shared/network/protocol';
import { audio } from '../audio/AudioEngine';
import type { UiSnapshot } from '../engine/LocalGame';
import type { PositionSnapshot } from '../engine/snapshot';
import { Keyboard } from '../input/Keyboard';
import type { CameraMode } from '../renderer/Camera';
import { Renderer } from '../renderer/Renderer';
import { loadCameraMode, saveCameraMode } from '../ui/storage';
import type { NetClient } from './NetClient';

interface BufferedSnap {
  recvTime: number;
  snap: WorldSnapshot;
}

/** Interpolation buffer delay (ms) — smooths network jitter at 40–80 ms RTT. */
const INTERP_DELAY_MS = 42;

export class OnlineGame {
  private stadium: Stadium;
  private renderState: GameState;
  private zeroPrev: PositionSnapshot = { bx: 0, by: 0, players: new Map() };
  private buffer: BufferedSnap[] = [];

  private renderer: Renderer;
  private keyboard = new Keyboard();
  private raf = 0;
  private inputTimer: ReturnType<typeof setInterval> | null = null;
  private lastSentInput: PlayerInput = { ...EMPTY_INPUT };
  private lastFrame = 0;
  private running = false;

  private menuOpen = false;
  private slowmo = 0;
  private goalSeq = 0;
  private cameraSeq = 0;
  private goals: GoalRecord[] = [];
  private lastClockSec = -1;
  private lastPhase = '';

  private listeners = new Set<(s: UiSnapshot) => void>();
  private unsubNet: (() => void)[] = [];
  private room: RoomStatePayload;
  private ui!: UiSnapshot;

  onChatToggle: (() => void) | null = null;

  constructor(canvas: HTMLCanvasElement, private net: NetClient, initialRoom: RoomStatePayload) {
    this.room = initialRoom;
    this.stadium = getStadium(initialRoom.settings.stadium);
    this.renderState = createGame(initialRoom.settings, this.stadium);
    this.renderer = new Renderer(canvas);
    this.renderer.camera.setMode(loadCameraMode());

    this.keyboard.onEscape = () => this.setMenuOpen(!this.menuOpen);
    this.keyboard.onChatToggle = () => this.onChatToggle?.();
    this.keyboard.onCameraMode = (mode) => this.setCameraMode(mode);

    if (net.lastSnapshot) {
      this.ingestSnapshot(net.lastSnapshot);
    }

    this.unsubNet.push(
      net.subscribe((ns) => {
        if (ns.room) {
          if (ns.room.settings.stadium !== this.room.settings.stadium) {
            this.stadium = getStadium(ns.room.settings.stadium);
            this.renderer.camera.reset();
          }
          this.room = ns.room;
          this.emitUi();
        }
      }),
      net.onSnapshot((s) => this.ingestSnapshot(s)),
    );

    this.emitUi();
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.lastFrame = performance.now();
    this.raf = requestAnimationFrame(this.frame);
    this.inputTimer = setInterval(() => this.pumpInput(), 1000 / 60);
  }

  destroy(): void {
    this.running = false;
    cancelAnimationFrame(this.raf);
    if (this.inputTimer) clearInterval(this.inputTimer);
    this.unsubNet.forEach((u) => u());
    this.keyboard.destroy();
    this.renderer.destroy();
    this.listeners.clear();
  }

  setCameraMode(mode: CameraMode): void {
    this.renderer.camera.setMode(mode);
    saveCameraMode(mode);
    this.cameraSeq++;
    audio.ui();
    this.emitUi();
  }

  setMenuOpen(open: boolean): void {
    this.menuOpen = open;
    this.keyboard.enabled = !open;
    if (open) {
      this.lastSentInput = { ...EMPTY_INPUT };
      this.net.sendInput(EMPTY_INPUT);
    }
    this.emitUi();
  }

  subscribe(fn: (s: UiSnapshot) => void): () => void {
    this.listeners.add(fn);
    fn(this.ui);
    return () => {
      this.listeners.delete(fn);
    };
  }

  private localMember() {
    const cid = this.net.state.clientId;
    return this.room.members.find((m) => m.clientId === cid) ?? null;
  }

  private pumpInput(): void {
    const inp = this.keyboard.sample();
    const changed =
      inp.x !== this.lastSentInput.x ||
      inp.y !== this.lastSentInput.y ||
      inp.kick !== this.lastSentInput.kick ||
      !!inp.power !== !!this.lastSentInput.power;
    if (changed) {
      this.lastSentInput = inp;
      this.net.sendInput(inp);
    }
  }

  private ingestSnapshot(snap: WorldSnapshot): void {
    const now = performance.now();

    if (snap.goals) {
      this.goals = snap.goals;
    }

    const evs = snap.events;
    let uiDirty = false;
    if (evs && evs.length > 0) {
      this.applySnapshotToRenderState(snap, snap);
      this.renderer.handleEvents(evs, this.renderState);
      for (const e of evs) {
        this.playSound(e);
        if (e.type === 'reset') {
          this.buffer.length = 0;
          this.slowmo = 0;
        } else if (e.type === 'goal') {
          this.goalSeq++;
          this.slowmo = 0.5;
          uiDirty = true;
        } else if (
          e.type === 'kickoff' ||
          e.type === 'overtime' ||
          e.type === 'end' ||
          e.type === 'power_pickup' ||
          e.type === 'power_use' ||
          e.type === 'power_kick'
        ) {
          uiDirty = true;
        }
      }
    }

    this.buffer.push({ recvTime: now, snap });
    while (this.buffer.length > 24) this.buffer.shift();

    const sec = Math.floor(snap.clockTicks / TICK_RATE);
    const me = this.localMember();
    const mySnap = me?.playerId != null ? snap.players.find((p) => p.id === me.playerId) : null;
    const hasActiveFx = mySnap ? getPrimaryPlayerEffect(mySnap) !== null : false;
    if (
      sec !== this.lastClockSec ||
      snap.phase !== this.lastPhase ||
      snap.players.length !== this.renderState.players.length ||
      (hasActiveFx && snap.tick % 4 === 0) ||
      uiDirty
    ) {
      this.lastClockSec = sec;
      this.lastPhase = snap.phase;
      this.emitUi(snap);
    }
  }

  private frame = (now: number): void => {
    if (!this.running) return;
    const realDt = Math.min(0.1, Math.max(0, (now - this.lastFrame) / 1000));
    this.lastFrame = now;

    let timeScale = 1;
    if (this.slowmo > 0) {
      this.slowmo -= realDt;
      const t = Math.max(0, this.slowmo) / 0.5;
      timeScale = t > 0.85 ? 0.06 : 1 - 0.75 * Math.min(1, t / 0.85);
    }

    this.interpolate(now - INTERP_DELAY_MS);
    this.syncZeroPrev();

    const me = this.localMember();
    this.renderer.render({
      state: this.renderState,
      stadium: this.stadium,
      prev: this.zeroPrev,
      alpha: 1,
      localPlayerId: me?.playerId ?? null,
      dt: realDt,
      gameDt: realDt * timeScale,
    });

    this.raf = requestAnimationFrame(this.frame);
  };

  private interpolate(targetTime: number): void {
    const buf = this.buffer;
    if (buf.length === 0) return;

    if (buf.length === 1 || targetTime <= buf[0].recvTime) {
      this.applySnapshotToRenderState(buf[0].snap, buf[0].snap, 0);
      return;
    }

    const last = buf[buf.length - 1];
    if (targetTime >= last.recvTime) {
      const extraTicks = Math.min(1.5, ((targetTime - last.recvTime) / 1000) * TICK_RATE);
      this.applySnapshotToRenderState(last.snap, last.snap, 0, extraTicks);
      return;
    }

    for (let i = 0; i < buf.length - 1; i++) {
      const a = buf[i];
      const b = buf[i + 1];
      if (targetTime >= a.recvTime && targetTime <= b.recvTime) {
        const span = Math.max(1, b.recvTime - a.recvTime);
        const t = (targetTime - a.recvTime) / span;
        this.applySnapshotToRenderState(a.snap, b.snap, t);
        if (i > 2) buf.splice(0, i - 1);
        return;
      }
    }
  }

  private applySnapshotToRenderState(a: WorldSnapshot, b: WorldSnapshot, t = 1, extraTicks = 0): void {
    const s = this.renderState;
    const ball = s.ball;
    const bx = a.ball.x + (b.ball.x - a.ball.x) * t + b.ball.vx * extraTicks;
    const by = a.ball.y + (b.ball.y - a.ball.y) * t + b.ball.vy * extraTicks;
    ball.x = bx;
    ball.y = by;
    ball.vx = b.ball.vx;
    ball.vy = b.ball.vy;
    ball.radius = this.stadium.ball.radius;

    const aMap = new Map(a.players.map((p) => [p.id, p]));
    const nextPlayers: PlayerState[] = [];
    for (const bp of b.players) {
      const ap = aMap.get(bp.id) ?? bp;
      const px = ap.x + (bp.x - ap.x) * t + bp.vx * extraTicks;
      const py = ap.y + (bp.y - ap.y) * t + bp.vy * extraTicks;
      const existing = s.players.find((ep) => ep.id === bp.id);
      const disc = existing?.disc ?? makeDisc({
        radius: this.stadium.player.radius,
        invMass: this.stadium.player.invMass,
        damping: this.stadium.player.damping,
        bCoef: this.stadium.player.bCoef,
        group: CollisionGroup.PLAYER,
      });
      disc.x = px;
      disc.y = py;
      disc.vx = bp.vx;
      disc.vy = bp.vy;
      disc.radius = this.stadium.player.radius;

      nextPlayers.push({
        id: bp.id,
        name: bp.name,
        avatar: bp.avatar,
        pattern: bp.pattern,
        team: bp.team,
        isBot: bp.isBot,
        disc,
        input: EMPTY_INPUT,
        kicking: bp.kicking,
        kickArmed: bp.kickArmed,
        powerArmed: true,
        heldPower: bp.heldPower ?? null,
        overchargeTicks: bp.overchargeTicks ?? 0,
        phaseTicks: bp.phaseTicks ?? 0,
        curveTicks: bp.curveTicks ?? 0,
        turboTicks: bp.turboTicks ?? 0,
        dashTicks: bp.dashTicks ?? 0,
        lastMoveX: bp.team === 'red' ? 1 : -1,
        lastMoveY: 0,
        lastLateralSign: bp.lastLateralSign ?? 1,
      });
    }
    s.players = nextPlayers;
    s.orbs = b.orbs ?? [];
    s.ballFreezeTicks = b.ballFreezeTicks ?? 0;
    s.ballSpin = b.ballSpin ?? 0;
    s.ballSuperTicks = b.ballSuperTicks ?? 0;
    s.settings.gameMode = this.room.settings.gameMode ?? 'classic';
    s.score = b.score;
    s.phase = b.phase;
    s.clockTicks = b.clockTicks;
    s.overtime = b.overtime;
    s.kickoffTeam = b.kickoffTeam;
    s.winner = b.winner;
    s.stats = b.stats;
  }

  private syncZeroPrev(): void {
    const s = this.renderState;
    this.zeroPrev.bx = s.ball.x;
    this.zeroPrev.by = s.ball.y;
    for (const p of s.players) {
      const e = this.zeroPrev.players.get(p.id);
      if (e) {
        e.x = p.disc.x;
        e.y = p.disc.y;
      } else {
        this.zeroPrev.players.set(p.id, { x: p.disc.x, y: p.disc.y });
      }
    }
  }

  private pan(x: number): number {
    const cam = this.renderer.camera;
    return Math.max(-0.8, Math.min(0.8, ((x - cam.x) * cam.zoom) / (window.innerWidth / 2)));
  }

  private playSound(e: GameEvent): void {
    const me = this.localMember();
    const myTeam: Team | null = me && me.slot !== 'spec' ? me.slot : null;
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
        if (me?.playerId === e.playerId) audio.freezeMiss(this.pan(e.x));
        break;
      case 'goal': audio.goal(myTeam ? e.team === myTeam : true); break;
      case 'kickoff': audio.whistle(1, e.first); break;
      case 'overtime': audio.whistle(2); break;
      case 'end': audio.whistle(3); break;
      default: break;
    }
  }

  private emitUi(snap?: WorldSnapshot): void {
    const latest = snap ?? (this.buffer.length ? this.buffer[this.buffer.length - 1].snap : null);
    const me = this.localMember();
    const humanTeam: Team | null = me && me.slot !== 'spec' ? me.slot : null;
    const lastGoal = this.goals.length ? this.goals[this.goals.length - 1] : null;
    const mySnap =
      latest && me?.playerId != null ? latest.players.find((p) => p.id === me.playerId) ?? null : null;

    this.ui = {
      score: latest ? { ...latest.score } : { red: 0, blue: 0 },
      clock: latest ? latest.clockTicks / TICK_RATE : 0,
      timeLimit: this.room.settings.timeLimit,
      scoreLimit: this.room.settings.scoreLimit,
      gameMode: this.room.settings.gameMode ?? 'classic',
      localHeldPower: mySnap?.heldPower ?? null,
      localActiveEffect: mySnap ? getPrimaryPlayerEffect(mySnap) : null,
      phase: latest ? latest.phase : 'kickoff',
      overtime: latest ? latest.overtime : false,
      paused: this.menuOpen,
      winner: latest ? latest.winner : null,
      humanTeam,
      stats: latest
        ? { possessionTicks: { ...latest.stats.possessionTicks }, shots: { ...latest.stats.shots } }
        : { possessionTicks: { red: 0, blue: 0 }, shots: { red: 0, blue: 0 } },
      ping: this.net.state.ping,
      cameraMode: this.renderer.camera.mode,
      cameraSeq: this.cameraSeq,
      goals: [...this.goals],
      goalSeq: this.goalSeq,
      lastGoal,
      kickoffTeam: latest ? latest.kickoffTeam : 'red',
      players: (latest?.players ?? []).map((p) => ({
        id: p.id,
        name: p.name,
        team: p.team,
        avatar: p.avatar,
        isBot: p.isBot,
      })),
    };
    this.listeners.forEach((fn) => fn(this.ui));
  }
}
