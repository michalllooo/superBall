import { useEffect, useRef, useState } from 'react';
import { MAX_CHAT_LEN } from '@shared/network/limits';
import type { ChatMessage } from '@shared/network/protocol';
import { TEAM_COLORS } from '../renderer/theme';
import { Kbd } from './components';
import { IconChat } from './icons';

interface Props {
  messages: ChatMessage[];
  openSignal: number;
  onSend: (text: string) => void;
}

export function ChatOverlay({ messages, openSignal, onSend }: Props) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (openSignal === 0) return;
    setOpen(true);
    requestAnimationFrame(() => inputRef.current?.focus());
  }, [openSignal]);

  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages, open]);

  const submit = () => {
    const clean = text.trim();
    if (clean) onSend(clean);
    setText('');
    setOpen(false);
    inputRef.current?.blur();
  };

  const recent = open ? messages.slice(-24) : messages.slice(-5);

  return (
    <div className="absolute bottom-3.5 left-3.5 z-10 flex w-[min(86vw,320px)] flex-col gap-1.5 sm:bottom-4 sm:left-4">
      {recent.length > 0 && (
        <div
          ref={listRef}
          className={`flex flex-col gap-1 overflow-y-auto rounded-xl px-3 py-2 text-xs transition ${
            open ? 'glass max-h-40' : 'pointer-events-none max-h-24 bg-black/40 backdrop-blur-sm'
          }`}
        >
          {recent.map((m) => {
            const color =
              m.slot === 'red'
                ? TEAM_COLORS.red.light
                : m.slot === 'blue'
                  ? TEAM_COLORS.blue.light
                  : m.slot === 'system'
                    ? '#94a3b8'
                    : '#cbd5e1';
            return (
              <div key={m.id} className="leading-snug break-words">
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
          })}
        </div>
      )}

      {open ? (
        <div className="glass flex items-center gap-2 rounded-xl px-3 py-1.5">
          <IconChat size={14} className="shrink-0 text-slate-400" />
          <input
            ref={inputRef}
            value={text}
            maxLength={MAX_CHAT_LEN}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === 'Enter') {
                e.preventDefault();
                submit();
              } else if (e.key === 'Escape') {
                e.preventDefault();
                setOpen(false);
                inputRef.current?.blur();
              }
            }}
            onBlur={() => setOpen(false)}
            placeholder="Wiadomość… (Enter = wyślij)"
            className="min-w-0 flex-1 bg-transparent text-xs text-white outline-none placeholder:text-slate-500"
          />
        </div>
      ) : (
        <div>
          <button
            type="button"
            onClick={() => {
              setOpen(true);
              requestAnimationFrame(() => inputRef.current?.focus());
            }}
            className="glass inline-flex items-center gap-1.5 rounded-xl px-2.5 py-1 text-[11px] font-medium text-slate-300 transition hover:text-white"
          >
            <IconChat size={13} className="text-slate-400" />
            <Kbd>Enter</Kbd>
            <span>Czat</span>
          </button>
        </div>
      )}
    </div>
  );
}
