import type { PlayerProfile } from '@shared/game/types';
import { STADIUM_DEFS, type StadiumDef, type StadiumId } from '@shared/game/stadiums';
import { audio } from '../audio/AudioEngine';
import { PATTERNS, TEAM_COLORS } from '../renderer/theme';
import {
  AmbientBackdrop,
  AvatarPreview,
  Field,
  Kbd,
  MuteButton,
  NumberSelector1To10,
  Segmented,
  useMuted,
} from './components';
import { IconBolt, IconGlobe, IconPlay } from './icons';
import { clampAvatar, type MenuSettings } from './storage';

interface Props {
  profile: PlayerProfile;
  settings: MenuSettings;
  onProfile: (p: PlayerProfile) => void;
  onSettings: (s: MenuSettings) => void;
  onPlay: () => void;
  onOnline: () => void;
}

const AVATAR_PRESETS = ['10', '07', '09', '01', '11', '23', 'PL', '99'];

export function MainMenu({ profile, settings, onProfile, onSettings, onPlay, onOnline }: Props) {
  const [muted, toggleMute] = useMuted();
  const set = <K extends keyof MenuSettings>(k: K, v: MenuSettings[K]) => onSettings({ ...settings, [k]: v });
  const minutes = Math.max(1, Math.min(10, Math.round(settings.timeLimit / 60)));

  return (
    <div className="relative h-dvh w-screen overflow-y-auto" onPointerDown={() => audio.unlock()}>
      <AmbientBackdrop />

      <div className="mx-auto flex min-h-full max-w-5xl flex-col justify-between gap-6 px-4 py-6 sm:px-6 sm:py-8">
        {/* Top Bar */}
        <header className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-white/12 bg-white/[0.05] font-display text-sm font-bold tracking-tight text-white">
              SB
            </div>
            <div>
              <div className="font-display text-xl font-bold tracking-tight text-white sm:text-2xl">
                SUPER<span className="text-slate-400">BALL</span>
              </div>
              <div className="text-[11px] font-medium text-slate-400">Esports 2D Arena · 60 Hz Physics</div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                audio.unlock();
                audio.ui();
                onOnline();
              }}
              className="inline-flex items-center gap-2 rounded-xl bg-white px-3.5 py-2 text-xs font-bold text-slate-950 transition hover:bg-slate-100 sm:px-4 sm:py-2.5 sm:text-sm"
            >
              <IconGlobe size={15} />
              <span>Multiplayer Online</span>
            </button>
            <MuteButton muted={muted} onToggle={toggleMute} />
          </div>
        </header>

        {/* Main Content Grid */}
        <main className="grid items-start gap-5 lg:grid-cols-[1fr_1.45fr]">
          {/* Left: Player Customization */}
          <section className="glass space-y-4 rounded-2xl p-5">
            <div className="border-b border-white/[0.06] pb-3">
              <h2 className="font-display text-base font-bold text-white">Profil zawodnika</h2>
              <p className="text-xs text-slate-400">Zapisywany automatycznie dla gier lokalnych i online.</p>
            </div>

            <div className="flex items-center gap-4">
              <div className="surface-subtle rounded-2xl p-2">
                <AvatarPreview team={settings.team} pattern={profile.pattern} avatar={profile.avatar} size={76} />
              </div>
              <div className="min-w-0 flex-1 space-y-2.5">
                <div>
                  <label className="mb-1 block text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                    Nick
                  </label>
                  <input
                    value={profile.name}
                    maxLength={16}
                    onChange={(e) => onProfile({ ...profile, name: e.target.value })}
                    placeholder="Player"
                    className="surface-subtle w-full rounded-xl px-3 py-2 text-sm font-semibold text-white outline-none transition focus:border-white/25"
                  />
                </div>
                <div className="flex items-center gap-2">
                  <div>
                    <label className="mb-1 block text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                      Numer / Tag
                    </label>
                    <input
                      value={profile.avatar}
                      onChange={(e) => onProfile({ ...profile, avatar: clampAvatar(e.target.value) })}
                      placeholder="10"
                      className="surface-subtle w-20 rounded-xl px-2.5 py-1.5 text-center text-sm font-bold text-white outline-none transition focus:border-white/25"
                    />
                  </div>
                  <div className="flex-1">
                    <label className="mb-1 block text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                      Drużyna
                    </label>
                    <div className="grid grid-cols-2 gap-1.5">
                      {(['red', 'blue'] as const).map((t) => (
                        <button
                          key={t}
                          type="button"
                          onClick={() => set('team', t)}
                          className={`rounded-xl py-1.5 text-xs font-bold transition ${
                            settings.team === t
                              ? 'text-white ring-2 ring-white/80'
                              : 'text-white/75 opacity-60 hover:opacity-90'
                          }`}
                          style={{ background: TEAM_COLORS[t].main }}
                        >
                          {t === 'red' ? 'Red' : 'Blue'}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <Field label="Szybki wybór numeru">
              <div className="grid grid-cols-8 gap-1.5">
                {AVATAR_PRESETS.map((a) => (
                  <button
                    key={a}
                    type="button"
                    onClick={() => onProfile({ ...profile, avatar: a })}
                    className={`h-8 rounded-lg text-xs font-bold tabular transition ${
                      profile.avatar === a
                        ? 'bg-white text-slate-950'
                        : 'surface-subtle text-slate-300 hover:bg-white/[0.08] hover:text-white'
                    }`}
                  >
                    {a}
                  </button>
                ))}
              </div>
            </Field>

            <Field label="Wzór koszulki">
              <Segmented
                value={profile.pattern}
                onChange={(v) => onProfile({ ...profile, pattern: v })}
                options={PATTERNS.map((p) => ({ value: p.id, label: p.label }))}
              />
            </Field>
          </section>

          {/* Right: Match Configuration */}
          <section className="glass space-y-4 rounded-2xl p-5">
            <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-white/[0.06] pb-3">
              <div>
                <h2 className="font-display text-base font-bold text-white">Szybki mecz z botami</h2>
                <p className="text-xs text-slate-400">{STADIUM_DEFS[settings.stadium].description}</p>
              </div>
            </div>

            <Field label="Tryb rozgrywki" hint={settings.gameMode === 'powers' ? 'Orby na murawie co 15s' : 'Czysta fizyka HaxBalla'}>
              <Segmented
                value={settings.gameMode}
                onChange={(v) => set('gameMode', v)}
                options={[
                  { value: 'classic', label: 'Klasyczny' },
                  {
                    value: 'powers',
                    label: (
                      <span className="inline-flex items-center gap-1.5">
                        <IconBolt size={13} className={settings.gameMode === 'powers' ? 'text-amber-500' : 'text-amber-400'} />
                        <span>Supermoce</span>
                      </span>
                    ),
                  },
                ]}
              />
            </Field>

            <Field label="Stadion">
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {(Object.values(STADIUM_DEFS) as StadiumDef[]).map((s) => (
                  <StadiumCard
                    key={s.id}
                    def={s}
                    active={settings.stadium === s.id}
                    onClick={() => {
                      audio.ui();
                      set('stadium', s.id as StadiumId);
                    }}
                  />
                ))}
              </div>
            </Field>

            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Skład drużyn">
                <Segmented
                  value={settings.teamSize}
                  onChange={(v) => set('teamSize', v)}
                  options={[1, 2, 3, 4, 5].map((n) => ({ value: n, label: `${n}v${n}` }))}
                />
              </Field>
              <Field label="Poziom botów">
                <Segmented
                  value={settings.difficulty}
                  onChange={(v) => set('difficulty', v)}
                  options={[
                    { value: 'easy', label: 'Łatwy' },
                    { value: 'normal', label: 'Normal' },
                    { value: 'hard', label: 'Trudny' },
                  ]}
                />
              </Field>
            </div>

            <Field label="Limit goli (1–10)" hint={`${settings.scoreLimit} ${settings.scoreLimit === 1 ? 'gol' : 'goli'}`}>
              <NumberSelector1To10
                value={settings.scoreLimit}
                onChange={(v) => set('scoreLimit', v)}
              />
            </Field>

            <Field label="Limit czasu (1–10 min)" hint="remis = Golden Goal">
              <NumberSelector1To10
                value={minutes}
                suffix="m"
                onChange={(v) => set('timeLimit', v * 60)}
              />
            </Field>

            <div className="grid gap-2.5 pt-1 sm:grid-cols-[1.4fr_1fr]">
              <button
                type="button"
                onClick={() => {
                  audio.unlock();
                  onPlay();
                }}
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-white px-6 py-3.5 font-display text-base font-bold text-slate-950 transition hover:bg-slate-100 active:scale-[0.99]"
              >
                <IconPlay size={15} />
                <span>Rozpocznij mecz</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  audio.unlock();
                  audio.ui();
                  onOnline();
                }}
                className="inline-flex items-center justify-center gap-2 rounded-xl border border-white/12 bg-white/[0.06] px-5 py-3.5 font-display text-sm font-bold text-white transition hover:bg-white/12 active:scale-[0.99]"
              >
                <IconGlobe size={15} />
                <span>Lobby Online</span>
              </button>
            </div>
          </section>
        </main>

        {/* Controls Footer */}
        <footer className="flex flex-wrap items-center justify-center gap-x-5 gap-y-2 text-xs text-slate-400">
          <span className="flex items-center gap-1.5">
            <Kbd>WASD</Kbd> / <Kbd>Strzałki</Kbd> ruch
          </span>
          <span className="flex items-center gap-1.5">
            <Kbd>Spacja</Kbd> <Kbd>X</Kbd> <Kbd>Shift</Kbd> strzał
          </span>
          <span className="flex items-center gap-1.5">
            <Kbd>E</Kbd> / <Kbd>C</Kbd> / <Kbd>PPM</Kbd> moc
          </span>
          <span className="flex items-center gap-1.5">
            <Kbd>1</Kbd> <Kbd>2</Kbd> <Kbd>3</Kbd> kamera
          </span>
          <span className="flex items-center gap-1.5">
            <Kbd>Enter</Kbd> czat
          </span>
          <span className="flex items-center gap-1.5">
            <Kbd>Esc</Kbd> składy / menu
          </span>
          <span className="flex items-center gap-1.5">
            <Kbd>M</Kbd> dźwięk
          </span>
        </footer>
      </div>
    </div>
  );
}

