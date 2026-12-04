import { useEffect, useState } from 'preact/hooks';
import { api, type User } from './api';
import { cachedUser, setCachedUser } from './auth';
import { clearUserData } from './db';
import { lang, t } from './i18n';
import { loadPacks, setTileVersion } from './offline';
import { recorder } from './recorder';
import { loadItems, syncNow } from './store';
import type { Activity, Flavor } from './mapstyle';
import { AuthScreen } from './components/AuthScreen';
import { MapView, geolocateControl, mapInstance, type Overlays } from './components/MapView';
import { LayersPanel } from './components/LayersPanel';
import { OfflinePanel } from './components/OfflinePanel';
import { RecordHud } from './components/RecordPanel';
import { TracksPanel } from './components/TracksPanel';
import { WaypointEditor, WaypointsPanel, createWaypointAt } from './components/WaypointsPanel';
import { MenuPanel } from './components/MenuPanel';
import { DiscoverPanel } from './components/DiscoverPanel';
import { ToolsPanel, MeasureHud } from './components/ToolsPanel';
import { GoTrackPanel, NavHud } from './components/GoTrackPanel';
import { Sheet, Tabs } from './components/ui';
import {
  IconContent, IconDiscover, IconFilter, IconGo, IconLayers, IconLocate, IconMenu, IconOffline, IconSearch, IconTools, IconWheel,
} from './components/icons';

type Tab = null | 'discover' | 'search' | 'offline' | 'content' | 'tools' | 'go' | 'layers' | 'menu' | 'activity';

const DEFAULT_OVERLAYS: Overlays = { offroad: true, barriers: true, fords: true, pois: true, tracks: true, waypoints: true, regions: true };

