import { useEffect, useRef, useState } from 'preact/hooks';
import type { OfflineRegion } from '../db';
import { fmtBytes, fmtDate, t } from '../i18n';
import {
  deleteRegion, downloadRegion, listRegions, prepareRegion, requestPersistence, storageInfo, type PreparedPack,
} from '../offline';
import type { BBox } from '../geo';
import { mapInstance } from './MapView';
import { Progress, Sheet } from './ui';
import { errorText } from '../auth';

export function OfflinePanel(props: { onClose: () => void }) {
  const [regions, setRegions] = useState<OfflineRegion[]>([]);
  const [storage, setStorage] = useState<{ usage: number; quota: number; persisted: boolean } | null>(null);
  const [name, setName] = useState('');
  const [maxzoom, setMaxzoom] = useState(13);
  const [phase, setPhase] = useState<'idle' | 'preparing' | 'ready' | 'downloading'>('idle');
  const [prepared, setPrepared] = useState<{ bbox: BBox; packs: PreparedPack[] } | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [err, setErr] = useState('');
  const abortRef = useRef<AbortController | null>(null);

  const refresh = async () => {
    setRegions(await listRegions());
    setStorage(await storageInfo());
  };
  useEffect(() => { refresh(); }, []);

  const visibleBbox = (): BBox | null => {
    const m = mapInstance;
    if (!m) return null;
    const b = m.getBounds();
    return [
      Math.max(-180, b.getWest()), Math.max(-85, b.getSouth()),
      Math.min(180, b.getEast()), Math.min(85, b.getNorth()),
    ].map((v) => Math.round(v * 1e5) / 1e5) as BBox;
  };

  const prepare = async () => {
    setErr('');
    const bbox = visibleBbox();
    if (!bbox || (mapInstance && mapInstance.getZoom() < 7)) { setErr(t('zoomInMore')); return; }
    setPhase('preparing');
    try {
      const res = await prepareRegion(bbox, maxzoom);
      if (!res.packs.length) { setErr(t('noData')); setPhase('idle'); return; }
      setPrepared({ bbox, packs: res.packs });
      setPhase('ready');
    } catch (e) {
      setErr((e as { code?: string }).code === 'area_too_large' ? t('areaTooLarge') : errorText(e));
      setPhase('idle');
    }
  };

  const download = async () => {
    if (!prepared) return;
    setPhase('downloading');
    setProgress(0);
    setErr('');
    const persisted = await requestPersistence();
    if (!persisted) console.info('storage persistence not granted');
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    try {
      const label = name.trim() || `${t('tabOffline')} ${new Date().toLocaleDateString()}`;
      await downloadRegion(label, prepared.bbox, maxzoom, prepared.packs, (d, total) => setProgress(total ? Math.round((d / total) * 100) : null), ctrl.signal);
      setName('');
      setPrepared(null);
      setPhase('idle');
      await refresh();
    } catch (e) {
      setErr(errorText(e));
      setPhase('ready');
    } finally {
      abortRef.current = null;
    }
  };

  const total = prepared?.packs.reduce((s, p) => s + p.size, 0) ?? 0;

  return (
    <Sheet title={t('offlineTitle')} onClose={props.onClose}>
      <p class="muted">{t('offlineHint')}</p>
      <div class="form-row">
        <input placeholder={t('regionName')} value={name} onInput={(e) => setName((e.target as HTMLInputElement).value)} />
        <select value={maxzoom} onChange={(e) => { setMaxzoom(+(e.target as HTMLSelectElement).value); setPrepared(null); setPhase('idle'); }}>
          <option value={12}>{t('zoom12')}</option>
          <option value={13}>{t('zoom13')}</option>
          <option value={14}>{t('zoom14')}</option>
        </select>
      </div>
      {phase === 'idle' && <button class="btn primary" onClick={prepare}>{t('prepare')}</button>}
      {phase === 'preparing' && <><p>{t('preparing')}</p><Progress value={null} /></>}
      {phase === 'ready' && prepared && (
        <div class="row">
          <button class="btn primary" onClick={download}>⬇ {t('download')} ({fmtBytes(total)})</button>
          <button class="btn" onClick={() => { setPrepared(null); setPhase('idle'); }}>{t('cancel')}</button>
        </div>
      )}
      {phase === 'downloading' && (
        <>
          <p>{t('downloading')} {progress != null && `${progress}%`}</p>
          <Progress value={progress} />
          <button class="btn" onClick={() => abortRef.current?.abort()}>{t('cancel')}</button>
        </>
      )}
      {err && <p class="error">{err}</p>}

      <h3>{t('downloaded')}</h3>
      {!regions.length && <p class="muted">{t('noRegions')}</p>}
      <ul class="list">
        {regions.map((r) => (
          <li key={r.id}>
            <div class="grow">
              <b>{r.name}</b>
              <div class="muted small">{fmtBytes(r.size)} · z{r.maxzoom} · {fmtDate(r.createdAt)}</div>
            </div>
            <button class="btn small" onClick={() => mapInstance?.fitBounds(r.bbox as [number, number, number, number], { padding: 20 })}>{t('zoomTo')}</button>
            <button class="btn small danger" onClick={async () => { if (confirm(t('confirmDelete'))) { await deleteRegion(r.id); refresh(); } }}>🗑</button>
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
