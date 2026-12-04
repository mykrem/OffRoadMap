import type { ComponentChildren } from 'preact';
import { useState } from 'preact/hooks';
import { t } from '../i18n';

export function Sheet(props: { title: string; onClose: () => void; children: ComponentChildren }) {
  return (
    <div class="sheet" role="dialog" aria-label={props.title}>
      <header>
        <h2>{props.title}</h2>
        <button class="icon-btn" aria-label={t('close')} onClick={props.onClose}>✕</button>
      </header>
      <div class="sheet-body">{props.children}</div>
    </div>
  );
}

export function Toggle(props: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label class="toggle">
      <input type="checkbox" checked={props.checked} onChange={(e) => props.onChange((e.target as HTMLInputElement).checked)} />
      <span>{props.label}</span>
    </label>
  );
}

export function CopyField(props: { value: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div class="copy-field">
      <input readOnly value={props.value} onFocus={(e) => (e.target as HTMLInputElement).select()} />
      <button class="btn small" onClick={async () => {
        try {
          if (navigator.share && /iPhone|Android/.test(navigator.userAgent)) await navigator.share({ url: props.value });
          else await navigator.clipboard.writeText(props.value);
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        } catch { /* cancelled */ }
      }}>{copied ? t('copied') : t('copy')}</button>
    </div>
  );
}

export function Progress(props: { value: number | null }) {
  return (
    <div class="progress">
      <div class={props.value == null ? 'bar indeterminate' : 'bar'} style={props.value == null ? undefined : { width: `${props.value}%` }} />
    </div>
  );
}
