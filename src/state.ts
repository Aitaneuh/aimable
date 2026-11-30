import { useCallback, useEffect, useMemo, useState } from 'react';
import type { LiteMatch, Match } from './data/types';
import { allHistory, allMatches } from './data/db';
import { loadAgentIcons, loadMaps, loadRankIcons, type AgentIcons, type MapIndex, type RankIcons } from './api/maps';
import { buildDataset, lastN, type Dataset } from './analysis/dataset';
import { useServerState } from './api/useServerState';

export interface Profile {
  name: string;
  tag: string;
  region: string;
  puuid: string;
}

const EMPTY_PROFILE: Profile = { name: '', tag: '', region: 'eu', puuid: '' };

/** Riot account, saved on the server. `loaded` is false until the stored profile has arrived. */
export function useProfile(): [Profile, (p: Partial<Profile>) => void, boolean] {
  const [p, setP, loaded] = useServerState<Profile>('profile', EMPTY_PROFILE);
  const update = useCallback((patch: Partial<Profile>) => setP((x) => ({ ...EMPTY_PROFILE, ...x, ...patch })), [setP]);
  return [{ ...EMPTY_PROFILE, ...p }, update, loaded];
}

export interface Data {
  matches: Match[];
  history: LiteMatch[];
  /** Map assets: callouts, minimap image and coordinate transform. */
  callouts: MapIndex;
  agents: AgentIcons;
  ranks: RankIcons;
  loaded: boolean;
  reload(): Promise<void>;
}

export function useData(): Data {
  const [matches, setMatches] = useState<Match[]>([]);
  const [history, setHistory] = useState<LiteMatch[]>([]);
  const [callouts, setCallouts] = useState<MapIndex>({});
  const [agents, setAgents] = useState<AgentIcons>({});
  const [ranks, setRanks] = useState<RankIcons>({});
  const [loaded, setLoaded] = useState(false);
  const reload = useCallback(async () => {
    try {
      const [m, h] = await Promise.all([allMatches(), allHistory()]);
      setMatches(m);
      setHistory(h);
    } catch {
      // Logged out or server down: the login gate / empty state takes over.
    }
    setLoaded(true);
  }, []);
  useEffect(() => {
    void reload();
    void loadMaps().then(setCallouts);
    void loadAgentIcons().then(setAgents);
    void loadRankIcons().then(setRanks);
  }, [reload]);
  return { matches, history, callouts, agents, ranks, loaded, reload };
}

export type SampleSize = 20 | 50 | 100 | 0; // 0 = all

export function useDataset(data: Data, puuid: string, sample: SampleSize): Dataset | null {
  const full = useMemo(
    () => (puuid && data.matches.length ? buildDataset(data.matches, puuid, data.callouts) : null),
    [data.matches, data.callouts, puuid],
  );
  return useMemo(() => (full && sample ? lastN(full, sample) : full), [full, sample]);
}
