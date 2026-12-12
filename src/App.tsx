import { useEffect, useState } from 'react';
import type { PlayerProfile } from '@shared/game/types';
import type { LocalGameConfig } from './engine/LocalGame';
import { MainMenu } from './ui/MainMenu';
import { GameScreen } from './ui/GameScreen';
import { OnlineView } from './ui/OnlineView';
import {
  getRoomCodeFromUrl,
  loadProfile,
  loadSettings,
  saveProfile,
  saveSettings,
  setRoomCodeInUrl,
  type MenuSettings,
} from './ui/storage';

export default function App() {
  const [profile, setProfile] = useState<PlayerProfile>(loadProfile);
  const [settings, setSettings] = useState<MenuSettings>(loadSettings);
  const [match, setMatch] = useState<LocalGameConfig | null>(null);
  const [urlRoomCode, setUrlRoomCode] = useState<string | null>(() => getRoomCodeFromUrl());
  const [onlineOpen, setOnlineOpen] = useState<boolean>(() => getRoomCodeFromUrl() !== null);

  useEffect(() => saveProfile(profile), [profile]);
  useEffect(() => saveSettings(settings), [settings]);

  // Handle browser back/forward into a `?room=CODE` URL.
  useEffect(() => {
    const onPopState = () => {
      const code = getRoomCodeFromUrl();
      if (code) {
        setMatch(null);
        setUrlRoomCode(code);
        setOnlineOpen(true);
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  if (match) {
    return <GameScreen config={match} onExit={() => setMatch(null)} />;
  }

  if (onlineOpen) {
    return (
      <OnlineView
        profile={profile}
        initialRoomCode={urlRoomCode}
        onProfile={setProfile}
        onBackToMenu={() => {
          setRoomCodeInUrl(null);
          setUrlRoomCode(null);
          setOnlineOpen(false);
        }}
      />
    );
  }

  return (
    <MainMenu
      profile={profile}
      settings={settings}
      onProfile={setProfile}
      onSettings={setSettings}
      onOnline={() => {
        setUrlRoomCode(null);
        setOnlineOpen(true);
      }}
      onPlay={() =>
        setMatch({
          settings: {
            stadium: settings.stadium,
            scoreLimit: settings.scoreLimit,
            timeLimit: settings.timeLimit,
            gameMode: settings.gameMode,
          },
          teamSize: settings.teamSize,
          humanTeam: settings.team,
          difficulty: settings.difficulty,
          profile: { ...profile, name: profile.name.trim() || 'Player' },
        })
      }
    />
  );
}
