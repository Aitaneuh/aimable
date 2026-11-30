import { useEffect, useMemo, useRef, useState } from 'react';
import type { Match, Point } from '../data/types';
import { toUV, viewUV, type AgentIcons, type MapInfo } from '../api/maps';
import { buildReplay, stateAt, type ReplayEvent } from '../analysis/replay';
import type { PlayerMatch } from '../analysis/facts';
import { roundNotes } from '../analysis/review';

const S = 1000; // SVG size
import { T } from './theme';

const MATE = T.good;
const ENEMY = T.bad;

const clock = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

interface Props {
  match: Match;
  pm: PlayerMatch;
  info?: MapInfo;
  agents: AgentIcons;
  round: number;
  onRound(r: number): void;
  /** Round time (ms) to open at; defaults to just before the first event. */
  startAt?: number;
}

export function RoundViewer({ match, pm, info, agents, round, onRound, startAt }: Props) {
  const replay = useMemo(() => buildReplay(match, round, pm.puuid), [match, round, pm.puuid]);
  const openAt = startAt ?? Math.max(0, (replay.events[0]?.t ?? 0) - 1500);
  const [t, setT] = useState(openAt);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(2);
  const [labels, setLabels] = useState(false);
  const last = useRef(0);

  // New round: reset to the opening moment, paused.
  useEffect(() => {
    setT(openAt);
    setPlaying(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [replay]);

  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    last.current = performance.now();
    const tick = (now: number) => {
      const dt = now - last.current;
      last.current = now;
      setT((x) => {
        const nx = x + dt * speed;
        if (nx >= replay.endT) {
          setPlaying(false);
          return replay.endT;
        }
        return nx;
      });
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, speed, replay.endT]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.tagName === 'INPUT') return;
      if (e.code === 'Space') {
        e.preventDefault();
        setPlaying((p) => !p);
      } else if (e.code === 'ArrowRight') jump(1);
      else if (e.code === 'ArrowLeft') jump(-1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const jump = (dir: 1 | -1) => {
    setPlaying(false);
    const evs = replay.events;
    const target = dir > 0 ? evs.find((e) => e.t > t + 1) : [...evs].reverse().find((e) => e.t < t - 1);
    setT(target ? target.t : dir > 0 ? replay.endT : 0);
  };

  if (!info?.icon) {
    return <p className="muted">No minimap available for {match.map}.</p>;
  }

  const uv = (p: Point) => {
    const q = toUV(info, p);
    return { x: q.x * S, y: q.y * S };
  };
  const states = replay.tracks.map((tr) => stateAt(tr, t));
  const nameOf = (id?: string) => replay.tracks.find((x) => x.puuid === id);
  const recentKills = replay.events.filter((e) => e.kind === 'kill' && e.t <= t && t - e.t < 1800);
  const planted = replay.plant && t >= replay.plant.t;
  const defused = replay.defuseT !== undefined && t >= replay.defuseT;
  const rf = pm.rounds[round];
  const notes = rf ? roundNotes(rf) : [];

  return (
    <div className="viewer">
      <div className="round-strip">
        {pm.rounds.map((r) => (
          <button
            key={r.n}
            className={`chip ${r.won ? 'won' : 'lost'} ${r.n === round ? 'active' : ''}`}
            onClick={() => onRound(r.n)}
            title={`Round ${r.n + 1}: ${r.won ? 'won' : 'lost'}${r.died ? ', you died' : ''}`}
          >
            {r.n + 1}
            {r.died && <span className="dot" />}
          </button>
        ))}
      </div>

      <div className="viewer-body">
        <div className="map-wrap">
          <svg viewBox={`0 0 ${S} ${S}`} className="minimap">
            <defs>
              <clipPath id="agent-clip" clipPathUnits="objectBoundingBox">
                <circle cx="0.5" cy="0.5" r="0.5" />
              </clipPath>
              <marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                <path d="M0,0 L10,5 L0,10 z" fill={T.ivory} />
              </marker>
            </defs>
            <image href={info.icon} width={S} height={S} />

            {labels &&
              info.callouts.map((c) => {
                const p = uv(c.loc);
                return (
                  <text key={c.name} x={p.x} y={p.y} className="callout">
                    {c.name}
                  </text>
                );
              })}

            {replay.plant && planted && (() => {
              const p = uv(replay.plant.loc);
              return (
                <g transform={`translate(${p.x},${p.y})`}>
                  <rect x={-11} y={-11} width={22} height={22} transform="rotate(45)" fill={defused ? MATE : T.gold} stroke="#000" strokeWidth={2} />
                  <text y={-18} className="spike-label">
                    {defused ? 'DEFUSED' : `SPIKE ${replay.plant.site}`}
                  </text>
                </g>
              );
            })()}

            {recentKills.map((e, i) => {
              if (!e.from || !e.to) return null;
              const a = uv(e.from);
              const b = uv(e.to);
              const fade = 1 - (t - e.t) / 1800;
              return (
                <line key={i} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={T.ivory} strokeWidth={3} strokeDasharray="10 6" opacity={fade} markerEnd="url(#arrow)" />
              );
            })}

            {states
              .filter((s) => s.pos)
              .sort((a, b) => Number(a.alive) - Number(b.alive) || Number(a.track.isMe) - Number(b.track.isMe))
              .map((s) => {
                const p = uv(s.pos!);
                const color = s.track.mate ? MATE : ENEMY;
                if (!s.alive) {
                  return (
                    <g key={s.track.puuid} transform={`translate(${p.x},${p.y})`} opacity={0.75}>
                      <path d="M-9,-9 L9,9 M9,-9 L-9,9" stroke={color} strokeWidth={5} strokeLinecap="round" />
                      {s.track.isMe && <circle r={15} fill="none" stroke={T.ivory} strokeWidth={2} />}
                    </g>
                  );
                }
                const dir = s.view !== undefined ? viewUV(info, s.view) : null;
                const icon = agents[s.track.agent];
                return (
                  <g key={s.track.puuid} transform={`translate(${p.x},${p.y})`} opacity={s.exact ? 1 : 0.8}>
                    {dir && (
                      <path
                        d={`M0,0 L${cone(dir, -0.35)} A70,70 0 0,1 ${cone(dir, 0.35)} Z`}
                        fill={color}
                        opacity={0.28}
                      />
                    )}
                    <circle r={s.track.isMe ? 22 : 18} fill={T.bg} stroke={s.track.isMe ? T.ivory : color} strokeWidth={s.track.isMe ? 5 : 4} />
                    {s.track.isMe && <circle r={17} fill="none" stroke={color} strokeWidth={3} />}
                    {icon ? (
                      <image href={icon} x={-15} y={-15} width={30} height={30} clipPath="url(#agent-clip)" />
                    ) : (
                      <text className="agent-fallback">{s.track.agent.slice(0, 2)}</text>
                    )}
                    {s.track.isMe && (
                      <text y={38} className="me-label">
                        YOU
                      </text>
                    )}
                  </g>
                );
              })}
          </svg>
          <div className="map-hud">
            <span>
              R{round + 1} · {rf?.side === 'attack' ? 'Attack' : 'Defense'} · {clock(t)}
            </span>
            <span className={rf?.won ? 'good' : 'bad'}>{rf?.won ? 'Won' : 'Lost'}</span>
          </div>
        </div>

        <div className="feed">
          <div className="controls">
            <button className="btn secondary" onClick={() => jump(-1)} title="Previous event (←)">
              ⏮
            </button>
            <button
              className="btn"
              onClick={() => {
                if (t >= replay.endT) setT(0);
                setPlaying((p) => !p);
              }}
              title="Play / pause (space)"
            >
              {playing ? '❚❚' : '▶'}
            </button>
            <button className="btn secondary" onClick={() => jump(1)} title="Next event (→)">
              ⏭
            </button>
            <select value={speed} onChange={(e) => setSpeed(Number(e.target.value))}>
              {[0.5, 1, 2, 4].map((s) => (
                <option key={s} value={s}>
                  {s}×
                </option>
              ))}
            </select>
            <label className="row small">
              <input type="checkbox" checked={labels} onChange={(e) => setLabels(e.target.checked)} /> Callouts
            </label>
          </div>
          <input
            type="range"
            className="scrub"
            min={0}
            max={replay.endT}
            step={50}
            value={t}
            onChange={(e) => {
              setPlaying(false);
              setT(Number(e.target.value));
            }}
          />

          {notes.length > 0 && (
            <div className="round-notes">
              {notes.map((n) => (
                <div key={n.text} className={`note ${n.tone}`}>
                  {n.text}
                </div>
              ))}
            </div>
          )}

          <div className="events">
            {replay.events.map((e, i) => (
              <EventRow key={i} e={e} past={e.t <= t} me={pm.puuid} name={(id) => nameOf(id)} onClick={() => { setPlaying(false); setT(e.t); }} />
            ))}
            {!replay.events.length && <p className="muted small">No kills recorded this round.</p>}
          </div>
          <p className="small muted">
            Positions are exact at each kill, plant and defuse (from the match data). Movement in between is
            interpolated, so treat it as approximate.
          </p>
        </div>
      </div>
    </div>
  );
}

function cone(dir: Point, spread: number) {
  const a = Math.atan2(dir.y, dir.x) + spread;
  return `${(Math.cos(a) * 70).toFixed(1)},${(Math.sin(a) * 70).toFixed(1)}`;
}

function EventRow({
  e,
  past,
  me,
  name,
  onClick,
}: {
  e: ReplayEvent;
  past: boolean;
  me: string;
  name(id?: string): { name: string; agent: string; mate: boolean } | undefined;
  onClick(): void;
}) {
  const a = name(e.actor);
  const v = name(e.victim);
  const mine = e.actor === me || e.victim === me;
  const who = (x?: { name: string; agent: string; mate: boolean }, id?: string) =>
    x ? (
      <span className={x.mate ? 'mate' : 'enemy'}>
        {id === me ? 'You' : x.agent}
      </span>
    ) : (
      '?'
    );
  return (
    <button className={`event ${past ? 'past' : ''} ${mine ? 'mine' : ''}`} onClick={onClick}>
      <span className="time">{clock(e.t)}</span>
      {e.kind === 'kill' ? (
        <span>
          {who(a, e.actor)} <span className="muted">[{e.weapon}]</span> {who(v, e.victim)}
          {e.isTrade && <span className="tag good-tag" title="This kill avenged a teammate within 5s">trade</span>}
          {e.traded && <span className="tag" title="The victim's team killed the killer within 5s">traded back</span>}
        </span>
      ) : e.kind === 'plant' ? (
        <span>
          {who(a, e.actor)} planted on {e.site}
        </span>
      ) : (
        <span>{who(a, e.actor)} defused</span>
      )}
    </button>
  );
}
