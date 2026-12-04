import { useEffect, useState } from 'preact/hooks';
import { fmtDistance, fmtDuration, t } from '../i18n';
import { useRecorder } from '../recorder';
import { saveTrack } from '../store';
import { COLORS } from '../mapstyle';
import { MaybeSheet } from './ui';

function useNow(active: boolean) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!active) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [active]);
  return now;
}

export function RecordHud(props: { onOpen: () => void }) {
  const rec = useRecorder();
  const now = useNow(rec.state === 'recording');
  if (rec.state === 'idle') return null;
  const s = rec.stats();
  const speed = rec.last?.coords.speed;
  return (
    <button class={`hud ${rec.state}`} onClick={props.onOpen}>
      <span class="dot" />
      <span>{fmtDuration((rec.state === 'recording' ? now : rec.coords[rec.coords.length - 1]?.[3] || now) - rec.startedAt)}</span>
      <span>{fmtDistance(s.distance)}</span>
      {speed != null && rec.state === 'recording' && <span>{Math.round(speed * 3.6)} km/h</span>}
    </button>
  );
}

export function RecordPanel(props: { onClose: () => void; embedded?: boolean }) {
  const rec = useRecorder();
  const now = useNow(rec.state === 'recording');
  const s = rec.stats();
  const pos = rec.last?.coords;

  const finish = async () => {
    const def = `${t('tabRecord')} ${new Date(rec.startedAt).toLocaleString()}`;
    const name = prompt(t('trackNamePrompt'), def);
    if (name === null) return;
    const coords = rec.stop();
    if (coords.length > 1) {
      await saveTrack({ name: name || def, createdAt: coords[0][3] || Date.now(), coords, color: COLORS.track, visible: true, source: 'recorded' });
    }
  };

  return (
    <MaybeSheet embedded={props.embedded} title={t('recordTitle')} onClose={props.onClose}>
      <div class="stats">
        <div><small>{t('duration')}</small><b>{rec.state === 'idle' ? '0:00' : fmtDuration((rec.state === 'recording' ? now : (rec.coords[rec.coords.length - 1]?.[3] || now)) - rec.startedAt)}</b></div>
        <div><small>{t('distance')}</small><b>{fmtDistance(s.distance)}</b></div>
        <div><small>{t('speed')}</small><b>{pos?.speed != null ? `${Math.round(pos.speed * 3.6)} km/h` : '–'}</b></div>
        <div><small>{t('elevation')}</small><b>{pos?.altitude != null ? `${Math.round(pos.altitude)} m` : '–'}</b></div>
        <div><small>{t('ascent')}</small><b>{Math.round(s.ascent)} m</b></div>
        <div><small>{t('descent')}</small><b>{Math.round(s.descent)} m</b></div>
      </div>
      {pos && <p class="muted small">{t('accuracy')}: ±{Math.round(pos.accuracy)} m · {t('points')}: {rec.coords.length}</p>}
      {rec.state === 'recording' && !pos && <p class="muted">{t('waitingGps')}</p>}
      {rec.error === 'denied' && <p class="error">{t('gpsDenied')}</p>}
      {rec.error && rec.error !== 'denied' && <p class="error">{rec.error}</p>}

      <div class="row">
        {rec.state === 'idle' && <button class="btn primary big" onClick={() => rec.start()}>● {t('start')}</button>}
        {rec.state === 'recording' && <button class="btn big" onClick={() => rec.pause()}>❚❚ {t('pause')}</button>}
        {rec.state === 'paused' && <button class="btn primary big" onClick={() => rec.resume()}>▶ {t('resume')}</button>}
        {rec.state !== 'idle' && <button class="btn big" onClick={finish}>■ {t('stop')}</button>}
        {rec.state === 'paused' && <button class="btn danger" onClick={() => { if (confirm(t('confirmDelete'))) rec.stop(); }}>{t('discard')}</button>}
      </div>
      <p class="muted small">{t('recordHint')}</p>
    </MaybeSheet>
  );
}
