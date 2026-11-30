import type { PlayerMatch, RoundFact } from './facts';
import type { Dataset } from './dataset';
import { METRIC } from './metrics';

export interface Group {
  key: string;
  games: number;
  wins: number;
  rounds: number;
  acs: number;
  kd: number;
  /** Lobby ACS in the same games, for context. */
  lobbyAcs: number;
}

function group(ds: Dataset, key: (p: PlayerMatch) => string): Group[] {
  const map = new Map<string, PlayerMatch[]>();
  for (const p of ds.me) {
    const k = key(p) || 'Unknown';
    map.set(k, [...(map.get(k) ?? []), p]);
  }
  return [...map.entries()]
    .map(([k, ps]) => {
      const ids = new Set(ps.map((p) => p.matchId));
      return {
        key: k,
        games: ps.length,
        wins: ps.filter((p) => p.won).length,
        rounds: ps.reduce((a, p) => a + p.rounds.length, 0),
        acs: METRIC.acs.compute(ps).v,
        kd: METRIC.kd.compute(ps).v,
        lobbyAcs: METRIC.acs.compute(ds.lobby.filter((l) => ids.has(l.matchId))).v,
      };
    })
    .sort((a, b) => b.games - a.games);
}

export const byMap = (ds: Dataset) => group(ds, (p) => p.map);
export const byAgent = (ds: Dataset) => group(ds, (p) => p.agent);
export const byParty = (ds: Dataset) =>
  group(ds, (p) => (p.partySize <= 1 ? 'Solo' : p.partySize === 2 ? 'Duo' : `${p.partySize}-stack`));

export interface DeathSpot {
  map: string;
  callout: string;
  deaths: number;
  /** Share of my deaths on that map. */
  share: number;
  untraded: number;
  isolated: number;
  first: number;
  attack: number;
  medianTimeMs: number;
  topWeapon: string;
}

