import { useCallback, useEffect, useRef, useState } from 'react';
import { STADIUM_DEFS, type StadiumDef, type StadiumId } from '@shared/game/stadiums';
import type { PlayerProfile } from '@shared/game/types';
import {
  MAX_CHAT_LEN,
  MAX_NICK_LEN,
  MAX_PASSWORD_LEN,
  MAX_ROOM_NAME_LEN,
} from '@shared/network/limits';
import type { ChatMessage, RoomStatePayload } from '@shared/network/protocol';
import { audio } from '../audio/AudioEngine';
import type { UiSnapshot } from '../engine/LocalGame';
import { NetClient, type NetState, type PasswordPromptState } from '../network/NetClient';
import { OnlineGame } from '../network/OnlineGame';
import { PATTERNS, TEAM_COLORS } from '../renderer/theme';
import { ChatOverlay } from './ChatOverlay';
import {
  AmbientBackdrop,
  AvatarPreview,
  Field,
  MuteButton,
  NumberSelector1To10,
  Segmented,
  useMuted,
} from './components';
import {
  CameraToast,
  EndScreen,
  GoalBanner,
  Hud,
  KickoffHint,
  MatchEscapeOverlay,
  PingBadge,
  PowerHudSlot,
} from './Hud';
import {
  IconArrowLeft,
  IconBolt,
  IconCheck,
  IconClose,
  IconLink,
  IconLock,
  IconPause,
  IconPlay,
  IconPlus,
  IconRefresh,
  IconUnlock,
  IconUsers,
} from './icons';
import { RosterBoard } from './RosterBoard';
import { buildRoomInviteUrl, clampAvatar, copyTextToClipboard, setRoomCodeInUrl } from './storage';

interface Props {
  profile: PlayerProfile;
  initialRoomCode: string | null;
  onProfile: (p: PlayerProfile) => void;
  onBackToMenu: () => void;
}

export function OnlineView({ profile, initialRoomCode, onProfile, onBackToMenu }: Props) {
  const clientRef = useRef<NetClient | null>(null);
  const [net, setNet] = useState<NetState>({
    status: 'connecting',
    clientId: null,
    ping: 0,
    rooms: [],
    room: null,
    passwordPrompt: null,
    chat: [],
    error: null,
  });
  const [toast, setToast] = useState<string | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 2400);
  }, []);

  useEffect(() => {
    const client = new NetClient(
      { ...profile, name: profile.name.trim() || 'Player' },
      initialRoomCode,
    );
    clientRef.current = client;
    const unsub = client.subscribe(setNet);
    return () => {
      unsub();
      client.destroy();
      clientRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    clientRef.current?.setProfile({ ...profile, name: profile.name.trim() || 'Player' });
  }, [profile]);

  useEffect(() => {
    if (net.room) {
      setRoomCodeInUrl(net.room.code);
    } else if (net.status === 'connected' && !initialRoomCode && !net.passwordPrompt) {
      setRoomCodeInUrl(null);
    }
  }, [net.room, net.status, initialRoomCode, net.passwordPrompt]);

  const copyRoomLink = useCallback(
    async (code: string) => {
      audio.unlock();
      audio.ui();
      const url = buildRoomInviteUrl(code);
      const ok = await copyTextToClipboard(url);
      showToast(ok ? 'Skopiowano link!' : url);
    },
    [showToast],
  );

  const leaveToBrowser = useCallback(() => {
    setRoomCodeInUrl(null);
    clientRef.current?.leaveRoom();
  }, []);

  const exitOnline = useCallback(() => {
    setRoomCodeInUrl(null);
    onBackToMenu();
  }, [onBackToMenu]);

  return (
    <div className="relative h-dvh w-screen overflow-hidden" onPointerDown={() => audio.unlock()}>
      {/* Vector Toast Notification */}
      {toast && (
        <div className="pointer-events-none fixed inset-x-0 top-4 z-50 flex justify-center px-4">
          <div className="glass animate-fade-up flex items-center gap-2 rounded-full border-emerald-400/35 px-4 py-2 text-xs font-bold text-emerald-200 sm:text-sm">
            <IconCheck size={15} className="text-emerald-400" />
            <span>{toast}</span>
          </div>
        </div>
      )}

      {/* Password Verification Modal */}
      {net.passwordPrompt && (
        <PasswordModal
          prompt={net.passwordPrompt}
          onSubmit={(pwd) => clientRef.current?.joinRoom(net.passwordPrompt!.code, pwd)}
          onCancel={() => {
            setRoomCodeInUrl(null);
            clientRef.current?.cancelPasswordPrompt();
          }}
        />
      )}

      {!net.room ? (
        <RoomBrowser
          net={net}
          profile={profile}
          onProfile={onProfile}
          onCreate={(name, password) => clientRef.current?.createRoom(name, password)}
          onJoin={(code) => clientRef.current?.joinRoom(code)}
          onRefresh={() => clientRef.current?.refreshRooms()}
          onReconnect={() => clientRef.current?.connect()}
          onDismissError={() => clientRef.current?.clearError()}
          onBack={exitOnline}
        />
      ) : net.room.mode === 'lobby' ? (
        <RoomLobby
          net={net}
          room={net.room}
          onCopyLink={() => copyRoomLink(net.room!.code)}
          onLeave={leaveToBrowser}
          onDismissError={() => clientRef.current?.clearError()}
          onClient={() => clientRef.current}
        />
      ) : (
        <OnlineMatchScreen
          net={net}
          room={net.room}
          client={clientRef.current!}
          onCopyLink={() => copyRoomLink(net.room!.code)}
          onLeaveRoom={leaveToBrowser}
        />
      )}
    </div>
  );
}

