import type { JerseyPattern, Team } from '@shared/game/types';

export const THEME = {
  bg: '#05070b',
  bgGlow: '#0d1622',
  apron: '#143a2a',
  pitchA: '#1b5a3f',
  pitchB: '#1e6346',
  line: 'rgba(240, 255, 248, 0.62)',
  lineSoft: 'rgba(240, 255, 248, 0.22)',
  ball: '#f8fafc',
  shadow: 'rgba(0, 0, 0, 0.32)',
};

export const TEAM_COLORS: Record<Team, { main: string; dark: string; light: string; glow: string }> = {
  red: { main: '#ff5a5f', dark: '#c73a43', light: '#ff8e8a', glow: 'rgba(255, 90, 95, 0.55)' },
  blue: { main: '#2e9bff', dark: '#1a6fd1', light: '#7cc2ff', glow: 'rgba(46, 155, 255, 0.55)' },
};

export const PATTERNS: { id: JerseyPattern; label: string }[] = [
  { id: 'solid', label: 'Jednolity' },
  { id: 'stripes', label: 'Pasy' },
  { id: 'split', label: 'Dzielony' },
];
