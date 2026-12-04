import { useEffect, useState } from 'preact/hooks';
import { api, ApiError, type User } from './api';
import { cachedUser, setCachedUser } from './auth';
import { clearUserData } from './db';
import { t } from './i18n';
import { loadPacks, setTileVersion } from './offline';
import { recorder, useRecorder } from './recorder';
import { loadItems, syncNow } from './store';
import type { Flavor } from './mapstyle';
import { AuthScreen } from './components/AuthScreen';
import { MapView, type Overlays } from './components/MapView';
import { LayersPanel } from './components/LayersPanel';
import { OfflinePanel } from './components/OfflinePanel';
import { RecordHud, RecordPanel } from './components/RecordPanel';
import { TracksPanel } from './components/TracksPanel';
import { WaypointEditor, WaypointsPanel, createWaypointAt } from './components/WaypointsPanel';
import { MenuPanel } from './components/MenuPanel';

type Tab = null | 'layers' | 'offline' | 'record' | 'tracks' | 'waypoints' | 'menu';

const DEFAULT_OVERLAYS: Overlays = { offroad: true, barriers: true, fords: true, pois: true, tracks: true, waypoints: true, regions: true };

function usePersisted<T>(key: string, initial: T): [T, (v: T) => void] {
  const [v, setV] = useState<T>(() => {
    try { const s = localStorage.getItem(key); return s ? { ...initial, ...JSON.parse(s) } as T : initial; } catch { return initial; }
  });
  return [v, (nv: T) => { setV(nv); localStorage.setItem(key, JSON.stringify(nv)); }];
}

function useOnline() {
  const [online, setOnline] = useState(navigator.onLine);
  useEffect(() => {
    const up = () => setOnline(true);
    const down = () => setOnline(false);
    window.addEventListener('online', up);
    window.addEventListener('offline', down);
    return () => { window.removeEventListener('online', up); window.removeEventListener('offline', down); };
  }, []);
  return online;
}

async function startApp(user: User) {
  const prev = cachedUser();
  if (prev && prev.id !== user.id) await clearUserData();
  setCachedUser(user);
  await Promise.all([loadItems(), loadPacks(), recorder.restore()]);
  syncNow().catch(() => {});
}

export function App() {
  const [phase, setPhase] = useState<'loading' | 'auth' | 'app'>('loading');
  const [user, setUser] = useState<User | null>(null);
  const [needsSetup, setNeedsSetup] = useState(false);
  const [serverDown, setServerDown] = useState(false);
  const [linkToken, setLinkToken] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>(null);
  const [editWp, setEditWp] = useState<string | null>(null);
  const [flavorState, setFlavorState] = usePersisted<{ v: Flavor }>('flavor', { v: 'light' });
  const [overlays, setOverlays] = usePersisted<Overlays>('overlays', DEFAULT_OVERLAYS);
  const [noData, setNoData] = useState(false);
  const online = useOnline();
  const rec = useRecorder();

  const enter = async (u: User) => {
    setUser(u);
    await startApp(u);
    setPhase('app');
    api<{ version: number; basemap: unknown[] }>('/api/tiles/info')
      .then((info) => { setTileVersion(info.version); setNoData(!info.basemap.length); })
      .catch(() => {});
  };

  useEffect(() => {
    const link = location.hash.match(/^#\/link\/([\w-]+)/)?.[1] || null;
    setLinkToken(link);
    api<{ user: User | null; needsSetup: boolean }>('/api/auth/state')
      .then((s) => {
        setNeedsSetup(s.needsSetup);
        if (s.user && !link) enter(s.user);
        else { if (!s.user) setCachedUser(null); setPhase('auth'); }
      })
      .catch(() => {
        // server unreachable: offline mode with the last known user
        const cu = cachedUser();
        if (cu && !link) enter(cu);
        else { setServerDown(true); setPhase('auth'); }
      });

    const onUnauthorized = () => {
      setPhase((p) => (p === 'app' && navigator.onLine ? 'auth' : p));
    };
    window.addEventListener('orm:unauthorized', onUnauthorized);
    return () => window.removeEventListener('orm:unauthorized', onUnauthorized);
  }, []);

  if (phase === 'loading') return <div class="splash">{t('loading')}</div>;
  if (phase === 'auth') {
    return (
      <AuthScreen
        needsSetup={needsSetup}
        linkToken={linkToken}
        serverDown={serverDown}
        onOffline={cachedUser() ? () => enter(cachedUser()!) : undefined}
        onDone={(u) => { setLinkToken(null); enter(u); }}
      />
    );
  }

  const toggle = (tb: Tab) => { setEditWp(null); setTab(tab === tb ? null : tb); };
  const tabs: { id: Exclude<Tab, null>; icon: string; label: string }[] = [
    { id: 'layers', icon: '🗺️', label: t('tabLayers') },
    { id: 'offline', icon: '⬇️', label: t('tabOffline') },
    { id: 'record', icon: rec.state === 'recording' ? '🔴' : '⏺️', label: t('tabRecord') },
    { id: 'tracks', icon: '〰️', label: t('tabTracks') },
    { id: 'waypoints', icon: '📍', label: t('tabWaypoints') },
    { id: 'menu', icon: '☰', label: t('tabMenu') },
  ];

  return (
    <div class="app">
      <MapView
        flavor={flavorState.v}
        overlays={overlays}
        onLongPress={async ({ lng, lat }) => { const id = await createWaypointAt(lng, lat); setTab(null); setEditWp(id); }}
        onWaypointClick={(id) => { setTab(null); setEditWp(id); }}
      />
      <div class="top-left">
        {!online && <span class="badge offline">● {t('offline')}</span>}
        <RecordHud onOpen={() => setTab('record')} />
      </div>
      {noData && online && !tab && user?.isAdmin && <div class="banner" onClick={() => setTab('menu')}>{t('noData')}</div>}

      {editWp && <WaypointEditor key={editWp} id={editWp} onClose={() => setEditWp(null)} />}
      {!editWp && tab === 'layers' && (
        <LayersPanel flavor={flavorState.v} setFlavor={(v) => setFlavorState({ v })} overlays={overlays} setOverlays={setOverlays} onClose={() => setTab(null)} />
      )}
      {!editWp && tab === 'offline' && <OfflinePanel onClose={() => setTab(null)} />}
      {!editWp && tab === 'record' && <RecordPanel onClose={() => setTab(null)} />}
      {!editWp && tab === 'tracks' && <TracksPanel onClose={() => setTab(null)} />}
      {!editWp && tab === 'waypoints' && <WaypointsPanel onClose={() => setTab(null)} onOpen={(id) => setEditWp(id)} />}
      {!editWp && tab === 'menu' && user && (
        <MenuPanel user={user} onClose={() => setTab(null)} onLogout={async () => {
          await clearUserData();
          setCachedUser(null);
          location.href = '/';
        }} />
      )}

      <nav class="toolbar">
        {tabs.map((tb) => (
          <button key={tb.id} class={tab === tb.id ? 'active' : ''} onClick={() => toggle(tb.id)}>
            <span class="ico">{tb.icon}</span>
            <span class="lbl">{tb.label}</span>
          </button>
        ))}
      </nav>
    </div>
  );
}

export { ApiError };
