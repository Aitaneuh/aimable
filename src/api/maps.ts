// Public map and agent assets from valorant-api.com (no key).
// Callouts and kill locations share the game's coordinate system. The minimap transform was
// checked by plotting real spike plants: they land on the right sites on every map tested.
import type { Point } from '../data/types';

export interface Callout {
  name: string; // e.g. "A Short"
  loc: Point;
}

export interface MapInfo {
  callouts: Callout[];
  icon: string;
  xMul: number;
  yMul: number;
  xAdd: number;
  yAdd: number;
}
export type MapIndex = Record<string, MapInfo>;
export type AgentIcons = Record<string, string>;

const MAPS_KEY = 'aimable.maps.v2';
const AGENTS_KEY = 'aimable.agents.v1';
const WEEK = 7 * 86400_000;

async function cached<T>(key: string, load: () => Promise<T>): Promise<T | null> {
  const raw = localStorage.getItem(key);
  if (raw) {
    try {
      const { at, data } = JSON.parse(raw);
      if (Date.now() - at < WEEK) return data as T;
    } catch {
      /* refetch */
    }
  }
  try {
    const data = await load();
    localStorage.setItem(key, JSON.stringify({ at: Date.now(), data }));
    return data;
  } catch {
    return null;
  }
}

export async function loadMaps(): Promise<MapIndex> {
  return (
    (await cached(MAPS_KEY, async () => {
      const body = await (await fetch('https://valorant-api.com/v1/maps')).json();
      const out: MapIndex = {};
      for (const m of body.data ?? []) {
        const cs = (m.callouts ?? []) as { regionName: string; superRegionName: string; location: Point }[];
        if (!cs.length) continue;
        out[m.displayName] = {
          callouts: cs.map((c) => ({
            name: calloutLabel(c.superRegionName, c.regionName),
            loc: { x: c.location.x, y: c.location.y },
          })),
          icon: m.displayIcon ?? '',
          xMul: m.xMultiplier ?? 0,
          yMul: m.yMultiplier ?? 0,
          xAdd: m.xScalarToAdd ?? 0,
          yAdd: m.yScalarToAdd ?? 0,
        };
      }
      return out;
    })) ?? {}
  );
}

export async function loadAgentIcons(): Promise<AgentIcons> {
  return (
    (await cached(AGENTS_KEY, async () => {
      const body = await (await fetch('https://valorant-api.com/v1/agents?isPlayableCharacter=true')).json();
      const out: AgentIcons = {};
      for (const a of body.data ?? []) out[a.displayName] = a.displayIconSmall ?? a.displayIcon;
      return out;
    })) ?? {}
  );
}

export type RankIcons = Record<number, string>;

/** Rank icons by tier number (3 = Iron 1 … 27 = Radiant), from the current tier table. */
export async function loadRankIcons(): Promise<RankIcons> {
  return (
    (await cached('aimable.ranks.v1', async () => {
      const body = await (await fetch('https://valorant-api.com/v1/competitivetiers')).json();
      const table = (body.data ?? []).at(-1);
      const out: RankIcons = {};
      for (const t of table?.tiers ?? []) if (t.smallIcon) out[t.tier] = t.smallIcon;
      return out;
    })) ?? {}
  );
}

function calloutLabel(region: string, name: string) {
  // superRegionName is A/B/C/Mid/Attacker Side/Defender Side; avoid "Mid Mid Courtyard"-style repeats.
  if (!region || name.toLowerCase().startsWith(region.toLowerCase())) return name;
  if (region.includes('Side')) return `${name} (${region.replace(' Side', '')} side)`;
  return `${region} ${name}`;
}

/** Game coordinates → minimap position in 0..1 (note the swapped axes). */
export function toUV(m: MapInfo, p: Point): Point {
  return { x: p.y * m.xMul + m.xAdd, y: p.x * m.yMul + m.yAdd };
}

/** Game view angle (radians, atan2 in game x/y) → unit direction on the minimap. */
export function viewUV(m: MapInfo, rad: number): Point {
  const du = Math.sin(rad) * m.xMul;
  const dv = Math.cos(rad) * m.yMul;
  const len = Math.hypot(du, dv) || 1;
  return { x: du / len, y: dv / len };
}

export function nearestCallout(idx: MapIndex, map: string, p: Point | undefined): string | undefined {
  const cs = idx[map]?.callouts;
  if (!cs || !p) return undefined;
  let best: Callout | undefined;
  let bd = Infinity;
  for (const c of cs) {
    const d = (c.loc.x - p.x) ** 2 + (c.loc.y - p.y) ** 2;
    if (d < bd) {
      bd = d;
      best = c;
    }
  }
  return best?.name;
}
