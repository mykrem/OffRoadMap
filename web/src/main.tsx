import { render } from 'preact';
import { setWorkerUrl } from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import { App } from './App';
import { registerTileProtocol } from './offline';
import './styles.css';

// MapLibre 6 ships its web worker as a separate module file
setWorkerUrl(workerUrl);
registerTileProtocol();
render(<App />, document.getElementById('app')!);
