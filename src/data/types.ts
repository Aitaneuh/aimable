// Normalised match data. Field sources are the HenrikDev v4 match schema (checked against live
// responses) and the v1 stored-matches schema.

export interface Point {
  x: number;
  y: number;
}

export interface Player {
  puuid: string;
  name: string;
  tag: string;
  team: string;
  partyId: string;
  agent: string;
  tier: number;
  score: number;
  kills: number;
  deaths: number;
  assists: number;
  headshots: number;
  bodyshots: number;
  legshots: number;
  damageDealt: number;
  damageReceived: number;
  casts: { c: number; q: number; e: number; x: number };
  afkRounds: number;
}

export interface RoundPlayer {
  puuid: string;
  score: number;
  kills: number;
  headshots: number;
  bodyshots: number;
  legshots: number;
  damage: number;
  loadout: number;
  remaining: number;
  weapon: string;
  armor: string;
  afk: boolean;
}

export interface Round {
  n: number;
  winningTeam: string;
  /** 'Attacker' | 'Defender' — role of the winning team. */
  winningRole: string;
  result: string; // Elimination | Defuse | Detonate | ...
  plant?: Snapshot & { timeMs: number; site: string; by: string; loc: Point };
  defuse?: Snapshot & { timeMs: number; by: string; loc?: Point };
  players: RoundPlayer[];
}

export interface Kill {
  round: number;
  timeMs: number;
  killer: string;
  victim: string;
  assistants: string[];
  weapon: string;
  /** Where the victim died. */
  loc?: Point;
  /** Everyone's position at the moment of the kill (excludes the victim in practice). */
  positions: Record<string, Point>;
  /** View angle (radians, atan2 in game x/y) per player at the moment of the kill. */
  views?: Record<string, number>;
}

/** Positions (and view angles) of every living player at one moment. */
export interface Snapshot {
  positions?: Record<string, Point>;
  views?: Record<string, number>;
}

/** Bump when the parser starts keeping new fields; older stored games get re-fetched on demand. */
export const MATCH_VERSION = 2;

export interface Match {
  /** Parser version the match was stored with (missing = 1). */
  v?: number;
  id: string;
  map: string;
  startedAt: number;
  lengthMs: number;
  season: string;
  queue: string;
  players: Player[];
  rounds: Round[];
  kills: Kill[];
  teamRounds: Record<string, number>;
}

/** Lightweight per-match summary from stored-matches (long history, own stats only). */
export interface LiteMatch {
  id: string;
  puuid: string;
  map: string;
  startedAt: number;
  season: string;
  agent: string;
  tier: number;
  team: string;
  score: number;
  kills: number;
  deaths: number;
  assists: number;
  headshots: number;
  bodyshots: number;
  legshots: number;
  damageDealt: number;
  damageReceived: number;
  roundsWon: number;
  roundsLost: number;
}

export const TIERS = [
  'Unrated', '', '', 'Iron 1', 'Iron 2', 'Iron 3', 'Bronze 1', 'Bronze 2', 'Bronze 3',
  'Silver 1', 'Silver 2', 'Silver 3', 'Gold 1', 'Gold 2', 'Gold 3', 'Platinum 1', 'Platinum 2',
  'Platinum 3', 'Diamond 1', 'Diamond 2', 'Diamond 3', 'Ascendant 1', 'Ascendant 2', 'Ascendant 3',
  'Immortal 1', 'Immortal 2', 'Immortal 3', 'Radiant',
];

export const tierName = (t: number) => TIERS[Math.round(t)] || 'Unrated';
