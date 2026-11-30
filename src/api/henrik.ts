// HenrikDev unofficial Valorant API via the Aimable server proxy (/api/val → api.henrikdev.xyz/valorant).
// Limit: 30 requests/min on a basic key. Responses carry x-ratelimit-remaining / -reset.
import { parseLite, parseMatch } from '../data/parse';
import type { LiteMatch, Match } from '../data/types';
import { checkAuth } from './server';

export class ApiError extends Error {
  constructor(message: string, public status: number) {
    super(message);
  }
}

export type Progress = (msg: string) => void;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function get(path: string, progress?: Progress): Promise<any> { // eslint-disable-line @typescript-eslint/no-explicit-any
  for (let attempt = 0; attempt < 6; attempt++) {
    const res = await fetch(`/api/val${path}`, { credentials: 'same-origin' });
    checkAuth(res);
    const reset = Number(res.headers.get('x-ratelimit-reset') ?? 0);
    const remaining = Number(res.headers.get('x-ratelimit-remaining') ?? 1);
    if (res.status === 429) {
      const wait = (reset || 10) + 1;
      progress?.(`Rate limited by the API, waiting ${wait}s…`);
      await sleep(wait * 1000);
      continue;
    }
    const body = await res.json().catch(() => null);
    if (!res.ok) {
      const msg = body?.errors?.[0]?.message ?? res.statusText;
      throw new ApiError(String(msg), res.status);
    }
    // Pace ourselves so long syncs don't keep hitting 429.
    if (remaining <= 1 && reset > 0) {
      progress?.(`Pacing requests, waiting ${reset + 1}s…`);
      await sleep((reset + 1) * 1000);
    }
    return body;
  }
  throw new ApiError('Rate limited too many times, try again in a minute.', 429);
}

export interface Account {
  puuid: string;
  region: string;
  name: string;
  tag: string;
}

export async function fetchAccount(name: string, tag: string): Promise<Account> {
  const b = await get(`/v1/account/${encodeURIComponent(name)}/${encodeURIComponent(tag)}`);
  const d = b?.data ?? {};
  return { puuid: d.puuid, region: d.region, name: d.name ?? name, tag: d.tag ?? tag };
}

/** One page (max 10) of full competitive matches, newest first. */
export async function fetchMatchPage(
  region: string,
  puuid: string,
  start: number,
  progress?: Progress,
): Promise<Match[]> {
  const b = await get(
    `/v4/by-puuid/matches/${region}/pc/${puuid}?mode=competitive&size=10&start=${start}`,
    progress,
  );
  return ((b?.data ?? []) as unknown[]).map(parseMatch).filter((m): m is Match => m !== null);
}

/** A single full match by id (used to upgrade games stored by an older version of the app). */
export async function fetchMatch(region: string, matchId: string, progress?: Progress): Promise<Match | null> {
  const b = await get(`/v4/match/${region}/${matchId}`, progress);
  return parseMatch(b?.data);
}

/** One page of stored match summaries (own stats only, long history). */
export async function fetchHistoryPage(
  region: string,
  puuid: string,
  page: number,
  progress?: Progress,
): Promise<{ items: LiteMatch[]; total: number }> {
  const b = await get(
    `/v1/by-puuid/stored-matches/${region}/${puuid}?mode=competitive&page=${page}&size=50`,
    progress,
  );
  const items = ((b?.data ?? []) as unknown[]).map(parseLite).filter((m): m is LiteMatch => m !== null);
  return { items, total: Number(b?.results?.total ?? items.length) };
}
