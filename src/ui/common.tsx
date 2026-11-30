import type { ReactNode } from 'react';
import type { Comparison } from '../analysis/metrics';
import type { Finding } from '../analysis/coach';

/** Editorial page header: small kicker, bold condensed title with an italic serif accent word. */
export function PageHeader({ kicker, bold, italic, sub, right }: { kicker: ReactNode; bold: string; italic: string; sub?: ReactNode; right?: ReactNode }) {
  return (
    <header className="page-head">
      <div>
        <div className="kicker">{kicker}</div>
        <h1>
          {bold} <em>{italic}</em>
        </h1>
        {sub && <p className="lede">{sub}</p>}
      </div>
      {right}
    </header>
  );
}

export function Card({ title, sub, children, right }: { title?: ReactNode; sub?: ReactNode; children: ReactNode; right?: ReactNode }) {
  return (
    <section className="card">
      {(title || right) && (
        <div className="card-head">
          <div>
            {title && <h3>{title}</h3>}
            {sub && <p className="small muted">{sub}</p>}
          </div>
          {right}
        </div>
      )}
      {children}
    </section>
  );
}

export function Stat({ label, value, sub, tone }: { label: string; value: ReactNode; sub?: ReactNode; tone?: 'good' | 'bad' }) {
  return (
    <div className="stat">
      <div className="k">{label}</div>
      <div className={`v ${tone ?? ''}`}>{value}</div>
      {sub && <div className="ref">{sub}</div>}
    </div>
  );
}

export function CompareStat({ c }: { c: Comparison }) {
  const enough = c.me.n >= c.metric.minN;
  const tone = !enough ? undefined : c.edge > 0.08 ? 'good' : c.edge < -0.08 ? 'bad' : undefined;
  return (
    <div className="stat" title={c.metric.help}>
      <div className="k">{c.metric.label}</div>
      <div className={`v ${tone ?? ''}`}>{c.metric.fmt(c.me.v)}</div>
      <div className="ref">
        lobby {c.metric.fmt(c.lobby.v)}
        {!enough && ' · small sample'}
      </div>
    </div>
  );
}

export function FindingCard({ f, rank, onGoal, hasGoal }: { f: Finding; rank?: number; onGoal?(): void; hasGoal?: boolean }) {
  return (
    <div className={`finding ${f.kind}`}>
      <div className="finding-head">
        {rank !== undefined && <span className="rank">{rank}</span>}
        <div>
          <div className="area">
            {f.area}
            {f.minor && <span className="tag">small gap</span>}
          </div>
          <h3>{f.title}</h3>
        </div>
      </div>
      <p>{f.summary}</p>
      {f.evidence.length > 0 && (
        <ul className="evidence">
          {f.evidence.map((e) => (
            <li key={e}>{e}</li>
          ))}
        </ul>
      )}
      {f.actions.length > 0 && (
        <>
          <div className="label">What to do</div>
          <ul className="actions">
            {f.actions.map((a) => (
              <li key={a}>{a}</li>
            ))}
          </ul>
        </>
      )}
      {onGoal && f.goalMetric && (
        <button className="btn secondary small-btn" disabled={hasGoal} onClick={onGoal}>
          {hasGoal ? 'Tracking as goal' : 'Track as goal'}
        </button>
      )}
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="muted">{children}</p>;
}
