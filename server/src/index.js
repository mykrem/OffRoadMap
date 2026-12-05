import fs from 'node:fs';
import Fastify from 'fastify';
import fastifyCookie from '@fastify/cookie';
import fastifyStatic from '@fastify/static';
import { config } from './config.js';
import { authRoutes } from './auth.js';
import { syncRoutes } from './sync.js';
import { tileRoutes, reloadTiles } from './tiles.js';
import { regionRoutes, bootstrapRegions } from './regions.js';
import { routingRoutes } from './routing.js';
import { groupRoutes } from './groups.js';
import { weatherRoutes } from './weather.js';
import { overlayRoutes } from './overlays.js';
import { communityRoutes } from './community.js';

const app = Fastify({
  logger: { level: process.env.LOG_LEVEL || 'info' },
  trustProxy: true,
  bodyLimit: 2 * 1024 * 1024,
});

await app.register(fastifyCookie);

app.get('/api/health', async () => ({ ok: true }));

authRoutes(app);
syncRoutes(app);
tileRoutes(app);
regionRoutes(app);
routingRoutes(app);
groupRoutes(app);
weatherRoutes(app);
overlayRoutes(app);
communityRoutes(app);

// Fonts & sprites for the map style (Protomaps basemaps-assets, bundled into the image)
if (fs.existsSync(config.mapAssetsDir)) {
  await app.register(fastifyStatic, {
    root: config.mapAssetsDir,
    prefix: '/map-assets/',
    decorateReply: false,
    maxAge: '30d',
  });
}

// The PWA
if (fs.existsSync(config.webDir)) {
  await app.register(fastifyStatic, {
    root: config.webDir,
    prefix: '/',
    setHeaders(reply, filePath) {
      if (/[\\/]assets[\\/]/.test(filePath)) reply.header('cache-control', 'public, max-age=31536000, immutable');
      else reply.header('cache-control', 'no-cache');
    },
  });
  app.setNotFoundHandler((req, reply) => {
    if (req.raw.url.startsWith('/api/') || req.raw.url.startsWith('/tiles/')) return reply.code(404).send({ error: 'not_found' });
    return reply.header('cache-control', 'no-cache').sendFile('index.html');
  });
} else {
  app.log.warn(`web build not found at ${config.webDir}`);
}

await reloadTiles(app.log);
await bootstrapRegions(app.log);

await app.listen({ port: config.port, host: config.host });
