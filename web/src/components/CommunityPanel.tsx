import { useEffect, useState } from 'preact/hooks';
import { fmtDate, fmtDistance, t } from '../i18n';
import { coordsBBox, haversine } from '../geo';
import { DIFFICULTY_COLORS, type Vehicle } from '../mapstyle';
import { saveTrack } from '../store';
import { useStoreValue } from '../uistate';
import {
  clearReports, community, communitySelected, deleteRoute, loadCommunity, reportRoute, shareDraft, shareRoute, updateRoute,
  type CommunityProps,
} from '../community';
import { mapInstance } from './MapView';
import { VEHICLES } from './LayersPanel';
import { Sheet } from './ui';
import { VehicleIcon } from './icons';

export const DIFF_KEYS = ['diffEasy', 'diffModerate', 'diffDifficult', 'diffExtreme'] as const;


function RouteForm(props: {
  initial: { name: string; description: string; vehicle: Vehicle; difficulty: number };
  submitLabel: string;
  busy: boolean;
  onSubmit: (v: { name: string; description: string; vehicle: Vehicle; difficulty: number }) => void;
  onCancel?: () => void;
}) {
  const [v, setV] = useState(props.initial);
  return (
    <div class="community-form">
      <h3>{t('name')}</h3>
      <input class="field" maxLength={80} value={v.name} placeholder={t('routeName')}
        onInput={(e) => setV({ ...v, name: (e.target as HTMLInputElement).value })} />
      <h3>{t('vehicle')}</h3>
      <div class="chips">
        {VEHICLES.map((x) => (
          <button class={`chip ${v.vehicle === x.id ? 'active' : ''}`} onClick={() => setV({ ...v, vehicle: x.id })}>
            <VehicleIcon v={x.id} size={18} />{t(x.key)}
          </button>
        ))}
      </div>
      <h3>{t('difficulty')}</h3>
      <div class="chips">
        {DIFF_KEYS.map((k, i) => (
          <button class={`chip ${v.difficulty === i ? 'active' : ''}`} onClick={() => setV({ ...v, difficulty: i })}>
            <i class="dot" style={{ background: DIFFICULTY_COLORS[i] }} />{t(k)}
          </button>
        ))}
      </div>
      <h3>{t('description')}</h3>
      <textarea class="field" rows={3} maxLength={2000} value={v.description} placeholder={t('communityDescHint')}
        onInput={(e) => setV({ ...v, description: (e.target as HTMLTextAreaElement).value })} />
      <div class="row" style={{ marginTop: 12 }}>
        {props.onCancel && <button class="btn" onClick={props.onCancel}>{t('cancel')}</button>}
        <button class="btn primary grow" disabled={props.busy || !v.name.trim()} onClick={() => props.onSubmit({ ...v, name: v.name.trim() })}>
          {props.submitLabel}
        </button>
      </div>
    </div>
  );
}

/** Sheet for sharing one of my routes on the community map. */
export function ShareCommunitySheet(props: { vehicle: Vehicle }) {
  const draft = useStoreValue(shareDraft);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  if (!draft) return null;
  const close = () => { shareDraft.set(null); setErr(''); };
  return (
    <Sheet title={t('shareCommunity')} onClose={close}>
      <p class="muted small">{t('shareCommunityNote')}</p>
      <RouteForm
        initial={{ name: draft.name, description: '', vehicle: props.vehicle, difficulty: 1 }}
        submitLabel={t('publish')} busy={busy}
        onSubmit={async (v) => {
          setBusy(true); setErr('');
          try {
            const r = await shareRoute({ ...v, coordinates: draft.coords });
            close();
            communitySelected.set(r.id);
          } catch (e) {
            setErr(navigator.onLine ? `${t('error')}: ${(e as Error).message}` : t('needOnline'));
          } finally { setBusy(false); }
        }}
      />
      {err && <p class="error">{err}</p>}
    </Sheet>
  );
}

function fit(coords: number[][]) {
  mapInstance?.fitBounds(coordsBBox(coords.map((c) => [c[0], c[1]] as [number, number])), {
    padding: { top: 90, bottom: Math.round(window.innerHeight * 0.5), left: 40, right: 40 }, maxZoom: 15,
  });
}

