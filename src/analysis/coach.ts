import type { Dataset } from './dataset';
import { compare, METRIC, METRICS, pct, type Comparison } from './metrics';
import { afterResult, byAgent, byMap, bySessionGame, deathSpots, utilityByAgent } from './breakdowns';

export interface Finding {
  id: string;
  kind: 'weakness' | 'strength';
  area: string;
  title: string;
  /** Higher = more important. */
  priority: number;
  summary: string;
  evidence: string[];
  actions: string[];
  /** Metric to track as a goal. */
  goalMetric?: string;
  /** Small gap only: shown as a lower-key priority. */
  minor?: boolean;
}

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

/** Confidence 0..1 from sample size vs the metric's minimum. */
const conf = (c: Comparison) => clamp(c.me.n / (c.metric.minN * 2), 0, 1);
const ok = (c: Comparison) => c.me.n >= c.metric.minN && Number.isFinite(c.me.v) && Number.isFinite(c.lobby.v);
const vs = (c: Comparison) => `${c.metric.label}: ${c.metric.fmt(c.me.v)} (lobby ${c.metric.fmt(c.lobby.v)})`;

export function coach(ds: Dataset): Finding[] {
  if (ds.me.length < 3) return [];
  const C = Object.fromEntries(METRICS.map((m) => [m.id, compare(m, ds.me, ds.lobby)])) as Record<string, Comparison>;
  const major = rules(ds, C, 1);
  const weakCount = major.length;
  const out: Finding[] = [...major];
  // An average player at their rank rarely has big gaps. Still name the relatively weakest areas.
  if (weakCount < 3) {
    const seen = new Set(major.map((f) => f.id));
    const minor = rules(ds, C, 0.25)
      .filter((f) => !seen.has(f.id))
      .map((f) => ({ ...f, priority: f.priority * 0.5, minor: true }))
      .sort((a, b) => b.priority - a.priority)
      .slice(0, 3 - weakCount);
    out.push(...minor);
  }

  // Strengths: biggest positive edges with a solid sample.
  const strengths = Object.values(C)
    .filter((c) => ok(c) && c.edge > 0.12)
    .sort((a, b) => b.edge * conf(b) - a.edge * conf(a))
    .slice(0, 4);
  for (const c of strengths) {
    out.push({
      id: `strength-${c.metric.id}`,
      kind: 'strength',
      area: c.metric.group,
      title: `Strong ${c.metric.label}`,
      priority: c.edge * conf(c) * 100,
      summary: `${c.metric.fmt(c.me.v)} vs ${c.metric.fmt(c.lobby.v)} for your lobbies.`,
      evidence: [c.metric.help],
      actions: [],
    });
  }

  return out.sort((a, b) => b.priority - a.priority);
}

