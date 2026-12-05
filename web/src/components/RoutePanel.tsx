import { useEffect, useState } from 'preact/hooks';
import { shareDraft } from '../community';
import { fmtDistance, t } from '../i18n';
import { planner, useStoreValue } from '../uistate';
import {
  appendTrack, clearPlanner, plannerOptions, plannerTotals, recomputePlanner, reversePlanner, savePlannedRoute,
  setPlannerMode, startPlanner, stopPlanner, undoPlannerPoint,
} from '../planner';
import { useStore } from '../store';
import { Sheet, Toggle } from './ui';

const ERRORS: Record<string, 'errNoRoute' | 'errNoOffline' | 'errTooFar' | 'errNoRoad'> = {
  no_route: 'errNoRoute', no_offline_data: 'errNoOffline', too_far: 'errTooFar', no_road_nearby: 'errNoRoad',
};

export function RoutePanel(props: { onClose: () => void }) {
  const st = useStoreValue(planner);
  const { tracks } = useStore();
  const [opts, setOpts] = useState({ ...plannerOptions });
  const [name, setName] = useState('');
  const [saved, setSaved] = useState(false);
  const [pick, setPick] = useState(false);

  useEffect(() => { startPlanner(); }, []);

  const setOpt = (k: 'preferDirt' | 'avoidHard' | 'legalOnly') => (v: boolean) => {
    plannerOptions[k] = v;
    setOpts({ ...plannerOptions });
    recomputePlanner();
  };
  const tot = plannerTotals();
  const lastErr = [...st.legs].reverse().find((l) => l.error)?.error;
  const sourceText = st.legs.length
    ? [...new Set(st.legs.map((l) => l.source))].map((s) => ({ online: t('srcOnline'), offline: t('srcOffline'), straight: t('srcStraight'), track: t('srcTrack') }[s])).join(' · ')
    : '';

  return (
    <Sheet title={t('plannerTitle')} onClose={() => { stopPlanner(); props.onClose(); }}>
      <div class="segmented">
        <button class={st.mode === 'route' ? 'active' : ''} onClick={() => setPlannerMode('route')}>{t('plannerModeRoute')}</button>
        <button class={st.mode === 'straight' ? 'active' : ''} onClick={() => setPlannerMode('straight')}>{t('plannerModeStraight')}</button>
      </div>
      {st.points.length < 2 && <p class="muted small" style={{ margin: '10px 4px' }}>{t('plannerHint')}</p>}

      {st.points.length > 1 && (
        <div class="route-summary">
          <b>{fmtDistance(tot.length)}</b>
          {tot.ascent > 0 && <span class="muted">↗ {Math.round(tot.ascent)} m</span>}
          {st.busy && <span class="muted">{t('plannerBusy')}</span>}
        </div>
      )}
      {sourceText && <p class="muted small" style={{ margin: '0 4px 6px' }}>{sourceText}</p>}
      {lastErr && <p class="error small" style={{ margin: '0 4px 6px' }}>{ERRORS[lastErr] ? t(ERRORS[lastErr]) : `${t('errRouting')} (${lastErr})`}</p>}

      <div class="row wrap">
        <button class="btn small" disabled={!st.points.length} onClick={undoPlannerPoint}>{t('undo')}</button>
        <button class="btn small" disabled={st.points.length < 2} onClick={reversePlanner}>{t('reverse')}</button>
        <button class="btn small" onClick={() => setPick(!pick)}>{t('appendTrack')}</button>
        <button class="btn small danger" disabled={!st.points.length} onClick={clearPlanner}>{t('clear')}</button>
      </div>

      {pick && (
        <ul class="list compact">
          {tracks.length === 0 && <li class="muted small">{t('noTracks')}</li>}
          {tracks.map((tr) => (
            <li key={tr.id}>
              <div class="grow" onClick={() => { appendTrack(tr.data.coords); setPick(false); }}><b>{tr.data.name}</b></div>
              <button class="btn small" onClick={() => { appendTrack(tr.data.coords, true); setPick(false); }}>⇄</button>
            </li>
          ))}
        </ul>
      )}

      <h3>{t('options')}</h3>
      <div class="group">
        <Toggle label={t('preferDirt')} checked={opts.preferDirt} onChange={setOpt('preferDirt')} />
        <Toggle label={t('avoidHard')} checked={opts.avoidHard} onChange={setOpt('avoidHard')} />
        <Toggle label={t('legalOnly')} checked={opts.legalOnly} onChange={setOpt('legalOnly')} />
      </div>
      <p class="muted small">{t('plannerNote')}</p>

      {st.points.length > 1 && (
        <>
          <h3>{t('saveRoute')}</h3>
          <div class="form-row">
            <input placeholder={t('routeName')} value={name} onInput={(e) => setName((e.target as HTMLInputElement).value)} />
            <button class="btn primary" disabled={st.busy} onClick={async () => {
              const id = await savePlannedRoute(name.trim() || `${t('route')} ${new Date().toLocaleDateString()}`);
              if (id) { setSaved(true); setTimeout(() => setSaved(false), 2000); }
            }}>{saved ? '✓' : t('save')}</button>
          </div>
          <button class="btn" style={{ width: '100%' }} disabled={st.busy} onClick={() => {
            const coords: [number, number][] = [];
            for (const l of st.legs) for (const c of l.coords) {
              const last = coords[coords.length - 1];
              if (!last || last[0] !== c[0] || last[1] !== c[1]) coords.push([c[0], c[1]]);
            }
            if (coords.length > 1) shareDraft.set({ name: name.trim() || `${t('route')} ${new Date().toLocaleDateString()}`, coords });
          }}>{t('shareCommunity')}</button>
        </>
      )}
    </Sheet>
  );
}