function usePersisted<T>(key: string, initial: T): [T, (v: T) => void] {
  const [v, setV] = useState<T>(() => {
    try {
      const s = localStorage.getItem(key);
      if (!s) return initial;
      const parsed = JSON.parse(s);
      return (typeof initial === 'object' ? { ...initial, ...parsed } : parsed) as T;
    } catch { return initial; }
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

const ACTIVITIES: { id: Activity; key: 'actAll' | 'actDirt' | 'actHard' | 'actLegal'; hint: 'actAllHint' | 'actDirtHint' | 'actHardHint' | 'actLegalHint' }[] = [
  { id: 'dirt', key: 'actDirt', hint: 'actDirtHint' },
  { id: 'hard', key: 'actHard', hint: 'actHardHint' },
  { id: 'legal', key: 'actLegal', hint: 'actLegalHint' },
  { id: 'all', key: 'actAll', hint: 'actAllHint' },
];

function MyContent(props: { onClose: () => void; onOpenWp: (id: string) => void }) {
  const [sub, setSub] = usePersisted<'tracks' | 'waypoints'>('contentTab', 'tracks');
  return (
    <Sheet title={t('navContent')} onClose={props.onClose}>
      <Tabs value={sub} onChange={setSub} options={[{ id: 'tracks', label: t('tracksTitle') }, { id: 'waypoints', label: t('waypointsTitle') }]} />
      {sub === 'tracks' && <TracksPanel embedded onClose={props.onClose} />}
      {sub === 'waypoints' && <WaypointsPanel embedded onClose={props.onClose} onOpen={props.onOpenWp} />}
    </Sheet>
  );
}

export function App() {
  const [phase, setPhase] = useState<'loading' | 'auth' | 'app'>('loading');
  const [user, setUser] = useState<User | null>(null);
  const [needsSetup, setNeedsSetup] = useState(false);
  const [serverDown, setServerDown] = useState(false);
  const [linkToken, setLinkToken] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>(null);
  const [editWp, setEditWp] = useState<string | null>(null);
  const [flavorState, setFlavorState] = usePersisted<{ v: Flavor }>('flavor2', { v: 'terrain' });
  const [activity, setActivity] = usePersisted<{ v: Activity }>('activity', { v: 'dirt' });
  const [overlays, setOverlays] = usePersisted<Overlays>('overlays', DEFAULT_OVERLAYS);
  const [noData, setNoData] = useState(false);
  const [pitched, setPitched] = useState(false);
  const online = useOnline();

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
        const cu = cachedUser();
        if (cu && !link) enter(cu);
        else { setServerDown(true); setPhase('auth'); }
      });
    const onUnauthorized = () => setPhase((p) => (p === 'app' && navigator.onLine ? 'auth' : p));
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

  const open = (tb: Tab) => { setEditWp(null); setTab(tab === tb ? null : tb); };
  const close = () => setTab(null);
  const nav: { id: Tab; icon: () => preact.JSX.Element; label: string }[] = [
    { id: 'discover', icon: IconDiscover, label: t('navDiscover') },
    { id: 'offline', icon: IconOffline, label: t('navOffline') },
    { id: 'content', icon: IconContent, label: t('navContent') },
    { id: 'tools', icon: IconTools, label: t('navTools') },
    { id: 'go', icon: IconGo, label: t('navGo') },
  ];
  const act = ACTIVITIES.find((a) => a.id === activity.v)!;
  const flavorLabel = { terrain: t('styleTerrain'), light: t('styleLight'), dark: t('styleDark'), grayscale: t('styleGrayscale') }[flavorState.v];
  const sheetOpen = !!tab || !!editWp;

  return (
    <div class="app">
      <MapView
        flavor={flavorState.v}
        activity={activity.v}
        overlays={overlays}
        onLongPress={async ({ lng, lat }) => { const id = await createWaypointAt(lng, lat); setTab(null); setEditWp(id); }}
        onWaypointClick={(id) => { setTab(null); setEditWp(id); }}
      />

      {/* top bar */}
      <header class="topbar">
        <button class="round-btn" aria-label={t('menuTitle')} onClick={() => open('menu')}><IconMenu /></button>
        <div class="wordmark">OFFROAD<span>MAP</span></div>
        <button class="round-btn" aria-label={t('searchPlaceholder')} onClick={() => open('search')}><IconSearch /></button>
      </header>
      <div class="top-left">
        {!online && <span class="badge offline">● {t('offline')}</span>}
        <RecordHud onOpen={() => setTab('go')} />
        <NavHud hu={lang === 'hu'} />
        <MeasureHud />
      </div>
      {noData && online && !sheetOpen && user?.isAdmin && <div class="banner" onClick={() => setTab('menu')}>{t('noData')}</div>}

      {/* floating controls */}
      {!sheetOpen && (
        <>
          <button class="activity-chip" onClick={() => open('activity')}>
            <span class="act-icon"><IconWheel /></span>
            <span class="act-text"><small>{t('activity')}</small><b>{t(act.key)}</b></span>
            <span class="act-filter"><IconFilter /></span>
          </button>
          <div class="fab-col">
            <button class="fab style-fab" onClick={() => open('layers')}>
              <IconLayers />
              <span>{flavorLabel}</span>
              <small onClick={(e) => {
                e.stopPropagation();
                const p = !pitched;
                setPitched(p);
                mapInstance?.easeTo({ pitch: p ? 55 : 0 });
              }}>{pitched ? '3D' : '2D'}</small>
            </button>
            <button class="fab locate-fab" aria-label="GPS" onClick={() => geolocateControl?.trigger()}><IconLocate /></button>
          </div>
        </>
      )}

      {editWp && <WaypointEditor key={editWp} id={editWp} onClose={() => setEditWp(null)} />}
      {!editWp && (tab === 'discover' || tab === 'search') && <DiscoverPanel key={tab} focusSearch={tab === 'search'} onClose={close} />}
      {!editWp && tab === 'offline' && <OfflinePanel onClose={close} />}
      {!editWp && tab === 'content' && <MyContent onClose={close} onOpenWp={(id) => setEditWp(id)} />}
      {!editWp && tab === 'tools' && <ToolsPanel onClose={close} onLayers={() => setTab('layers')} />}
      {!editWp && tab === 'go' && <GoTrackPanel onClose={close} />}
      {!editWp && tab === 'layers' && (
        <LayersPanel flavor={flavorState.v} setFlavor={(v) => setFlavorState({ v })} overlays={overlays} setOverlays={setOverlays} onClose={close} />
      )}
      {!editWp && tab === 'activity' && (
        <Sheet title={t('activity')} onClose={close}>
          <ul class="list choice">
            {ACTIVITIES.map((a) => (
              <li key={a.id} class={activity.v === a.id ? 'selected' : ''} onClick={() => { setActivity({ v: a.id }); close(); }}>
                <div class="grow"><b>{t(a.key)}</b><div class="muted small">{t(a.hint)}</div></div>
                {activity.v === a.id && <span>✓</span>}
              </li>
            ))}
          </ul>
        </Sheet>
      )}
      {!editWp && tab === 'menu' && user && (
        <MenuPanel user={user} onClose={close} onLogout={async () => {
          await clearUserData();
          setCachedUser(null);
          location.href = '/';
        }} />
      )}

      <nav class="toolbar">
        {nav.map((n) => {
          const Icon = n.icon;
          const active = tab === n.id || (n.id === 'discover' && tab === 'search');
          return (
            <button key={n.id} class={active ? 'active' : ''} onClick={() => open(n.id)}>
              <span class="ico"><Icon /></span>
              <span class="lbl">{n.label}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}
