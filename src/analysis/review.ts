import type { PlayerMatch, RoundFact } from './facts';
import { EARLY_DEATH_MS } from './facts';

export interface RoundNote {
  tone: 'bad' | 'good' | 'info';
  text: string;
}

const t = (ms: number) => {
  const s = Math.round(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

export function roundNotes(r: RoundFact): RoundNote[] {
  const n: RoundNote[] = [];
  const d = r.death;
  if (d) {
    const where = d.callout ? ` at ${d.callout}` : '';
    const mate = d.mateDist !== undefined ? ` (nearest teammate ~${Math.round(d.mateDist / 100)}m away)` : '';
    if (d.first && !d.traded) n.push({ tone: 'bad', text: `Died first${where} at ${t(d.timeMs)}, not traded${mate}.` });
    else if (d.timeMs < EARLY_DEATH_MS && !d.traded)
      n.push({ tone: 'bad', text: `Early death${where} at ${t(d.timeMs)}, not traded${mate}.` });
    else if (d.isolated && !d.traded) n.push({ tone: 'bad', text: `Died alone${where}${mate}.` });
    if (d.afterPlant && !r.won && r.side === 'attack')
      n.push({ tone: 'bad', text: `Died in post-plant${where} and the round was lost.` });
    if (r.damage === 0 && r.assists === 0) n.push({ tone: 'bad', text: 'No damage and no assist this round.' });
  }
  if (r.myBuy === 'full' && r.teamBuy === 'eco') n.push({ tone: 'info', text: 'You full-bought while your team saved.' });
  if (r.myBuy === 'eco' && r.teamBuy === 'full') n.push({ tone: 'info', text: 'You saved while your team bought.' });
  if (r.firstBlood) n.push({ tone: 'good', text: 'First blood.' });
  if (r.tradesMade) n.push({ tone: 'good', text: `Traded a teammate${r.tradesMade > 1 ? ` ×${r.tradesMade}` : ''}.` });
  if (r.kills >= 3) n.push({ tone: 'good', text: `${r.kills}K round.` });
  if (r.clutchVs > 0)
    n.push({ tone: r.won ? 'good' : 'info', text: `1v${r.clutchVs} clutch ${r.won ? 'won' : 'lost'}.` });
  return n;
}

/** Score a round's mistakes so the worst rounds of a match can be listed first. */
export function mistakeScore(r: RoundFact): number {
  return roundNotes(r).filter((x) => x.tone === 'bad').length * (r.won ? 0.5 : 1);
}

export function matchSummary(pm: PlayerMatch) {
  const rs = pm.rounds;
  return {
    firstDeaths: rs.filter((r) => r.firstDeath).length,
    firstBloods: rs.filter((r) => r.firstBlood).length,
    untradedEarly: rs.filter((r) => r.death && r.death.timeMs < EARLY_DEATH_MS && !r.death.traded).length,
    zero: rs.filter((r) => r.died && r.damage === 0 && r.assists === 0).length,
    clutches: rs.filter((r) => r.clutchVs > 0),
    worst: [...rs].sort((a, b) => mistakeScore(b) - mistakeScore(a)).filter((r) => mistakeScore(r) > 0).slice(0, 3),
  };
}
