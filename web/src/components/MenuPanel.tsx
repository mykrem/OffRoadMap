import { useEffect, useState } from 'preact/hooks';
import { api, type User } from '../api';
import { errorText, logout, registerPasskey } from '../auth';
import { fmtBytes, fmtDate, lang, setLang, t } from '../i18n';
import { syncNow, useStore } from '../store';
import { CopyField, Progress, Sheet } from './ui';

interface Passkey { id: string; deviceName: string | null; createdAt: number; lastUsedAt: number | null }
interface AdminUser { id: string; username: string; isAdmin: boolean; createdAt: number; passkeys: number; lastLogin: number | null }
interface CatalogEntry { id: string; name: string; parent: string; level: number; bbox: number[] }
interface Job { id: number; type: string; regionId: string | null; status: string; step: string; progress: number | null; error?: string; log: string[] }
interface RegionsState {
  regions: { id: string; name: string; hasBasemap: boolean; hasOsm: boolean; basemap?: { size: number; build: string; updatedAt: number }; osm?: { size: number; updatedAt: number } }[];
  offroad: { size: number; updatedAt: number } | null;
  jobs: Job[];
}

function Account(props: { user: User; onLogout: () => void }) {
  const [keys, setKeys] = useState<Passkey[]>([]);
  const [link, setLink] = useState('');
  const [err, setErr] = useState('');
  const load = () => api<Passkey[]>('/api/me/passkeys').then(setKeys).catch(() => {});
  useEffect(() => { load(); }, []);

  return (
    <section>
      <h3>{t('account')}</h3>
      <p>{t('loggedInAs')} <b>{props.user.username}</b>{props.user.isAdmin && ' (admin)'}</p>
      <h4>{t('passkeys')}</h4>
      <ul class="list compact">
        {keys.map((k) => (
          <li key={k.id}>
            <div class="grow">🔑 {k.deviceName || 'Passkey'}<div class="muted small">{fmtDate(k.createdAt)}{k.lastUsedAt ? ` · ${fmtDate(k.lastUsedAt)}` : ''}</div></div>
            <button class="btn small danger" onClick={async () => {
              if (!confirm(t('confirmDelete'))) return;
              try { await api(`/api/me/passkeys/${encodeURIComponent(k.id)}`, { method: 'DELETE' }); load(); }
              catch { setErr(t('lastPasskey')); }
            }}>🗑</button>
          </li>
        ))}
      </ul>
      <div class="row wrap">
        <button class="btn" onClick={async () => { try { await registerPasskey({}); load(); } catch (e) { setErr(errorText(e)); } }}>＋ Passkey</button>
        <button class="btn" onClick={async () => setLink((await api<{ url: string }>('/api/me/device-link', { body: {} })).url)}>{t('addDevice')}</button>
      </div>
      {link && <CopyField value={link} />}
      {err && <p class="error">{err}</p>}
      <button class="btn danger" onClick={async () => {
        try { await syncNow(); await logout(); } catch { /* offline */ }
        props.onLogout();
      }}>{t('logout')}</button>
    </section>
  );
}

function SyncSection() {
  const { syncState } = useStore();
  return (
    <section>
      <h3>{t('sync')}</h3>
      <p class="muted small">
        {t('lastSync')}: {syncState.lastSync ? fmtDate(syncState.lastSync) : '–'}
        {syncState.pending > 0 && ` · ${syncState.pending} ${t('pending')}`}
        {syncState.error && <span class="error"> · {syncState.error}</span>}
      </p>
      <button class="btn" disabled={syncState.syncing} onClick={() => syncNow()}>{syncState.syncing ? '…' : '⟳'} {t('syncNow')}</button>
    </section>
  );
}