export function CommunityPanel(props: { onClose: () => void; isAdmin: boolean }) {
  const fc = useStoreValue(community);
  const selected = useStoreValue(communitySelected);
  const [vehicle, setVehicle] = useState<Vehicle | 'all'>('all');
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');

  useEffect(() => { loadCommunity(true); }, []);
  useEffect(() => { setEditing(false); setMsg(''); }, [selected]);

  const close = () => { communitySelected.set(null); props.onClose(); };
  const feat = selected ? fc.features.find((f) => f.properties.id === selected) : undefined;

  if (feat) {
    const p = feat.properties as CommunityProps;
    const veh = VEHICLES.find((v) => v.id === p.vehicle);
    const run = async (fn: () => Promise<unknown>, done?: string) => {
      setBusy(true); setMsg('');
      try { await fn(); if (done) setMsg(done); } catch (e) { setMsg(`${t('error')}: ${(e as Error).message}`); } finally { setBusy(false); }
    };
    return (
      <Sheet title={p.name} onClose={close}>
        <button class="btn link back" onClick={() => communitySelected.set(null)}>‹ {t('communityTitle')}</button>
        {editing ? (
          <RouteForm initial={p} submitLabel={t('save')} busy={busy} onCancel={() => setEditing(false)}
            onSubmit={(v) => run(async () => { await updateRoute(p.id, v); setEditing(false); })} />
        ) : (
          <>
            <div class="community-head">
              <span class="pill" style={{ background: DIFFICULTY_COLORS[p.difficulty] }}>{t(DIFF_KEYS[p.difficulty])}</span>
              <span class="pill neutral"><VehicleIcon v={p.vehicle} size={14} /> {veh ? t(veh.key) : p.vehicle}</span>
              <span class="pill neutral">{fmtDistance(p.length)}</span>
            </div>
            <p class="muted small">{t('sharedBy')} <b>{p.author}</b> · {fmtDate(p.created)}</p>
            {p.description && <p class="community-desc">{p.description}</p>}
            {props.isAdmin && (p.reports ?? 0) > 0 && (
              <p class="error">{t('reportedTimes').replace('{n}', String(p.reports))}
                <button class="btn small" style={{ marginLeft: 8 }} onClick={() => run(() => clearReports(p.id))}>{t('keepRoute')}</button>
              </p>
            )}
            <div class="list-actions">
              <button class="btn" onClick={() => fit(feat.geometry.coordinates)}>{t('showOnMap')}</button>
              <button class="btn" disabled={busy} onClick={() => run(() => saveTrack({
                name: p.name, createdAt: Date.now(), source: 'imported', visible: true,
                coords: feat.geometry.coordinates.map((c) => [c[0], c[1], null, null]),
              }), t('savedToMine'))}>{t('saveToMine')}</button>
              {(p.mine || props.isAdmin) && <button class="btn" onClick={() => setEditing(true)}>{t('edit')}</button>}
              {(p.mine || props.isAdmin) && (
                <button class="btn danger" disabled={busy} onClick={() => {
                  if (confirm(t('confirmDelete'))) run(async () => { await deleteRoute(p.id); communitySelected.set(null); });
                }}>{t('delete')}</button>
              )}
              {!p.mine && (
                <button class="btn" disabled={busy || p.reported} onClick={() => {
                  const reason = prompt(t('reportReason'));
                  if (reason !== null) run(() => reportRoute(p.id, reason), t('reportThanks'));
                }}>{p.reported ? t('reported') : t('report')}</button>
              )}
            </div>
            {msg && <p class="muted small">{msg}</p>}
          </>
        )}
      </Sheet>
    );
  }

  const c = mapInstance?.getCenter();
  const here: [number, number] = c ? [c.lng, c.lat] : [19.5, 47.2];
  const list = fc.features
    .filter((f) => vehicle === 'all' || f.properties.vehicle === vehicle)
    .map((f) => {
      const first = f.geometry.coordinates[0];
      return { f, d: haversine(here, [first[0], first[1]]) };
    })
    .sort((a, b) => a.d - b.d);

  return (
    <Sheet title={t('communityTitle')} onClose={close}>
      <p class="muted small">{t('communityIntro')}</p>
      <div class="chips">
        <button class={`chip ${vehicle === 'all' ? 'active' : ''}`} onClick={() => setVehicle('all')}>{t('all')}</button>
        {VEHICLES.map((x) => (
          <button class={`chip ${vehicle === x.id ? 'active' : ''}`} onClick={() => setVehicle(x.id)}>
            <VehicleIcon v={x.id} size={18} />{t(x.key)}
          </button>
        ))}
      </div>
      {!list.length && <p class="muted">{t('communityEmpty')}</p>}
      <ul class="list">
        {list.map(({ f, d }) => {
          const p = f.properties;
          return (
            <li key={p.id} style={{ cursor: 'pointer' }} onClick={() => { communitySelected.set(p.id); fit(f.geometry.coordinates); }}>
              <span class="diff-bar" style={{ background: DIFFICULTY_COLORS[p.difficulty] }} />
              <div class="grow">
                <b>{p.name}</b>
                <div class="muted small">{fmtDistance(p.length)} · {p.author} · {fmtDistance(d)} {t('away')}</div>
              </div>
              <VehicleIcon v={p.vehicle} size={20} />
              {props.isAdmin && (p.reports ?? 0) > 0 && <span class="badge-count">{p.reports}</span>}
            </li>
          );
        })}
      </ul>
    </Sheet>
  );
}