function StadiumCard({ def, active, onClick }: { def: StadiumDef; active: boolean; onClick: () => void }) {
  const vbW = def.boundsX * 2 + 40;
  const vbH = def.boundsY * 2 + 40;
  const apronRx =
    def.cornerRadius > 0
      ? def.cornerRadius + Math.min(def.boundsX - def.width, def.boundsY - def.height)
      : 22;
  return (
    <button
      type="button"
      onClick={onClick}
      className={`rounded-xl p-2 text-left transition ${
        active
          ? 'bg-white/[0.11] ring-2 ring-white/75'
          : 'surface-subtle hover:bg-white/[0.06]'
      }`}
    >
      <svg viewBox={`${-vbW / 2} ${-vbH / 2} ${vbW} ${vbH}`} className="h-14 w-full rounded-md sm:h-16">
        <rect
          x={-def.boundsX}
          y={-def.boundsY}
          width={def.boundsX * 2}
          height={def.boundsY * 2}
          rx={apronRx}
          fill="#143a2a"
        />
        <rect
          x={-def.width}
          y={-def.height}
          width={def.width * 2}
          height={def.height * 2}
          rx={def.cornerRadius}
          fill="#1d5f43"
          stroke="rgba(255,255,255,.65)"
          strokeWidth={6}
        />
        <line x1={0} y1={-def.height} x2={0} y2={def.height} stroke="rgba(255,255,255,.65)" strokeWidth={6} />
        <circle r={def.centerRadius} fill="none" stroke="rgba(255,255,255,.65)" strokeWidth={6} />
        <rect
          x={-def.width - def.goalDepth}
          y={-def.goalHalf}
          width={def.goalDepth}
          height={def.goalHalf * 2}
          rx={def.goalCornerRadius}
          fill={TEAM_COLORS.red.main}
          opacity={0.88}
        />
        <rect
          x={def.width}
          y={-def.goalHalf}
          width={def.goalDepth}
          height={def.goalHalf * 2}
          rx={def.goalCornerRadius}
          fill={TEAM_COLORS.blue.main}
          opacity={0.88}
        />
      </svg>
      <div className="mt-1 flex items-baseline justify-between gap-1 px-0.5">
        <span className="truncate text-xs font-bold text-white">{def.name}</span>
        <span className="shrink-0 text-[10px] font-medium text-slate-400 tabular">
          {def.width * 2}×{def.height * 2}
        </span>
      </div>
    </button>
  );
}
