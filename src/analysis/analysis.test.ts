import { describe, expect, it } from 'vitest';
import { parseLite, parseMatch } from '../data/parse';
import { playerMatch } from './facts';
import { compare, METRIC } from './metrics';
import { buildDataset } from './dataset';
import { roundNotes } from './review';
import type { MapIndex } from '../api/maps';

// Shapes copied from real v4 responses (names replaced).
const p = (puuid: string, team: string) => ({
  puuid,
  name: puuid,
  tag: 'T',
  team_id: team,
  party_id: puuid === 'A' || puuid === 'B' ? 'party1' : puuid,
  agent: { name: 'Jett' },
  tier: { id: 14, name: 'Gold 3' },
  stats: { score: 500, kills: 2, deaths: 1, assists: 0, headshots: 2, bodyshots: 6, legshots: 2, damage: { dealt: 300, received: 200 } },
  ability_casts: { grenade: 2, ability1: 3, ability2: 1, ultimate: 0 },
  behavior: { afk_rounds: 0 },
});
const loc = (x: number, y: number) => ({ x, y });
const rs = (puuid: string, loadout: number, dmg = 0) => ({
  player: { puuid },
  stats: { score: 0, kills: 0, headshots: 1, bodyshots: 2, legshots: 0 },
  damage_events: dmg ? [{ damage: dmg, headshots: 1, bodyshots: 0, legshots: 0 }] : [],
  economy: { loadout_value: loadout, remaining: 0, weapon: { name: 'Vandal' }, armor: { name: 'Heavy Shields' } },
});

const raw = {
  metadata: { match_id: 'm1', map: { name: 'Bind' }, started_at: '2026-11-01T10:00:00Z', game_length_in_ms: 1800000, season: { short: 'e11a6' }, queue: { id: 'competitive' } },
  players: [p('A', 'Red'), p('B', 'Red'), p('X', 'Blue'), p('Y', 'Blue')],
  teams: [
    { team_id: 'Red', rounds: { won: 1, lost: 1 } },
    { team_id: 'Blue', rounds: { won: 1, lost: 1 } },
  ],
  rounds: [
    {
      id: 0, result: 'Elimination', winning_team: 'Red', winning_team_role: 'Attacker',
      plant: { round_time_in_ms: 2500, site: 'A', player: { puuid: 'B' }, location: loc(0, 0) },
      stats: [rs('A', 800, 150), rs('B', 800), rs('X', 800), rs('Y', 800)],
    },
    {
      id: 1, result: 'Elimination', winning_team: 'Blue', winning_team_role: 'Defender',
      stats: [rs('A', 4500), rs('B', 4500), rs('X', 4500), rs('Y', 4500)],
    },
  ],
  kills: [
    // R0: A first blood, B dies, A clutches 1v1.
    { round: 0, time_in_round_in_ms: 1000, killer: { puuid: 'A' }, victim: { puuid: 'X' }, assistants: [], weapon: { name: 'Ghost' }, location: loc(100, 0), player_locations: [{ player: { puuid: 'A' }, location: loc(0, 0) }] },
    { round: 0, time_in_round_in_ms: 2000, killer: { puuid: 'Y' }, victim: { puuid: 'B' }, assistants: [], weapon: { name: 'Ghost' }, location: loc(0, 50), player_locations: [] },
    { round: 0, time_in_round_in_ms: 3000, killer: { puuid: 'A' }, victim: { puuid: 'Y' }, assistants: [], weapon: { name: 'Ghost' }, location: loc(0, 0), player_locations: [] },
    // R1: A dies first far from B (isolated), B trades within 2s.
    { round: 1, time_in_round_in_ms: 10000, killer: { puuid: 'X' }, victim: { puuid: 'A' }, assistants: [], weapon: { name: 'Vandal' }, location: loc(5000, 0), player_locations: [{ player: { puuid: 'B' }, location: loc(0, 0) }, { player: { puuid: 'X' }, location: loc(5200, 0) }] },
    { round: 1, time_in_round_in_ms: 12000, killer: { puuid: 'B' }, victim: { puuid: 'X' }, assistants: [{ puuid: 'A' }], weapon: { name: 'Vandal' }, location: loc(5200, 0), player_locations: [] },
  ],
};

const callouts: MapIndex = {
  Bind: {
    callouts: [
      { name: 'A Short', loc: { x: 5000, y: 0 } },
      { name: 'B Long', loc: { x: -5000, y: 0 } },
    ],
    icon: '',
    xMul: 5.9e-5,
    yMul: -5.9e-5,
    xAdd: 0.576941,
    yAdd: 0.967566,
  },
};

