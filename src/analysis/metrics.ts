import type { PlayerMatch, RoundFact } from './facts';

export interface Value {
  v: number;
  /** Sample size the value is based on (rounds, deaths, games…). */
  n: number;
}

export interface MetricDef {
  id: string;
  label: string;
  group: string;
  better: 'higher' | 'lower';
  fmt: (v: number) => string;
  /** Minimum sample before the coach trusts it. */
  minN: number;
  /** Smallest denominator for comparing to the lobby, so near-zero lobby values don't blow up. */
  floor?: number;
  compute(pms: PlayerMatch[]): Value;
  help: string;
}

export const pct = (v: number) => (Number.isFinite(v) ? `${(v * 100).toFixed(0)}%` : '–');
const f0 = (v: number) => (Number.isFinite(v) ? v.toFixed(0) : '–');
const f2 = (v: number) => (Number.isFinite(v) ? v.toFixed(2) : '–');
const f1 = (v: number) => (Number.isFinite(v) ? v.toFixed(1) : '–');
const secs = (v: number) => (Number.isFinite(v) ? `${(v / 1000).toFixed(0)}s` : '–');

const rounds = (pms: PlayerMatch[]) => pms.flatMap((p) => p.rounds);
const ratio = (num: number, den: number): Value => ({ v: den ? num / den : NaN, n: den });
const roundRate = (pms: PlayerMatch[], f: (r: RoundFact) => boolean, filter: (r: RoundFact) => boolean = () => true) => {
  const rs = rounds(pms).filter(filter);
  return ratio(rs.filter(f).length, rs.length);
};
const deaths = (pms: PlayerMatch[]) => rounds(pms).filter((r) => r.death).map((r) => r.death!);
const sum = (pms: PlayerMatch[], f: (p: PlayerMatch) => number) => pms.reduce((a, p) => a + f(p), 0);

