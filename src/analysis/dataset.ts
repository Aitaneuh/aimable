import type { Match } from '../data/types';
import type { MapIndex } from '../api/maps';
import { playerMatch, type PlayerMatch } from './facts';

export interface Dataset {
  puuid: string;
  matches: Match[];
  /** My games, newest first. */
  me: PlayerMatch[];
  /** Every other player in my games (both teams). */
  lobby: PlayerMatch[];
  /** match id → match */
  byId: Map<string, Match>;
}

export function buildDataset(matches: Match[], puuid: string, callouts: MapIndex): Dataset {
  const mine = matches.filter((m) => m.players.some((p) => p.puuid === puuid));
  const me: PlayerMatch[] = [];
  const lobby: PlayerMatch[] = [];
  for (const m of mine) {
    for (const p of m.players) {
      const pm = playerMatch(m, p.puuid, callouts);
      if (!pm) continue;
      (p.puuid === puuid ? me : lobby).push(pm);
    }
  }
  me.sort((a, b) => b.startedAt - a.startedAt);
  return { puuid, matches: mine, me, lobby, byId: new Map(mine.map((m) => [m.id, m])) };
}

/** Restricts a dataset to my N most recent games (and their lobbies). */
export function lastN(ds: Dataset, n: number): Dataset {
  const me = ds.me.slice(0, n);
  const ids = new Set(me.map((p) => p.matchId));
  return {
    ...ds,
    me,
    lobby: ds.lobby.filter((p) => ids.has(p.matchId)),
    matches: ds.matches.filter((m) => ids.has(m.id)),
  };
}
