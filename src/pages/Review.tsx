import { useEffect, useMemo, useRef, useState } from 'react';
import type { Dataset } from '../analysis/dataset';
import { matchSummary, mistakeScore, roundNotes } from '../analysis/review';
import { METRIC } from '../analysis/metrics';
import type { PlayerMatch } from '../analysis/facts';
import { MATCH_VERSION } from '../data/types';
import { Rank } from '../ui/Rank';
import { Card, PageHeader } from '../ui/common';
import { RoundViewer } from '../ui/RoundViewer';
import { fetchMatch } from '../api/henrik';
import { putMatches } from '../data/db';
import type { Data } from '../state';

const date = (t: number) =>
  new Date(t).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });

interface Ctx {
  data: Data;
  region: string;
}

function MatchDetail({ pm, ds, onBack, ctx }: { pm: PlayerMatch; ds: Dataset; onBack(): void; ctx: Ctx }) {
  const [onlyFlagged, setOnlyFlagged] = useState(false);
  const [round, setRound] = useState(() => matchSummary(pm).worst[0]?.n ?? 0);
  const [upgrade, setUpgrade] = useState<'idle' | 'loading' | 'failed'>('idle');
  const viewerRef = useRef<HTMLDivElement>(null);
  const s = matchSummary(pm);
  const m = ds.byId.get(pm.matchId)!;

  // Games saved by the first version have positions but no view angles: re-fetch once.
  useEffect(() => {
    if ((m.v ?? 1) >= MATCH_VERSION || upgrade !== 'idle') return;
    setUpgrade('loading');
    fetchMatch(ctx.region, m.id)
      .then(async (fresh) => {
        if (fresh) {
          await putMatches([fresh]);
          await ctx.data.reload();
        }
        setUpgrade('idle');
      })
      .catch(() => setUpgrade('failed'));
  }, [m, ctx, upgrade]);

  const deathT = pm.rounds[round]?.death?.timeMs;

  const showRound = (n: number) => {
    setRound(n);
    viewerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };
  const lobby = ds.lobby.filter((p) => p.matchId === pm.matchId);
  const board = [pm, ...lobby].sort((a, b) => b.player.score - a.player.score);
  const rounds = onlyFlagged ? pm.rounds.filter((r) => mistakeScore(r) > 0) : pm.rounds;

  return (
    <div className="page stack">
      <PageHeader
        kicker={`${date(pm.startedAt)} · ${pm.agent}`}
        bold={pm.map}
        italic={pm.won ? 'victory' : pm.draw ? 'draw' : 'defeat'}
        sub={
          <span className="match-head">
            <span className={`score ${pm.won ? 'good' : pm.draw ? '' : 'bad'}`}>
              {pm.roundsWon} – {pm.roundsLost}
            </span>
          </span>
        }
        right={
          <button className="btn secondary" onClick={onBack}>
            ← All matches
          </button>
        }
      />

      <Card title="Coach's notes">
        <ul className="evidence">
          <li>
            {pm.player.kills}/{pm.player.deaths}/{pm.player.assists}, ACS {METRIC.acs.fmt(METRIC.acs.compute([pm]).v)}, HS{' '}
            {METRIC.hsPct.fmt(METRIC.hsPct.compute([pm]).v)}, KAST {METRIC.kast.fmt(METRIC.kast.compute([pm]).v)}.
          </li>
          <li>
            Opening duels: {s.firstBloods} first bloods, {s.firstDeaths} first deaths.
          </li>
          <li>
            {s.untradedEarly} early deaths without a trade, {s.zero} rounds with no damage and no assist.
          </li>
          {s.clutches.length > 0 && (
            <li>
              Clutches:{' '}
              {s.clutches.map((r) => `R${r.n + 1} 1v${r.clutchVs} ${r.won ? 'won' : 'lost'}`).join(', ')}.
            </li>
          )}
          {s.worst.length > 0 && (
            <li>
              Rounds to rewatch:{' '}
              {s.worst.map((r, i) => (
                <span key={r.n}>
                  {i > 0 && ', '}
                  <button className="link" onClick={() => showRound(r.n)}>
                    R{r.n + 1}
                  </button>
                </span>
              ))}
              .
            </li>
          )}
        </ul>
      </Card>

      <div ref={viewerRef}>
        <Card
          title="Round viewer"
          sub="Everyone's position and view direction at each kill, plant and defuse. Rounds where you died open 3s before your death. Space = play/pause, arrow keys = previous/next kill. Red dot = you died that round."
          right={
            upgrade === 'loading' ? (
              <span className="small muted">Loading view directions…</span>
            ) : upgrade === 'failed' ? (
              <span className="small bad">Could not load view directions</span>
            ) : undefined
          }
        >
          <RoundViewer
            match={m}
            pm={pm}
            info={ctx.data.callouts[m.map]}
            agents={ctx.data.agents}
            round={round}
            onRound={setRound}
            startAt={deathT !== undefined ? Math.max(0, deathT - 3000) : undefined}
          />
        </Card>
      </div>

      <Card
        title="Round by round"
        right={
          <label className="row small">
            <input type="checkbox" checked={onlyFlagged} onChange={(e) => setOnlyFlagged(e.target.checked)} /> Only rounds with mistakes
          </label>
        }
      >
        <table>
          <thead>
            <tr>
              <th>R</th>
              <th>Side</th>
              <th>Result</th>
              <th>Buy (you / team / enemy)</th>
              <th>K</th>
              <th>Dmg</th>
              <th>Notes</th>
            </tr>
          </thead>
          <tbody>
            {rounds.map((r) => (
              <tr
                key={r.n}
                className={`clickable ${mistakeScore(r) > 0 && !r.won ? 'flag' : ''} ${r.n === round ? 'selected' : ''}`}
                onClick={() => showRound(r.n)}
                title="Show this round in the viewer"
              >
                <td>{r.n + 1}</td>
                <td>{r.side === 'attack' ? 'ATK' : 'DEF'}</td>
                <td className={r.won ? 'good' : 'bad'}>
                  {r.won ? 'Won' : 'Lost'}
                  {m.rounds[r.n]?.result ? <span className="muted small"> · {m.rounds[r.n].result}</span> : null}
                </td>
                <td className="small">
                  {r.myBuy}
                  {r.weapon ? ` (${r.weapon})` : ''} / {r.teamBuy} / {r.enemyBuy}
                </td>
                <td>{r.kills}</td>
                <td>{r.damage}</td>
                <td>
                  {roundNotes(r).map((n) => (
                    <div key={n.text} className={`note ${n.tone}`}>
                      {n.text}
                    </div>
                  ))}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>

      <Card title="Scoreboard">
        <table>
          <thead>
            <tr>
              <th>Player</th>
              <th>Agent</th>
              <th>Rank</th>
              <th>ACS</th>
              <th>K/D/A</th>
              <th>FB / FD</th>
            </tr>
          </thead>
          <tbody>
            {board.map((p) => (
              <tr key={p.puuid} className={p.puuid === pm.puuid ? 'me' : ''}>
                <td className={p.team === pm.team ? '' : 'muted'}>
                  {p.player.name}#{p.player.tag}
                </td>
                <td>{p.agent}</td>
                <td>
                  <Rank tier={p.tier} size={20} />
                </td>
                <td>{METRIC.acs.fmt(METRIC.acs.compute([p]).v)}</td>
                <td>
                  {p.player.kills}/{p.player.deaths}/{p.player.assists}
                </td>
                <td>
                  {p.rounds.filter((r) => r.firstBlood).length} / {p.rounds.filter((r) => r.firstDeath).length}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </div>
  );
}

export function Review({ ds, data, region }: { ds: Dataset; data: Data; region: string }) {
  const ctx = useMemo(() => ({ data, region }), [data, region]);
  const [sel, setSel] = useState<string | null>(null);
  const rows = useMemo(() => ds.me.map((pm) => ({ pm, s: matchSummary(pm) })), [ds]);
  const pm = sel ? ds.me.find((p) => p.matchId === sel) : undefined;
  if (pm) return <MatchDetail key={pm.matchId} pm={pm} ds={ds} ctx={ctx} onBack={() => setSel(null)} />;

  return (
    <div className="page stack">
      <PageHeader kicker={`Match review · ${ds.me.length} games`} bold="Round by" italic="round" />
      <Card title="Your games" sub="Pick a game to see every round with the coach's notes. Rewatch the flagged rounds in the in-game replay.">
        <table className="clickable-rows">
          <thead>
            <tr>
              <th>Date</th>
              <th>Map</th>
              <th>Agent</th>
              <th>Score</th>
              <th>K/D/A</th>
              <th>ACS</th>
              <th>FB/FD</th>
              <th>Early untraded deaths</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ pm, s }) => (
              <tr key={pm.matchId} onClick={() => setSel(pm.matchId)}>
                <td>{date(pm.startedAt)}</td>
                <td>{pm.map}</td>
                <td>{pm.agent}</td>
                <td className={pm.won ? 'good' : pm.draw ? '' : 'bad'}>
                  {pm.roundsWon}-{pm.roundsLost}
                </td>
                <td>
                  {pm.player.kills}/{pm.player.deaths}/{pm.player.assists}
                </td>
                <td>{METRIC.acs.fmt(METRIC.acs.compute([pm]).v)}</td>
                <td>
                  {s.firstBloods}/{s.firstDeaths}
                </td>
                <td className={s.untradedEarly >= 5 ? 'bad' : ''}>{s.untradedEarly}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </div>
  );
}
