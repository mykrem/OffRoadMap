import path from 'node:path';
import fs from 'node:fs';

const dataDir = path.resolve(process.env.DATA_DIR || './data');

export const config = {
  port: Number(process.env.PORT || 8080),
  host: process.env.HOST || '0.0.0.0',
  dataDir,
  // Public URL as seen by the phone, e.g. https://terkep.example.com (Cloudflare Tunnel).
  // If empty, the origin of the incoming request is used.
  publicUrl: (process.env.PUBLIC_URL || '').replace(/\/+$/, ''),
  rpName: process.env.RP_NAME || 'OffRoadMap',
  openRegistration: process.env.OPEN_REGISTRATION === 'true',
  sessionDays: Number(process.env.SESSION_DAYS || 180),
  webDir: path.resolve(process.env.WEB_DIR || path.join(import.meta.dirname, '../../web/dist')),
  mapAssetsDir: path.resolve(process.env.MAP_ASSETS_DIR || path.join(import.meta.dirname, '../../assets')),
  pmtilesBin: process.env.PMTILES_BIN || 'pmtiles',
  javaBin: process.env.JAVA_BIN || 'java',
  planetilerJar: process.env.PLANETILER_JAR || '/opt/planetiler/planetiler.jar',
  javaXmx: process.env.JAVA_XMX || '1536m',
  protomapsBuildsUrl: process.env.PROTOMAPS_BUILDS_URL || 'https://build-metadata.protomaps.dev/builds.json',
  protomapsBuildBase: process.env.PROTOMAPS_BUILD_BASE || 'https://build.protomaps.com/',
  geofabrikIndexUrl: process.env.GEOFABRIK_INDEX_URL || 'https://download.geofabrik.de/index-v1.json',
  // Highest zoom stored on the server and downloaded to phones. MapLibre overzooms beyond it.
  maxZoom: 14,
};

export const paths = {
  db: path.join(dataDir, 'offroadmap.db'),
  basemapDir: path.join(dataDir, 'tiles', 'basemap'),
  offroadFile: path.join(dataDir, 'tiles', 'offroad.pmtiles'),
  osmDir: path.join(dataDir, 'osm'),
  tmpDir: path.join(dataDir, 'tmp'),
  extractDir: path.join(dataDir, 'tmp', 'extracts'),
  photoDir: path.join(dataDir, 'photos'),
  buildDir: path.join(dataDir, 'build'),
};

for (const dir of [paths.basemapDir, paths.osmDir, paths.tmpDir, paths.extractDir, paths.photoDir, paths.buildDir]) {
  fs.mkdirSync(dir, { recursive: true });
}
