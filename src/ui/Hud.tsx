import type { ReactNode } from 'react';
import { POWER_META, type ActivePlayerEffect, type PowerType } from '@shared/game/superpowers';
import { computePossessionPct, type GoalRecord, type Team } from '@shared/game/types';
import type { RoomMember, RoomSlot } from '@shared/network/protocol';
import type { UiSnapshot } from '../engine/LocalGame';
import { CAMERA_MODE_LABELS, type CameraMode } from '../renderer/Camera';
import { TEAM_COLORS } from '../renderer/theme';
import { CameraModePicker, Kbd, MuteButton } from './components';
import { IconBall, IconCamera, IconClose, IconLink, IconRefresh, PowerSvgIcon } from './icons';
import { RosterBoard } from './RosterBoard';

export function formatClock(ui: Pick<UiSnapshot, 'clock' | 'timeLimit' | 'overtime'>): string {
  const fmt = (s: number) => {
    const t = Math.max(0, Math.floor(s));
    return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
  };
  if (ui.timeLimit <= 0) return fmt(ui.clock);
  if (ui.overtime) return `+${fmt(ui.clock - ui.timeLimit)}`;
  return fmt(ui.timeLimit - ui.clock);
}

function TeamScorePill({ team, score, side }: { team: Team; score: number; side: 'left' | 'right' }) {
  const c = TEAM_COLORS[team];
  return (
    <div className={`flex items-center gap-2.5 ${side === 'right' ? 'flex-row-reverse' : ''}`}>
      <span className="hidden text-[11px] font-bold uppercase tracking-[0.16em] text-slate-300 sm:inline">
        {team === 'red' ? 'Red' : 'Blue'}
      </span>
      <span
        className="grid h-8 min-w-10 place-items-center rounded-lg px-2 font-display text-xl font-bold text-white tabular sm:h-9 sm:min-w-11 sm:text-2xl"
        style={{ background: c.main }}
      >
        {score}
      </span>
    </div>
  );
}

export function PingBadge({ ping }: { ping: number }) {
  const dot =
    ping < 50
      ? 'bg-emerald-400'
      : ping < 100
        ? 'bg-amber-400'
        : 'bg-rose-400';
  return (
    <div className="glass flex h-9 items-center gap-1.5 rounded-xl px-2.5 text-[11px] font-semibold text-slate-300 tabular sm:h-10">
      <span className={`h-2 w-2 rounded-full ${dot}`} />
      <span>{ping > 0 ? `${ping} ms` : '— ms'}</span>
    </div>
  );
}

export function Hud({ ui }: { ui: UiSnapshot }) {
  const lowTime = ui.timeLimit > 0 && !ui.overtime && ui.timeLimit - ui.clock <= 10 && ui.phase === 'playing';
  return (
    <div className="pointer-events-none absolute inset-x-0 top-2.5 z-10 flex items-center justify-center px-16 sm:top-3 sm:px-28">
      <div className="glass flex items-center gap-3 rounded-2xl px-3 py-1.5 sm:gap-4 sm:px-4">
        <TeamScorePill team="red" score={ui.score.red} side="left" />
        <div className="flex min-w-20 flex-col items-center sm:min-w-24">
          <span
            className={`font-display text-lg font-bold tabular leading-none sm:text-xl ${
              lowTime ? 'text-amber-300' : 'text-white'
            }`}
          >
            {formatClock(ui)}
          </span>
          <span className="mt-0.5 text-[9px] font-semibold uppercase tracking-[0.15em] text-slate-400 sm:text-[10px]">
            {ui.overtime ? (
              <span className="text-amber-300">Golden Goal</span>
            ) : ui.scoreLimit > 0 ? (
              `do ${ui.scoreLimit} goli`
            ) : (
              'bez limitu'
            )}
          </span>
        </div>
        <TeamScorePill team="blue" score={ui.score.blue} side="right" />
      </div>
    </div>
  );
}

/**
 * Clean Esports broadcast typographic GOAL banner (pure SVG + crisp typography, zero emojis).
 */
