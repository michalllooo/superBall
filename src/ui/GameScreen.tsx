import { useEffect, useMemo, useRef, useState } from 'react';
import type { RoomMember } from '@shared/network/protocol';
import { audio } from '../audio/AudioEngine';
import { LocalGame, type LocalGameConfig, type UiSnapshot } from '../engine/LocalGame';
import { Kbd, MuteButton, useMuted } from './components';
import {
  CameraToast,
  EndScreen,
  GoalBanner,
  Hud,
  KickoffHint,
  MatchEscapeOverlay,
  PowerHudSlot,
} from './Hud';
import { IconPause } from './icons';

export function GameScreen({ config, onExit }: { config: LocalGameConfig; onExit: () => void }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const gameRef = useRef<LocalGame | null>(null);
  const [ui, setUi] = useState<UiSnapshot | null>(null);
  const [banner, setBanner] = useState(0);
  const [camToast, setCamToast] = useState(0);
  const [showEnd, setShowEnd] = useState(false);
  const [showHelp, setShowHelp] = useState(true);
  const [muted, toggleMute] = useMuted();

  useEffect(() => {
    const game = new LocalGame(canvasRef.current!, config);
    gameRef.current = game;
    const unsub = game.subscribe(setUi);
    game.start();
    audio.unlock();
    return () => {
      unsub();
      game.destroy();
      gameRef.current = null;
    };
  }, [config]);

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

  useEffect(() => {
    const t = setTimeout(() => setShowHelp(false), 6000);
    return () => clearTimeout(t);
  }, []);

  const localMembers = useMemo<RoomMember[]>(() => {
    if (!ui) return [];
    return ui.players.map((p) => ({
      clientId: `local-${p.id}`,
      playerId: p.id,
      name: p.name,
      avatar: p.avatar,
      pattern: p.id === 1 ? config.profile.pattern : p.team === 'red' ? 'solid' : 'stripes',
      slot: p.team,
      isHost: !p.isBot,
      isBot: p.isBot,
      ping: 0,
    }));
  }, [ui, config.profile.pattern]);

  const g = gameRef.current;
  return (
    <div className="relative h-dvh w-screen overflow-hidden" onPointerDown={() => audio.unlock()}>
      <canvas ref={canvasRef} className="absolute inset-0 block h-full w-full" />

      {ui && <Hud ui={ui} />}

      <div className="absolute right-3 top-2.5 z-10 flex items-center gap-1.5 sm:right-4 sm:top-3 sm:gap-2">
        <MuteButton muted={muted} onToggle={toggleMute} />
        <button
          type="button"
          onClick={() => g?.setPaused(true)}
          title="Pauza (Esc)"
          className="glass grid h-9 w-9 place-items-center rounded-xl text-slate-200 transition hover:border-white/20 hover:text-white sm:h-10 sm:w-10"
        >
          <IconPause size={15} />
        </button>
      </div>

      {ui && banner > 0 && ui.lastGoal && <GoalBanner goal={ui.lastGoal} seq={banner} />}
      {ui && camToast > 0 && <CameraToast mode={ui.cameraMode} seq={camToast} />}
      {ui && ui.phase === 'kickoff' && !ui.paused && (
        <KickoffHint team={ui.kickoffTeam} hasPowerHud={ui.gameMode === 'powers'} />
      )}
      {ui && ui.gameMode === 'powers' && ui.humanTeam !== null && (
        <PowerHudSlot held={ui.localHeldPower} active={ui.localActiveEffect} />
      )}

      <div
        className={`pointer-events-none absolute inset-x-0 flex justify-center px-4 transition-opacity duration-500 ${
          ui?.gameMode === 'powers' ? 'bottom-18' : 'bottom-3.5'
        } ${showHelp ? 'opacity-100' : 'opacity-0'}`}
      >
        <div className="glass flex flex-wrap items-center justify-center gap-x-4 gap-y-1 rounded-full px-3.5 py-1.5 text-[11px] text-slate-300">
          <span className="flex items-center gap-1.5">
            <Kbd>WASD</Kbd> ruch
          </span>
          <span className="flex items-center gap-1.5">
            <Kbd>Spacja</Kbd> strzał
          </span>
          {ui?.gameMode === 'powers' && (
            <span className="flex items-center gap-1.5">
              <Kbd>E</Kbd> moc
            </span>
          )}
          <span className="flex items-center gap-1.5">
            <Kbd>1–3</Kbd> kamera
          </span>
          <span className="flex items-center gap-1.5">
            <Kbd>Esc</Kbd> menu
          </span>
        </div>
      </div>

      {ui?.paused && !showEnd && (
        <MatchEscapeOverlay
          title="Pauza"
          members={localMembers}
          myId="local-1"
          isHost={false}
          isOnline={false}
          muted={muted}
          cameraMode={ui.cameraMode}
          onToggleMute={toggleMute}
          onCameraMode={(m) => g?.setCameraMode(m)}
          onResume={() => g?.setPaused(false)}
          onRestart={() => g?.restart()}
          onExit={onExit}
        />
      )}

      {ui && showEnd && (
        <EndScreen
          ui={ui}
          exitLabel="Menu główne"
          onRestart={() => g?.restart()}
          onExit={onExit}
        />
      )}
    </div>
  );
}
