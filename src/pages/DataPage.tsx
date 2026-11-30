import { useRef, useState } from 'react';
import { ApiError, fetchAccount, fetchHistoryPage, fetchMatchPage } from '../api/henrik';
import { clearAll, exportBackup, importBackup, matchIds, putHistory, putMatches } from '../data/db';
import type { Data, Profile } from '../state';
import { Card, PageHeader } from '../ui/common';

const REGIONS = ['eu', 'na', 'ap', 'kr', 'latam', 'br'];

function explain(e: unknown) {
  if (e instanceof ApiError) {
    if (e.status === 401 || e.status === 403) return 'API key missing or invalid. Check HENRIK_API_KEY in .env.local.';
    if (e.status === 404) return 'Account not found. Check the name, tag and region.';
    return `API error ${e.status}: ${e.message}`;
  }
  return e instanceof Error ? e.message : String(e);
}

export function DataPage({ profile, setProfile, data }: { profile: Profile; setProfile(p: Partial<Profile>): void; data: Data }) {
  const [busy, setBusy] = useState(false);
  const [log, setLog] = useState<string[]>([]);
  const stop = useRef(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const say = (m: string) => setLog((l) => [...l.slice(-30), m]);
  const myMatches = data.matches.filter((m) => m.players.some((p) => p.puuid === profile.puuid)).length;
  const myHistory = data.history.filter((h) => h.puuid === profile.puuid).length;

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    stop.current = false;
    try {
      await fn();
    } catch (e) {
      say(`✗ ${explain(e)}`);
    } finally {
      setBusy(false);
      await data.reload();
    }
  };

  const connect = () =>
    run(async () => {
      say(`Looking up ${profile.name}#${profile.tag}…`);
      const a = await fetchAccount(profile.name, profile.tag);
      setProfile({ puuid: a.puuid, region: a.region || profile.region, name: a.name, tag: a.tag });
      say(`✓ Found ${a.name}#${a.tag} (${a.region}).`);
    });

  /** Pull full matches page by page. `start` = offset into match history. */
  const pullMatches = (start: number, pages: number, stopWhenKnown: boolean) =>
    run(async () => {
      const known = await matchIds();
      let added = 0;
      for (let p = 0; p < pages && !stop.current; p++) {
        say(`Fetching games ${start + p * 10 + 1}-${start + p * 10 + 10}…`);
        const ms = await fetchMatchPage(profile.region, profile.puuid, start + p * 10, say);
        if (!ms.length) {
          say('No more games available.');
          break;
        }
        const fresh = ms.filter((m) => !known.has(m.id));
        await putMatches(fresh);
        fresh.forEach((m) => known.add(m.id));
        added += fresh.length;
        await data.reload();
        if (stopWhenKnown && fresh.length < ms.length) break;
      }
      say(`✓ ${added} new detailed games saved.`);
    });

  const pullHistory = (pages: number) =>
    run(async () => {
      let added = 0;
      for (let p = 1; p <= pages && !stop.current; p++) {
        say(`Fetching history page ${p}…`);
        const { items, total } = await fetchHistoryPage(profile.region, profile.puuid, p, say);
        await putHistory(items);
        added += items.length;
        if (!items.length || p * 50 >= total) break;
      }
      say(`✓ ${added} history entries saved.`);
    });

  const doExport = async () => {
    const b = await exportBackup();
    const url = URL.createObjectURL(new Blob([JSON.stringify(b)], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `aimable-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const doImport = (f: File) =>
    run(async () => {
      const r = await importBackup(JSON.parse(await f.text()));
      say(`✓ Imported ${r.matches} games and ${r.history} history entries.`);
    });

  return (
    <div className="page stack">
      <PageHeader
        kicker="Data"
        bold="Your"
        italic="archive"
        sub="Connect your Riot ID and pull your games. Everything is stored in your own Aimable database."
      />
      <Card title="Account" sub="Your games are read from the HenrikDev API (unofficial). Nothing touches the Valorant client.">
        <div className="row">
          <label className="field">
            Riot name
            <input value={profile.name} onChange={(e) => setProfile({ name: e.target.value, puuid: '' })} />
          </label>
          <label className="field">
            Tag
            <input style={{ width: 90 }} value={profile.tag} onChange={(e) => setProfile({ tag: e.target.value.replace('#', ''), puuid: '' })} />
          </label>
          <label className="field">
            Region
            <select value={profile.region} onChange={(e) => setProfile({ region: e.target.value })}>
              {REGIONS.map((r) => (
                <option key={r}>{r}</option>
              ))}
            </select>
          </label>
          <button className="btn" style={{ alignSelf: 'flex-end' }} disabled={busy || !profile.name || !profile.tag} onClick={connect}>
            {profile.puuid ? 'Reconnect' : 'Connect'}
          </button>
        </div>
        {profile.puuid && <p className="small good">Connected. {myMatches} detailed games and {myHistory} history entries stored.</p>}
      </Card>

      <Card
        title="Detailed games"
        sub="Full round-by-round data that the coach uses. The API gives 10 games per request and allows 30 requests per minute, so 100 games takes about a minute. Games are saved in the Aimable database, so the collection grows every time you sync."
      >
        <div className="row">
          <button className="btn" disabled={busy || !profile.puuid} onClick={() => pullMatches(0, 20, true)}>
            Get new games
          </button>
          <button className="btn secondary" disabled={busy || !profile.puuid} onClick={() => pullMatches(myMatches, 5, false)}>
            Load 50 older
          </button>
          <button className="btn secondary" disabled={busy || !profile.puuid} onClick={() => pullMatches(myMatches, 10, false)}>
            Load 100 older
          </button>
          <button className="btn secondary" disabled={busy || !profile.puuid} onClick={() => pullMatches(myMatches, 20, false)}>
            Load 200 older
          </button>
        </div>
      </Card>

      <Card title="Long-term history" sub="Summary stats (no rounds) for up to 1000 past competitive games: rank over time, seasons, agents, maps.">
        <button className="btn secondary" disabled={busy || !profile.puuid} onClick={() => pullHistory(20)}>
          Load long-term history
        </button>
      </Card>

      {(busy || log.length > 0) && (
        <Card title="Progress" right={busy && <button className="btn secondary" onClick={() => (stop.current = true)}>Stop</button>}>
          <pre className="log">{log.join('\n')}</pre>
        </Card>
      )}

      <Card title="Backup & upload" sub="Save everything to a file, or upload a backup file into the database.">
        <div className="row">
          <button className="btn secondary" disabled={busy} onClick={doExport}>
            Download backup
          </button>
          <button className="btn secondary" disabled={busy} onClick={() => fileRef.current?.click()}>
            Upload backup
          </button>
          <input
            ref={fileRef}
            type="file"
            accept="application/json,.json"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void doImport(f);
              e.target.value = '';
            }}
          />
          <button
            className="btn secondary danger"
            disabled={busy}
            onClick={async () => {
              if (window.confirm('Delete all stored games from the database? This cannot be undone (unless you have a backup).')) {
                await clearAll();
                await data.reload();
                say('All stored games deleted.');
              }
            }}
          >
            Delete all data
          </button>
        </div>
      </Card>
    </div>
  );
}
