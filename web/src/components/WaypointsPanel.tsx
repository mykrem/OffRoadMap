import { useEffect, useRef, useState } from 'preact/hooks';
import { fmtDate, t } from '../i18n';
import { addPhoto, deleteItem, photoUrl, saveWaypoint, useStore } from '../store';
import { downloadText, toGpx } from '../gpx';
import { fmtCoord } from '../geo';
import { recorder } from '../recorder';
import type { WaypointData } from '../db';
import { mapInstance } from './MapView';
import { startNavigation } from './GoTrackPanel';
import { MaybeSheet } from './ui';
import { WP_CATS, catById } from '../wpcats';

const CAT_KEYS: Record<string, 'catCamp' | 'catParking' | 'catObstacle' | 'catPoi' | 'catWater' | 'catFuel' | 'catView' | 'catOther'> = {
  camp: 'catCamp', parking: 'catParking', obstacle: 'catObstacle', poi: 'catPoi', water: 'catWater', fuel: 'catFuel', view: 'catView', other: 'catOther',
};
export const catLabel = (id?: string) => t(CAT_KEYS[catById(id).id]);

export function CatIcon(props: { cat?: string; color?: string; size?: number }) {
  const c = catById(props.cat);
  const s = props.size ?? 30;
  return (
    <span class="cat-icon" style={{ background: props.cat ? c.color : (props.color || c.color), width: s, height: s }}>
      <svg width={s * 0.62} height={s * 0.62} viewBox="0 0 24 24"><path d={c.path} fill="#fff" fill-rule="evenodd" /></svg>
    </span>
  );
}

export async function createWaypointAt(lon: number, lat: number, ele: number | null = null) {
  const n = new Date();
  return saveWaypoint({
    name: `${t('newWaypoint')} ${n.toLocaleDateString()} ${n.toLocaleTimeString().slice(0, 5)}`,
    lon, lat, ele, createdAt: Date.now(), photos: [],
  });
}

function Photo(props: { id: string }) {
  const [url, setUrl] = useState('');
  useEffect(() => {
    let revoke = '';
    photoUrl(props.id).then((u) => { setUrl(u); if (u.startsWith('blob:')) revoke = u; });
    return () => { if (revoke) URL.revokeObjectURL(revoke); };
  }, [props.id]);
  return url ? <a href={url} target="_blank" rel="noreferrer"><img src={url} class="thumb" alt="" /></a> : null;
}

