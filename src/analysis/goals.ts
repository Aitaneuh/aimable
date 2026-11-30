import type { Dataset } from './dataset';
import { useServerState } from '../api/useServerState';
import { METRIC } from './metrics';

export interface Goal {
  id: string;
  metric: string;
  baseline: number;
  target: number;
  createdAt: number;
}

export function useGoals(): [Goal[], (g: Goal) => void, (id: string) => void] {
  const [goals, setGoals] = useServerState<Goal[]>('goals', []);
  return [
    goals,
    (g) => setGoals((gs) => [...gs.filter((x) => x.metric !== g.metric), g]),
    (id) => setGoals((gs) => gs.filter((x) => x.id !== id)),
  ];
}

/** A target ~20% of the way from my value towards (and a bit past) the lobby value. */
export function suggestTarget(metricId: string, me: number, lobby: number): number {
  const m = METRIC[metricId];
  const better = m.better === 'higher' ? Math.max(me, lobby) : Math.min(me, lobby);
  const step = Math.abs(lobby - me) * 0.2 || Math.abs(me) * 0.1;
  return m.better === 'higher' ? better + step : Math.max(0, better - step);
}

export function goalProgress(g: Goal, ds: Dataset) {
  const m = METRIC[g.metric];
  const since = ds.me.filter((p) => p.startedAt > g.createdAt);
  const now = since.length ? m.compute(since) : { v: NaN, n: 0 };
  const reached = Number.isFinite(now.v) && (m.better === 'higher' ? now.v >= g.target : now.v <= g.target);
  const improved = Number.isFinite(now.v) && (m.better === 'higher' ? now.v > g.baseline : now.v < g.baseline);
  return { metric: m, games: since.length, now, reached, improved };
}