/* ─────────────────────────── PASSWORD MODAL ─────────────────────────── */

function PasswordModal({
  prompt,
  onSubmit,
  onCancel,
}: {
  prompt: PasswordPromptState;
  onSubmit: (password: string) => void;
  onCancel: () => void;
}) {
  const [password, setPassword] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    requestAnimationFrame(() => inputRef.current?.focus());
  }, [prompt.code]);

  const submit = () => {
    if (!password.trim()) return;
    onSubmit(password.trim());
  };

  return (
    <div className="fixed inset-0 z-40 grid place-items-center bg-black/65 p-4 backdrop-blur-sm">
      <div className="glass animate-fade-up w-full max-w-sm rounded-2xl p-5 sm:p-6">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="grid h-9 w-9 place-items-center rounded-xl border border-amber-400/25 bg-amber-400/10 text-amber-300">
              <IconLock size={17} />
            </div>
            <div>
              <h3 className="font-display text-base font-bold text-white">Pokój prywatny</h3>
              <p className="truncate text-xs text-slate-400">{prompt.roomName}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onCancel}
            className="grid h-8 w-8 place-items-center rounded-lg text-slate-400 transition hover:bg-white/10 hover:text-white"
          >
            <IconClose size={15} />
          </button>
        </div>

        <div className="mt-4 space-y-2">
          <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Wpisz hasło pokoju
          </label>
          <input
            ref={inputRef}
            type="password"
            value={password}
            maxLength={MAX_PASSWORD_LEN}
            onChange={(e) => setPassword(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') submit();
              if (e.key === 'Escape') onCancel();
            }}
            placeholder="Hasło…"
            className="surface-subtle w-full rounded-xl px-3.5 py-2.5 text-sm font-medium text-white outline-none transition focus:border-white/30"
          />
          {prompt.error && (
            <p className="rounded-lg border border-rose-400/25 bg-rose-500/15 px-3 py-1.5 text-xs font-medium text-rose-200">
              {prompt.error}
            </p>
          )}
        </div>

        <div className="mt-5 grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="rounded-xl border border-white/10 bg-white/[0.06] py-2.5 text-xs font-bold text-slate-200 transition hover:bg-white/12 sm:text-sm"
          >
            Anuluj
          </button>
          <button
            type="button"
            disabled={!password.trim()}
            onClick={submit}
            className="rounded-xl bg-white py-2.5 text-xs font-bold text-slate-950 transition hover:bg-slate-100 disabled:opacity-40 sm:text-sm"
          >
            Dołącz
          </button>
        </div>
      </div>
    </div>
  );
}

