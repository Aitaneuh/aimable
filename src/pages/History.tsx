import { useMemo } from 'react';
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { LiteMatch } from '../data/types';
import { pct } from '../analysis/metrics';
import { Card, Empty, PageHeader } from '../ui/common';
import { Rank, RankTick } from '../ui/Rank';
import { T, chartAxis } from '../ui/theme';

interface Row {
  key: string;
  games: number;
  wins: number;
  acs: number;
  kd: number;
  hs: number;
  adr: number;
}

function rollup(ms: LiteMatch[], key: (m: LiteMatch) => string): Row[] {
  const map = new Map<string, LiteMatch[]>();
  for (const m of ms) map.set(key(m) || '?', [...(map.get(key(m) || '?') ?? []), m]);
  return [...map.entries()].map(([k, list]) => {
    const rounds = list.reduce((a, m) => a + m.roundsWon + m.roundsLost, 0) || 1;
    const hs = list.reduce((a, m) => a + m.headshots, 0);
    const hits = list.reduce((a, m) => a + m.headshots + m.bodyshots + m.legshots, 0);
    return {
      key: k,
      games: list.length,
      wins: list.filter((m) => m.roundsWon > m.roundsLost).length,
      acs: list.reduce((a, m) => a + m.score, 0) / rounds,
      adr: list.reduce((a, m) => a + m.damageDealt, 0) / rounds,
      kd: list.reduce((a, m) => a + m.kills, 0) / Math.max(1, list.reduce((a, m) => a + m.deaths, 0)),
      hs: hits ? hs / hits : NaN,
    };
  });
}

function RowTable({ rows, label }: { rows: Row[]; label: string }) {
  return (
    <table>
      <thead>
        <tr>
          <th>{label}</th>
          <th>Games</th>
          <th>Win</th>
          <th>ACS</th>
          <th>ADR</th>
          <th>K/D</th>
          <th>HS%</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.key}>
            <td>{r.key}</td>
            <td>{r.games}</td>
            <td>{pct(r.wins / r.games)}</td>
            <td>{r.acs.toFixed(0)}</td>
            <td>{r.adr.toFixed(0)}</td>
            <td>{r.kd.toFixed(2)}</td>
            <td>{pct(r.hs)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function History({ history, puuid }: { history: LiteMatch[]; puuid: string }) {
  const mine = useMemo(() => history.filter((h) => h.puuid === puuid), [history, puuid]);
  const chart = useMemo(() => {
    const asc = [...mine].sort((a, b) => a.startedAt - b.startedAt);
    return asc.map((m, i) => {
      const win = asc.slice(Math.max(0, i - 19), i + 1);
      const rounds = win.reduce((a, x) => a + x.roundsWon + x.roundsLost, 0) || 1;
      return {
        i: i + 1,
        date: new Date(m.startedAt).toLocaleDateString(),
        tier: m.tier > 2 ? m.tier : null,
        acs: Math.round(win.reduce((a, x) => a + x.score, 0) / rounds),
      };
    });
  }, [mine]);

  if (!mine.length) {
    return (
      <div className="page">
        <Card title="Long-term history">
          <Empty>
            No history loaded. On the Data tab, use "Load long-term history" to pull hundreds of past games (summary
            stats only).
          </Empty>
        </Card>
      </div>
    );
  }

  const tiers = chart.map((c) => c.tier).filter((t): t is number => t !== null);
  const lo = tiers.length ? Math.min(...tiers) - 1 : 12;
  const hi = tiers.length ? Math.max(...tiers) + 1 : 16;
  const tierTicks = Array.from({ length: hi - lo + 1 }, (_, i) => lo + i);

  const seasons = rollup(mine, (m) => m.season).sort((a, b) => b.key.localeCompare(a.key));
  const agents = rollup(mine, (m) => m.agent).sort((a, b) => b.games - a.games);
  const maps = rollup(mine, (m) => m.map).sort((a, b) => b.games - a.games);
  const months = rollup(mine, (m) => new Date(m.startedAt).toISOString().slice(0, 7)).sort((a, b) =>
    b.key.localeCompare(a.key),
  );

  return (
    <div className="page stack">
      <PageHeader kicker={`History · ${mine.length} competitive games`} bold="The long" italic="game" />
      <Card title={`Long-term history: ${mine.length} competitive games`} sub="Rank and 20-game rolling ACS. Summary stats only; round-level coaching uses the detailed games.">
        <div style={{ height: 260 }}>
          <ResponsiveContainer>
            <LineChart data={chart} margin={{ top: 5, right: 10, left: 10, bottom: 0 }}>
              <CartesianGrid stroke={T.line} vertical={false} />
              <XAxis dataKey="i" {...chartAxis} tickLine={false} />
              <YAxis
                yAxisId="tier"
                domain={[tierTicks[0], tierTicks[tierTicks.length - 1]]}
                ticks={tierTicks}
                interval={0}
                stroke={T.muted}
                width={34}
                tick={<RankTick />}
              />
              <YAxis yAxisId="acs" orientation="right" {...chartAxis} />
              <Tooltip
                content={({ active, payload }) => {
                  const d = active ? (payload?.[0]?.payload as (typeof chart)[number] | undefined) : undefined;
                  if (!d) return null;
                  return (
                    <div className="chart-tip">
                      <div className="muted small">{d.date}</div>
                      {d.tier ? <Rank tier={d.tier} size={20} /> : <span className="muted">Unrated</span>}
                      <div>ACS (20-game avg): {d.acs}</div>
                    </div>
                  );
                }}
              />
              <Line yAxisId="tier" type="stepAfter" dataKey="tier" name="Rank" stroke={T.gold} dot={false} connectNulls strokeWidth={2} />
              <Line yAxisId="acs" dataKey="acs" name="ACS (20-game avg)" stroke={T.ivory} dot={false} strokeWidth={2} />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </Card>
      <div className="grid wide">
        <Card title="By month">
          <RowTable rows={months} label="Month" />
        </Card>
        <Card title="By season">
          <RowTable rows={seasons} label="Season" />
        </Card>
      </div>
      <div className="grid wide">
        <Card title="Agents (all time)">
          <RowTable rows={agents} label="Agent" />
        </Card>
        <Card title="Maps (all time)">
          <RowTable rows={maps} label="Map" />
        </Card>
      </div>
    </div>
  );
}
