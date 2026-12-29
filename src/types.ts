export type PlayerSection = 'solo' | 'duo' | 'squad';

export type GameId = 'solar-drift' | 'core-guardians' | 'sandbox';

export type GameMode = 'lobby' | 'solar-drift' | 'core-guardians' | 'sandbox';

export type GamePhase = 'title' | 'playing' | 'paused' | 'gameover';

export interface PlayerSlot {
  slot: number;
  name: string;
  color: string;
  connected: boolean;
  rttMs: number;
}

export interface ControllerInput {
  x: number;
  y: number;
  a: boolean;
  b: boolean;
  s: boolean;
  q: number;
}

export interface ControllerContext {
  mode: GameMode;
  labelA: string;
  labelB: string;
  phase: GamePhase;
}

export interface GameCatalogEntry {
  id: string;
  title: string;
  section: PlayerSection;
  playersLabel: string;
  tagline: string;
  description: string;
  controlsHint: string;
  image: string;
  playable: boolean;
  gameId?: GameId;
  minPlayers: number;
  maxPlayers: number;
  modeNote: string;
}

export const PLAYER_COLORS = ['#FF5A4E', '#1ED2C4', '#F5B73B', '#9E7BFF'] as const;
export const PLAYER_LABELS = ['P1', 'P2', 'P3', 'P4'] as const;

export const EMPTY_INPUT: ControllerInput = {
  x: 0,
  y: 0,
  a: false,
  b: false,
  s: false,
  q: 0,
};