export const METRICS: MetricDef[] = [
  // ---- results
  {
    id: 'winRate', label: 'Match win rate', group: 'Overall', better: 'higher', fmt: pct, minN: 5,
    compute: (pms) => ratio(pms.filter((p) => p.won).length, pms.filter((p) => !p.draw).length),
    help: 'Share of games won (draws excluded).',
  },
  {
    id: 'acs', label: 'ACS', group: 'Overall', better: 'higher', fmt: f0, minN: 50,
    compute: (pms) => ratio(sum(pms, (p) => p.player.score), rounds(pms).length),
    help: 'Average combat score per round.',
  },
  {
    id: 'adr', label: 'ADR', group: 'Overall', better: 'higher', fmt: f0, minN: 50,
    compute: (pms) => ratio(sum(pms, (p) => p.player.damageDealt), rounds(pms).length),
    help: 'Average damage per round.',
  },
  {
    id: 'kd', label: 'K/D', group: 'Overall', better: 'higher', fmt: f2, minN: 3,
    compute: (pms) => ({ v: sum(pms, (p) => p.player.kills) / Math.max(1, sum(pms, (p) => p.player.deaths)), n: pms.length }),
    help: 'Kills per death.',
  },
  {
    id: 'kast', label: 'KAST', group: 'Overall', better: 'higher', fmt: pct, minN: 50,
    compute: (pms) => roundRate(pms, (r) => r.kast),
    help: 'Rounds with a Kill, Assist, Survived or got Traded. Measures how often you contribute.',
  },
  {
    id: 'hsPct', label: 'Headshot %', group: 'Aim', better: 'higher', fmt: pct, minN: 100,
    compute: (pms) => {
      const hs = sum(pms, (p) => p.player.headshots);
      return ratio(hs, hs + sum(pms, (p) => p.player.bodyshots + p.player.legshots));
    },
    help: 'Headshots / all hits.',
  },
  {
    id: 'damageDelta', label: 'Damage delta / round', group: 'Aim', better: 'higher', fmt: f0, minN: 50, floor: 40,
    compute: (pms) => ratio(sum(pms, (p) => p.player.damageDealt - p.player.damageReceived), rounds(pms).length),
    help: 'Damage dealt minus damage taken per round. Positive = you win more fights than you lose.',
  },
  // ---- opening duels
  {
    id: 'fdRate', label: 'First deaths / round', group: 'Opening duels', better: 'lower', fmt: pct, minN: 50,
    compute: (pms) => roundRate(pms, (r) => r.firstDeath),
    help: 'How often you are the first player to die in the round. Each one leaves your team 4v5.',
  },
  {
    id: 'fbRate', label: 'First bloods / round', group: 'Opening duels', better: 'higher', fmt: pct, minN: 50,
    compute: (pms) => roundRate(pms, (r) => r.firstBlood),
    help: 'How often you get the first kill of the round.',
  },
  {
    id: 'openingWin', label: 'Opening duel win %', group: 'Opening duels', better: 'higher', fmt: pct, minN: 15,
    compute: (pms) => {
      const rs = rounds(pms);
      const fb = rs.filter((r) => r.firstBlood).length;
      return ratio(fb, fb + rs.filter((r) => r.firstDeath).length);
    },
    help: 'Of the opening duels you take part in, how many you win.',
  },
  {
    id: 'fdAttack', label: 'First deaths on attack', group: 'Opening duels', better: 'lower', fmt: pct, minN: 40,
    compute: (pms) => roundRate(pms, (r) => r.firstDeath, (r) => r.side === 'attack'),
    help: 'First-death rate on attack rounds.',
  },
  {
    id: 'fdDefense', label: 'First deaths on defense', group: 'Opening duels', better: 'lower', fmt: pct, minN: 40,
    compute: (pms) => roundRate(pms, (r) => r.firstDeath, (r) => r.side === 'defense'),
    help: 'First-death rate on defense rounds.',
  },
  // ---- trading & positioning
  {
    id: 'tradedDeaths', label: 'Deaths traded', group: 'Trading & positioning', better: 'higher', fmt: pct, minN: 30,
    compute: (pms) => {
      const d = deaths(pms);
      return ratio(d.filter((x) => x.traded).length, d.length);
    },
    help: `Share of your deaths where a teammate killed your killer within ${5}s.`,
  },
  {
    id: 'isolatedDeaths', label: 'Isolated deaths', group: 'Trading & positioning', better: 'lower', fmt: pct, minN: 30,
    compute: (pms) => {
      const d = deaths(pms).filter((x) => x.mateDist !== undefined);
      return ratio(d.filter((x) => x.isolated).length, d.length);
    },
    help: 'Deaths with no living teammate within ~25m. Nobody could trade you.',
  },
  {
    id: 'earlyUntraded', label: 'Early untraded deaths / round', group: 'Trading & positioning', better: 'lower', fmt: pct, minN: 50,
    compute: (pms) => roundRate(pms, (r) => !!r.death && r.death.timeMs < 30_000 && !r.death.traded),
    help: 'Dying in the first 30s without a trade. The most expensive mistake in Valorant.',
  },
  {
    id: 'tradesMade', label: 'Trades made / round', group: 'Trading & positioning', better: 'higher', fmt: pct, minN: 50,
    compute: (pms) => ratio(rounds(pms).reduce((a, r) => a + r.tradesMade, 0), rounds(pms).length),
    help: 'How often you avenge a teammate within 5s.',
  },
  {
    id: 'survival', label: 'Rounds survived', group: 'Trading & positioning', better: 'higher', fmt: pct, minN: 50,
    compute: (pms) => roundRate(pms, (r) => r.survived),
    help: 'Share of rounds you are alive at the end.',
  },
  {
    id: 'medianDeathTime', label: 'Median time of death', group: 'Trading & positioning', better: 'higher', fmt: secs, minN: 30,
    compute: (pms) => {
      const t = deaths(pms).map((d) => d.timeMs).sort((a, b) => a - b);
      return { v: t.length ? t[Math.floor(t.length / 2)] : NaN, n: t.length };
    },
    help: 'When in the round you usually die.',
  },
  // ---- impact
  {
    id: 'zeroImpact', label: 'Zero-impact rounds', group: 'Impact', better: 'lower', fmt: pct, minN: 50,
    compute: (pms) => roundRate(pms, (r) => r.died && r.damage === 0 && r.assists === 0),
    help: 'Rounds where you died without dealing any damage or getting an assist.',
  },
  {
    id: 'multiKill', label: 'Multi-kill rounds', group: 'Impact', better: 'higher', fmt: pct, minN: 50,
    compute: (pms) => roundRate(pms, (r) => r.kills >= 2),
    help: 'Rounds with 2+ kills.',
  },
  {
    id: 'clutchWin', label: 'Clutch win %', group: 'Impact', better: 'higher', fmt: pct, minN: 15,
    compute: (pms) => {
      const c = rounds(pms).filter((r) => r.clutchVs > 0);
      return ratio(c.filter((r) => r.won).length, c.length);
    },
    help: 'Rounds won when you were the last alive on your team.',
  },
  // ---- sides & spike
  {
    id: 'attackWin', label: 'Attack rounds won', group: 'Sides & spike', better: 'higher', fmt: pct, minN: 40,
    compute: (pms) => roundRate(pms, (r) => r.won, (r) => r.side === 'attack'),
    help: 'Round win rate on attack.',
  },
  {
    id: 'defenseWin', label: 'Defense rounds won', group: 'Sides & spike', better: 'higher', fmt: pct, minN: 40,
    compute: (pms) => roundRate(pms, (r) => r.won, (r) => r.side === 'defense'),
    help: 'Round win rate on defense.',
  },
  {
    id: 'postPlantWin', label: 'Post-plant win %', group: 'Sides & spike', better: 'higher', fmt: pct, minN: 15,
    compute: (pms) => roundRate(pms, (r) => r.won, (r) => r.side === 'attack' && r.planted),
    help: 'Attack rounds won after your team plants.',
  },
  {
    id: 'postPlantDeath', label: 'Died after plant (alive at plant)', group: 'Sides & spike', better: 'lower', fmt: pct, minN: 15,
    compute: (pms) =>
      roundRate(pms, (r) => !!r.death?.afterPlant && !r.won, (r) => r.side === 'attack' && r.aliveAtPlant),
    help: 'Attack rounds where you were alive at plant, then died and the round was lost. Usually over-peeking in post-plant.',
  },
  {
    id: 'retakeWin', label: 'Retake win %', group: 'Sides & spike', better: 'higher', fmt: pct, minN: 15,
    compute: (pms) => roundRate(pms, (r) => r.won, (r) => r.side === 'defense' && r.planted),
    help: 'Defense rounds won after the enemy plants.',
  },
  // ---- economy
  {
    id: 'fullBuyWin', label: 'Full-buy round win %', group: 'Economy', better: 'higher', fmt: pct, minN: 30,
    compute: (pms) => roundRate(pms, (r) => r.won, (r) => r.teamBuy === 'full'),
    help: 'Rounds won when your team has a full buy.',
  },
  {
    id: 'pistolWin', label: 'Pistol round win %', group: 'Economy', better: 'higher', fmt: pct, minN: 10,
    compute: (pms) => roundRate(pms, (r) => r.won, (r) => r.myBuy === 'pistol'),
    help: 'Pistol round win rate.',
  },
  {
    id: 'buyMismatch', label: 'Buy different from team', group: 'Economy', better: 'lower', fmt: pct, minN: 50, floor: 0.05,
    compute: (pms) =>
      roundRate(
        pms,
        (r) => (r.myBuy === 'full' && r.teamBuy === 'eco') || (r.myBuy === 'eco' && r.teamBuy === 'full'),
        (r) => r.myBuy !== 'pistol',
      ),
    help: 'Rounds where you full-bought while the team saved, or saved while the team bought.',
  },
  {
    id: 'ecoKills', label: 'Kills per eco round', group: 'Economy', better: 'higher', fmt: f2, minN: 10,
    compute: (pms) => {
      const rs = rounds(pms).filter((r) => r.myBuy === 'eco');
      return ratio(rs.reduce((a, r) => a + r.kills, 0), rs.length);
    },
    help: 'Kills you get when on a save/eco.',
  },
  // ---- utility
  {
    id: 'utilPerRound', label: 'Ability casts / round', group: 'Utility', better: 'higher', fmt: f1, minN: 50,
    compute: (pms) =>
      ratio(sum(pms, (p) => p.player.casts.c + p.player.casts.q + p.player.casts.e), rounds(pms).length),
    help: 'Non-ultimate ability casts per round. Compare against the same agent in your lobbies.',
  },
];

export const METRIC = Object.fromEntries(METRICS.map((m) => [m.id, m])) as Record<string, MetricDef>;

export interface Comparison {
  metric: MetricDef;
  me: Value;
  lobby: Value;
  /** Positive = better than lobby, scaled relative to lobby value. */
  edge: number;
}

export function compare(metric: MetricDef, me: PlayerMatch[], lobby: PlayerMatch[]): Comparison {
  const a = metric.compute(me);
  const b = metric.compute(lobby);
  const scale = Math.max(Math.abs(b.v), metric.floor ?? 0.02);
  const rel = Number.isFinite(a.v) && Number.isFinite(b.v) ? Math.max(-2, Math.min(2, (a.v - b.v) / scale)) : 0;
  return { metric, me: a, lobby: b, edge: metric.better === 'higher' ? rel : -rel };
}