export function deathSpots(ds: Dataset): DeathSpot[] {
  const out: DeathSpot[] = [];
  const maps = new Map<string, RoundFact[]>();
  for (const p of ds.me) maps.set(p.map, [...(maps.get(p.map) ?? []), ...p.rounds.filter((r) => r.death)]);
  for (const [map, rs] of maps) {
    const spots = new Map<string, RoundFact[]>();
    for (const r of rs) {
      const c = r.death!.callout;
      if (c) spots.set(c, [...(spots.get(c) ?? []), r]);
    }
    for (const [callout, list] of spots) {
      const times = list.map((r) => r.death!.timeMs).sort((a, b) => a - b);
      const weapons = new Map<string, number>();
      for (const r of list) weapons.set(r.death!.weapon, (weapons.get(r.death!.weapon) ?? 0) + 1);
      out.push({
        map,
        callout,
        deaths: list.length,
        share: list.length / rs.length,
        untraded: list.filter((r) => !r.death!.traded).length,
        isolated: list.filter((r) => r.death!.isolated).length,
        first: list.filter((r) => r.death!.first).length,
        attack: list.filter((r) => r.side === 'attack').length,
        medianTimeMs: times[Math.floor(times.length / 2)],
        topWeapon: [...weapons.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '',
      });
    }
  }
  return out.sort((a, b) => b.deaths - a.deaths);
}

export interface WeaponRow {
  weapon: string;
  kills: number;
  rounds: number;
  hsPct: number;
  killsPerRound: number;
}

/** Performance by the gun I bought that round (hits from damage events). */
export function byWeapon(ds: Dataset): WeaponRow[] {
  const map = new Map<string, RoundFact[]>();
  for (const r of ds.me.flatMap((p) => p.rounds)) {
    if (!r.weapon) continue;
    map.set(r.weapon, [...(map.get(r.weapon) ?? []), r]);
  }
  return [...map.entries()]
    .map(([weapon, rs]) => {
      const hs = rs.reduce((a, r) => a + r.headshots, 0);
      const all = rs.reduce((a, r) => a + r.headshots + r.bodyshots + r.legshots, 0);
      const kills = rs.reduce((a, r) => a + r.kills, 0);
      return { weapon, kills, rounds: rs.length, hsPct: all ? hs / all : NaN, killsPerRound: kills / rs.length };
    })
    .filter((w) => w.rounds >= 5)
    .sort((a, b) => b.rounds - a.rounds);
}

export interface SessionRow {
  label: string;
  games: number;
  wins: number;
  acs: number;
}

const SESSION_GAP_MS = 45 * 60_000;

/** Game index inside a play session (games less than 45 min apart). */
export function sessionIndex(ds: Dataset): Map<string, number> {
  const asc = [...ds.me].sort((a, b) => a.startedAt - b.startedAt);
  const idx = new Map<string, number>();
  let i = 0;
  let prevEnd = -Infinity;
  for (const p of asc) {
    const m = ds.byId.get(p.matchId);
    i = p.startedAt - prevEnd > SESSION_GAP_MS ? 1 : i + 1;
    idx.set(p.matchId, i);
    prevEnd = p.startedAt + (m?.lengthMs ?? 40 * 60_000);
  }
  return idx;
}

export function bySessionGame(ds: Dataset): SessionRow[] {
  const idx = sessionIndex(ds);
  const buckets: Record<string, PlayerMatch[]> = { '1st game': [], '2nd game': [], '3rd game': [], '4th+ game': [] };
  for (const p of ds.me) {
    const i = idx.get(p.matchId) ?? 1;
    buckets[i === 1 ? '1st game' : i === 2 ? '2nd game' : i === 3 ? '3rd game' : '4th+ game'].push(p);
  }
  return Object.entries(buckets).map(([label, ps]) => ({
    label,
    games: ps.length,
    wins: ps.filter((p) => p.won).length,
    acs: METRIC.acs.compute(ps).v,
  }));
}

/** Performance in the game right after a win vs right after a loss (same session). */
export function afterResult(ds: Dataset): SessionRow[] {
  const idx = sessionIndex(ds);
  const asc = [...ds.me].sort((a, b) => a.startedAt - b.startedAt);
  const afterWin: PlayerMatch[] = [];
  const afterLoss: PlayerMatch[] = [];
  for (let i = 1; i < asc.length; i++) {
    if ((idx.get(asc[i].matchId) ?? 1) === 1) continue;
    if (asc[i - 1].draw) continue;
    (asc[i - 1].won ? afterWin : afterLoss).push(asc[i]);
  }
  return [
    ['After a win', afterWin],
    ['After a loss', afterLoss],
  ].map(([label, ps]) => {
    const list = ps as PlayerMatch[];
    return { label: label as string, games: list.length, wins: list.filter((p) => p.won).length, acs: METRIC.acs.compute(list).v };
  });
}

/** Utility casts per round for me vs lobby players on the same agent. */
export function utilityByAgent(ds: Dataset) {
  return byAgent(ds)
    .filter((g) => g.games >= 2)
    .map((g) => {
      const mine = ds.me.filter((p) => p.agent === g.key);
      const others = ds.lobby.filter((p) => p.agent === g.key);
      return {
        agent: g.key,
        games: g.games,
        me: METRIC.utilPerRound.compute(mine),
        lobby: METRIC.utilPerRound.compute(others),
      };
    });
}

/** Rolling trend of ACS / KD / win, oldest → newest. */
export function trend(ds: Dataset, window = 5) {
  const asc = [...ds.me].sort((a, b) => a.startedAt - b.startedAt);
  return asc.map((p, i) => {
    const win = asc.slice(Math.max(0, i - window + 1), i + 1);
    return {
      i: i + 1,
      date: new Date(p.startedAt).toLocaleDateString(),
      acs: Math.round(METRIC.acs.compute([p]).v),
      rollingAcs: Math.round(METRIC.acs.compute(win).v),
      rollingWin: Math.round((win.filter((x) => x.won).length / win.length) * 100),
      tier: p.tier,
    };
  });
}
