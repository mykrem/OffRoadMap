/**
 * App updates: the service worker downloads a new version in the background, then the app asks
 * the user to restart instead of swapping code under them (e.g. in the middle of a recording).
 * Home-screen apps on iOS rarely check for updates on their own, so we also check periodically
 * and whenever the app comes back to the foreground.
 */
import { registerSW } from 'virtual:pwa-register';
import { createStore } from './uistate';

export const updateReady = createStore(false);

const CHECK_EVERY = 30 * 60_000;
let applyUpdate: ((reload?: boolean) => Promise<void>) | null = null;

export function initUpdates() {
  if (!('serviceWorker' in navigator)) return;
  applyUpdate = registerSW({
    immediate: true,
    onNeedRefresh() { updateReady.set(true); },
    onRegisteredSW(_url, reg) {
      if (!reg) return;
      const check = () => { if (navigator.onLine && !reg.installing) reg.update().catch(() => {}); };
      setInterval(check, CHECK_EVERY);
      document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') check(); });
      window.addEventListener('online', check);
    },
  });
}

/** Activate the waiting service worker and reload the page. */
export async function restartToUpdate() {
  if (applyUpdate) await applyUpdate(true);
  // fallback if the controller change does not trigger a reload
  setTimeout(() => location.reload(), 1500);
}
