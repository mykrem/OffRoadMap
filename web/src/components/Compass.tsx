import { useEffect, useState } from 'preact/hooks';
import { t } from '../i18n';
import { mapInstance } from './MapView';
import { locMode } from '../uistate';
import { IconCompass } from './icons';

/** Appears only while the map is rotated or tilted; a tap turns it north-up (and flat in 2D). */
export function Compass(props: { threeD: boolean }) {
  const [view, setView] = useState({ bearing: 0, pitch: 0 });
  useEffect(() => {
    let m = mapInstance;
    let timer: number | undefined;
    const update = () => m && setView({ bearing: m.getBearing(), pitch: m.getPitch() });
    const attach = () => {
      m = mapInstance;
      if (!m) { timer = window.setTimeout(attach, 300); return; }
      m.on('rotate', update);
      m.on('pitch', update);
      update();
    };
    attach();
    return () => { clearTimeout(timer); m?.off('rotate', update); m?.off('pitch', update); };
  }, []);
  const rotated = Math.abs(view.bearing) > 0.5;
  const tilted = !props.threeD && view.pitch > 0.5;
  if (!rotated && !tilted) return null;
  return (
    <button class="compass" aria-label={t('resetNorth')} onClick={() => {
      if (locMode.get() === 'heading') { locMode.set('follow'); return; }
      mapInstance?.easeTo({ bearing: 0, ...(props.threeD ? {} : { pitch: 0 }) });
    }}>
      <IconCompass rotate={-view.bearing} />
    </button>
  );
}
