import type { Kill, Match, Player, Point } from '../data/types';
import { nearestCallout, type MapIndex } from '../api/maps';

export const TRADE_WINDOW_MS = 5000;
/** Nearest teammate further than this (game units ≈ cm) at death = isolated, nobody could trade. */
export const ISOLATED_DIST = 2500;
export const EARLY_DEATH_MS = 30_000;

export type Side = 'attack' | 'defense';
export type Buy = 'pistol' | 'eco' | 'force' | 'full';

export function buyOf(round: number, loadout: number): Buy {
  if (round === 0 || round === 12) return 'pistol';
  if (loadout < 2000) return 'eco';
  if (loadout < 3900) return 'force';
  return 'full';
}

export interface DeathFact {
  timeMs: number;
  killer: string;
  weapon: string;
  loc?: Point;
  callout?: string;
  traded: boolean;
  isolated: boolean;
  /** Distance to the nearest living teammate (undefined if no position data). */
  mateDist?: number;
  first: boolean;
  afterPlant: boolean;
}

export interface RoundFact {
  n: number;
  side: Side;
  won: boolean;
  kills: number;
  assists: number;
  damage: number;
  headshots: number;
  bodyshots: number;
  legshots: number;
  died: boolean;
  death?: DeathFact;
  firstBlood: boolean;
  firstDeath: boolean;
  /** I killed someone who had killed a teammate within the trade window. */
  tradesMade: number;
  kast: boolean;
  clutchVs: number;
  myBuy: Buy;
  teamBuy: Buy;
  enemyBuy: Buy;
  loadout: number;
  weapon: string;
  /** My team planted the spike (attack) / enemy planted (defense). */
  planted: boolean;
  /** I was alive when the spike went down. */
  aliveAtPlant: boolean;
  /** Survived the round. */
  survived: boolean;
  /** Where I got each kill from. */
  killSpots: { callout?: string; weapon: string; timeMs: number }[];
}

export interface PlayerMatch {
  matchId: string;
  map: string;
  startedAt: number;
  puuid: string;
  agent: string;
  team: string;
  tier: number;
  won: boolean;
  draw: boolean;
  roundsWon: number;
  roundsLost: number;
  player: Player;
  partySize: number;
  rounds: RoundFact[];
}

const dist = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

/** My side in a round, derived from the winning team's role. */
function sideOf(m: Match, round: number, team: string): Side {
  const r = m.rounds[round];
  if (r?.winningRole) {
    const winnerAttacks = r.winningRole === 'Attacker';
    const iWon = r.winningTeam === team;
    return winnerAttacks === iWon ? 'attack' : 'defense';
  }
  // Fallback: Red attacks first half; overtime alternates.
  const redAttacks = round < 12 ? true : round < 24 ? false : (round - 24) % 2 === 0;
  return (team === 'Red') === redAttacks ? 'attack' : 'defense';
}

const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);

