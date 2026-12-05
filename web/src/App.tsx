import { useEffect, useState } from 'preact/hooks';
import { api, type User } from './api';
import { cachedUser, setCachedUser } from './auth';
import { clearUserData } from './db';
import { lang, t } from './i18n';
import { loadPacks, setTileVersion } from './offline';
import { recorder } from './recorder';
import { loadItems, syncNow } from './store';
import type { Activity, MapSettings } from './mapstyle';
import { refreshGroups } from './share';
import { carMode, locMode, planner, position, useStoreValue } from './uistate';
import { startCompass } from './heading';
import { plannerOptions, recomputePlanner, startPlanner, clearPlanner, addPlannerPoint } from './planner';
import { offlineMaxZoom } from './offline';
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
import { RoutePanel } from './components/RoutePanel';
import { GroupsPanel } from './components/GroupsPanel';
import { WeatherPanel } from './components/WeatherPanel';
import { CarMode } from './components/CarMode';
import { CommunityPanel, ShareCommunitySheet } from './components/CommunityPanel';
import { Compass } from './components/Compass';
import { CompassPanel } from './components/CompassPanel';
import { communitySelected, shareDraft } from './community';
import { restartToUpdate, updateReady } from './update';
import { maybeShowInstall } from './install';
import { InstallPrompt } from './components/InstallPrompt';
import { VEHICLES } from './components/LayersPanel';
import { Sheet, Tabs } from './components/ui';
import {
  IconContent, IconCube, IconDiscover, IconFilter, IconGo, IconLayers, IconLocate, IconMenu, IconOffline, IconTools, IconWeather,
  VehicleIcon, IconLocArrow, IconLocHeading,
} from './components/icons';

type Tab = null | 'discover' | 'search' | 'offline' | 'content' | 'tools' | 'go' | 'layers' | 'menu' | 'activity'
  | 'route' | 'groups' | 'weather' | 'community' | 'compass';

const DEFAULT_OVERLAYS: Overlays = {
  offroad: true, barriers: true, fords: true, pois: true, tracks: true, waypoints: true, regions: true,
  hillshade: true, contours: true, areas: true, natura2000: true, members: true, community: true,
};

const DEFAULT_SETTINGS: MapSettings = { flavor: 'terrain', activity: 'dirt', vehicle: '4x4', colorBy: 'difficulty' };

