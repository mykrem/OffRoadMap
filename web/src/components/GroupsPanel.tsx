import { useEffect, useState } from 'preact/hooks';
import { ApiError } from '../api';
import { t } from '../i18n';
import { createGroup, groups, joinGroup, joinLink, leaveGroup, refreshGroups, removeMember, rotateCode, setSharing } from '../share';
import { members, useStoreValue } from '../uistate';
import { mapInstance } from './MapView';
import { CopyField, Sheet, Toggle } from './ui';

const COLORS = ['#5e5ce6', '#34c759', '#ff9f0a', '#ff2d55', '#0a84ff', '#af52de', '#30b0c7'];
const colorFor = (s: string) => COLORS[[...s].reduce((a, c) => a + c.charCodeAt(0), 0) % COLORS.length];

export function GroupsPanel(props: { onClose: () => void; joinCode?: string | null; userId: string }) {
  const list = useStoreValue(groups);
  const live = useStoreValue(members);
  const [name, setName] = useState('');
  const [code, setCode] = useState(props.joinCode || '');
  const [err, setErr] = useState('');
  const [open, setOpen] = useState<string | null>(null);

  useEffect(() => { refreshGroups(); }, []);

  const run = (fn: () => Promise<unknown>) => async () => {
    setErr('');
    try { await fn(); } catch (e) { setErr(e instanceof ApiError && e.code === 'invalid_code' ? t('invalidCode') : t('error')); }
  };

  return (
    <Sheet title={t('groupsTitle')} onClose={props.onClose}>
      <p class="muted small" style={{ margin: '4px 4px 10px' }}>{t('groupsHint')}</p>

      {live.length > 0 && (
        <>
          <h3>{t('liveNow')}</h3>
          <ul class="list">
            {live.map((m) => (
              <li key={m.userId} onClick={() => mapInstance?.flyTo({ center: [m.lon, m.lat], zoom: Math.max(mapInstance.getZoom(), 14) })} style={{ cursor: 'pointer' }}>
                <span class="member-dot" style={{ background: colorFor(m.username) }}>{m.username.slice(0, 1).toUpperCase()}</span>
                <div class="grow"><b>{m.username}</b>
                  <div class="muted small">{Math.max(0, Math.round((Date.now() - m.updatedAt) / 60000))} {t('minAgo')}{m.speed != null ? ` · ${Math.round(m.speed * 3.6)} km/h` : ''}</div>
                </div>
              </li>
            ))}
          </ul>
        </>
      )}

      {list.map((g) => (
        <div class="group" key={g.id} style={{ marginTop: 10 }}>
          <div class="row" style={{ margin: 0, padding: '10px 0', cursor: 'pointer' }} onClick={() => setOpen(open === g.id ? null : g.id)}>
            <div class="grow" style={{ flex: 1 }}><b>{g.name}</b>
              <div class="muted small">{g.members.length} {t('membersCount')} · {g.members.filter((m) => m.sharing).length} {t('sharingCount')}</div>
            </div>
            <span class="muted">{open === g.id ? '⌃' : '⌄'}</span>
          </div>
          <Toggle label={t('shareMyLocation')} checked={g.sharing} onChange={(v) => run(() => setSharing(g.id, v))()} />
          {open === g.id && (
            <div style={{ paddingBottom: 12 }}>
              <p class="muted small">{t('inviteToGroup')}</p>
              <div class="big-num" style={{ letterSpacing: '0.15em', margin: '4px 0' }}>{g.code}</div>
              <CopyField value={joinLink(g.code)} />
              <ul class="list compact" style={{ padding: 0 }}>
                {g.members.map((m) => (
                  <li key={m.id}>
                    <span class="member-dot" style={{ background: colorFor(m.username), width: 26, height: 26, fontSize: 12 }}>{m.username.slice(0, 1).toUpperCase()}</span>
                    <div class="grow"><b>{m.username}</b></div>
                    <span class="small muted">{m.sharing ? t('sharingOn') : t('sharingOff')}</span>
                    {g.isOwner && m.id !== props.userId && <button class="btn small danger" onClick={run(() => removeMember(g.id, m.id))}>✕</button>}
                  </li>
                ))}
              </ul>
              <div class="row wrap">
                {g.isOwner && <button class="btn small" onClick={run(() => rotateCode(g.id))}>{t('newCode')}</button>}
                <button class="btn small danger" onClick={run(async () => { if (confirm(t('confirmLeave'))) await leaveGroup(g.id); })}>{t('leaveGroup')}</button>
              </div>
            </div>
          )}
        </div>
      ))}

      <h3>{t('joinGroup')}</h3>
      <div class="form-row">
        <input placeholder="ABC123" value={code} autoCapitalize="characters" onInput={(e) => setCode((e.target as HTMLInputElement).value)} />
        <button class="btn primary" disabled={!code.trim()} onClick={run(async () => { await joinGroup(code); setCode(''); })}>{t('join')}</button>
      </div>
      <h3>{t('newGroup')}</h3>
      <div class="form-row">
        <input placeholder={t('groupName')} value={name} onInput={(e) => setName((e.target as HTMLInputElement).value)} />
        <button class="btn" disabled={!name.trim()} onClick={run(async () => { await createGroup(name.trim()); setName(''); })}>{t('create')}</button>
      </div>
      {err && <p class="error">{err}</p>}
      <p class="muted small">{t('groupsPrivacy')}</p>
    </Sheet>
  );
}
