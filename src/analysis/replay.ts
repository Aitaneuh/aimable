// Turns one round into a timeline for the 2D viewer.
// The API only records positions at kills, the plant and the defuse, so a player's position is
// exact at those moments and linearly interpolated in between.
import type { Match, Point, Snapshot } from '../data/types';
import { TRADE_WINDOW_MS } from './facts';

export interface Sample {
  t: number;
  p: Point;
  view?: number;
}

export interface Track {
  puuid: string;
  name: string;
  team: string;
  agent: string;
  isMe: boolean;
  mate: boolean;
  samples: Sample[];
  deathT?: number;
  deathP?: Point;
}

export interface ReplayEvent {
  t: number;
  kind: 'kill' | 'plant' | 'defuse';
  actor: string;
  victim?: string;
  weapon?: string;
  from?: Point;
  to?: Point;
  /** Kill avenged by the victim's team within 5s. */
  traded?: boolean;
  /** Kill that avenged a death within 5s. */
  isTrade?: boolean;
  site?: string;
  loc?: Point;
}

export interface Replay {
  round: number;
  tracks: Track[];
  events: ReplayEvent[];
  endT: number;
  plant?: { t: number; loc: Point; site: string };
  defuseT?: number;
}

export function buildReplay(m: Match, round: number, me: string): Replay {
  const myTeam = m.players.find((p) => p.puuid === me)?.team;
  const tracks = new Map<string, Track>(
    m.players.map((p) => [
      p.puuid,
      { puuid: p.puuid, name: p.name, team: p.team, agent: p.agent, isMe: p.puuid === me, mate: p.team === myTeam, samples: [] },
    ]),
  );
  const add = (t: number, snap: Snapshot) => {
    for (const [id, p] of Object.entries(snap.positions ?? {})) {
      tracks.get(id)?.samples.push({ t, p, view: snap.views?.[id] });
    }
  };

  const kills = m.kills.filter((k) => k.round === round).sort((a, b) => a.timeMs - b.timeMs);
  const r = m.rounds[round];
  const events: ReplayEvent[] = [];
  const teamOf = new Map(m.players.map((p) => [p.puuid, p.team]));

  for (const k of kills) {
    add(k.timeMs, k);
    const tr = tracks.get(k.victim);
    if (tr && k.loc) {
      tr.samples.push({ t: k.timeMs, p: k.loc });
      tr.deathT = k.timeMs;
      tr.deathP = k.loc;
    }
    const traded = kills.some(
      (o) => o.victim === k.killer && teamOf.get(o.killer) === teamOf.get(k.victim) && o.timeMs >= k.timeMs && o.timeMs - k.timeMs <= TRADE_WINDOW_MS,
    );
    const isTrade = kills.some(
      (o) => o.killer === k.victim && teamOf.get(o.victim) === teamOf.get(k.killer) && o.timeMs <= k.timeMs && k.timeMs - o.timeMs <= TRADE_WINDOW_MS,
    );
    events.push({
      t: k.timeMs,
      kind: 'kill',
      actor: k.killer,
      victim: k.victim,
      weapon: k.weapon,
      from: k.positions[k.killer],
      to: k.loc,
      traded,
      isTrade,
    });
  }
  if (r?.plant) {
    add(r.plant.timeMs, r.plant);
    events.push({ t: r.plant.timeMs, kind: 'plant', actor: r.plant.by, site: r.plant.site, loc: r.plant.loc });
  }
  if (r?.defuse) {
    add(r.defuse.timeMs, r.defuse);
    events.push({ t: r.defuse.timeMs, kind: 'defuse', actor: r.defuse.by, loc: r.defuse.loc });
  }
  events.sort((a, b) => a.t - b.t);
  for (const tr of tracks.values()) tr.samples.sort((a, b) => a.t - b.t);

  return {
    round,
    tracks: [...tracks.values()],
    events,
    endT: (events[events.length - 1]?.t ?? 0) + 2500,
    plant: r?.plant ? { t: r.plant.timeMs, loc: r.plant.loc, site: r.plant.site } : undefined,
    defuseT: r?.defuse?.timeMs,
  };
}

export interface PlayerState {
  track: Track;
  pos?: Point;
  view?: number;
  alive: boolean;
  /** True when the position is exactly known at this moment (within 250ms of a sample). */
  exact: boolean;
}

export function stateAt(tr: Track, t: number): PlayerState {
  const s = tr.samples;
  const alive = tr.deathT === undefined || t < tr.deathT;
  if (!alive) return { track: tr, pos: tr.deathP, alive, exact: true };
  if (!s.length) return { track: tr, alive, exact: false };
  // Last sample at or before t; view angle comes from it (angles aren't interpolated).
  let i = -1;
  while (i + 1 < s.length && s[i + 1].t <= t) i++;
  const prev = i >= 0 ? s[i] : undefined;
  const next = s[i + 1];
  const exact = (!!prev && t - prev.t < 250) || (!!next && next.t - t < 250);
  let pos: Point;
  if (!prev) pos = next.p; // before the first known position: hold it
  else if (!next) pos = prev.p;
  else {
    const f = (t - prev.t) / (next.t - prev.t || 1);
    pos = { x: prev.p.x + (next.p.x - prev.p.x) * f, y: prev.p.y + (next.p.y - prev.p.y) * f };
  }
  const view = [...s].reverse().find((x) => x.t <= t && x.view !== undefined)?.view ?? s.find((x) => x.view !== undefined)?.view;
  return { track: tr, pos, view, alive, exact };
}
