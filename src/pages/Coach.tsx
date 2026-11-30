import { useMemo } from 'react';
import type { Dataset } from '../analysis/dataset';
import { coach, comparisons } from '../analysis/coach';
import { goalProgress, suggestTarget, useGoals } from '../analysis/goals';
import { METRIC } from '../analysis/metrics';
import { Card, Empty, FindingCard, PageHeader, Stat } from '../ui/common';
import { Rank } from '../ui/Rank';

export function Coach({ ds }: { ds: Dataset }) {
  const findings = useMemo(() => coach(ds), [ds]);
  const comps = useMemo(() => Object.fromEntries(comparisons(ds).map((c) => [c.metric.id, c])), [ds]);
  const [goals, addGoal, removeGoal] = useGoals();

  const weaknesses = findings.filter((f) => f.kind === 'weakness');
  const strengths = findings.filter((f) => f.kind === 'strength');
  const top = weaknesses.slice(0, 3);
  const rest = weaknesses.slice(3);

  const wins = ds.me.filter((p) => p.won).length;
  const losses = ds.me.filter((p) => !p.won && !p.draw).length;
  const myTier = ds.me[0]?.tier ?? 0;
  const lobbyTiers = ds.lobby.map((p) => p.tier).filter((t) => t > 2);
  const lobbyTier = lobbyTiers.length ? lobbyTiers.reduce((a, b) => a + b, 0) / lobbyTiers.length : 0;

  const setGoal = (metricId: string) => {
    const c = comps[metricId];
    addGoal({
      id: `${metricId}-${Date.now()}`,
      metric: metricId,
      baseline: c.me.v,
      target: suggestTarget(metricId, c.me.v, c.lobby.v),
      createdAt: ds.me[0]?.startedAt ?? Date.now(),
    });
  };

  return (
    <div className="page stack">
      <PageHeader
        kicker={`Coach report · last ${ds.me.length} games`}
        bold="Your game,"
        italic="decoded"
        sub="Every number is measured against the other players in your own games, so the comparison is always at your rank."
      />
      <div className="stats">
        <Stat label="Games analysed" value={ds.me.length} sub={`${wins}W ${losses}L`} />
        <Stat
          label="Rank (last game)"
          value={<Rank tier={myTier} size={30} />}
          sub={
            lobbyTier ? (
              <>
                lobbies avg <Rank tier={lobbyTier} size={16} />
              </>
            ) : undefined
          }
        />
        <Stat label="ACS" value={METRIC.acs.fmt(comps.acs.me.v)} sub={`lobby ${METRIC.acs.fmt(comps.acs.lobby.v)}`} tone={comps.acs.edge > 0 ? 'good' : 'bad'} />
        <Stat label="K/D" value={METRIC.kd.fmt(comps.kd.me.v)} sub={`lobby ${METRIC.kd.fmt(comps.kd.lobby.v)}`} tone={comps.kd.edge > 0 ? 'good' : 'bad'} />
        <Stat label="KAST" value={METRIC.kast.fmt(comps.kast.me.v)} sub={`lobby ${METRIC.kast.fmt(comps.kast.lobby.v)}`} tone={comps.kast.edge > 0 ? 'good' : 'bad'} />
        <Stat label="First death / round" value={METRIC.fdRate.fmt(comps.fdRate.me.v)} sub={`lobby ${METRIC.fdRate.fmt(comps.fdRate.lobby.v)}`} tone={comps.fdRate.edge > 0 ? 'good' : 'bad'} />
      </div>

      {ds.me.length < 10 && (
        <p className="warn small">
          Only {ds.me.length} games so far. The coach gets much more reliable with 30+ games, so load more on the Data tab.
        </p>
      )}

      <Card title="Your 3 priorities" sub="The biggest gaps between you and the players in your own games, weighted by how much they cost rounds.">
        {top.length ? (
          <div className="stack">
            {top.map((f, i) => (
              <FindingCard
                key={f.id}
                f={f}
                rank={i + 1}
                hasGoal={goals.some((g) => g.metric === f.goalMetric)}
                onGoal={f.goalMetric ? () => setGoal(f.goalMetric!) : undefined}
              />
            ))}
          </div>
        ) : (
          <Empty>No clear weakness compared to your lobbies. Load more games, or look at Deep dive for the details.</Empty>
        )}
      </Card>

      {top.length > 0 && (
        <Card title="Game plan for your next session" sub="Keep only these in mind while you play. One thing per priority.">
          <ol className="plan">
            {top.map((f) => (
              <li key={f.id}>
                <span>
                  <b>{f.title}.</b> {f.actions[0]}
                </span>
              </li>
            ))}
          </ol>
        </Card>
      )}

      <Card title="Goals" sub="Progress is measured only on games played after you set the goal.">
        {goals.length ? (
          <table>
            <thead>
              <tr>
                <th>Goal</th>
                <th>Start</th>
                <th>Target</th>
                <th>Since then</th>
                <th>Games</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {goals.map((g) => {
                const p = goalProgress(g, ds);
                return (
                  <tr key={g.id}>
                    <td>{p.metric.label}</td>
                    <td>{p.metric.fmt(g.baseline)}</td>
                    <td>{p.metric.fmt(g.target)}</td>
                    <td className={p.reached ? 'good' : p.improved ? '' : p.games ? 'bad' : ''}>
                      {p.games ? p.metric.fmt(p.now.v) : 'play some games'}
                      {p.reached && ' ✓'}
                    </td>
                    <td>{p.games}</td>
                    <td>
                      <button className="link" onClick={() => removeGoal(g.id)}>
                        remove
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        ) : (
          <Empty>Click "Track as goal" on a priority to follow it over your next games.</Empty>
        )}
      </Card>

      {strengths.length > 0 && (
        <Card title="Strengths" sub="Where you are clearly above your lobbies. Keep doing this.">
          <div className="grid">
            {strengths.map((f) => (
              <FindingCard key={f.id} f={f} />
            ))}
          </div>
        </Card>
      )}

      {rest.length > 0 && (
        <Card title="Also noticed">
          <div className="stack">
            {rest.map((f) => (
              <FindingCard
                key={f.id}
                f={f}
                hasGoal={goals.some((g) => g.metric === f.goalMetric)}
                onGoal={f.goalMetric ? () => setGoal(f.goalMetric!) : undefined}
              />
            ))}
          </div>
        </Card>
      )}
    </div>
  );
}
