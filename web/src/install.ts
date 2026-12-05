/**
 * "Install the app" prompt.
 * - Chrome / Edge / Samsung (Android, desktop): the browser's own install dialog via beforeinstallprompt.
 * - iPhone / iPad Safari: no API, so we show the steps (Share → Add to Home Screen).
 * Never shown inside the installed app; "Not now" hides it for a week.
 */
import { createStore } from './uistate';

interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export type InstallKind = 'native' | 'ios' | 'ios-other' | null;

const SNOOZE_KEY = 'installSnoozedUntil';
const SNOOZE_MS = 7 * 86400_000;

let deferred: BeforeInstallPromptEvent | null = null;
let appReady = false;
/** What kind of install help this browser can get (null: already installed / not possible). */
export const installKind = createStore<InstallKind>(null);
/** Popup open. */
export const installOpen = createStore(false);

export const isStandalone = () =>
  (navigator as any).standalone === true || matchMedia('(display-mode: standalone)').matches || matchMedia('(display-mode: fullscreen)').matches;

const ua = navigator.userAgent;
const isIOS = /iPhone|iPad|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
// on iOS only Safari can add a web app to the home screen with full PWA behaviour
const isIOSSafari = isIOS && /Safari/.test(ua) && !/CriOS|FxiOS|EdgiOS|OPiOS|GSA\//.test(ua);

function snoozed() {
  return Number(localStorage.getItem(SNOOZE_KEY) || 0) > Date.now();
}

export function initInstall() {
  if (isStandalone()) return;
  if (isIOS) installKind.set(isIOSSafari ? 'ios' : 'ios-other');
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault(); // we show our own popup first
    deferred = e as BeforeInstallPromptEvent;
    installKind.set('native');
    if (appReady && !snoozed()) installOpen.set(true);
  });
  window.addEventListener('appinstalled', () => {
    deferred = null;
    installKind.set(null);
    installOpen.set(false);
  });
}

/** Called once the app is up: shows the popup after a short delay unless snoozed. */
export function maybeShowInstall(delay = 4000) {
  setTimeout(() => {
    appReady = true;
    if (!isStandalone() && installKind.get() && !snoozed()) installOpen.set(true);
  }, delay);
}

export async function runNativeInstall(): Promise<boolean> {
  if (!deferred) return false;
  await deferred.prompt();
  const { outcome } = await deferred.userChoice;
  deferred = null;
  if (outcome === 'accepted') { installKind.set(null); installOpen.set(false); return true; }
  return false;
}

export function snoozeInstall() {
  localStorage.setItem(SNOOZE_KEY, String(Date.now() + SNOOZE_MS));
  installOpen.set(false);
}
