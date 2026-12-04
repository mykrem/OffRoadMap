import { useEffect, useState } from 'preact/hooks';
import { api, type User } from '../api';
import { browserSupportsWebAuthn, errorText, loginWithPasskey, registerPasskey } from '../auth';
import { t } from '../i18n';

interface LinkInfo { kind: 'invite' | 'recovery'; username: string | null }

export function AuthScreen(props: {
  needsSetup: boolean;
  linkToken: string | null;
  onDone: (u: User) => void;
  onOffline?: () => void;
  serverDown?: boolean;
}) {
  const [username, setUsername] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [link, setLink] = useState<LinkInfo | null>(null);
  const [linkErr, setLinkErr] = useState(false);

  useEffect(() => {
    if (!props.linkToken) return;
    api<LinkInfo>(`/api/auth/link/${props.linkToken}`)
      .then((l) => { setLink(l); if (l.username) setUsername(l.username); })
      .catch(() => setLinkErr(true));
  }, [props.linkToken]);

  const run = async (fn: () => Promise<{ user: User }>) => {
    setBusy(true);
    setErr('');
    try {
      const res = await fn();
      if (props.linkToken) history.replaceState(null, '', '/');
      props.onDone(res.user);
    } catch (e) {
      setErr(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const supported = browserSupportsWebAuthn();

  let content;
  if (props.serverDown) {
    content = (
      <>
        <p>{t('offlineNoSession')}</p>
        {props.onOffline && <button class="btn primary" onClick={props.onOffline}>{t('continueOffline')}</button>}
      </>
    );
  } else if (props.linkToken) {
    if (linkErr) content = <p class="error">{t('linkInvalid')}</p>;
    else if (!link) content = <p>{t('loading')}</p>;
    else if (link.kind === 'recovery') {
      content = (
        <>
          <h2>{t('recoveryTitle')}</h2>
          <p>{t('recoveryHint')} <b>{link.username}</b></p>
          <button class="btn primary" disabled={busy} onClick={() => run(() => registerPasskey({ token: props.linkToken! }))}>{t('createPasskey')}</button>
        </>
      );
    } else {
      content = (
        <>
          <h2>{t('inviteTitle')}</h2>
          <p>{t('inviteHint')}</p>
          <label>{t('username')}
            <input value={username} disabled={!!link.username} autocomplete="username webauthn"
              onInput={(e) => setUsername((e.target as HTMLInputElement).value)} />
          </label>
          <button class="btn primary" disabled={busy || !username.trim()}
            onClick={() => run(() => registerPasskey({ token: props.linkToken!, username }))}>{t('createPasskey')}</button>
        </>
      );
    }
  } else if (props.needsSetup) {
    content = (
      <>
        <h2>{t('setupTitle')}</h2>
        <p>{t('setupHint')}</p>
        <label>{t('username')}
          <input value={username} autocomplete="username" onInput={(e) => setUsername((e.target as HTMLInputElement).value)} />
        </label>
        <button class="btn primary" disabled={busy || !username.trim()} onClick={() => run(() => registerPasskey({ username }))}>{t('createPasskey')}</button>
      </>
    );
  } else {
    content = (
      <>
        <h2>{t('loginTitle')}</h2>
        <p>{t('loginHint')}</p>
        <button class="btn primary big" disabled={busy} onClick={() => run(loginWithPasskey)}>🔑 {t('loginButton')}</button>
        <p class="muted small">{t('registrationClosed')}</p>
      </>
    );
  }

  return (
    <div class="auth">
      <div class="auth-card">
        <div class="logo">
          <img src="/icons/icon-192.png" alt="" width={72} height={72} />
          <h1>{t('appName')}</h1>
        </div>
        {!supported && <p class="error">{t('passkeyNotSupported')}</p>}
        {content}
        {err && <p class="error">{err}</p>}
      </div>
    </div>
  );
}
