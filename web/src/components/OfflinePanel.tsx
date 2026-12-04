import { useEffect, useRef, useState } from 'preact/hooks';
import type { OfflineRegion } from '../db';
import { fmtBytes, fmtDate, t } from '../i18n';
import {
  deleteRegion, listRegions, listServerRegions, onPacksChanged, prepareArea, prepareCountry, requestPersistence,
  resumeDownload, startDownload, storageInfo, type PreparedPack, type ServerRegion,
} from '../offline';
import type { BBox } from '../geo';
import { mapInstance } from './MapView';
import { Progress, Sheet, Tabs, Toggle } from './ui';
import { errorText } from '../auth';

type Mode = 'country' | 'area';
interface Job { regionId?: string; label: string; progress: number | null; done: number; total: number }

export function OfflinePanel(props: { onClose: () => void }) {
  const [mode, setMode] = useState<Mode>('country');
  const [regions, setRegions] = useState<OfflineRegion[]>([]);
  const [serverRegions, setServerRegions] = useState<ServerRegion[] | null>(null);
  const [storage, setStorage] = useState<{ usage: number; quota: number; persisted: boolean } | null>(null);
  const [name, setName] = useState('');
  const [maxzoom, setMaxzoom] = useState(13);
  const [countryZoom, setCountryZoom] = useState(14);
  const [withTerrain, setWithTerrain] = useState(localStorage.getItem('offlineTerrain') !== '0');
  const [preparing, setPreparing] = useState<string | null>(null);
  const [prepared, setPrepared] = useState<{ key: string; name: string; bbox: BBox; zoom: number; serverRegionId?: string; packs: PreparedPack[] } | null>(null);
  const [job, setJob] = useState<Job | null>(null);
  const [err, setErr] = useState('');
  const abortRef = useRef<AbortController | null>(null);

  const refresh = async () => {
    setRegions(await listRegions());
    setStorage(await storageInfo());
  };
  useEffect(() => {
    refresh();
    listServerRegions().then(setServerRegions).catch(() => setServerRegions([]));
    return onPacksChanged(refresh);
  }, []);

  const visibleBbox = (): BBox | null => {
    const m = mapInstance;
    if (!m) return null;
    const b = m.getBounds();
    return [
      Math.max(-180, b.getWest()), Math.max(-85, b.getSouth()),
      Math.min(180, b.getEast()), Math.min(85, b.getNorth()),
    ].map((v) => Math.round(v * 1e5) / 1e5) as BBox;
  };

  const prepare = async (key: string, fn: () => Promise<{ packs: PreparedPack[] }>, meta: { name: string; bbox: BBox; zoom: number; serverRegionId?: string }) => {
    setErr('');
    setPrepared(null);
    setPreparing(key);
    try {
      const res = await fn();
      if (!res.packs.length) { setErr(t('noData')); return; }
      setPrepared({ key, ...meta, packs: res.packs });
    } catch (e) {
      setErr((e as { code?: string }).code === 'area_too_large' ? t('areaTooLarge') : errorText(e));
    } finally {
      setPreparing(null);
    }
  };

  const run = async (label: string, fn: (onProgress: (d: number, total: number) => void, signal: AbortSignal) => Promise<unknown>, regionId?: string) => {
    setErr('');
    await requestPersistence();
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setJob({ label, regionId, progress: 0, done: 0, total: 0 });
    try {
      await fn((d, total) => setJob({ label, regionId, done: d, total, progress: total ? Math.floor((d / total) * 100) : null }), ctrl.signal);
      setPrepared(null);
      setName('');
    } catch (e) {
      if (!ctrl.signal.aborted) setErr(errorText(e));
    } finally {
      abortRef.current = null;
      setJob(null);
      refresh();
    }
  };

  const download = () => {
    if (!prepared) return;
    const total = prepared.packs.reduce((s, p) => s + p.size, 0);
    if (storage?.quota && storage.quota - storage.usage < total * 1.1 && !confirm(t('notEnoughSpace'))) return;
    const label = prepared.name;
    const p = prepared;
    run(label, (onP, signal) => startDownload(label, p.bbox, p.zoom, p.packs, p.serverRegionId, onP, signal));
  };

  const total = prepared?.packs.reduce((s, p) => s + p.size, 0) ?? 0;
  const busy = !!job || !!preparing;

  const downloadBox = (key: string) => prepared?.key === key && !job && (
    <div class="row">
      <button class="btn primary" onClick={download}>⬇ {t('download')} ({fmtBytes(total)})</button>
      <button class="btn" onClick={() => setPrepared(null)}>{t('cancel')}</button>
    </div>
  );

  return (
    <Sheet title={t('offlineTitle')} onClose={props.onClose}>
      <Tabs<Mode> value={mode} onChange={(m) => { setMode(m); setPrepared(null); }}
        options={[{ id: 'country', label: t('wholeCountry') }, { id: 'area', label: t('visibleArea') }]} />

      {job && (
        <div class="download-job">
          <p><b>{job.label}</b> – {t('downloading')} {job.progress != null && `${job.progress}%`}
            {job.total > 0 && <span class="muted small"> ({fmtBytes(job.done)} / {fmtBytes(job.total)})</span>}</p>
          <Progress value={job.progress} />
          <button class="btn small" onClick={() => abortRef.current?.abort()}>{t('pause')}</button>
          <p class="muted small">{t('keepOpen')}</p>
        </div>
      )}

      <div class="group" style={{ margin: '10px 0' }}>
        <Toggle label={t('includeTerrain')} checked={withTerrain} onChange={(v) => {
          setWithTerrain(v); setPrepared(null); localStorage.setItem('offlineTerrain', v ? '1' : '0');
        }} />
      </div>

      {mode === 'country' && (
        <>
          <p class="muted">{t('countryHint')}</p>
          <label>{t('maxZoom')}
            <select value={countryZoom} disabled={busy} onChange={(e) => { setCountryZoom(+(e.target as HTMLSelectElement).value); setPrepared(null); }}>
              <option value={12}>{t('zoom12')}</option>
              <option value={13}>{t('zoom13')}</option>
              <option value={14}>{t('zoom14')}</option>
            </select>
          </label>
          {serverRegions && !serverRegions.length && <p class="muted">{t('noServerRegions')}</p>}
          <ul class="list">
            {serverRegions?.map((r) => {
              const have = regions.find((x) => x.serverRegionId === r.id && x.status !== 'partial');
              return (
                <li key={r.id} class="wrap">
                  <div class="grow">
                    <b>{r.name}</b>
                    <div class="muted small">
                      {countryZoom >= 14 ? `~${fmtBytes(r.basemapSize + (withTerrain ? r.terrainSize || 0 : 0))}` : ''}{have ? ` · ✓ ${t('downloaded')}` : ''}
                    </div>
                  </div>
                  <button class="btn small" disabled={busy} onClick={() => mapInstance?.fitBounds(r.bbox, { padding: 20 })}>{t('zoomTo')}</button>
                  <button class="btn small primary" disabled={busy}
                    onClick={() => prepare(`c-${r.id}`, () => prepareCountry(r.id, countryZoom, withTerrain), { name: r.name, bbox: r.bbox, zoom: countryZoom, serverRegionId: r.id })}>
                    {preparing === `c-${r.id}` ? '…' : t('prepare')}
                  </button>
                  {downloadBox(`c-${r.id}`)}
                </li>
              );
            })}
          </ul>
        </>
      )}

      {mode === 'area' && (
        <>
          <p class="muted">{t('offlineHint')}</p>
          <div class="form-row">
            <input placeholder={t('regionName')} value={name} onInput={(e) => setName((e.target as HTMLInputElement).value)} />
            <select value={maxzoom} onChange={(e) => { setMaxzoom(+(e.target as HTMLSelectElement).value); setPrepared(null); }}>
              <option value={12}>{t('zoom12')}</option>
              <option value={13}>{t('zoom13')}</option>
              <option value={14}>{t('zoom14')}</option>
            </select>
          </div>
          {!prepared && (
            <button class="btn primary" disabled={busy} onClick={() => {
              const bbox = visibleBbox();
              if (!bbox || (mapInstance && mapInstance.getZoom() < 7)) { setErr(t('zoomInMore')); return; }
              const label = name.trim() || `${t('visibleArea')} ${new Date().toLocaleDateString()}`;
              prepare('area', () => prepareArea(bbox, maxzoom, withTerrain), { name: label, bbox, zoom: maxzoom });
            }}>{preparing === 'area' ? t('preparing') : t('prepare')}</button>
          )}
          {preparing === 'area' && <Progress value={null} />}
          {downloadBox('area')}
        </>
      )}
      {err && <p class="error">{err}</p>}

      <h3>{t('downloaded')}</h3>
      {!regions.length && <p class="muted">{t('noRegions')}</p>}
      <ul class="list">
        {regions.map((r) => (
          <li key={r.id} class="wrap">
            <div class="grow">
              <b>{r.serverRegionId ? '🌍 ' : ''}{r.name}</b>
              <div class="muted small">
                {fmtBytes(r.size)} · z{r.maxzoom} · {fmtDate(r.createdAt)}
                {r.status === 'partial' && <span class="error"> · {t('partial')}</span>}
              </div>
            </div>
            {r.status === 'partial' && (
              <button class="btn small primary" disabled={busy} onClick={() => run(r.name, (onP, signal) => resumeDownload(r.id, onP, signal), r.id)}>▶ {t('resume')}</button>
            )}
            <button class="btn small" onClick={() => mapInstance?.fitBounds(r.bbox, { padding: 20 })}>{t('zoomTo')}</button>
            <button class="btn small danger" disabled={job?.regionId === r.id} onClick={async () => { if (confirm(t('confirmDelete'))) { await deleteRegion(r.id); refresh(); } }}>🗑</button>
          </li>
        ))}
      </ul>
      {storage && (
        <p class="muted small">
          {t('storageUsed')}: {fmtBytes(storage.usage)}{storage.quota ? ` / ${fmtBytes(storage.quota)}` : ''}
          {!storage.persisted && <><br />{t('persistDenied')}</>}
        </p>
      )}
    </Sheet>
  );
}
