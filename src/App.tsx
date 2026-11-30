import { useEffect, useState } from 'react';
import { useData, useDataset, useProfile, type SampleSize } from './state';
import { Coach } from './pages/Coach';
import { DeepDive } from './pages/DeepDive';
import { Review } from './pages/Review';
import { History } from './pages/History';
import { DataPage } from './pages/DataPage';
import { Login } from './pages/Login';
import { RankContext } from './ui/Rank';
import { Logo } from './ui/Logo';
import { AUTH_EVENT, loggedIn, logout } from './api/server';

const TABS = ['Coach', 'Deep dive', 'Match review', 'History', 'Data'] as const;
type Tab = (typeof TABS)[number];

/** Login gate: nothing (including the API proxy) works without a session. */
export default function Root() {
  const [auth, setAuth] = useState<'checking' | 'in' | 'out'>('checking');
  useEffect(() => {
    loggedIn()
      .then((ok) => setAuth(ok ? 'in' : 'out'))
      .catch(() => setAuth('out'));
    const onExpired = () => setAuth('out');
    window.addEventListener(AUTH_EVENT, onExpired);
    return () => window.removeEventListener(AUTH_EVENT, onExpired);
  }, []);

  if (auth === 'checking') return null;
  if (auth === 'out') return <Login onDone={() => setAuth('in')} />;
  return (
    <App
      onLogout={async () => {
        await logout();
        setAuth('out');
      }}
    />
  );
}

function App({ onLogout }: { onLogout(): void }) {
  const [profile, setProfile, profileLoaded] = useProfile();
  const data = useData();
  const [sample, setSample] = useState<SampleSize>(50);
  const ds = useDataset(data, profile.puuid, sample);
  const [tab, setTab] = useState<Tab>('Coach');

  // First visit: send the user to Data to connect an account.
  useEffect(() => {
    if (profileLoaded && !profile.puuid) setTab('Data');
  }, [profileLoaded]); // eslint-disable-line react-hooks/exhaustive-deps

  const needsData = tab !== 'Data' && tab !== 'History';
  const total = data.matches.filter((m) => m.players.some((p) => p.puuid === profile.puuid)).length;

  return (
    <RankContext.Provider value={data.ranks}>
      <div className="app">
        <nav className="nav">
          <div className="brand">
            <Logo size={26} />
            <b>AIMABLE</b>
            <em>coach</em>
          </div>
          {TABS.map((t) => (
            <button key={t} className={t === tab ? 'active' : ''} onClick={() => setTab(t)}>
              {t}
            </button>
          ))}
          <div className="nav-right">
            {profile.puuid && (
              <span className="small muted">
                {profile.name}#{profile.tag}
              </span>
            )}
            {needsData && total > 0 && (
              <select value={sample} onChange={(e) => setSample(Number(e.target.value) as SampleSize)} title="Games to analyse">
                {[20, 50, 100].map((n) => (
                  <option key={n} value={n}>
                    Last {n} games
                  </option>
                ))}
                <option value={0}>All {total} games</option>
              </select>
            )}
            <button className="btn secondary nav-logout" onClick={onLogout}>
              Log out
            </button>
          </div>
        </nav>

        {tab === 'Data' && <DataPage profile={profile} setProfile={setProfile} data={data} />}
        {tab === 'History' && <History history={data.history} puuid={profile.puuid} />}
        {needsData &&
          (!data.loaded || !profileLoaded ? null : !ds || ds.me.length === 0 ? (
            <div className="page">
              <section className="card">
                <h3>No games yet</h3>
                <p className="muted">Go to the Data tab, connect your Riot account and click "Get new games".</p>
                <button className="btn" onClick={() => setTab('Data')}>
                  Go to Data
                </button>
              </section>
            </div>
          ) : tab === 'Coach' ? (
            <Coach ds={ds} />
          ) : tab === 'Deep dive' ? (
            <DeepDive ds={ds} maps={data.callouts} />
          ) : (
            <Review ds={ds} data={data} region={profile.region} />
          ))}
      </div>
    </RankContext.Provider>
  );
}