export function WaypointEditor(props: { id: string; onClose: () => void; embedded?: boolean; onRouteTo?: (lon: number, lat: number) => void }) {
  const { waypoints } = useStore();
  const wp = waypoints.find((w) => w.id === props.id);
  const [draft, setDraft] = useState<WaypointData | null>(wp?.data ?? null);
  const fileRef = useRef<HTMLInputElement>(null);
  if (!wp || !draft) return null;

  const save = (d: WaypointData) => { setDraft(d); return saveWaypoint(d, wp.id); };
  const geo = `geo:${draft.lat},${draft.lon}`;
  const isApple = /iPhone|iPad|Mac/.test(navigator.userAgent);
  const navUrl = isApple ? `https://maps.apple.com/?daddr=${draft.lat},${draft.lon}` : geo;

  return (
    <MaybeSheet embedded={props.embedded} title={draft.name} onClose={props.onClose}>
      <label>{t('name')}
        <input value={draft.name} onInput={(e) => setDraft({ ...draft, name: (e.target as HTMLInputElement).value })}
          onBlur={() => save(draft)} />
      </label>
      <label>{t('note')}
        <textarea rows={3} value={draft.note || ''} onInput={(e) => setDraft({ ...draft, note: (e.target as HTMLTextAreaElement).value })}
          onBlur={() => save(draft)} />
      </label>
      <label>{t('category')}</label>
      <div class="chips">
        {WP_CATS.map((c) => (
          <button class={`chip ${(draft.cat || 'other') === c.id ? 'active' : ''}`} onClick={() => save({ ...draft, cat: c.id })}>
            <CatIcon cat={c.id} size={20} />{catLabel(c.id)}
          </button>
        ))}
      </div>
      <div class="row wrap">
        {(!draft.cat || draft.cat === 'other') && (
          <input type="color" class="swatch" value={draft.color || '#007aff'} onChange={(e) => save({ ...draft, cat: undefined, color: (e.target as HTMLInputElement).value })} />
        )}
        <span class="muted small">{t('coordinates')}: {fmtCoord(draft.lat, draft.lon)}{draft.ele != null && ` · ${Math.round(draft.ele)} m`}</span>
      </div>
      <div class="photos">
        {(draft.photos || []).map((id) => <Photo key={id} id={id} />)}
      </div>
      <div class="row wrap">
        <button class="btn" onClick={() => fileRef.current?.click()}>{t('addPhoto')}</button>
        <input ref={fileRef} type="file" accept="image/*" capture="environment" hidden onChange={async (e) => {
          const f = (e.target as HTMLInputElement).files?.[0];
          if (!f) return;
          const id = await addPhoto(f);
          await save({ ...draft, photos: [...(draft.photos || []), id] });
        }} />
        <button class="btn" onClick={() => mapInstance?.flyTo({ center: [draft.lon, draft.lat], zoom: Math.max(mapInstance.getZoom(), 14) })}>{t('zoomTo')}</button>
        <button class="btn primary" onClick={() => { startNavigation({ name: draft.name, lon: draft.lon, lat: draft.lat }); props.onClose(); }}>{t('navigateTo')}</button>
        {props.onRouteTo && <button class="btn" onClick={() => props.onRouteTo!(draft.lon, draft.lat)}>{t('routeHere')}</button>}
        <a class="btn" href={navUrl} target="_blank" rel="noreferrer">{t('navigateExternal')}</a>
        <button class="btn" onClick={() => navigator.clipboard?.writeText(fmtCoord(draft.lat, draft.lon))}>{t('copy')}</button>
        <button class="btn danger" onClick={async () => { if (confirm(t('confirmDelete'))) { await deleteItem(wp.id); props.onClose(); } }}>{t('delete')}</button>
      </div>
    </MaybeSheet>
  );
}

export function WaypointsPanel(props: { onClose: () => void; onOpen: (id: string) => void; embedded?: boolean }) {
  const { waypoints } = useStore();

  const addAtCenter = async () => {
    const c = mapInstance?.getCenter();
    if (c) props.onOpen(await createWaypointAt(c.lng, c.lat));
  };
  const addHere = () => {
    const last = recorder.last;
    if (last && Date.now() - last.timestamp < 30_000) {
      createWaypointAt(last.coords.longitude, last.coords.latitude, last.coords.altitude).then(props.onOpen);
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (p) => createWaypointAt(p.coords.longitude, p.coords.latitude, p.coords.altitude).then(props.onOpen),
      () => alert(t('gpsDenied')),
      { enableHighAccuracy: true, timeout: 20_000 },
    );
  };

  return (
    <MaybeSheet embedded={props.embedded} title={t('waypointsTitle')} onClose={props.onClose}>
      <div class="row wrap">
        <button class="btn" onClick={addAtCenter}>{t('addWaypointCenter')}</button>
        <button class="btn" onClick={addHere}>{t('addWaypointHere')}</button>
        {waypoints.length > 0 && (
          <button class="btn" onClick={() => downloadText('offroadmap-waypoints.gpx', toGpx([], waypoints.map((w) => w.data)))}>{t('exportGpx')}</button>
        )}
      </div>
      {!waypoints.length && <p class="muted">{t('noWaypoints')}</p>}
      <ul class="list">
        {waypoints.map((w) => (
          <li key={w.id} onClick={() => { mapInstance?.flyTo({ center: [w.data.lon, w.data.lat], zoom: Math.max(mapInstance.getZoom(), 14) }); props.onOpen(w.id); }}>
            <CatIcon cat={w.data.cat} color={w.data.color} />
            <div class="grow">
              <b>{w.data.name}</b>
              <div class="muted small">{catLabel(w.data.cat)} · {fmtDate(w.data.createdAt)} · {fmtCoord(w.data.lat, w.data.lon)}{w.data.photos?.length ? ` · 📷${w.data.photos.length}` : ''}</div>
            </div>
          </li>
        ))}
      </ul>
    </MaybeSheet>
  );
}