describe('parse', () => {
  const m = parseMatch(raw)!;
  it('reads the v4 shape', () => {
    expect(m.map).toBe('Bind');
    expect(m.players[0]).toMatchObject({ tier: 14, damageDealt: 300, casts: { c: 2, q: 3, e: 1, x: 0 }, partyId: 'party1' });
    expect(m.rounds[0].plant?.site).toBe('A');
    expect(m.rounds[0].players[0]).toMatchObject({ loadout: 800, damage: 150, weapon: 'Vandal' });
    expect(m.kills[3].positions.B).toEqual({ x: 0, y: 0 });
    expect(m.teamRounds).toEqual({ Red: 1, Blue: 1 });
  });
  it('rejects junk', () => {
    expect(parseMatch({})).toBeNull();
    expect(parseMatch(null)).toBeNull();
  });
  it('reads stored-matches entries', () => {
    const l = parseLite({
      meta: { id: 'x', map: { name: 'Bind' }, started_at: '2026-11-26T19:38:29.968Z', season: { short: 'e11a6' } },
      stats: { puuid: 'A', team: 'Red', character: { name: 'Waylay' }, tier: 24, score: 4951, kills: 19, deaths: 9, assists: 4, shots: { head: 6, body: 52, leg: 0 }, damage: { made: 3028, received: 2072 } },
      teams: { red: 13, blue: 5 },
    })!;
    expect(l).toMatchObject({ agent: 'Waylay', tier: 24, roundsWon: 13, roundsLost: 5, headshots: 6, damageDealt: 3028 });
  });
});

describe('facts', () => {
  const m = parseMatch(raw)!;
  const pm = playerMatch(m, 'A', callouts)!;
  const [r0, r1] = pm.rounds;

  it('round 0: first blood, clutch, pistol, plant', () => {
    expect(r0).toMatchObject({ side: 'attack', won: true, firstBlood: true, clutchVs: 1, myBuy: 'pistol', planted: true, aliveAtPlant: true, survived: true, kast: true, damage: 150 });
  });

  it('round 1: isolated first death that got traded, side from winning role', () => {
    expect(r1.side).toBe('attack'); // Blue won as Defender, so Red (A) attacked
    expect(r1.firstDeath).toBe(true);
    expect(r1.death).toMatchObject({ traded: true, isolated: true, callout: 'A Short', first: true });
    expect(r1.death!.mateDist).toBe(5000);
    expect(r1.kast).toBe(true);
    expect(r1.myBuy).toBe('full');
  });

  it('counts trades made by teammates', () => {
    const b = playerMatch(m, 'B', callouts)!;
    expect(b.rounds[1].tradesMade).toBe(1);
    expect(b.partySize).toBe(2);
  });

  it('writes review notes', () => {
    expect(roundNotes(r0).map((n) => n.text)).toContain('1v1 clutch won.');
    expect(roundNotes(r1).some((n) => n.tone === 'bad')).toBe(false); // traded, so not flagged
  });
});

describe('metrics', () => {
  const ds = buildDataset([parseMatch(raw)!], 'A', callouts);
  it('splits me from lobby', () => {
    expect(ds.me).toHaveLength(1);
    expect(ds.lobby).toHaveLength(3);
  });
  it('computes rates', () => {
    expect(METRIC.fbRate.compute(ds.me).v).toBe(0.5);
    expect(METRIC.tradedDeaths.compute(ds.me).v).toBe(1);
    expect(METRIC.acs.compute(ds.me).v).toBe(250);
  });
  it('does not blow up when the lobby value is near zero', () => {
    const c = compare(METRIC.damageDelta, ds.me, ds.lobby);
    expect(Math.abs(c.edge)).toBeLessThanOrEqual(2);
  });
});

describe('replay', async () => {
  const { buildReplay, stateAt } = await import('./replay');
  const m = parseMatch(raw)!;
  const rp = buildReplay(m, 1, 'A');

  it('builds the event list with trade flags', () => {
    expect(rp.events.map((e) => e.kind)).toEqual(['kill', 'kill']);
    expect(rp.events[0]).toMatchObject({ actor: 'X', victim: 'A', traded: true });
    expect(rp.events[1]).toMatchObject({ actor: 'B', victim: 'X', isTrade: true });
  });

  it('interpolates positions and freezes the dead', () => {
    const x = rp.tracks.find((t) => t.puuid === 'X')!;
    expect(stateAt(x, 10000).pos).toEqual({ x: 5200, y: 0 });
    // X dies at 12000 at (5200, 0).
    const dead = stateAt(x, 13000);
    expect(dead.alive).toBe(false);
    expect(dead.pos).toEqual({ x: 5200, y: 0 });
    const a = rp.tracks.find((t) => t.puuid === 'A')!;
    expect(stateAt(a, 9000).alive).toBe(true);
    expect(stateAt(a, 11000).alive).toBe(false);
  });
});
