import type { GameCatalogEntry } from '../types';

export const HERO_ART = '/src/assets/images/hero_couchbox_lounge_1798559896637.jpg';

export const GAME_CATALOG: GameCatalogEntry[] = [
  {
    id: 'solar-drift',
    title: 'Solar Drift',
    section: 'solo',
    playersLabel: '1 player',
    tagline: 'Weave through orbital debris and chain golden core pickups.',
    description:
      'Pilot a nimble orbital skimmer across one wide arena. Dodge telegraphed asteroid shards and solar sweeps, dash through danger with brief invulnerability, and fire your EMP pulse once charged.',
    controlsHint: 'Phone stick or WASD Move · A / Space Dash · B / Shift EMP',
    image: '/src/assets/images/game_solar_drift_1798559895464.jpg',
    playable: true,
    gameId: 'solar-drift',
    minPlayers: 1,
    maxPlayers: 1,
    modeNote: 'Arcade survival · Local best saved',
  },
  {
    id: 'core-guardians',
    title: 'Core Guardians',
    section: 'duo',
    playersLabel: '2 players',
    tagline: 'Defend one shared reactor with a golden co-op tether beam.',
    description:
      'Zero split screen. Both guardians orbit the same central core to intercept incoming drone waves. Shoot drones, revive your partner by flying close, and trigger your Tether Beam together to slice armored targets.',
    controlsHint: 'P1 Phone / WASD + Space · P2 Phone / Arrows + Enter · B Tether',
    image: '/src/assets/images/game_core_guardians_1798559897579.jpg',
    playable: true,
    gameId: 'core-guardians',
    minPlayers: 2,
    maxPlayers: 2,
    modeNote: 'Shared-screen co-op · Solo bot assist available',
  },
  {
    id: 'orbit-bump',
    title: 'Orbit Bump',
    section: 'squad',
    playersLabel: '3–4 players',
    tagline: 'Four pods, one glowing orb, zero split screen.',
    description:
      'In development for the 4-player squad section. Knock the brass energy orb past rival bumpers in one shared circular arena—ready for up to 4 phones once released.',
    controlsHint: 'Supports up to 4 phones on one shared screen',
    image: '/src/assets/images/game_squad_preview_1798559897811.jpg',
    playable: false,
    minPlayers: 3,
    maxPlayers: 4,
    modeNote: 'Coming soon · Max 4 controllers',
  },
];

export const SECTIONS = [
  {
    id: 'solo' as const,
    label: 'Solo',
    subtitle: '1 player',
    summary: 'Quick high-score arcade runs built for one screen and one phone.',
  },
  {
    id: 'duo' as const,
    label: 'Duo',
    subtitle: '2 players',
    summary: 'Shared-screen local co-op with zero split screen.',
  },
  {
    id: 'squad' as const,
    label: 'Squad',
    subtitle: '3–4 players',
    summary: 'Living-room party arenas for up to four controllers.',
  },
];