interface TilesInfo { version: number; basemap: unknown[]; terrain?: { maxzoom: number }[] }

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
  const [settings, setSettings] = usePersisted<MapSettings>('mapSettings', DEFAULT_SETTINGS);
  const [overlays, setOverlays] = usePersisted<Overlays>('overlays', DEFAULT_OVERLAYS);
  const [noData, setNoData] = useState(false);
  const [threeD, setThreeD] = useState(false);
  const [tilesInfo, setTilesInfo] = usePersisted<{ v: TilesInfo | null }>('tilesInfo', { v: null });
  const [packsTerrain, setPacksTerrain] = useState<number | null>(null);
  const [joinCode, setJoinCode] = useState<string | null>(null);
  const [hasNatura, setHasNatura] = useState(true);
  const car = useStoreValue(carMode);
  const plan = useStoreValue(planner);
  const share = useStoreValue(shareDraft);
  const loc = useStoreValue(locMode);
  const update = useStoreValue(updateReady);
  const [updateLater, setUpdateLater] = useState(false);
  const online = useOnline();

  const serverTerrainZ = tilesInfo.v?.terrain?.length ? Math.max(...tilesInfo.v.terrain.map((x) => x.maxzoom)) : null;
  const terrainZ = serverTerrainZ ?? packsTerrain;
  const terrain = terrainZ ? { maxzoom: terrainZ } : null;

  const enter = async (u: User) => {
    setUser(u);
    await startApp(u);
    setPhase('app');
    const c = JSON.parse(localStorage.getItem('mapView') || 'null')?.center;
    if (c) setPacksTerrain(offlineMaxZoom('terrain', c[0], c[1]));
    api<TilesInfo>('/api/tiles/info')
      .then((info) => { setTileVersion(info.version); setNoData(!info.basemap.length); setTilesInfo({ v: info }); })
      .catch(() => {});
    api<{ natura2000: unknown }>('/api/overlays').then((o) => setHasNatura(!!o.natura2000)).catch(() => {});
    refreshGroups();
    maybeShowInstall();
  };

  // GPS button: off → follow (north up) → heading up → follow …
  const onLocate = () => {
    startCompass(); // needs a tap on iOS; afterwards the location dot shows a heading cone
    const mode = locMode.get();
    if (mode === 'off') geolocateControl?.trigger();
    else if (mode === 'follow') locMode.set('heading');
    else locMode.set('follow');
  };

  // the share sheet replaces whatever sheet it was opened from
  useEffect(() => shareDraft.subscribe(() => { if (shareDraft.get()) setTab(null); }), []);

  // a tap on a community route on the map opens its details
  useEffect(() => communitySelected.subscribe(() => {
    if (communitySelected.get()) { setEditWp(null); setTab('community'); }
  }), []);

  useEffect(() => { plannerOptions.vehicle = settings.vehicle; if (planner.get().points.length > 1) recomputePlanner(); }, [settings.vehicle]);

  useEffect(() => {
    const join = location.hash.match(/^#\/join\/([A-Za-z0-9]+)/)?.[1] || null;
    if (join) { setJoinCode(join); history.replaceState(null, '', '/'); }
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

  useEffect(() => { if (phase === 'app' && joinCode) setTab('groups'); }, [phase, joinCode]);

  if (phase === 'loading') return <div class="splash"><img src="/logo.svg" alt={t('loading')} /></div>;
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
    { id: 'discover', icon: IconDiscover, label: t('tabDiscoverS') },
    { id: 'offline', icon: IconOffline, label: t('tabOfflineS') },
    { id: 'content', icon: IconContent, label: t('tabContentS') },
    { id: 'tools', icon: IconTools, label: t('tabToolsS') },
    { id: 'go', icon: IconGo, label: t('tabGoS') },
  ];
  const act = ACTIVITIES.find((a) => a.id === settings.activity) || ACTIVITIES[0];
  const veh = VEHICLES.find((v) => v.id === settings.vehicle) || VEHICLES[0];
  const sheetOpen = !!tab || !!editWp;
  const routeTo = (lon: number, lat: number) => {
    const p = position.get();
    clearPlanner();
    startPlanner();
    setEditWp(null);
    setTab('route');
    if (p) addPlannerPoint([p.coords.longitude, p.coords.latitude]).then(() => addPlannerPoint([lon, lat]));
    else addPlannerPoint([lon, lat]);
  };

  return (
    <div class={`app ${car ? 'car' : ''} ${sheetOpen || share ? 'sheet-open' : ''}`}>
      <MapView
        settings={settings}
        overlays={overlays}
        terrain={terrain}
        threeD={threeD}
        onLongPress={async ({ lng, lat }) => {
          if (planner.get().active) return;
          const id = await createWaypointAt(lng, lat); setTab(null); setEditWp(id);
        }}
        onWaypointClick={(id) => { setTab(null); setEditWp(id); }}
      />

      <div class="status-bg" />
      {!car && <Compass threeD={threeD} />}

      {/* top bar */}
      {!car && (
        <header class="topbar">
          <button class="round-btn" aria-label={t('menuTitle')} onClick={() => open('menu')}><IconMenu /></button>
          <button class="searchbar" onClick={() => open('search')}>
            <img class="mark" src="/logo.svg" alt="" />
            <span>{t('searchPlaceholder')}</span>
          </button>
          <button class="round-btn" aria-label={t('weatherTitle')} onClick={() => open('weather')}><IconWeather /></button>
        </header>
      )}
      <div class="top-left">
        {!online && <span class="badge offline">{t('offline')}</span>}
        <RecordHud onOpen={() => setTab('go')} />
        <NavHud hu={lang === 'hu'} />
        <MeasureHud />
        {plan.active && !car && tab !== 'route' && (
          <button class="hud" onClick={() => setTab('route')}>{t('plannerTitle')} · {plan.points.length} pt</button>
        )}
      </div>
      {noData && online && !sheetOpen && !(update && !updateLater) && user?.isAdmin && <div class="banner" onClick={() => setTab('menu')}>{t('noData')}</div>}

      {/* floating controls */}
      {!sheetOpen && !car && (
        <>
          <button class="activity-chip" onClick={() => open('activity')}>
            <span class="act-icon"><VehicleIcon v={veh.id} size={22} /></span>
            <span class="act-text"><small>{t(veh.key)}</small><b>{t(act.key)}</b></span>
            <span class="act-filter"><IconFilter /></span>
          </button>
          <div class="fab-col">
            <div class="fab-stack">
              <button aria-label={t('layersTitle')} onClick={() => open('layers')}><IconLayers /></button>
              <button aria-label="3D" class={threeD ? 'on' : ''} onClick={() => setThreeD(!threeD)}>
                {terrain ? <IconCube /> : (threeD ? '3D' : '2D')}
              </button>
            </div>
            <button class={`fab locate-fab ${loc !== 'off' ? 'on' : ''}`} aria-label={loc === 'heading' ? t('headingUp') : 'GPS'} onClick={onLocate}>
              {loc === 'off' ? <IconLocate /> : loc === 'follow' ? <IconLocArrow filled /> : <IconLocHeading />}
            </button>
          </div>
        </>
      )}

      {update && !updateLater && !car && (
        <div class="update-banner" role="alertdialog" aria-label={t('updateTitle')}>
          <img src="/logo.svg" alt="" />
          <div class="grow">
            <b>{t('updateTitle')}</b>
            <small>{recorder.state !== 'idle' ? t('updateRecording') : t('updateText')}</small>
          </div>
          <button class="btn small" onClick={() => setUpdateLater(true)}>{t('later')}</button>
          <button class="btn small primary" onClick={() => restartToUpdate()}>{t('restart')}</button>
        </div>
      )}

      <CarMode />
      <InstallPrompt />

      {editWp && <WaypointEditor key={editWp} id={editWp} onClose={() => setEditWp(null)} onRouteTo={routeTo} />}
      {!editWp && (tab === 'discover' || tab === 'search') && <DiscoverPanel key={tab} focusSearch={tab === 'search'} onClose={close} />}
      {!editWp && tab === 'offline' && <OfflinePanel onClose={close} />}
      {!editWp && tab === 'content' && <MyContent onClose={close} onOpenWp={(id) => setEditWp(id)} />}
      {!editWp && tab === 'tools' && (
        <ToolsPanel
          onClose={close}
          onLayers={() => setTab('layers')}
          onRoute={() => setTab('route')}
          onGroups={() => setTab('groups')}
          onWeather={() => setTab('weather')}
          onCar={() => { setTab(null); carMode.set(true); }}
          onCommunity={() => setTab('community')}
          onCompass={() => setTab('compass')}
        />
      )}
      {!editWp && tab === 'go' && <GoTrackPanel onClose={close} />}
      {!editWp && tab === 'route' && <RoutePanel onClose={close} />}
      {!editWp && tab === 'groups' && user && <GroupsPanel onClose={() => { setJoinCode(null); close(); }} joinCode={joinCode} userId={user.id} />}
      {!editWp && tab === 'weather' && <WeatherPanel onClose={close} />}
      {!editWp && tab === 'compass' && <CompassPanel onClose={close} />}
      {!editWp && tab === 'community' && <CommunityPanel onClose={close} isAdmin={!!user?.isAdmin} />}
      <ShareCommunitySheet vehicle={settings.vehicle} />
      {!editWp && tab === 'layers' && (
        <LayersPanel
          settings={settings} setSettings={setSettings} overlays={overlays} setOverlays={setOverlays}
          hasTerrain={!!terrain} hasNatura={hasNatura} onClose={close}
        />
      )}
      {!editWp && tab === 'activity' && (
        <Sheet title={t('activity')} onClose={close}>
          <h3>{t('vehicle')}</h3>
          <div class="chips">
            {VEHICLES.map((v) => (
              <button class={`chip ${settings.vehicle === v.id ? 'active' : ''}`} onClick={() => setSettings({ ...settings, vehicle: v.id })}>
                <VehicleIcon v={v.id} size={18} />{t(v.key)}
              </button>
            ))}
          </div>
          <h3>{t('showRoads')}</h3>
          <ul class="list choice">
            {ACTIVITIES.map((a) => (
              <li key={a.id} class={settings.activity === a.id ? 'selected' : ''} onClick={() => { setSettings({ ...settings, activity: a.id }); close(); }}>
                <div class="grow"><b>{t(a.key)}</b><div class="muted small">{t(a.hint)}</div></div>
                {settings.activity === a.id && <span class="check">✓</span>}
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

      {!car && (
        <nav class="toolbar">
          {nav.map((n) => {
            const Icon = n.icon;
            const active = tab === n.id || (n.id === 'discover' && tab === 'search') || (n.id === 'tools' && (tab === 'route' || tab === 'groups' || tab === 'weather' || tab === 'community' || tab === 'compass'));
            return (
              <button key={n.id} class={active ? 'active' : ''} onClick={() => open(n.id)}>
                <span class="ico"><Icon /></span>
                <span class="lbl">{n.label}</span>
              </button>
            );
          })}
        </nav>
      )}
    </div>
  );
}
