import { useState } from 'preact/hooks';
import { t } from '../i18n';
import { useStoreValue } from '../uistate';
import { installKind, installOpen, runNativeInstall, snoozeInstall } from '../install';
import { CopyField } from './ui';

const ShareGlyph = () => (
  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
    <path d="M12 14.5V3.5M8 7.5l4-4 4 4" /><path d="M8 10.5H6.5v10h11v-10H16" />
  </svg>
);
const AddGlyph = () => (
  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round">
    <rect x="4" y="4" width="16" height="16" rx="4" /><path d="M12 8.5v7M8.5 12h7" />
  </svg>
);

/** Popup asking to install the app on the home screen. */
export function InstallPrompt() {
  const open = useStoreValue(installOpen);
  const kind = useStoreValue(installKind);
  const [busy, setBusy] = useState(false);
  if (!open || !kind) return null;
  return (
    <div class="install-backdrop" onClick={(e) => { if (e.target === e.currentTarget) snoozeInstall(); }}>
      <div class="install-card" role="dialog" aria-modal="true" aria-label={t('installTitle')}>
        <img class="install-logo" src="/icons/apple-touch-icon.png" alt="" />
        <h2>{t('installTitle')}</h2>
        <ul class="install-perks">
          <li>{t('installPerkOffline')}</li>
          <li>{t('installPerkFull')}</li>
          <li>{t('installPerkStorage')}</li>
        </ul>

        {kind === 'native' && (
          <button class="btn primary big" disabled={busy} onClick={async () => { setBusy(true); try { await runNativeInstall(); } finally { setBusy(false); } }}>
            {t('install')}
          </button>
        )}

        {kind === 'ios' && (
          <ol class="install-steps">
            <li><span class="step-ico"><ShareGlyph /></span><span>{t('iosStep1')}</span></li>
            <li><span class="step-ico"><AddGlyph /></span><span>{t('iosStep2')}</span></li>
            <li><span class="step-ico add">{t('add')}</span><span>{t('iosStep3')}</span></li>
          </ol>
        )}

        {kind === 'ios-other' && (
          <>
            <p class="muted small">{t('iosOpenInSafari')}</p>
            <CopyField value={location.origin} />
          </>
        )}

        <button class="btn link" onClick={snoozeInstall}>{t('notNow')}</button>
      </div>
    </div>
  );
}
