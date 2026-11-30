import { useMemo, useState } from 'react';
import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { Dataset } from '../analysis/dataset';
import { comparisons } from '../analysis/coach';
import { pct } from '../analysis/metrics';
import {
  afterResult,
  byAgent,
  byMap,
  byParty,
  bySessionGame,
  byWeapon,
  deathSpots,
  trend,
  utilityByAgent,
  type Group,
} from '../analysis/breakdowns';
import { Card, CompareStat, Empty, PageHeader } from '../ui/common';
import { DeathMap } from '../ui/DeathMap';
import { T, chartAxis, chartTooltip } from '../ui/theme';
import type { MapIndex } from '../api/maps';

const CHART = chartAxis;
const tip = chartTooltip;

function GroupTable({ rows, label }: { rows: Group[]; label: string }) {
  return (
    <table>
      <thead>
        <tr>
          <th>{label}</th>
          <th>Games</th>
          <th>Win</th>
          <th>ACS</th>
          <th>Lobby ACS</th>
          <th>K/D</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((g) => (
          <tr key={g.key}>
            <td>{g.key}</td>
            <td>{g.games}</td>
            <td>{pct(g.wins / g.games)}</td>
            <td className={g.acs >= g.lobbyAcs ? 'good' : 'bad'}>{g.acs.toFixed(0)}</td>
            <td className="muted">{g.lobbyAcs.toFixed(0)}</td>
            <td>{g.kd.toFixed(2)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function DeepDive({ ds, maps: mapInfo }: { ds: Dataset; maps: MapIndex }) {
  const comps = useMemo(() => comparisons(ds), [ds]);
  const groups = [...new Set(comps.map((c) => c.metric.group))];
  const spots = useMemo(() => deathSpots(ds), [ds]);
  const maps = [...new Set(spots.map((s) => s.map))];
  const [spotMap, setSpotMap] = useState<string>(() => byMap(ds)[0]?.key ?? '');
  const shownSpots = spots.filter((s) => !spotMap || s.map === spotMap).slice(0, 12);
  const t = useMemo(() => trend(ds), [ds]);
  const weapons = useMemo(() => byWeapon(ds), [ds]);
  const util = useMemo(() => utilityByAgent(ds), [ds]);
  const sessions = useMemo(() => [...bySessionGame(ds), ...afterResult(ds)], [ds]);

  return (
    <div className="page stack">
      <PageHeader kicker={`Deep dive · ${ds.me.length} games`} bold="By the" italic="numbers" />
      <Card title="You vs your lobbies" sub="Each number is compared with the other 9 players in the same games, so the comparison is always at your rank. Hover a stat for its definition.">
        <div className="stack">
          {groups.map((g) => (
            <div key={g}>
              <div className="label">{g}</div>
              <div className="stats">
                {comps
                  .filter((c) => c.metric.group === g)
                  .map((c) => (
                    <CompareStat key={c.metric.id} c={c} />
                  ))}
              </div>
            </div>
          ))}
        </div>
      </Card>

      <Card title="Form" sub="Rolling 5-game average, oldest to newest.">
        <div style={{ height: 240 }}>
          <ResponsiveContainer>
            <LineChart data={t} margin={{ top: 5, right: 10, left: -15, bottom: 0 }}>
              <CartesianGrid stroke={T.line} vertical={false} />
              <XAxis dataKey="i" {...CHART} tickLine={false} />
              <YAxis yAxisId="acs" {...CHART} tickLine={false} axisLine={false} />
              <YAxis yAxisId="win" orientation="right" domain={[0, 100]} {...CHART} tickLine={false} axisLine={false} unit="%" />
              <Tooltip {...tip} labelFormatter={(i) => `Game ${i} · ${t[Number(i) - 1]?.date ?? ''}`} />
              <Legend wrapperStyle={{ fontSize: 12, fontFamily: 'Barlow, sans-serif' }} />
              <Line yAxisId="acs" dataKey="acs" name="ACS (game)" stroke={T.line} dot={false} strokeWidth={1} />
              <Line yAxisId="acs" dataKey="rollingAcs" name="ACS (5-game avg)" stroke={T.ivory} dot={false} strokeWidth={2} />
              <Line yAxisId="win" dataKey="rollingWin" name="Win % (5-game)" stroke={T.gold} dot={false} strokeWidth={2} />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </Card>

      <Card
        title="Where you die"
        sub="Death locations matched to map callouts. Untraded and isolated deaths at the same spot point to a position you should change."
        right={
          <select value={spotMap} onChange={(e) => setSpotMap(e.target.value)}>
            <option value="">All maps</option>
            {maps.map((m) => (
              <option key={m}>{m}</option>
            ))}
          </select>
        }
      >
        {spotMap && <DeathMap ds={ds} map={spotMap} info={mapInfo[spotMap]} />}
        {shownSpots.length ? (
          <table>
            <thead>
              <tr>
                <th>Map</th>
                <th>Spot</th>
                <th>Deaths</th>
                <th>Share of map deaths</th>
                <th>Untraded</th>
                <th>Isolated</th>
                <th>First death</th>
                <th>Side</th>
                <th>Typical time</th>
                <th>Killed by</th>
              </tr>
            </thead>
            <tbody>
              {shownSpots.map((s) => (
                <tr key={s.map + s.callout}>
                  <td>{s.map}</td>
                  <td>{s.callout}</td>
                  <td>{s.deaths}</td>
                  <td>{pct(s.share)}</td>
                  <td className={s.untraded / s.deaths > 0.8 ? 'bad' : ''}>{pct(s.untraded / s.deaths)}</td>
                  <td>{pct(s.isolated / s.deaths)}</td>
                  <td>{s.first}</td>
                  <td>{s.attack >= s.deaths / 2 ? `attack ${s.attack}/${s.deaths}` : `defense ${s.deaths - s.attack}/${s.deaths}`}</td>
                  <td>{(s.medianTimeMs / 1000).toFixed(0)}s</td>
                  <td>{s.topWeapon}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <Empty>No location data yet.</Empty>
        )}
      </Card>

      <div className="grid wide">
        <Card title="Maps">
          <GroupTable rows={byMap(ds)} label="Map" />
        </Card>
        <Card title="Agents">
          <GroupTable rows={byAgent(ds)} label="Agent" />
        </Card>
      </div>

      <div className="grid wide">
        <Card title="Session length & tilt" sub="Sessions = games less than 45 min apart.">
          <table>
            <thead>
              <tr>
                <th />
                <th>Games</th>
                <th>Win</th>
                <th>ACS</th>
              </tr>
            </thead>
            <tbody>
              {sessions.map((s) => (
                <tr key={s.label}>
                  <td>{s.label}</td>
                  <td>{s.games}</td>
                  <td>{s.games ? pct(s.wins / s.games) : '–'}</td>
                  <td>{s.games ? s.acs.toFixed(0) : '–'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
        <Card title="Solo vs party">
          <GroupTable rows={byParty(ds)} label="Queue" />
        </Card>
      </div>

      <div className="grid wide">
        <Card title="Weapons" sub="By the gun you bought that round (5+ rounds).">
          <table>
            <thead>
              <tr>
                <th>Weapon</th>
                <th>Rounds</th>
                <th>Kills</th>
                <th>Kills / round</th>
                <th>HS%</th>
              </tr>
            </thead>
            <tbody>
              {weapons.map((w) => (
                <tr key={w.weapon}>
                  <td>{w.weapon}</td>
                  <td>{w.rounds}</td>
                  <td>{w.kills}</td>
                  <td>{w.killsPerRound.toFixed(2)}</td>
                  <td>{pct(w.hsPct)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
        <Card title="Utility by agent" sub="Ability casts per round (no ultimates) vs other players on the same agent in your games.">
          {util.length ? (
            <table>
              <thead>
                <tr>
                  <th>Agent</th>
                  <th>Games</th>
                  <th>You</th>
                  <th>Others</th>
                </tr>
              </thead>
              <tbody>
                {util.map((u) => (
                  <tr key={u.agent}>
                    <td>{u.agent}</td>
                    <td>{u.games}</td>
                    <td className={u.lobby.n && u.me.v < u.lobby.v * 0.8 ? 'bad' : ''}>{u.me.v.toFixed(1)}</td>
                    <td className="muted">{u.lobby.n ? u.lobby.v.toFixed(1) : '–'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <Empty>Play 2+ games on an agent to compare.</Empty>
          )}
        </Card>
      </div>
    </div>
  );
}
