// Storage lives on the Aimable server (SQLite), so it follows you across devices.
import type { LiteMatch, Match } from './types';
import { api } from '../api/server';

/** Sends in chunks so a big import doesn't make one huge request. */
async function postChunks(path: string, items: unknown[], size = 50) {
  for (let i = 0; i < items.length; i += size) {
    await api(path, { method: 'POST', json: items.slice(i, i + size) });
  }
}

export const putMatches = (ms: Match[]) => postChunks('/api/data/matches', ms);
export const putHistory = (ms: LiteMatch[]) => postChunks('/api/data/history', ms, 500);
export const allMatches = () => api<Match[]>('/api/data/matches');
export const allHistory = () => api<LiteMatch[]>('/api/data/history');
export const matchIds = async () => new Set(await api<string[]>('/api/data/match-ids'));
export const clearAll = () => api('/api/data', { method: 'DELETE' });

export interface Backup {
  app: 'aimable';
  version: 1;
  exportedAt: string;
  matches: Match[];
  history: LiteMatch[];
}

export async function exportBackup(): Promise<Backup> {
  return {
    app: 'aimable',
    version: 1,
    exportedAt: new Date().toISOString(),
    matches: await allMatches(),
    history: await allHistory(),
  };
}

export async function importBackup(b: unknown): Promise<{ matches: number; history: number }> {
  const x = b as Partial<Backup>;
  if (x?.app !== 'aimable' || !Array.isArray(x.matches)) throw new Error('Not an Aimable backup file.');
  await putMatches(x.matches);
  await putHistory(x.history ?? []);
  return { matches: x.matches.length, history: (x.history ?? []).length };
}
