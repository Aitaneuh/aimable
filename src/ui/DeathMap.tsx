import type { MapInfo } from '../api/maps';
import { toUV } from '../api/maps';
import type { Dataset } from '../analysis/dataset';
import { T } from './theme';

const S = 1000;

/** Every one of my deaths on a map: red = not traded, amber = traded. Ring = first death of the round. */
export function DeathMap({ ds, map, info }: { ds: Dataset; map: string; info?: MapInfo }) {
  if (!info?.icon) return null;
  const deaths = ds.me
    .filter((p) => p.map === map)
    .flatMap((p) => p.rounds.filter((r) => r.death?.loc).map((r) => ({ r, d: r.death! })));
  return (
    <div className="death-map">
      <svg viewBox={`0 0 ${S} ${S}`} className="minimap">
        <image href={info.icon} width={S} height={S} />
        {deaths.map(({ r, d }, i) => {
          const p = toUV(info, d.loc!);
          return (
            <g key={i} transform={`translate(${p.x * S},${p.y * S})`}>
              <title>
                {`${r.side === 'attack' ? 'Attack' : 'Defense'} · ${(d.timeMs / 1000).toFixed(0)}s · ${d.weapon}${d.traded ? ' · traded' : ' · not traded'}${d.callout ? ` · ${d.callout}` : ''}`}
              </title>
              <circle r={9} fill={d.traded ? T.gold : T.bad} opacity={0.85} stroke="#000" strokeWidth={1.5} />
              {d.first && <circle r={15} fill="none" stroke={T.ivory} strokeWidth={2.5} />}
            </g>
          );
        })}
      </svg>
      <div className="legend small">
        <span><i style={{ background: T.bad }} /> not traded</span>
        <span><i style={{ background: T.gold }} /> traded</span>
        <span><i className="ring" /> first death of the round</span>
        <span className="muted">{deaths.length} deaths · hover a dot for details</span>
      </div>
    </div>
  );
}
