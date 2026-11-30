import { MATCH_VERSION, type Kill, type LiteMatch, type Match, type Player, type Point, type Round, type RoundPlayer, type Snapshot } from './types';

type J = any; // eslint-disable-line @typescript-eslint/no-explicit-any

const num = (v: unknown, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const str = (v: unknown) => (typeof v === 'string' ? v : '');
const pt = (v: J): Point | undefined =>
  v && typeof v.x === 'number' && typeof v.y === 'number' ? { x: v.x, y: v.y } : undefined;

function player(p: J): Player {
  const s = p.stats ?? {};
  const c = p.ability_casts ?? {};
  return {
    puuid: str(p.puuid),
    name: str(p.name),
    tag: str(p.tag),
    team: str(p.team_id),
    partyId: str(p.party_id),
    agent: str(p.agent?.name),
    tier: num(p.tier?.id),
    score: num(s.score),
    kills: num(s.kills),
    deaths: num(s.deaths),
    assists: num(s.assists),
    headshots: num(s.headshots),
    bodyshots: num(s.bodyshots),
    legshots: num(s.legshots),
    damageDealt: num(s.damage?.dealt),
    damageReceived: num(s.damage?.received),
    casts: { c: num(c.grenade), q: num(c.ability1), e: num(c.ability2), x: num(c.ultimate) },
    afkRounds: num(p.behavior?.afk_rounds),
  };
}

function roundPlayer(s: J): RoundPlayer {
  const st = s.stats ?? {};
  const dmg = (s.damage_events ?? []).reduce((a: number, d: J) => a + num(d.damage), 0);
  return {
    puuid: str(s.player?.puuid),
    score: num(st.score),
    kills: num(st.kills),
    headshots: num(st.headshots),
    bodyshots: num(st.bodyshots),
    legshots: num(st.legshots),
    damage: dmg,
    loadout: num(s.economy?.loadout_value),
    remaining: num(s.economy?.remaining),
    weapon: str(s.economy?.weapon?.name),
    armor: str(s.economy?.armor?.name),
    afk: !!s.was_afk,
  };
}

function snapshot(list: J[] | undefined): Required<Snapshot> {
  const positions: Record<string, Point> = {};
  const views: Record<string, number> = {};
  for (const pl of list ?? []) {
    const id = str(pl.player?.puuid);
    const p = pt(pl.location);
    if (!id || !p) continue;
    positions[id] = p;
    if (typeof pl.view_radians === 'number') views[id] = pl.view_radians;
  }
  return { positions, views };
}

function round(r: J, i: number): Round {
  const plant = r.plant
    ? {
        timeMs: num(r.plant.round_time_in_ms),
        site: str(r.plant.site),
        by: str(r.plant.player?.puuid),
        loc: pt(r.plant.location) ?? { x: 0, y: 0 },
        ...snapshot(r.plant.player_locations),
      }
    : undefined;
  const defuse = r.defuse
    ? {
        timeMs: num(r.defuse.round_time_in_ms),
        by: str(r.defuse.player?.puuid),
        loc: pt(r.defuse.location),
        ...snapshot(r.defuse.player_locations),
      }
    : undefined;
  return {
    n: num(r.id, i),
    winningTeam: str(r.winning_team),
    winningRole: str(r.winning_team_role),
    result: str(r.result),
    plant,
    defuse,
    players: (r.stats ?? []).map(roundPlayer),
  };
}

function kill(k: J): Kill {
  const { positions, views } = snapshot(k.player_locations);
  return {
    round: num(k.round),
    timeMs: num(k.time_in_round_in_ms),
    killer: str(k.killer?.puuid),
    victim: str(k.victim?.puuid),
    assistants: (k.assistants ?? []).map((a: J) => str(a?.puuid)).filter(Boolean),
    weapon: str(k.weapon?.name) || 'Ability',
    loc: pt(k.location),
    positions,
    views,
  };
}

/** Parses one match from the v4 matches endpoint. Returns null for incomplete data. */
export function parseMatch(m: J): Match | null {
  const md = m?.metadata;
  if (!md?.match_id || !Array.isArray(m.players) || !Array.isArray(m.rounds)) return null;
  const teamRounds: Record<string, number> = {};
  for (const t of m.teams ?? []) teamRounds[str(t.team_id)] = num(t.rounds?.won);
  const started = Date.parse(str(md.started_at));
  return {
    v: MATCH_VERSION,
    id: md.match_id,
    map: str(md.map?.name),
    startedAt: Number.isFinite(started) ? started : 0,
    lengthMs: num(md.game_length_in_ms),
    season: str(md.season?.short),
    queue: str(md.queue?.id),
    players: m.players.map(player).filter((p: Player) => p.puuid),
    rounds: m.rounds.map(round),
    kills: (m.kills ?? []).map(kill).filter((k: Kill) => k.killer && k.victim),
    teamRounds,
  };
}

/** Parses one entry of v1 stored-matches. */
export function parseLite(e: J): LiteMatch | null {
  const meta = e?.meta;
  const s = e?.stats;
  if (!meta?.id || !s?.puuid) return null;
  const team = str(s.team);
  const red = num(e.teams?.red);
  const blue = num(e.teams?.blue);
  const mine = team.toLowerCase() === 'red' ? red : blue;
  const theirs = team.toLowerCase() === 'red' ? blue : red;
  const started = Date.parse(str(meta.started_at));
  return {
    id: meta.id,
    puuid: s.puuid,
    map: str(meta.map?.name),
    startedAt: Number.isFinite(started) ? started : 0,
    season: str(meta.season?.short),
    agent: str(s.character?.name),
    tier: num(s.tier),
    team,
    score: num(s.score),
    kills: num(s.kills),
    deaths: num(s.deaths),
    assists: num(s.assists),
    headshots: num(s.shots?.head),
    bodyshots: num(s.shots?.body),
    legshots: num(s.shots?.leg),
    damageDealt: num(s.damage?.made),
    damageReceived: num(s.damage?.received),
    roundsWon: mine,
    roundsLost: theirs,
  };
}
