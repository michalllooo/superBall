import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { JerseyPattern, Team } from '@shared/game/types';
import { audio } from '../audio/AudioEngine';
import { CAMERA_MODE_LABELS, type CameraMode } from '../renderer/Camera';
import { drawPlayerDisc } from '../renderer/drawPlayer';
import { IconCamera, IconVolumeOff, IconVolumeOn } from './icons';

export function AvatarPreview({
  team,
  pattern,
  avatar,
  size = 72,
}: {
  team: Team;
  pattern: JerseyPattern;
  avatar: string;
  size?: number;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    c.width = size * dpr;
    c.height = size * dpr;
    const ctx = c.getContext('2d')!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, size, size);
    const r = size * 0.4;
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.beginPath();
    ctx.ellipse(size / 2 + 2.5, size / 2 + 3.5, r, r * 0.92, 0, 0, Math.PI * 2);
    ctx.fill();
    drawPlayerDisc(ctx, size / 2, size / 2, r, team, pattern, avatar);
  }, [team, pattern, avatar, size]);
  return <canvas ref={ref} style={{ width: size, height: size }} className="shrink-0" />;
}

interface SegOption<T> {
  value: T;
  label: ReactNode;
  disabled?: boolean;
}

export function Segmented<T extends string | number>({
  value,
  options,
  onChange,
  compact = false,
}: {
  value: T;
  options: SegOption<T>[];
  onChange: (v: T) => void;
  compact?: boolean;
}) {
  return (
    <div className="surface-subtle flex gap-1 rounded-xl p-1">
      {options.map((o) => {
        const active = o.value === value;
        return (
          <button
            key={String(o.value)}
            type="button"
            disabled={o.disabled}
            onClick={() => {
              audio.unlock();
              audio.ui();
              onChange(o.value);
            }}
            className={`flex-1 rounded-lg font-semibold transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-35 ${
              compact ? 'px-2 py-1 text-xs' : 'px-2.5 py-1.5 text-xs sm:text-sm'
            } ${
              active
                ? 'bg-white text-slate-950 shadow-sm'
                : 'text-slate-300 hover:bg-white/[0.07] hover:text-white'
            }`}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

const TEN_VALUES = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] as const;

/**
 * Clean 1–10 integer selector strip (used for Score Limit 1–10 and Time Limit 1–10 min).
 */
export function NumberSelector1To10({
  value,
  onChange,
  disabled = false,
  suffix = '',
}: {
  value: number;
  onChange: (v: number) => void;
  disabled?: boolean;
  suffix?: string;
}) {
  const clamped = Math.max(1, Math.min(10, Math.round(value)));
  return (
    <div className="surface-subtle grid grid-cols-5 gap-1 rounded-xl p-1 sm:grid-cols-10">
      {TEN_VALUES.map((n) => {
        const active = n === clamped;
        return (
          <button
            key={n}
            type="button"
            disabled={disabled}
            onClick={() => {
              audio.unlock();
              audio.ui();
              onChange(n);
            }}
            className={`h-8 rounded-lg text-xs font-bold tabular transition-colors disabled:cursor-default ${
              active
                ? 'bg-white text-slate-950 shadow-sm'
                : 'text-slate-300 hover:bg-white/[0.07] hover:text-white disabled:hover:bg-transparent disabled:hover:text-slate-400'
            }`}
          >
            {n}
            {suffix}
          </button>
        );
      })}
    </div>
  );
}

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-400">{label}</span>
        {hint && <span className="text-[11px] text-slate-500">{hint}</span>}
      </div>
      {children}
    </div>
  );
}

export function MuteButton({ muted, onToggle }: { muted: boolean; onToggle: () => void }) {
  return (
    <button
      type="button"
      onClick={onToggle}
      title={muted ? 'Włącz dźwięk (M)' : 'Wycisz dźwięk (M)'}
      className="glass grid h-9 w-9 place-items-center rounded-xl text-slate-200 transition hover:border-white/20 hover:text-white sm:h-10 sm:w-10"
    >
      {muted ? <IconVolumeOff size={17} /> : <IconVolumeOn size={17} />}
    </button>
  );
}

export function CameraModePicker({
  mode,
  onChange,
}: {
  mode: CameraMode;
  onChange: (m: CameraMode) => void;
}) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-400">
        <IconCamera size={13} />
        <span>Kamera (klawisze 1–3)</span>
      </div>
      <Segmented
        compact
        value={mode}
        onChange={onChange}
        options={([1, 2, 3] as CameraMode[]).map((m) => ({
          value: m,
          label: `${m} · ${CAMERA_MODE_LABELS[m]}`,
        }))}
      />
    </div>
  );
}

export function useMuted(): [boolean, () => void] {
  const [muted, setMuted] = useState(audio.muted);
  useEffect(() => audio.onMuteChange(setMuted), []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = document.activeElement;
      if (el instanceof HTMLElement && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)) {
        return;
      }
      if (e.code === 'KeyM' && !e.repeat) audio.toggleMute();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  return [
    muted,
    () => {
      audio.unlock();
      audio.toggleMute();
    },
  ];
}

export function Kbd({ children }: { children: ReactNode }) {
  return (
    <kbd className="inline-flex items-center rounded-md border border-white/12 bg-white/[0.06] px-1.5 py-0.5 font-sans text-[11px] font-semibold text-slate-200">
      {children}
    </kbd>
  );
}

export function AmbientBackdrop() {
  return (
    <div className="pointer-events-none fixed inset-0 overflow-hidden">
      <div
        className="absolute inset-0"
        style={{
          background:
            'radial-gradient(60% 50% at 18% 20%, rgba(255, 90, 95, 0.09), transparent 70%), radial-gradient(60% 50% at 82% 25%, rgba(46, 155, 255, 0.09), transparent 70%)',
        }}
      />
      <div
        className="absolute inset-0 opacity-[0.035]"
        style={{
          backgroundImage:
            'linear-gradient(rgba(255,255,255,.7) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,.7) 1px, transparent 1px)',
          backgroundSize: '48px 48px',
          maskImage: 'radial-gradient(ellipse at center, black 25%, transparent 78%)',
        }}
      />
    </div>
  );
}