/** Weakness rules. `k` scales the thresholds (1 = only clear gaps, lower = also small gaps). */
function rules(ds: Dataset, C: Record<string, Comparison>, k: number): Finding[] {
  const out: Finding[] = [];
  const weak = (id: string, threshold: number) => ok(C[id]) && C[id].edge < -threshold * k;
  const pr = (id: string, weight: number) => weight * clamp(-C[id].edge, 0, 1.5) * conf(C[id]) * 100;

  const spots = deathSpots(ds);
  const topEarlySpots = spots
    .filter((s) => s.deaths >= 4 && s.untraded / s.deaths > 0.6)
    .slice(0, 3)
    .map((s) => `${s.callout} on ${s.map} (${s.deaths} deaths, ${s.untraded} untraded)`);

  // 1. Early untraded deaths
  if (weak('earlyUntraded', 0.15)) {
    out.push({
      id: 'earlyUntraded',
      kind: 'weakness',
      area: 'Trading & positioning',
      title: 'You die early without getting traded',
      priority: pr('earlyUntraded', 1.3),
      summary:
        'Dying in the first 30 seconds with nobody trading you is the costliest mistake in Valorant: your team plays the whole round 4v5 for nothing.',
      evidence: [
        vs(C.earlyUntraded),
        vs(C.isolatedDeaths),
        vs(C.tradedDeaths),
        ...(topEarlySpots.length ? [`Most common spots: ${topEarlySpots.join('; ')}`] : []),
      ],
      actions: [
        'Before you take first contact, make sure a teammate is close enough to swing right after you (a few metres, same angle).',
        'If you are not the entry, do not dry-peek the first angle: let the duelist or your utility go first.',
        'On defense: after first contact, fall back instead of re-peeking the same angle.',
      ],
      goalMetric: 'earlyUntraded',
    });
  }

  // 2. First deaths. Entry players die first a lot by design; only flag it when those duels are lost.
  const winsOpenings = ok(C.openingWin) && C.openingWin.edge > 0.05;
  if (weak('fdRate', 0.15) && !winsOpenings) {
    const atk = C.fdAttack;
    const def = C.fdDefense;
    const worse = ok(atk) && ok(def) ? (atk.edge < def.edge ? 'attack' : 'defense') : null;
    out.push({
      id: 'fdRate',
      kind: 'weakness',
      area: 'Opening duels',
      title: 'You die first too often',
      priority: pr('fdRate', 1.2),
      summary: `You are the first death in ${pct(C.fdRate.me.v)} of rounds (lobby ${pct(C.fdRate.lobby.v)}).${
        worse ? ` Worst on ${worse}.` : ''
      }`,
      evidence: [vs(C.fdRate), vs(C.fbRate), vs(C.openingWin), ...(worse ? [vs(atk), vs(def)] : [])],
      actions:
        worse === 'defense'
          ? [
              'Stop holding the most common angle. Play an off-angle, or play one step back so the enemy has to clear you.',
              'Do not peek for info alone: use a drone/flash/recon, or wait for the enemy to come to you.',
              'After you get a kill or are spotted, reposition. Same-angle repeeks are where the first deaths come from.',
            ]
          : [
              'If you are not on an entry agent, do not walk in first. Stay a few metres behind the entry so you can trade them.',
              'Enter behind your own utility (flash, smoke, stun), never dry.',
              'Clear common angles one at a time with your crosshair already on head height.',
            ],
      goalMetric: 'fdRate',
    });
  }

  // 3. Losing opening duels you take
  if (weak('openingWin', 0.1) && !out.some((f) => f.id === 'fdRate')) {
    out.push({
      id: 'openingWin',
      kind: 'weakness',
      area: 'Opening duels',
      title: 'You lose most of the opening duels you take',
      priority: pr('openingWin', 1.0),
      summary: `You win ${pct(C.openingWin.me.v)} of your opening duels (lobby ${pct(C.openingWin.lobby.v)}).`,
      evidence: [vs(C.openingWin), vs(C.hsPct)],
      actions: [
        'Take duels on your terms: peek when the enemy is flashed, distracted or turned towards a teammate.',
        'Jiggle-peek to get info before committing to a wide swing.',
        'Counter-strafe before shooting, every time. Shots fired while moving are what lose even duels.',
      ],
      goalMetric: 'openingWin',
    });
  }

  // 4. Not trading teammates
  if (weak('tradesMade', 0.2)) {
    out.push({
      id: 'tradesMade',
      kind: 'weakness',
      area: 'Trading & positioning',
      title: "You rarely trade your teammates",
      priority: pr('tradesMade', 1.0),
      summary: 'When a teammate dies next to you, the enemy who killed them is usually exposed for a second. You are not punishing that enough.',
      evidence: [vs(C.tradesMade), vs(C.isolatedDeaths)],
      actions: [
        'Play close to your entry. If you are more than a few metres behind, you cannot trade.',
        'When you hear your teammate fight, swing immediately. Hesitating is what turns a trade into a 2-for-0.',
        'Pre-aim the spot their killer must be standing in.',
      ],
      goalMetric: 'tradesMade',
    });
  }

  // 5. Isolated deaths
  if (weak('isolatedDeaths', 0.15) && !out.some((f) => f.id === 'earlyUntraded')) {
    out.push({
      id: 'isolatedDeaths',
      kind: 'weakness',
      area: 'Trading & positioning',
      title: 'You die alone',
      priority: pr('isolatedDeaths', 0.9),
      summary: 'Many of your deaths happen with no teammate within ~25 m, so nobody can trade you.',
      evidence: [vs(C.isolatedDeaths), vs(C.tradedDeaths)],
      actions: [
        'Lurking only works if you get info or kills. If you die alone often, play with the team instead.',
        'On defense, ask for a teammate on the same site in the rounds that matter.',
      ],
      goalMetric: 'isolatedDeaths',
    });
  }

  // 6. Headshot %
  if (weak('hsPct', 0.15)) {
    out.push({
      id: 'hsPct',
      kind: 'weakness',
      area: 'Aim',
      title: 'Your headshot rate is below your lobbies',
      priority: pr('hsPct', 0.8),
      summary:
        'With good raw aim, a low ranked HS% almost always means crosshair placement (aiming at bodies or the floor between fights) or shooting while moving.',
      evidence: [vs(C.hsPct), vs(C.damageDelta)],
      actions: [
        'Walk with your crosshair at head height on every corner you clear.',
        'Tap or burst at range; only spray up close.',
        'In deathmatch, play with counter-strafing only and no running shots.',
      ],
      goalMetric: 'hsPct',
    });
  }

  // 7. Zero-impact rounds
  if (weak('zeroImpact', 0.15)) {
    out.push({
      id: 'zeroImpact',
      kind: 'weakness',
      area: 'Impact',
      title: 'Too many rounds where you die without doing anything',
      priority: pr('zeroImpact', 0.9),
      summary: `In ${pct(C.zeroImpact.me.v)} of rounds you die with 0 damage and no assist (lobby ${pct(C.zeroImpact.lobby.v)}).`,
      evidence: [vs(C.zeroImpact), vs(C.kast)],
      actions: [
        'If you can not win a fight, at least use utility first: a flash or molly that gets an assist turns a zero round into a KAST round.',
        'Avoid wide swings into multiple enemies. Isolate one angle at a time.',
      ],
      goalMetric: 'zeroImpact',
    });
  }

  // 8. Post-plant over-peeking
  if (weak('postPlantDeath', 0.2)) {
    out.push({
      id: 'postPlantDeath',
      kind: 'weakness',
      area: 'Sides & spike',
      title: 'You throw post-plant rounds',
      priority: pr('postPlantDeath', 0.9),
      summary: 'After your team plants, you often die and the round is lost. In post-plant, the defenders have to come to you.',
      evidence: [vs(C.postPlantDeath), vs(C.postPlantWin)],
      actions: [
        'After the plant, play time. Hold a spot that sees the spike from a distance instead of peeking for kills.',
        'Save utility (mollies, stuns) for the defuse.',
        'Never re-peek the same angle after a kill in post-plant.',
      ],
      goalMetric: 'postPlantDeath',
    });
  }

  // 9. Retakes
  if (weak('retakeWin', 0.2)) {
    out.push({
      id: 'retakeWin',
      kind: 'weakness',
      area: 'Sides & spike',
      title: 'Retakes are not working',
      priority: pr('retakeWin', 0.6),
      summary: 'When the enemy plants, your team rarely gets the round back.',
      evidence: [vs(C.retakeWin), vs(C.defenseWin)],
      actions: [
        'Group up before retaking: wait for 2-3 teammates instead of trickling in one by one.',
        'Retake together behind utility, and check the time: the defuse takes 7s (3.5s for half).',
      ],
      goalMetric: 'retakeWin',
    });
  }

  // 10. Side imbalance
  if (ok(C.attackWin) && ok(C.defenseWin)) {
    const gap = C.attackWin.me.v - C.defenseWin.me.v;
    if (Math.abs(gap) > 0.12 * Math.max(k, 0.5)) {
      const weakSide = gap < 0 ? 'attack' : 'defense';
      if (C[weakSide === 'attack' ? 'attackWin' : 'defenseWin'].edge < 0) out.push({
        id: 'sides',
        kind: 'weakness',
        area: 'Sides & spike',
        title: `Your ${weakSide} is weaker than your ${weakSide === 'attack' ? 'defense' : 'attack'}`,
        priority: 40 * clamp(Math.abs(gap) / 0.25, 0, 1.5),
        summary: `You win ${pct(C.attackWin.me.v)} of attack rounds and ${pct(C.defenseWin.me.v)} of defense rounds.`,
        evidence: [vs(C.attackWin), vs(C.defenseWin), vs(weakSide === 'attack' ? C.fdAttack : C.fdDefense)],
        actions:
          weakSide === 'attack'
            ? [
                'Attack with a plan: commit to a site with utility, instead of all five players running around.',
                'Use the first 30-40s for info and map control rather than rushing.',
                'Learn 1-2 default setups per map on your agent.',
              ]
            : [
                'Learn one solid setup per site for each map with your agent.',
                'Use utility to delay pushes instead of fighting 1v3.',
                'Rotate early on info (sound, utility), not after the spike is down.',
              ],
        goalMetric: weakSide === 'attack' ? 'attackWin' : 'defenseWin',
      });
    }
  }

  // 11. Economy
  if (weak('buyMismatch', 0.3) && C.buyMismatch.me.v > 0.08) {
    out.push({
      id: 'buyMismatch',
      kind: 'weakness',
      area: 'Economy',
      title: 'You buy differently from your team',
      priority: pr('buyMismatch', 0.6),
      summary: `In ${pct(C.buyMismatch.me.v)} of rounds you either full-buy while your team saves or save while they buy.`,
      evidence: [vs(C.buyMismatch), vs(C.fullBuyWin)],
      actions: [
        "Look at the team's credits before buying, and call the buy in the first seconds.",
        'If you can full-buy but the team can not, drop a gun instead.',
      ],
      goalMetric: 'buyMismatch',
    });
  }
  if (weak('fullBuyWin', 0.12)) {
    out.push({
      id: 'fullBuyWin',
      kind: 'weakness',
      area: 'Economy',
      title: 'You lose too many full-buy rounds',
      priority: pr('fullBuyWin', 0.7),
      summary: 'Full-buy rounds are where games are decided. Losing them points to mid-round decisions and duels, not economy.',
      evidence: [vs(C.fullBuyWin)],
      actions: ['Review a full-buy round you lost in Match review and look at how you died.'],
      goalMetric: 'fullBuyWin',
    });
  }

  // 12. Utility vs same agent
  for (const u of utilityByAgent(ds)) {
    if (u.me.n < 40 || u.lobby.n < 40) continue;
    const rel = (u.me.v - u.lobby.v) / u.lobby.v;
    if (rel < -0.25) {
      out.push({
        id: `util-${u.agent}`,
        kind: 'weakness',
        area: 'Utility',
        title: `You use less utility on ${u.agent} than others do`,
        priority: 45 * clamp(-rel / 0.5, 0, 1.5),
        summary: `${u.me.v.toFixed(1)} ability casts per round on ${u.agent}, vs ${u.lobby.v.toFixed(1)} for other ${u.agent} players in your lobbies.`,
        evidence: [`${u.games} games on ${u.agent}`],
        actions: [
          'Dying with utility unused is wasted value. Use at least one ability every round before or during your fight.',
          `Learn 2-3 standard ${u.agent} lineups or setups per map you play.`,
        ],
        goalMetric: 'utilPerRound',
      });
    }
  }

  // 13. Map pool
  const maps = byMap(ds).filter((g) => g.games >= 4);
  const overallWin = ds.me.filter((p) => p.won).length / ds.me.length;
  for (const g of maps) {
    const wr = g.wins / g.games;
    if (wr < overallWin - 0.2 && g.acs < g.lobbyAcs) {
      out.push({
        id: `map-${g.key}`,
        kind: 'weakness',
        area: 'Map pool',
        title: `${g.key} is your worst map`,
        priority: 30 * clamp((overallWin - wr) / 0.3, 0, 1.5),
        summary: `${g.wins}W-${g.games - g.wins}L on ${g.key} (overall ${pct(overallWin)} wins), ACS ${g.acs.toFixed(0)} vs lobby ${g.lobbyAcs.toFixed(0)}.`,
        evidence: deathSpots(ds)
          .filter((s) => s.map === g.key)
          .slice(0, 3)
          .map((s) => `You die most at ${s.callout} (${s.deaths} deaths)`),
        actions: [
          `Watch one pro VOD on ${g.key} with your agent, and copy their default positions.`,
          'Check the death spots below; changing your position at the top one is a quick win.',
        ],
      });
    }
  }

  // 14. Agent pool
  const agents = byAgent(ds);
  if (ds.me.length >= 15 && agents.filter((a) => a.games >= 1).length >= 5) {
    const best = [...agents].filter((a) => a.games >= 3).sort((a, b) => b.acs - a.acs)[0];
    out.push({
      id: 'agentPool',
      kind: 'weakness',
      area: 'Agent pool',
      title: 'Your agent pool is spread too wide',
      priority: 30,
      summary: `You played ${agents.length} agents in ${ds.me.length} games. Climbing is easier with 2-3 agents you know deeply.`,
      evidence: agents.slice(0, 5).map((a) => `${a.key}: ${a.games} games, ${a.wins}W, ACS ${a.acs.toFixed(0)}`),
      actions: [
        best ? `Focus on ${best.key} (your best ACS) plus one agent of another role.` : 'Pick 2 agents and stick with them.',
      ],
    });
  }

  // 15. Tilt / session length
  const sess = bySessionGame(ds);
  const early = sess.slice(0, 2).reduce((a, s) => ({ g: a.g + s.games, w: a.w + s.wins }), { g: 0, w: 0 });
  const late = sess.slice(2).reduce((a, s) => ({ g: a.g + s.games, w: a.w + s.wins }), { g: 0, w: 0 });
  if (early.g >= 5 && late.g >= 5 && late.w / late.g < early.w / early.g - 0.15) {
    out.push({
      id: 'sessionLength',
      kind: 'weakness',
      area: 'Mental',
      title: 'You get worse the longer you play',
      priority: 45,
      summary: `Games 1-2 of a session: ${pct(early.w / early.g)} wins. Game 3 and later: ${pct(late.w / late.g)} wins.`,
      evidence: sess.filter((s) => s.games).map((s) => `${s.label}: ${s.wins}/${s.games} wins, ACS ${s.acs.toFixed(0)}`),
      actions: [
        'Cap ranked sessions at 2-3 games, then take a real break (15+ min away from the screen).',
        'Stop after 2 losses in a row.',
      ],
    });
  }
  const ar = afterResult(ds);
  const [aw, al] = ar;
  if (aw.games >= 4 && al.games >= 4 && al.wins / al.games < aw.wins / aw.games - 0.2) {
    out.push({
      id: 'tilt',
      kind: 'weakness',
      area: 'Mental',
      title: 'Losses carry over into your next game',
      priority: 40,
      summary: `After a win you win ${pct(aw.wins / aw.games)} of the next games; after a loss only ${pct(al.wins / al.games)}.`,
      evidence: ar.map((s) => `${s.label}: ${s.wins}/${s.games} wins, ACS ${s.acs.toFixed(0)}`),
      actions: ['After a loss, take 5 minutes, or play a deathmatch to reset before queueing again.'],
    });
  }

  // 16. Clutch
  if (ok(C.clutchWin) && C.clutchWin.me.n >= 10 && C.clutchWin.edge < -0.3) {
    out.push({
      id: 'clutch',
      kind: 'weakness',
      area: 'Impact',
      title: 'Clutches slip away',
      priority: pr('clutchWin', 0.5),
      summary: `You win ${pct(C.clutchWin.me.v)} of your clutch situations (lobby ${pct(C.clutchWin.lobby.v)}).`,
      evidence: [vs(C.clutchWin)],
      actions: [
        'In clutches, slow down: use the spike and the timer, and fight one enemy at a time.',
        'Fake the defuse (tap and release) to bait enemies into peeking.',
      ],
      goalMetric: 'clutchWin',
    });
  }

  return out;
}

export function comparisons(ds: Dataset): Comparison[] {
  return METRICS.map((m) => compare(m, ds.me, ds.lobby));
}

export { METRIC };