/* ─────────────────────────── ROOM BROWSER ─────────────────────────── */

function RoomBrowser({
  net,
  profile,
  onProfile,
  onCreate,
  onJoin,
  onRefresh,
  onReconnect,
  onDismissError,
  onBack,
}: {
  net: NetState;
  profile: PlayerProfile;
  onProfile: (p: PlayerProfile) => void;
  onCreate: (name: string, password?: string) => void;
  onJoin: (code: string) => void;
  onRefresh: () => void;
  onReconnect: () => void;
  onDismissError: () => void;
  onBack: () => void;
}) {
  const [muted, toggleMute] = useMuted();
  const [roomName, setRoomName] = useState(`Arena ${profile.name || 'Gracza'}`);
  const [isPrivate, setIsPrivate] = useState(false);
  const [password, setPassword] = useState('');

  const handleCreate = () => {
    const cleanPwd = isPrivate ? password.trim() : '';
    onCreate(roomName, cleanPwd || undefined);
  };

  return (
    <div className="relative h-full w-full overflow-y-auto">
      <AmbientBackdrop />
      <div className="relative mx-auto flex min-h-full max-w-5xl flex-col gap-5 px-4 py-6 sm:px-6 sm:py-8">
        {/* Header */}
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onBack}
              className="glass inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-bold text-slate-200 transition hover:text-white"
            >
              <IconArrowLeft size={14} />
              <span>Menu główne</span>
            </button>
            <h1 className="font-display text-xl font-bold text-white sm:text-2xl">Lobby Online</h1>
          </div>

          <div className="flex items-center gap-2">
            {net.status === 'connected' ? (
              <PingBadge ping={net.ping} />
            ) : (
              <span className="glass rounded-xl px-3 py-1.5 text-xs font-semibold text-amber-300">
                {net.status === 'connecting' ? 'Łączenie…' : 'Rozłączono'}
              </span>
            )}
            <MuteButton muted={muted} onToggle={toggleMute} />
          </div>
        </header>

        {net.error && (
          <div className="glass flex items-center justify-between gap-3 rounded-2xl border-rose-400/30 bg-rose-500/15 px-4 py-3 text-xs font-medium text-rose-100 sm:text-sm">
            <span>{net.error}</span>
            <div className="flex items-center gap-2">
              {net.status === 'disconnected' && (
                <button
                  type="button"
                  onClick={onReconnect}
                  className="rounded-lg bg-white px-3 py-1 text-xs font-bold text-slate-950"
                >
                  Połącz ponownie
                </button>
              )}
              <button
                type="button"
                onClick={onDismissError}
                className="grid h-6 w-6 place-items-center rounded text-rose-200 hover:text-white"
              >
                <IconClose size={14} />
              </button>
            </div>
          </div>
        )}

        {/* Compact Profile Strip */}
        <section className="glass flex flex-wrap items-center gap-3 rounded-2xl p-3.5 sm:gap-4 sm:p-4">
          <div className="surface-subtle rounded-xl p-1.5">
            <AvatarPreview team="red" pattern={profile.pattern} avatar={profile.avatar} size={50} />
          </div>
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2.5">
            <input
              value={profile.name}
              maxLength={MAX_NICK_LEN}
              onChange={(e) => onProfile({ ...profile, name: e.target.value })}
              placeholder="Twój nick"
              className="surface-subtle w-36 rounded-xl px-3 py-2 text-sm font-semibold text-white outline-none focus:border-white/25 sm:w-44"
            />
            <input
              value={profile.avatar}
              onChange={(e) => onProfile({ ...profile, avatar: clampAvatar(e.target.value) })}
              placeholder="10"
              title="Numer / Tag (do 2 znaków)"
              className="surface-subtle w-16 rounded-xl px-2 py-2 text-center text-sm font-bold text-white outline-none focus:border-white/25"
            />
            <div className="min-w-48 flex-1">
              <Segmented
                compact
                value={profile.pattern}
                onChange={(v) => onProfile({ ...profile, pattern: v })}
                options={PATTERNS.map((p) => ({ value: p.id, label: p.label }))}
              />
            </div>
          </div>
        </section>

        {/* Create Room + Active Rooms List */}
        <div className="grid flex-1 items-start gap-5 md:grid-cols-[1fr_1.45fr]">
          <section className="glass space-y-4 rounded-2xl p-5">
            <div>
              <h2 className="font-display text-base font-bold text-white">Nowy pokój</h2>
              <p className="text-xs text-slate-400">Utwórz pokój otwarty lub zabezpiecz go własnym hasłem.</p>
            </div>

            <Field label="Nazwa pokoju">
              <input
                value={roomName}
                maxLength={MAX_ROOM_NAME_LEN}
                onChange={(e) => setRoomName(e.target.value)}
                placeholder="Nazwa pokoju"
                className="surface-subtle w-full rounded-xl px-3 py-2 text-sm font-semibold text-white outline-none focus:border-white/25"
              />
            </Field>

            <Field label="Dostęp">
              <Segmented
                value={isPrivate ? 'private' : 'public'}
                onChange={(v) => setIsPrivate(v === 'private')}
                options={[
                  {
                    value: 'public',
                    label: (
                      <span className="inline-flex items-center gap-1.5">
                        <IconUnlock size={13} />
                        <span>Otwarty</span>
                      </span>
                    ),
                  },
                  {
                    value: 'private',
                    label: (
                      <span className="inline-flex items-center gap-1.5">
                        <IconLock size={13} />
                        <span>Pokój prywatny</span>
                      </span>
                    ),
                  },
                ]}
              />
            </Field>

            {isPrivate && (
              <Field label="Hasło pokoju" hint="wymagane przy wejściu">
                <input
                  type="text"
                  value={password}
                  maxLength={MAX_PASSWORD_LEN}
                  onChange={(e) => setPassword(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && (!isPrivate || password.trim())) handleCreate();
                  }}
                  placeholder="Wpisz własne hasło…"
                  className="surface-subtle w-full rounded-xl px-3 py-2 text-sm font-medium text-white outline-none focus:border-white/25"
                />
              </Field>
            )}

            <button
              type="button"
              disabled={net.status !== 'connected' || (isPrivate && !password.trim())}
              onClick={handleCreate}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-white px-5 py-3 font-display text-sm font-bold text-slate-950 transition hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40 sm:text-base"
            >
              <IconPlus size={16} />
              <span>Utwórz pokój</span>
            </button>
          </section>

          {/* Rooms List */}
          <section className="glass flex min-h-80 flex-col rounded-2xl p-5">
            <div className="mb-3.5 flex items-center justify-between gap-2 border-b border-white/[0.06] pb-3">
              <div>
                <h2 className="font-display text-base font-bold text-white">Lista pokoi ({net.rooms.length})</h2>
                <p className="text-xs text-slate-400">Pokoje prywatne są oznaczone ikoną kłódki.</p>
              </div>
              <button
                type="button"
                onClick={onRefresh}
                className="surface-subtle inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold text-slate-200 transition hover:bg-white/10"
              >
                <IconRefresh size={13} />
                <span>Odśwież</span>
              </button>
            </div>

            {net.rooms.length === 0 ? (
              <div className="surface-subtle grid flex-1 place-items-center rounded-xl border-dashed p-8 text-center">
                <div className="space-y-1">
                  <div className="text-sm font-semibold text-slate-300">Brak aktywnych pokoi</div>
                  <div className="text-xs text-slate-500">
                    Utwórz pokój po lewej stronie i zaproś znajomych bezpośrednim linkiem.
                  </div>
                </div>
              </div>
            ) : (
              <div className="max-h-96 space-y-2 overflow-y-auto pr-1">
                {net.rooms.map((r) => (
                  <div
                    key={r.code}
                    className="surface-subtle flex items-center justify-between gap-3 rounded-xl px-3.5 py-2.5 transition hover:bg-white/[0.05]"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        {r.hasPassword && (
                          <span
                            title="Pokój chroniony hasłem"
                            className="inline-flex shrink-0 items-center rounded-md border border-amber-400/25 bg-amber-400/10 p-1 text-amber-300"
                          >
                            <IconLock size={12} />
                          </span>
                        )}
                        <span className="truncate text-sm font-bold text-white">{r.name}</span>
                      </div>
                      <div className="mt-0.5 flex items-center gap-2.5 text-xs text-slate-400">
                        <span>{STADIUM_DEFS[r.stadium].name}</span>
                        <span>·</span>
                        {r.gameMode === 'powers' ? (
                          <span className="inline-flex items-center gap-1 font-semibold text-amber-300">
                            <IconBolt size={11} />
                            <span>Supermoce</span>
                          </span>
                        ) : (
                          <span>Klasyczny</span>
                        )}
                        <span>·</span>
                        <span className={r.mode === 'playing' ? 'text-emerald-400' : 'text-sky-300'}>
                          {r.mode === 'playing' ? 'W trakcie meczu' : 'Lobby'}
                        </span>
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-3">
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-slate-300 tabular">
                        <IconUsers size={13} className="text-slate-400" />
                        <span>{r.players}</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => onJoin(r.code)}
                        className="rounded-xl bg-white px-3.5 py-1.5 text-xs font-bold text-slate-950 transition hover:bg-slate-100"
                      >
                        Dołącz
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}

/* ─────────────────────────── ROOM LOBBY ─────────────────────────── */

function RoomLobby({
  net,
  room,
  onCopyLink,
  onLeave,
  onDismissError,
  onClient,
}: {
  net: NetState;
  room: RoomStatePayload;
  onCopyLink: () => void;
  onLeave: () => void;
  onDismissError: () => void;
  onClient: () => NetClient | null;
}) {
  const [muted, toggleMute] = useMuted();
  const [chatText, setChatText] = useState('');
  const chatRef = useRef<HTMLDivElement>(null);
  const isHost = net.clientId === room.hostId;
  const minutes = Math.max(1, Math.min(10, Math.round(room.settings.timeLimit / 60)));

  useEffect(() => {
    const el = chatRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [net.chat]);

  const sendChat = () => {
    const clean = chatText.trim();
    if (!clean) return;
    onClient()?.sendChat(clean);
    setChatText('');
  };

  const activeCount = room.members.filter((m) => m.slot === 'red' || m.slot === 'blue').length;
  const canStart = isHost && activeCount > 0;

  return (
    <div className="relative h-full w-full overflow-y-auto">
      <AmbientBackdrop />
      <div className="relative mx-auto flex min-h-full max-w-6xl flex-col gap-4 px-4 py-5 sm:px-6 sm:py-6">
        {/* Top Lobby Bar */}
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={onLeave}
              className="glass inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-bold text-slate-200 transition hover:text-white"
            >
              <IconArrowLeft size={14} />
              <span>Opuść pokój</span>
            </button>
            <div className="flex items-center gap-2">
              {room.hasPassword && (
                <span
                  title="Pokój prywatny z hasłem"
                  className="inline-flex items-center rounded-lg border border-amber-400/25 bg-amber-400/10 p-1.5 text-amber-300"
                >
                  <IconLock size={14} />
                </span>
              )}
              <h1 className="font-display text-lg font-bold text-white sm:text-xl">{room.name}</h1>
              <span className="rounded-lg border border-white/10 bg-white/[0.04] px-2 py-0.5 text-[11px] font-semibold text-slate-400 tabular">
                {room.members.length} w pokoju
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onCopyLink}
              className="inline-flex items-center gap-2 rounded-xl bg-white px-3.5 py-2 text-xs font-bold text-slate-950 transition hover:bg-slate-100 sm:px-4"
            >
              <IconLink size={14} />
              <span>Kopiuj link do pokoju</span>
            </button>
            <PingBadge ping={net.ping} />
            <MuteButton muted={muted} onToggle={toggleMute} />
          </div>
        </header>

        {/* Unlimited Roster Board: Red | Spectators | Blue */}
        {net.error && (
          <div className="glass flex items-center justify-between gap-3 rounded-2xl border-rose-400/30 bg-rose-500/15 px-4 py-2.5 text-xs font-medium text-rose-100 sm:text-sm">
            <span>{net.error}</span>
            <button
              type="button"
              onClick={onDismissError}
              className="grid h-6 w-6 place-items-center rounded text-rose-200 hover:text-white"
            >
              <IconClose size={14} />
            </button>
          </div>
        )}

        <div className="glass rounded-2xl p-4">
          <RosterBoard
            members={room.members}
            myId={net.clientId}
            isHost={isHost}
            allowSelfJoin
            onMove={(id, s) => onClient()?.moveMember(id, s)}
            onAddBot={(team) => onClient()?.addBot(team)}
            onRemoveBot={(id) => onClient()?.removeBot(id)}
          />
        </div>

        {/* Settings (1–10) + Lobby Chat */}
        <div className="grid gap-4 lg:grid-cols-[1.35fr_1fr]">
          <section className="glass space-y-4 rounded-2xl p-5">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.06] pb-2.5">
              <h2 className="font-display text-base font-bold text-white">Konfiguracja meczu</h2>
              {!isHost && <span className="text-xs text-slate-400">Ustawienia kontrolowane przez hosta</span>}
            </div>

            <Field
              label="Tryb rozgrywki"
              hint={
                (room.settings.gameMode ?? 'classic') === 'powers'
                  ? 'Orby z 6 supermocami co 15 s (E / C / PPM)'
                  : 'Czysta fizyka klasycznego HaxBalla'
              }
            >
              <Segmented
                compact
                value={room.settings.gameMode ?? 'classic'}
                onChange={(v) => onClient()?.updateSettings({ gameMode: v })}
                options={[
                  { value: 'classic', label: 'Klasyczny', disabled: !isHost },
                  {
                    value: 'powers',
                    disabled: !isHost,
                    label: (
                      <span className="inline-flex items-center gap-1.5">
                        <IconBolt
                          size={13}
                          className={
                            (room.settings.gameMode ?? 'classic') === 'powers'
                              ? 'text-amber-500'
                              : 'text-amber-400'
                          }
                        />
                        <span>Supermoce</span>
                      </span>
                    ),
                  },
                ]}
              />
            </Field>

            <Field label="Stadion" hint={STADIUM_DEFS[room.settings.stadium].description}>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {(Object.values(STADIUM_DEFS) as StadiumDef[]).map((s) => {
                  const active = room.settings.stadium === s.id;
                  return (
                    <button
                      key={s.id}
                      type="button"
                      disabled={!isHost}
                      onClick={() => onClient()?.updateSettings({ stadium: s.id as StadiumId })}
                      className={`flex items-baseline justify-between gap-1 rounded-xl px-3 py-2 text-left transition disabled:cursor-default ${
                        active
                          ? 'bg-white font-bold text-slate-950'
                          : 'surface-subtle text-slate-200 hover:bg-white/[0.07]'
                      }`}
                    >
                      <span className="truncate text-xs font-bold">{s.name}</span>
                      <span className={`shrink-0 text-[10px] tabular ${active ? 'text-slate-600' : 'text-slate-400'}`}>
                        {s.width * 2}×{s.height * 2}
                      </span>
                    </button>
                  );
                })}
              </div>
            </Field>

            <Field label="Poziom botów">
              <Segmented
                compact
                value={room.botDifficulty}
                onChange={(v) => onClient()?.updateSettings(undefined, v)}
                options={[
                  { value: 'easy', label: 'Łatwy', disabled: !isHost },
                  { value: 'normal', label: 'Normal', disabled: !isHost },
                  { value: 'hard', label: 'Trudny', disabled: !isHost },
                ]}
              />
            </Field>

            <Field
              label="Limit goli (1–10)"
              hint={`${room.settings.scoreLimit} ${room.settings.scoreLimit === 1 ? 'gol' : 'goli'}`}
            >
              <NumberSelector1To10
                value={room.settings.scoreLimit}
                disabled={!isHost}
                onChange={(v) => onClient()?.updateSettings({ scoreLimit: v })}
              />
            </Field>

            <Field label="Limit czasu (1–10 min)" hint="remis = Golden Goal">
              <NumberSelector1To10
                value={minutes}
                suffix="m"
                disabled={!isHost}
                onChange={(v) => onClient()?.updateSettings({ timeLimit: v * 60 })}
              />
            </Field>

            <div className="pt-1">
              {isHost ? (
                <button
                  type="button"
                  disabled={!canStart}
                  onClick={() => onClient()?.startMatch()}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-white py-3 font-display text-sm font-bold text-slate-950 transition hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40 sm:text-base"
                >
                  <IconPlay size={15} />
                  <span>
                    {canStart
                      ? 'Rozpocznij mecz'
                      : 'Przenieś co najmniej 1 gracza z Spectators do drużyny'}
                  </span>
                </button>
              ) : (
                <div className="surface-subtle rounded-xl py-3 text-center text-xs font-semibold text-slate-300 sm:text-sm">
                  Oczekiwanie na start meczu przez hosta…
                </div>
              )}
            </div>
          </section>

          {/* Lobby Chat */}
          <section className="glass flex min-h-64 flex-col rounded-2xl p-5">
            <h2 className="mb-3 border-b border-white/[0.06] pb-2.5 font-display text-base font-bold text-white">
              Czat lobby
            </h2>
            <div
              ref={chatRef}
              className="surface-subtle max-h-60 flex-1 space-y-1.5 overflow-y-auto rounded-xl p-3 text-xs"
            >
              {net.chat.length === 0 ? (
                <div className="text-slate-500">
                  Nowi gracze trafiają domyślnie do kolumny Spectators. Wybierz drużynę lub wyślij wiadomość.
                </div>
              ) : (
                net.chat.map((m: ChatMessage) => {
                  const color =
                    m.slot === 'red'
                      ? TEAM_COLORS.red.light
                      : m.slot === 'blue'
                        ? TEAM_COLORS.blue.light
                        : m.slot === 'system'
                          ? '#94a3b8'
                          : '#cbd5e1';
                  return (
                    <div key={m.id} className="leading-relaxed break-words">
                      {m.slot === 'system' ? (
                        <span className="text-slate-400">{m.text}</span>
                      ) : (
                        <>
                          <span className="font-bold" style={{ color }}>
                            {m.sender}:{' '}
                          </span>
                          <span className="text-slate-100">{m.text}</span>
                        </>
                      )}
                    </div>
                  );
                })
              )}
            </div>
            <div className="mt-3 flex gap-2">
              <input
                value={chatText}
                maxLength={MAX_CHAT_LEN}
                onChange={(e) => setChatText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') sendChat();
                }}
                placeholder="Napisz wiadomość…"
                className="surface-subtle min-w-0 flex-1 rounded-xl px-3 py-2 text-xs text-white outline-none focus:border-white/25"
              />
              <button
                type="button"
                onClick={sendChat}
                className="rounded-xl border border-white/10 bg-white/[0.08] px-4 py-2 text-xs font-bold text-white transition hover:bg-white/15"
              >
                Wyślij
              </button>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}

/* ─────────────────────────── ONLINE MATCH ─────────────────────────── */

function OnlineMatchScreen({
  net,
  room,
  client,
  onCopyLink,
  onLeaveRoom,
}: {
  net: NetState;
  room: RoomStatePayload;
  client: NetClient;
  onCopyLink: () => void;
  onLeaveRoom: () => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const gameRef = useRef<OnlineGame | null>(null);
  const [ui, setUi] = useState<UiSnapshot | null>(null);
  const [banner, setBanner] = useState(0);
  const [camToast, setCamToast] = useState(0);
  const [showEnd, setShowEnd] = useState(false);
  const [chatSignal, setChatSignal] = useState(0);
  const [muted, toggleMute] = useMuted();

  useEffect(() => {
    const g = new OnlineGame(canvasRef.current!, client, room);
    g.onChatToggle = () => setChatSignal((n) => n + 1);
    gameRef.current = g;
    const unsub = g.subscribe(setUi);
    g.start();
    audio.unlock();
    return () => {
      unsub();
      g.destroy();
      gameRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [client]);

  const goalSeq = ui?.goalSeq ?? 0;
  useEffect(() => {
    if (goalSeq === 0) return;
    setBanner(goalSeq);
    const t = setTimeout(() => setBanner(0), 2100);
    return () => clearTimeout(t);
  }, [goalSeq]);

  const cameraSeq = ui?.cameraSeq ?? 0;
  useEffect(() => {
    if (cameraSeq === 0) return;
    setCamToast(cameraSeq);
    const t = setTimeout(() => setCamToast(0), 1800);
    return () => clearTimeout(t);
  }, [cameraSeq]);

  const ended = ui?.phase === 'ended';
  useEffect(() => {
    if (!ended) {
      setShowEnd(false);
      return;
    }
    const t = setTimeout(() => setShowEnd(true), 1100);
    return () => clearTimeout(t);
  }, [ended]);

  const isHost = net.clientId === room.hostId;
  const canRematch = isHost;

  return (
    <div className="relative h-dvh w-screen overflow-hidden">
      <canvas ref={canvasRef} className="absolute inset-0 block h-full w-full" />

      {ui && <Hud ui={ui} />}

      {/* Top-right Controls + Ping */}
      <div className="absolute right-3 top-2.5 z-10 flex items-center gap-1.5 sm:right-4 sm:top-3 sm:gap-2">
        <PingBadge ping={net.ping} />
        <button
          type="button"
          onClick={onCopyLink}
          title="Kopiuj link do pokoju"
          className="glass grid h-9 w-9 place-items-center rounded-xl text-slate-200 transition hover:border-white/20 hover:text-white sm:h-10 sm:w-10"
        >
          <IconLink size={16} />
        </button>
        <MuteButton muted={muted} onToggle={toggleMute} />
        <button
          type="button"
          onClick={() => gameRef.current?.setMenuOpen(true)}
          title="Składy / Menu meczu (Esc)"
          className="glass grid h-9 w-9 place-items-center rounded-xl text-slate-200 transition hover:border-white/20 hover:text-white sm:h-10 sm:w-10"
        >
          <IconPause size={15} />
        </button>
      </div>

      {ui && banner > 0 && ui.lastGoal && <GoalBanner goal={ui.lastGoal} seq={banner} />}
      {ui && camToast > 0 && <CameraToast mode={ui.cameraMode} seq={camToast} />}
      {ui && ui.phase === 'kickoff' && !ui.paused && (
        <KickoffHint team={ui.kickoffTeam} hasPowerHud={ui.gameMode === 'powers' && ui.humanTeam !== null} />
      )}
      {ui && ui.gameMode === 'powers' && ui.humanTeam !== null && (
        <PowerHudSlot held={ui.localHeldPower} active={ui.localActiveEffect} />
      )}

      <ChatOverlay messages={net.chat} openSignal={chatSignal} onSend={(t) => client.sendChat(t)} />

      {/* Live Escape Overlay (Host Team Manager / Guest Lineups & Camera) */}
      {ui?.paused && !showEnd && (
        <MatchEscapeOverlay
          title={room.name}
          members={room.members}
          myId={net.clientId}
          isHost={isHost}
          isOnline
          muted={muted}
          cameraMode={ui.cameraMode}
          onToggleMute={toggleMute}
          onCameraMode={(m) => gameRef.current?.setCameraMode(m)}
          onResume={() => gameRef.current?.setMenuOpen(false)}
          onMoveMember={(id, slot) => client.moveMember(id, slot)}
          onAddBot={(team) => client.addBot(team)}
          onRemoveBot={(id) => client.removeBot(id)}
          onCopyLink={onCopyLink}
          onRestart={() => {
            gameRef.current?.setMenuOpen(false);
            client.rematch();
          }}
          onLobby={() => {
            gameRef.current?.setMenuOpen(false);
            client.returnToLobby();
          }}
          onExit={onLeaveRoom}
        />
      )}

      {ui && showEnd && (
        <EndScreen
          ui={ui}
          canRematch={canRematch}
          exitLabel={isHost ? 'Powrót do lobby' : 'Opuść pokój'}
          onRestart={() => client.rematch()}
          onExit={() => (isHost ? client.returnToLobby() : onLeaveRoom())}
        />
      )}
    </div>
  );
}
