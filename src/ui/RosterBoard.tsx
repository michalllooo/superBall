import type { Team } from '@shared/game/types';
import { MAX_BOTS_PER_ROOM, MAX_BOTS_PER_TEAM } from '@shared/network/limits';
import type { RoomMember, RoomSlot } from '@shared/network/protocol';
import { TEAM_COLORS } from '../renderer/theme';
import { AvatarPreview } from './components';
import { IconBot, IconClose, IconCrown, IconEye, IconPlus } from './icons';

interface RosterBoardProps {
  members: RoomMember[];
  myId: string | null;
  isHost: boolean;
  allowSelfJoin?: boolean;
  compact?: boolean;
  onMove?: (targetId: string, slot: RoomSlot) => void;
  onAddBot?: (team: Team) => void;
  onRemoveBot?: (targetId: string) => void;
}

export function RosterBoard({
  members,
  myId,
  isHost,
  compact = false,
  onMove,
  onAddBot,
  onRemoveBot,
}: RosterBoardProps) {
  const red = members.filter((m) => m.slot === 'red');
  const spec = members.filter((m) => m.slot === 'spec');
  const blue = members.filter((m) => m.slot === 'blue');

  const totalBots = members.filter((m) => m.isBot).length;
  const redBots = red.filter((m) => m.isBot).length;
  const blueBots = blue.filter((m) => m.isBot).length;

  return (
    <div className="grid min-h-0 gap-3 md:grid-cols-3">
      <SlotColumn
        title="Red"
        slot="red"
        accent={TEAM_COLORS.red.main}
        members={red}
        myId={myId}
        isHost={isHost}
        compact={compact}
        botAddDisabled={totalBots >= MAX_BOTS_PER_ROOM || redBots >= MAX_BOTS_PER_TEAM}
        redBotsFull={redBots >= MAX_BOTS_PER_TEAM}
        blueBotsFull={blueBots >= MAX_BOTS_PER_TEAM}
        onMove={onMove}
        onAddBot={onAddBot ? () => onAddBot('red') : undefined}
        onRemoveBot={onRemoveBot}
      />
      <SlotColumn
        title="Spectators"
        slot="spec"
        accent="#64748b"
        members={spec}
        myId={myId}
        isHost={isHost}
        compact={compact}
        botAddDisabled
        redBotsFull={redBots >= MAX_BOTS_PER_TEAM}
        blueBotsFull={blueBots >= MAX_BOTS_PER_TEAM}
        onMove={onMove}
      />
      <SlotColumn
        title="Blue"
        slot="blue"
        accent={TEAM_COLORS.blue.main}
        members={blue}
        myId={myId}
        isHost={isHost}
        compact={compact}
        botAddDisabled={totalBots >= MAX_BOTS_PER_ROOM || blueBots >= MAX_BOTS_PER_TEAM}
        redBotsFull={redBots >= MAX_BOTS_PER_TEAM}
        blueBotsFull={blueBots >= MAX_BOTS_PER_TEAM}
        onMove={onMove}
        onAddBot={onAddBot ? () => onAddBot('blue') : undefined}
        onRemoveBot={onRemoveBot}
      />
    </div>
  );
}