export function GoalBanner({ goal, seq }: { goal: GoalRecord; seq: number }) {
  const c = TEAM_COLORS[goal.team];
  const teamLabel = goal.team === 'red' ? 'RED TEAM' : 'BLUE TEAM';
  return (
    <div key={seq} className="pointer-events-none absolute inset-x-0 top-20 z-10 flex justify-center px-4 sm:top-24">
      <div
        className="animate-goal-banner glass relative flex w-[min(92vw,460px)] items-center gap-4 overflow-hidden rounded-2xl px-5 py-4"
        style={{ borderColor: `${c.main}66`, boxShadow: `0 24px 60px -18px ${c.glow}` }}
      >
        <div className="absolute inset-y-0 left-0 w-1.5" style={{ background: c.main }} />
        <div
          className="grid h-12 w-12 shrink-0 place-items-center rounded-xl text-white"
          style={{ background: `${c.main}28`, color: c.light }}
        >
          <IconBall size={24} />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10px] font-bold uppercase tracking-[0.22em]" style={{ color: c.light }}>
              {teamLabel}
            </span>
            <span className="text-xs font-semibold text-slate-400 tabular">
              {formatClock({ clock: goal.time, timeLimit: 0, overtime: false })}
            </span>
          </div>
          <div className="font-display text-3xl font-bold tracking-tight text-white sm:text-4xl">GOAL</div>
          <div className="mt-0.5 flex items-center gap-2 truncate text-xs font-semibold text-slate-200 sm:text-sm">
            <span className="truncate">{goal.scorerName}</span>
            {goal.ownGoal && (
              <span className="shrink-0 rounded border border-amber-400/35 bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-amber-300">
                Samobój
              </span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

export function CameraToast({ mode, seq }: { mode: CameraMode; seq: number }) {
  return (
    <div key={seq} className="pointer-events-none absolute bottom-4 right-4 z-10">
      <div className="glass animate-fade-up flex items-center gap-2 rounded-xl px-3 py-1.5 text-xs font-semibold text-slate-200">
        <IconCamera size={14} className="text-slate-400" />
        <span>
          Kamera: <strong className="text-white">{mode} – {CAMERA_MODE_LABELS[mode]}</strong>
        </span>
      </div>
    </div>
  );
}

export function KickoffHint({ team, hasPowerHud = false }: { team: Team; hasPowerHud?: boolean }) {
  const c = TEAM_COLORS[team];
  return (
    <div
      className={`pointer-events-none absolute inset-x-0 z-10 flex justify-center px-4 ${
        hasPowerHud ? 'bottom-20' : 'bottom-14'
      }`}
    >
      <div className="glass animate-fade-up rounded-full px-3.5 py-1 text-xs font-semibold text-slate-300">
        Rozpoczęcie: <span style={{ color: c.light }}>{team === 'red' ? 'Red' : 'Blue'}</span>
      </div>
    </div>
  );
}

/**
 * Compact bottom HUD slot displaying the player's currently held superpower
 * (or active timed effect) in Superpowers mode.
 */
export function PowerHudSlot({
  held,
  active,
}: {
  held: PowerType | null;
  active: ActivePlayerEffect | null;
}) {
  const displayPower = held ?? active?.type ?? null;
  const meta = displayPower ? POWER_META[displayPower] : null;
  const isOnlyActive = !held && !!active;

  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-3.5 z-10 flex justify-center px-4 sm:bottom-4">
      {meta ? (
        <div
          className="glass relative flex items-center gap-3 overflow-hidden rounded-2xl px-3.5 py-2"
          style={{ borderColor: `${meta.color}55` }}
        >
          {active && (
            <div
              className="absolute inset-x-0 bottom-0 h-0.5 origin-left"
              style={{
                background: meta.color,
                transform: `scaleX(${Math.max(0, Math.min(1, active.progress))})`,
              }}
            />
          )}
          <div
            className="grid h-9 w-9 shrink-0 place-items-center rounded-xl"
            style={{ background: `${meta.color}22`, color: meta.color }}
          >
            <PowerSvgIcon power={meta.id} size={19} />
          </div>
          <div className="min-w-0 pr-1">
            <div className="flex items-center gap-2">
              <span className="font-display text-sm font-bold leading-none text-white">{meta.name}</span>
              <span className="text-[11px] font-medium text-slate-400">{meta.subtitle}</span>
            </div>
            <div className="mt-1 text-[10px] font-semibold uppercase tracking-wider" style={{ color: meta.color }}>
              {isOnlyActive ? 'Aktywna moc' : 'Gotowa do użycia'}
            </div>
          </div>
          {held && (
            <div className="flex items-center gap-1 pl-1">
              <Kbd>E</Kbd>
            </div>
          )}
        </div>
      ) : (
        <div className="surface-subtle flex items-center gap-2.5 rounded-2xl px-3.5 py-2 opacity-70 backdrop-blur-sm">
          <div className="grid h-8 w-8 place-items-center rounded-xl border border-dashed border-white/15 text-slate-500">
            <span className="h-2 w-2 rounded-full bg-white/15" />
          </div>
          <div className="pr-1">
            <div className="text-xs font-semibold text-slate-400">Pusty slot mocy</div>
            <div className="text-[10px] text-slate-500">Zbierz orb na murawie</div>
          </div>
          <Kbd>E</Kbd>
        </div>
      )}
    </div>
  );
}

function Modal({ children, maxWidth = 'max-w-lg' }: { children: ReactNode; maxWidth?: string }) {
  return (
    <div className="absolute inset-0 z-30 grid place-items-center bg-black/60 p-3 backdrop-blur-sm sm:p-5">
      <div className={`glass animate-fade-up max-h-[92dvh] w-full ${maxWidth} overflow-y-auto rounded-2xl p-5 sm:p-6`}>
        {children}
      </div>
    </div>
  );
}

const btnBase =
  'inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-xs sm:text-sm font-bold transition active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-45';

/**
 * Live Escape Overlay during a match:
 * - Host gets full live Red / Spectators / Blue team management (spawning/removing discs mid-match).
 * - Guests / Local players see current lineups, audio mute & camera 1-3 selector, and exit actions.
 */
export function MatchEscapeOverlay({
  title = 'Panel meczu',
  members,
  myId,
  isHost,
  isOnline,
  muted,
  cameraMode,
  onToggleMute,
  onCameraMode,
  onResume,
  onMoveMember,
  onAddBot,
  onRemoveBot,
  onCopyLink,
  onRestart,
  onLobby,
  onExit,
}: {
  title?: string;
  members: RoomMember[];
  myId: string | null;
  isHost: boolean;
  isOnline: boolean;
  muted: boolean;
  cameraMode: CameraMode;
  onToggleMute: () => void;
  onCameraMode: (m: CameraMode) => void;
  onResume: () => void;
  onMoveMember?: (targetId: string, slot: RoomSlot) => void;
  onAddBot?: (team: Team) => void;
  onRemoveBot?: (targetId: string) => void;
  onCopyLink?: () => void;
  onRestart?: () => void;
  onLobby?: () => void;
  onExit: () => void;
}) {
  return (
    <Modal maxWidth="max-w-4xl">
      {/* Header */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.07] pb-3">
        <div>
          <h2 className="font-display text-lg font-bold text-white sm:text-xl">{title}</h2>
          <p className="text-xs text-slate-400">
            {isOnline
              ? isHost
                ? 'Zarządzaj składami na żywo — przeniesienie widza od razu tworzy go na boisku.'
                : 'Aktualne składy drużyn oraz ustawienia lokalne (Esc = zamknij).'
              : 'Gra wstrzymana (Esc = wznów).'}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {onCopyLink && (
            <button
              type="button"
              onClick={onCopyLink}
              className={`${btnBase} border border-white/10 bg-white/[0.06] text-slate-100 hover:bg-white/12`}
            >
              <IconLink size={15} />
              <span>Kopiuj link</span>
            </button>
          )}
          <MuteButton muted={muted} onToggle={onToggleMute} />
          <button
            type="button"
            onClick={onResume}
            title="Zamknij (Esc)"
            className="glass grid h-9 w-9 place-items-center rounded-xl text-slate-300 transition hover:text-white sm:h-10 sm:w-10"
          >
            <IconClose size={17} />
          </button>
        </div>
      </div>

      {/* Live Roster */}
      <RosterBoard
        members={members}
        myId={myId}
        isHost={isHost && isOnline}
        allowSelfJoin={false}
        compact
        onMove={onMoveMember}
        onAddBot={onAddBot}
        onRemoveBot={onRemoveBot}
      />

      {/* Camera + Match Actions Footer */}
      <div className="mt-4 grid items-end gap-4 border-t border-white/[0.07] pt-4 sm:grid-cols-[1fr_auto]">
        <CameraModePicker mode={cameraMode} onChange={onCameraMode} />

        <div className="flex flex-wrap items-center justify-end gap-2">
          <button type="button" onClick={onResume} className={`${btnBase} bg-white text-slate-950 hover:bg-slate-100`}>
            Wróć do meczu
          </button>
          {onRestart && (!isOnline || isHost) && (
            <button
              type="button"
              onClick={onRestart}
              className={`${btnBase} border border-white/10 bg-white/[0.06] text-white hover:bg-white/12`}
            >
              <IconRefresh size={14} />
              <span>{isOnline ? 'Restart' : 'Od nowa'}</span>
            </button>
          )}
          {onLobby && isOnline && isHost && (
            <button
              type="button"
              onClick={onLobby}
              className={`${btnBase} border border-white/10 bg-white/[0.06] text-white hover:bg-white/12`}
            >
              Lobby pokoju
            </button>
          )}
          <button
            type="button"
            onClick={onExit}
            className={`${btnBase} border border-rose-400/25 bg-rose-500/15 text-rose-200 hover:bg-rose-500/25`}
          >
            {isOnline ? 'Opuść pokój' : 'Menu główne'}
          </button>
        </div>
      </div>
    </Modal>
  );
}

export function EndScreen({
  ui,
  onRestart,
  onExit,
  exitLabel = 'Powrót do lobby',
  canRematch = true,
}: {
  ui: UiSnapshot;
  onRestart: () => void;
  onExit: () => void;
  exitLabel?: string;
  canRematch?: boolean;
}) {
  const isSpec = ui.humanTeam === null;
  const won = !isSpec && ui.winner === ui.humanTeam;
  const c = ui.winner ? TEAM_COLORS[ui.winner] : TEAM_COLORS.red;

  const headline = !ui.winner
    ? 'Remis'
    : isSpec
      ? `Wygrywa ${ui.winner === 'red' ? 'Red' : 'Blue'}`
      : won
        ? 'Zwycięstwo'
        : 'Porażka';

  const possession = computePossessionPct(ui.stats.possessionTicks);
  const shotsRed = ui.stats.shots.red;
  const shotsBlue = ui.stats.shots.blue;
  const totalShots = shotsRed + shotsBlue;
  const shotsRedPct = totalShots > 0 ? Math.round((shotsRed / totalShots) * 100) : 50;

  return (
    <Modal maxWidth="max-w-lg">
      {/* Score Header */}
      <div className="text-center">
        <div className="text-[10px] font-bold uppercase tracking-[0.22em] text-slate-400">Podsumowanie meczu</div>
        <h2
          className="mt-1 font-display text-3xl font-bold sm:text-4xl"
          style={{ color: !ui.winner ? '#cbd5e1' : isSpec || won ? c.light : '#cbd5e1' }}
        >
          {headline}
        </h2>
        <div className="mt-3 flex items-center justify-center gap-5 font-display text-4xl font-bold tabular sm:text-5xl">
          <div className="flex items-center gap-2.5">
            <span className="text-xs font-bold uppercase tracking-widest text-slate-400">Red</span>
            <span style={{ color: TEAM_COLORS.red.main }}>{ui.score.red}</span>
          </div>
          <span className="text-2xl text-slate-600">:</span>
          <div className="flex items-center gap-2.5">
            <span style={{ color: TEAM_COLORS.blue.main }}>{ui.score.blue}</span>
            <span className="text-xs font-bold uppercase tracking-widest text-slate-400">Blue</span>
          </div>
        </div>
      </div>

      {/* Match Stats: Possession & Shots */}
      <div className="surface-subtle mt-5 space-y-3.5 rounded-2xl p-4">
        <div>
          <div className="mb-1.5 flex items-center justify-between text-xs font-bold tabular">
            <span style={{ color: TEAM_COLORS.red.light }}>{possession.red}%</span>
            <span className="text-[10px] font-semibold uppercase tracking-[0.16em] text-slate-400">
              Posiadanie piłki
            </span>
            <span style={{ color: TEAM_COLORS.blue.light }}>{possession.blue}%</span>
          </div>
          <div className="flex h-2 overflow-hidden rounded-full bg-white/10">
            <div
              className="h-full transition-all duration-500"
              style={{ width: `${possession.red}%`, background: TEAM_COLORS.red.main }}
            />
            <div
              className="h-full transition-all duration-500"
              style={{ width: `${possession.blue}%`, background: TEAM_COLORS.blue.main }}
            />
          </div>
        </div>

        <div>
          <div className="mb-1.5 flex items-center justify-between text-xs font-bold tabular">
            <span style={{ color: TEAM_COLORS.red.light }}>{shotsRed}</span>
            <span className="text-[10px] font-semibold uppercase tracking-[0.16em] text-slate-400">Strzały</span>
            <span style={{ color: TEAM_COLORS.blue.light }}>{shotsBlue}</span>
          </div>
          <div className="flex h-2 overflow-hidden rounded-full bg-white/10">
            <div
              className="h-full transition-all duration-500"
              style={{
                width: `${shotsRedPct}%`,
                background: TEAM_COLORS.red.main,
                opacity: totalShots === 0 ? 0.35 : 0.9,
              }}
            />
            <div
              className="h-full transition-all duration-500"
              style={{
                width: `${100 - shotsRedPct}%`,
                background: TEAM_COLORS.blue.main,
                opacity: totalShots === 0 ? 0.35 : 0.9,
              }}
            />
          </div>
        </div>
      </div>

      {/* Scorers List */}
      <div className="mt-4">
        <div className="mb-1.5 px-1 text-[10px] font-semibold uppercase tracking-[0.16em] text-slate-400">
          Strzelcy bramek ({ui.goals.length})
        </div>
        {ui.goals.length > 0 ? (
          <ul className="surface-subtle max-h-36 space-y-1 overflow-y-auto rounded-2xl p-2 text-sm">
            {ui.goals.map((g, i) => (
              <li
                key={i}
                className={`flex items-center justify-between gap-2 rounded-xl bg-white/[0.025] px-2.5 py-1.5 ${
                  g.team === 'blue' ? 'flex-row-reverse' : ''
                }`}
              >
                <div className={`flex min-w-0 items-center gap-2 ${g.team === 'blue' ? 'flex-row-reverse' : ''}`}>
                  <span
                    className="h-2 w-2 shrink-0 rounded-full"
                    style={{ background: TEAM_COLORS[g.team].main }}
                  />
                  <span className="truncate font-semibold text-white">{g.scorerName}</span>
                  {g.ownGoal ? (
                    <span className="shrink-0 rounded border border-amber-400/30 bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-amber-300">
                      Samobój
                    </span>
                  ) : (
                    <IconBall size={13} className="shrink-0 text-slate-400" />
                  )}
                </div>
                <span className="shrink-0 text-xs font-medium text-slate-400 tabular">
                  {formatClock({ clock: g.time, timeLimit: 0, overtime: false })}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <div className="surface-subtle rounded-2xl py-3 text-center text-xs text-slate-500">
            Brak bramek w tym meczu
          </div>
        )}
      </div>

      {/* Actions */}
      <div className="mt-5 grid grid-cols-2 gap-2.5">
        <button
          type="button"
          disabled={!canRematch}
          className={`${btnBase} w-full bg-white text-slate-950 hover:bg-slate-100`}
          onClick={onRestart}
        >
          <IconRefresh size={15} />
          <span>Rematch</span>
        </button>
        <button
          type="button"
          className={`${btnBase} w-full border border-white/10 bg-white/[0.07] text-white hover:bg-white/12`}
          onClick={onExit}
        >
          {exitLabel}
        </button>
      </div>
    </Modal>
  );
}