export function playerMatch(m: Match, puuid: string, callouts: MapIndex = {}): PlayerMatch | null {
  const me = m.players.find((p) => p.puuid === puuid);
  if (!me) return null;
  const team = me.team;
  const teamOf = new Map(m.players.map((p) => [p.puuid, p.team]));
  const mates = m.players.filter((p) => p.team === team && p.puuid !== puuid).map((p) => p.puuid);
  const roundCount = Math.max(m.rounds.length, ...m.kills.map((k) => k.round + 1), 0);
  const roundsWon = m.teamRounds[team] ?? m.rounds.filter((r) => r.winningTeam === team).length;
  const roundsLost = roundCount - roundsWon;

  const killsByRound: Kill[][] = Array.from({ length: roundCount }, () => []);
  for (const k of m.kills) killsByRound[k.round]?.push(k);
  killsByRound.forEach((ks) => ks.sort((a, b) => a.timeMs - b.timeMs));

  const rounds: RoundFact[] = [];
  for (let r = 0; r < roundCount; r++) {
    const ks = killsByRound[r];
    const round = m.rounds[r];
    const rp = round?.players.find((p) => p.puuid === puuid);
    const first = ks[0];
    const myKills = ks.filter((k) => k.killer === puuid);
    const deathK = ks.find((k) => k.victim === puuid);
    const plantT = round?.plant?.timeMs;

    let death: DeathFact | undefined;
    if (deathK) {
      const traded = ks.some(
        (k) =>
          k.victim === deathK.killer &&
          teamOf.get(k.killer) === team &&
          k.timeMs >= deathK.timeMs &&
          k.timeMs - deathK.timeMs <= TRADE_WINDOW_MS,
      );
      const deadBefore = new Set(ks.filter((k) => k.timeMs < deathK.timeMs).map((k) => k.victim));
      const myLoc = deathK.loc;
      const mateDists = mates
        .filter((id) => !deadBefore.has(id) && deathK.positions[id] && myLoc)
        .map((id) => dist(deathK.positions[id], myLoc!));
      const mateDist = mateDists.length ? Math.min(...mateDists) : undefined;
      death = {
        timeMs: deathK.timeMs,
        killer: deathK.killer,
        weapon: deathK.weapon,
        loc: myLoc,
        callout: nearestCallout(callouts, m.map, myLoc),
        traded,
        isolated: mateDist !== undefined ? mateDist > ISOLATED_DIST : false,
        mateDist,
        first: first === deathK,
        afterPlant: plantT !== undefined && deathK.timeMs > plantT,
      };
    }

    // Trades I made: my kill on someone who killed a teammate in the previous 5s.
    const tradesMade = myKills.filter((mk) =>
      ks.some(
        (k) =>
          k.killer === mk.victim &&
          teamOf.get(k.victim) === team &&
          k.victim !== puuid &&
          k.timeMs <= mk.timeMs &&
          mk.timeMs - k.timeMs <= TRADE_WINDOW_MS,
      ),
    ).length;

    // Clutch: first moment I'm the last one alive on my team with enemies left.
    const alive = new Set(m.players.map((p) => p.puuid));
    let clutchVs = 0;
    for (const k of ks) {
      alive.delete(k.victim);
      if (!alive.has(puuid)) break;
      const aliveMates = [...alive].filter((id) => teamOf.get(id) === team);
      const enemies = [...alive].filter((id) => teamOf.get(id) !== team);
      if (aliveMates.length === 1 && enemies.length > 0) {
        clutchVs = enemies.length;
        break;
      }
    }

    const won = round ? round.winningTeam === team : false;
    const assists = ks.filter((k) => k.assistants.includes(puuid)).length;
    const loadOf = (ids: (p: { puuid: string }) => boolean) =>
      avg((round?.players ?? []).filter(ids).map((p) => p.loadout));
    const teamLoad = loadOf((p) => teamOf.get(p.puuid) === team);
    const enemyLoad = loadOf((p) => teamOf.get(p.puuid) !== team);
    const loadout = rp?.loadout ?? 0;

    rounds.push({
      n: r,
      side: sideOf(m, r, team),
      won,
      kills: myKills.length,
      assists,
      damage: rp?.damage ?? 0,
      headshots: rp?.headshots ?? 0,
      bodyshots: rp?.bodyshots ?? 0,
      legshots: rp?.legshots ?? 0,
      died: !!deathK,
      death,
      firstBlood: first?.killer === puuid,
      firstDeath: first?.victim === puuid,
      tradesMade,
      kast: myKills.length > 0 || assists > 0 || !deathK || !!death?.traded,
      clutchVs,
      myBuy: buyOf(r, loadout),
      teamBuy: buyOf(r, teamLoad),
      enemyBuy: buyOf(r, enemyLoad),
      loadout,
      weapon: rp?.weapon || '',
      planted: !!round?.plant,
      aliveAtPlant: plantT !== undefined && (!deathK || deathK.timeMs > plantT),
      survived: !deathK,
      killSpots: myKills.map((k) => ({
        callout: nearestCallout(callouts, m.map, k.positions[puuid]),
        weapon: k.weapon,
        timeMs: k.timeMs,
      })),
    });
  }

  const partySize = me.partyId ? m.players.filter((p) => p.partyId === me.partyId).length : 1;
  return {
    matchId: m.id,
    map: m.map,
    startedAt: m.startedAt,
    puuid,
    agent: me.agent,
    team,
    tier: me.tier,
    won: roundsWon > roundsLost,
    draw: roundsWon === roundsLost,
    roundsWon,
    roundsLost,
    player: me,
    partySize,
    rounds,
  };
}
