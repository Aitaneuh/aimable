import { createContext, useContext } from 'react';
import type { RankIcons } from '../api/maps';
import { tierName } from '../data/types';
import { T } from './theme';

export const RankContext = createContext<RankIcons>({});

/** Rank icon + name. `tier` may be fractional (lobby averages); it is rounded. */
export function Rank({ tier, size = 22, name = true }: { tier: number; size?: number; name?: boolean }) {
  const icons = useContext(RankContext);
  const t = Math.round(tier);
  const icon = icons[t];
  return (
    <span className="rank-badge" title={tierName(t)}>
      {icon && <img src={icon} width={size} height={size} alt="" />}
      {name && <span>{tierName(t)}</span>}
    </span>
  );
}

/** Y-axis tick for recharts: rank icon at the tick position. */
export function RankTick(props: { x?: number; y?: number; payload?: { value: number } }) {
  const icons = useContext(RankContext);
  const { x = 0, y = 0, payload } = props;
  const t = Math.round(payload?.value ?? 0);
  const icon = icons[t];
  return (
    <g transform={`translate(${x},${y})`}>
      {icon ? (
        <image href={icon} x={-26} y={-11} width={22} height={22}>
          <title>{tierName(t)}</title>
        </image>
      ) : (
        <text x={-4} dy={4} textAnchor="end" fill={T.muted} fontSize={11}>
          {tierName(t)}
        </text>
      )}
    </g>
  );
}