function SlotColumn({
  title,
  slot,
  accent,
  members,
  myId,
  isHost,
  compact,
  botAddDisabled,
  redBotsFull,
  blueBotsFull,
  onMove,
  onAddBot,
  onRemoveBot,
}: {
  title: string;
  slot: RoomSlot;
  accent: string;
  members: RoomMember[];
  myId: string | null;
  isHost: boolean;
  compact: boolean;
  botAddDisabled: boolean;
  redBotsFull: boolean;
  blueBotsFull: boolean;
  onMove?: (targetId: string, to: RoomSlot) => void;
  onAddBot?: () => void;
  onRemoveBot?: (targetId: string) => void;
}) {
  const inThisSlot = myId !== null && members.some((m) => m.clientId === myId);
  // Server enforces host-only team assignment; only host gets self-move shortcut.
  const canJoinSelf = isHost && !inThisSlot && !!myId && !!onMove;

  return (
    <section className="surface-subtle flex min-h-0 flex-col rounded-2xl p-3">
      {/* Column Header */}
      <div className="mb-2.5 flex items-center justify-between gap-2 border-b border-white/[0.06] pb-2">
        <div className="flex items-center gap-2">
          {slot === 'spec' ? (
            <IconEye size={14} className="text-slate-400" />
          ) : (
            <span className="h-2.5 w-2.5 rounded-full" style={{ background: accent }} />
          )}
          <span className="font-display text-sm font-bold tracking-wide text-white">{title}</span>
          <span className="rounded-md bg-white/[0.06] px-1.5 py-0.5 text-[11px] font-semibold text-slate-400 tabular">
            {members.length}
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          {isHost && onAddBot && (
            <button
              type="button"
              disabled={botAddDisabled}
              title={
                botAddDisabled
                  ? `Limit botów: maks. ${MAX_BOTS_PER_TEAM} w drużynie / ${MAX_BOTS_PER_ROOM} w pokoju`
                  : 'Dodaj bota do drużyny'
              }
              onClick={onAddBot}
              className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-white/[0.05] px-2 py-1 text-[11px] font-semibold text-slate-300 transition hover:bg-white/12 hover:text-white disabled:cursor-not-allowed disabled:opacity-35"
            >
              <IconPlus size={11} />
              <span>Bot</span>
            </button>
          )}
          {canJoinSelf && (
            <button
              type="button"
              onClick={() => onMove!(myId!, slot)}
              className="rounded-lg px-2.5 py-1 text-[11px] font-bold text-white transition hover:brightness-110"
              style={{ background: slot === 'spec' ? '#334155' : accent }}
            >
              Dołącz
            </button>
          )}
        </div>
      </div>

      {/* Scrollable Member List */}
      <div
        className={`space-y-1.5 overflow-y-auto pr-0.5 ${
          compact ? 'max-h-44 sm:max-h-52' : 'max-h-48 sm:max-h-60 lg:max-h-64'
        }`}
      >
        {members.length === 0 ? (
          <div className="grid h-20 place-items-center rounded-xl border border-dashed border-white/[0.06] text-xs text-slate-500">
            Brak graczy
          </div>
        ) : (
          members.map((m) => (
            <div
              key={m.clientId}
              className={`flex items-center justify-between gap-2 rounded-xl px-2.5 py-1.5 ${
                m.clientId === myId
                  ? 'bg-white/[0.1] ring-1 ring-white/20'
                  : 'bg-white/[0.03] hover:bg-white/[0.05]'
              }`}
            >
              <div className="flex min-w-0 items-center gap-2">
                {slot !== 'spec' ? (
                  <AvatarPreview team={slot} pattern={m.pattern} avatar={m.avatar} size={26} />
                ) : (
                  <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full border border-white/10 bg-white/[0.05] text-[10px] font-bold text-slate-300">
                    {m.avatar || '—'}
                  </span>
                )}
                <span className="truncate text-xs font-semibold text-slate-100 sm:text-sm">{m.name}</span>
                {m.isHost && (
                  <span
                    title="Host pokoju"
                    className="inline-flex shrink-0 items-center gap-1 rounded bg-amber-400/15 px-1.5 py-0.5 text-[10px] font-bold text-amber-300"
                  >
                    <IconCrown size={11} />
                  </span>
                )}
                {m.isBot && (
                  <span
                    title="Bot AI"
                    className="inline-flex shrink-0 items-center rounded bg-white/10 px-1 py-0.5 text-[10px] text-slate-300"
                  >
                    <IconBot size={11} />
                  </span>
                )}
              </div>

              <div className="flex shrink-0 items-center gap-1">
                {!m.isBot && m.ping > 0 && (
                  <span className="mr-0.5 text-[10px] font-medium text-slate-400 tabular">{m.ping}ms</span>
                )}
                {isHost && onMove && (
                  <>
                    {slot !== 'red' && (
                      <button
                        type="button"
                        disabled={m.isBot && redBotsFull}
                        title="Przenieś do Red"
                        onClick={() => onMove(m.clientId, 'red')}
                        className="h-6 rounded-md px-1.5 text-[10px] font-bold text-white transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-35"
                        style={{ background: TEAM_COLORS.red.dark }}
                      >
                        Red
                      </button>
                    )}
                    {slot !== 'spec' && !m.isBot && (
                      <button
                        type="button"
                        title="Przenieś do Spectators"
                        onClick={() => onMove(m.clientId, 'spec')}
                        className="h-6 rounded-md bg-slate-700 px-1.5 text-[10px] font-bold text-slate-200 transition hover:bg-slate-600"
                      >
                        Spec
                      </button>
                    )}
                    {slot !== 'blue' && (
                      <button
                        type="button"
                        disabled={m.isBot && blueBotsFull}
                        title="Przenieś do Blue"
                        onClick={() => onMove(m.clientId, 'blue')}
                        className="h-6 rounded-md px-1.5 text-[10px] font-bold text-white transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-35"
                        style={{ background: TEAM_COLORS.blue.dark }}
                      >
                        Blue
                      </button>
                    )}
                    {m.isBot && onRemoveBot && (
                      <button
                        type="button"
                        title="Usuń bota"
                        onClick={() => onRemoveBot(m.clientId)}
                        className="grid h-6 w-6 place-items-center rounded-md bg-rose-500/20 text-rose-200 transition hover:bg-rose-500/35"
                      >
                        <IconClose size={12} />
                      </button>
                    )}
                  </>
                )}
              </div>
            </div>
          ))
        )}
      </div>
    </section>
  );
}
