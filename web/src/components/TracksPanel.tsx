import { useRef, useState } from 'preact/hooks';
import { fmtDate, fmtDistance, fmtDuration, t } from '../i18n';
import { deleteItem, saveTrack, saveWaypoint, useStore } from '../store';
import { downloadText, parseGpx, safeFilename, toGpx } from '../gpx';
import { coordsBBox, trackStats } from '../geo';
import { mapInstance } from './MapView';
import { MaybeSheet } from './ui';
import { IconShare } from './icons';
import { shareDraft } from '../community';

const PALETTE = ['#ff6a00', '#e11d48', '#2563eb', '#16a34a', '#9333ea', '#0891b2', '#ca8a04', '#111827'];

export function TracksPanel(props: { onClose: () => void; embedded?: boolean }) {
  const { tracks } = useStore();
  const fileRef = useRef<HTMLInputElement>(null);
  const [msg, setMsg] = useState('');

  const importFiles = async (files: FileList | null) => {
    if (!files) return;
    let nt = 0, nw = 0;
    try {
      for (const f of Array.from(files)) {
        const { tracks: ts, waypoints: ws } = parseGpx(await f.text(), f.name.replace(/\.gpx$/i, ''));
        for (const [i, tr] of ts.entries()) { await saveTrack({ ...tr, color: PALETTE[(tracks.length + i) % PALETTE.length] }); nt++; }
        for (const w of ws) { await saveWaypoint(w); nw++; }
        const all = ts.flatMap((tr) => tr.coords.map((c) => [c[0], c[1]] as [number, number]));
        if (all.length) mapInstance?.fitBounds(coordsBBox(all), { padding: 40 });
      }
      setMsg(`${t('imported')}: ${nt} track, ${nw} wpt`);
    } catch (e) {
      setMsg(`${t('error')}: ${(e as Error).message}`);
    }
    if (fileRef.current) fileRef.current.value = '';
  };

  return (
    <MaybeSheet embedded={props.embedded} title={t('tracksTitle')} onClose={props.onClose}>
      <div class="row">
        <button class="btn" onClick={() => fileRef.current?.click()}>📂 {t('importGpx')}</button>
        {tracks.length > 0 && (
          <button class="btn" onClick={() => downloadText('offroadmap-tracks.gpx', toGpx(tracks.map((x) => x.data)))}>⬇ {t('exportGpx')}</button>
        )}
        <input ref={fileRef} type="file" accept=".gpx,application/gpx+xml,application/xml,text/xml" multiple hidden
          onChange={(e) => importFiles((e.target as HTMLInputElement).files)} />
      </div>
      {msg && <p class="muted">{msg}</p>}
      {!tracks.length && <p class="muted">{t('noTracks')}</p>}
      <ul class="list">
        {tracks.map((tr) => {
          const s = trackStats(tr.data.coords);
          return (
            <li key={tr.id}>
              <input type="checkbox" checked={tr.data.visible !== false} title={t('show')}
                onChange={(e) => saveTrack({ ...tr.data, visible: (e.target as HTMLInputElement).checked }, tr.id)} />
              <input type="color" value={tr.data.color || '#ff6a00'} class="swatch"
                onChange={(e) => saveTrack({ ...tr.data, color: (e.target as HTMLInputElement).value }, tr.id)} />
              <div class="grow" onClick={() => mapInstance?.fitBounds(coordsBBox(tr.data.coords.map((c) => [c[0], c[1]])), { padding: 40 })}>
                <b>{tr.data.name}</b>
                <div class="muted small">
                  {fmtDate(tr.data.createdAt)} · {fmtDistance(s.distance)}
                  {s.duration > 0 && ` · ${fmtDuration(s.duration)}`} · ↗{Math.round(s.ascent)} m
                </div>
              </div>
              <button class="btn small" title={t('edit')} onClick={() => {
                const name = prompt(t('name'), tr.data.name);
                if (name) saveTrack({ ...tr.data, name }, tr.id);
              }}>✎</button>
              <button class="btn small" title={t('shareCommunity')} aria-label={t('shareCommunity')}
                onClick={() => shareDraft.set({ name: tr.data.name, coords: tr.data.coords.map((c) => [c[0], c[1]]) })}><IconShare /></button>
              <button class="btn small" title={t('exportGpx')} onClick={() => downloadText(`${safeFilename(tr.data.name)}.gpx`, toGpx([tr.data]))}>⬇</button>
              <button class="btn small danger" title={t('delete')} onClick={() => { if (confirm(t('confirmDelete'))) deleteItem(tr.id); }}>🗑</button>
            </li>
          );
        })}
      </ul>
    </MaybeSheet>
  );
}