function UsersAdmin(props: { me: User }) {
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [inviteName, setInviteName] = useState('');
  const [link, setLink] = useState<{ label: string; url: string } | null>(null);
  const [err, setErr] = useState('');
  const load = () => api<AdminUser[]>('/api/admin/users').then(setUsers).catch((e) => setErr(errorText(e)));
  useEffect(() => { load(); }, []);

  const act = async (fn: () => Promise<unknown>) => { setErr(''); try { await fn(); await load(); } catch (e) { setErr(errorText(e)); } };

  return (
    <section>
      <h3>{t('users')}</h3>
      <div class="form-row">
        <input placeholder={t('inviteUsernameOpt')} value={inviteName} onInput={(e) => setInviteName((e.target as HTMLInputElement).value)} />
        <button class="btn primary" onClick={() => act(async () => {
          const r = await api<{ url: string }>('/api/admin/invites', { body: { username: inviteName } });
          setLink({ label: t('inviteUser'), url: r.url });
          setInviteName('');
        })}>{t('inviteUser')}</button>
      </div>
      {link && <><p class="small">{t('linkCreated')}</p><CopyField value={link.url} /></>}
      {err && <p class="error">{err}</p>}
      <ul class="list compact">
        {users.map((u) => (
          <li key={u.id} class="wrap">
            <div class="grow">
              <b>{u.username}</b>{u.isAdmin && ' 👑'}
              <div class="muted small">🔑 {u.passkeys}{u.lastLogin ? ` · ${fmtDate(u.lastLogin)}` : ''}</div>
            </div>
            <button class="btn small" onClick={() => act(async () => {
              const r = await api<{ url: string }>(`/api/admin/users/${u.id}/recovery`, { body: {} });
              setLink({ label: u.username, url: r.url });
            })}>{t('recoveryLink')}</button>
            {u.id !== props.me.id && (
              <>
                <button class="btn small" title={t('revokeAndRecover')} onClick={() => confirm(`${t('revokeAndRecover')}: ${u.username}?`) && act(async () => {
                  const r = await api<{ url: string }>(`/api/admin/users/${u.id}/recovery`, { body: { revokePasskeys: true } });
                  setLink({ label: u.username, url: r.url });
                })}>⛔🔑</button>
                <label class="small"><input type="checkbox" checked={u.isAdmin}
                  onChange={(e) => act(() => api(`/api/admin/users/${u.id}`, { method: 'PATCH', body: { isAdmin: (e.target as HTMLInputElement).checked } }))} /> {t('makeAdmin')}</label>
                <button class="btn small danger" onClick={() => confirm(`${t('confirmDelete')} ${u.username}`) && act(() => api(`/api/admin/users/${u.id}`, { method: 'DELETE' }))}>🗑</button>
              </>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

function RegionsAdmin() {
  const [state, setState] = useState<RegionsState | null>(null);
  const [catalog, setCatalog] = useState<CatalogEntry[]>([]);
  const [pick, setPick] = useState('');
  const [err, setErr] = useState('');

  const load = () => api<RegionsState>('/api/admin/regions').then(setState).catch((e) => setErr(errorText(e)));
  useEffect(() => {
    load();
    api<CatalogEntry[]>('/api/admin/catalog').then(setCatalog).catch((e) => setErr(errorText(e)));
  }, []);
  const busy = state?.jobs.some((j) => j.status === 'running' || j.status === 'queued');
  useEffect(() => {
    if (!busy) return;
    const id = setInterval(load, 3000);
    return () => clearInterval(id);
  }, [busy]);

  const act = async (fn: () => Promise<unknown>) => { setErr(''); try { await fn(); await load(); } catch (e) { setErr(errorText(e)); } };

  // countries first, their sub-regions indented below
  const countries = catalog.filter((c) => c.level === 1);
  const options = countries.flatMap((c) => [c, ...catalog.filter((s) => s.parent === c.id)]);

  return (
    <section>
      <h3>{t('regions')}</h3>
      <p class="muted small">{t('regionsHint')}</p>
      <div class="form-row">
        <select value={pick} onChange={(e) => setPick((e.target as HTMLSelectElement).value)}>
          <option value="">{t('selectRegion')}</option>
          {options.map((c) => <option value={c.id}>{c.level === 2 ? '   ↳ ' : ''}{c.name}</option>)}
        </select>
        <button class="btn primary" disabled={!pick} onClick={() => act(async () => { await api(`/api/admin/regions/${pick}`, { body: {} }); setPick(''); })}>{t('addRegion')}</button>
      </div>
      {err && <p class="error">{err}</p>}
      <h4>{t('installed')}</h4>
      <ul class="list compact">
        {state?.regions.map((r) => (
          <li key={r.id}>
            <div class="grow">
              <b>{r.name}</b>
              <div class="muted small">
                {r.hasBasemap ? `🗺 ${fmtBytes(r.basemap?.size || 0)}` : '🗺 –'} · {r.hasOsm ? `OSM ${fmtBytes(r.osm?.size || 0)}` : 'OSM –'}
                {r.basemap?.updatedAt ? ` · ${fmtDate(r.basemap.updatedAt)}` : ''}
              </div>
            </div>
            <button class="btn small" disabled={busy} onClick={() => act(() => api(`/api/admin/regions/${r.id}/update`, { body: {} }))}>⟳ {t('update')}</button>
            <button class="btn small danger" disabled={busy} onClick={() => confirm(`${t('confirmDelete')} ${r.name}`) && act(() => api(`/api/admin/regions/${r.id}`, { method: 'DELETE' }))}>🗑</button>
          </li>
        ))}
      </ul>
      {state?.offroad && <p class="muted small">Offroad: {fmtBytes(state.offroad.size)} · {fmtDate(state.offroad.updatedAt)}</p>}
      <button class="btn small" disabled={busy || !state?.regions.length} onClick={() => act(() => api('/api/admin/offroad/rebuild', { body: {} }))}>{t('rebuildOffroad')}</button>

      {!!state?.jobs.length && <h4>{t('jobs')}</h4>}
      {state?.jobs.slice(0, 5).map((j) => (
        <details key={j.id} open={j.status === 'running'} class={`job ${j.status}`}>
          <summary>#{j.id} {j.type} {j.regionId || ''} – <b>{j.status}</b> {j.step && `· ${j.step}`}</summary>
          {j.status === 'running' && <Progress value={j.progress} />}
          {j.error && <p class="error small">{j.error}</p>}
          <pre class="log">{j.log.join('\n')}</pre>
        </details>
      ))}
    </section>
  );
}

export function MenuPanel(props: { user: User; onClose: () => void; onLogout: () => void }) {
  return (
    <Sheet title={t('menuTitle')} onClose={props.onClose}>
      <Account user={props.user} onLogout={props.onLogout} />
      <SyncSection />
      <section>
        <h3>{t('language')}</h3>
        <div class="segmented">
          <button class={lang === 'hu' ? 'active' : ''} onClick={() => setLang('hu')}>Magyar</button>
          <button class={lang === 'en' ? 'active' : ''} onClick={() => setLang('en')}>English</button>
        </div>
      </section>
      {props.user.isAdmin && navigator.onLine && (
        <>
          <h2 class="section-title">{t('admin')}</h2>
          <UsersAdmin me={props.user} />
          <RegionsAdmin />
        </>
      )}
      <section>
        <h3>{t('about')}</h3>
        <p class="muted small">{t('aboutText')}</p>
      </section>
    </Sheet>
  );
}
