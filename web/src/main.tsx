import { render } from 'preact';
import { setWorkerUrl } from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import { App } from './App';
import { registerTileProtocol } from './offline';
import { initUpdates } from './update';
import { initInstall } from './install';
import './styles.css';

// MapLibre 6 ships its web worker as a separate module file
setWorkerUrl(workerUrl);

/**
 * iOS home-screen apps with a translucent status bar report a viewport that is shorter than the
 * screen (the status bar height is missing), leaving a black band under the tab bar. In standalone
 * mode on iPhone the app always fills the whole screen, so use the screen height instead.
 */
function fixAppHeight() {
  const standalone = (navigator as any).standalone === true || matchMedia('(display-mode: standalone)').matches;
  let h = window.innerHeight;
  if (standalone && /iPhone|iPod/.test(navigator.userAgent)) {
    const portrait = matchMedia('(orientation: portrait)').matches;
    const sh = portrait ? Math.max(screen.width, screen.height) : Math.min(screen.width, screen.height);
    h = Math.max(h, sh);
  }
  document.documentElement.style.setProperty('--app-h', `${h}px`);
}
fixAppHeight();
window.addEventListener('resize', fixAppHeight);
window.addEventListener('orientationchange', () => setTimeout(fixAppHeight, 300));
registerTileProtocol();
initUpdates();
initInstall();
render(<App />, document.getElementById('app')!);
