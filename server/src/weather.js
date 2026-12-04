import { config } from './config.js';
import { requireUser } from './auth.js';

/**
 * Weather forecast proxied from Open-Meteo.
 * Coordinates are rounded to 0.05° (~5 km) so the exact position never leaves the server,
 * and responses are cached for 20 minutes.
 */
const cache = new Map();
const TTL = 20 * 60_000;

export function weatherRoutes(app) {
  app.get('/api/weather', { preHandler: requireUser }, async (req, reply) => {
    const lat = Number(req.query.lat);
    const lon = Number(req.query.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
      return reply.code(400).send({ error: 'invalid_position' });
    }
    const rl = (v) => (Math.round(v * 20) / 20).toFixed(2);
    const key = `${rl(lat)},${rl(lon)}`;
    const hit = cache.get(key);
    if (hit && Date.now() - hit.at < TTL) return hit.data;

    const q = new URLSearchParams({
      latitude: rl(lat),
      longitude: rl(lon),
      current: 'temperature_2m,apparent_temperature,weather_code,wind_speed_10m,wind_direction_10m,wind_gusts_10m,precipitation,cloud_cover,is_day',
      hourly: 'temperature_2m,weather_code,wind_speed_10m,wind_direction_10m,wind_gusts_10m,precipitation_probability,precipitation',
      daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max,wind_speed_10m_max,wind_gusts_10m_max,sunrise,sunset',
      forecast_hours: '24',
      forecast_days: '5',
      timezone: 'auto',
      wind_speed_unit: 'kmh',
    });
    try {
      const res = await fetch(`${config.weatherUrl}?${q}`, { signal: AbortSignal.timeout(15_000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      data.fetchedAt = Date.now();
      cache.set(key, { at: Date.now(), data });
      if (cache.size > 500) cache.delete(cache.keys().next().value);
      return data;
    } catch (err) {
      if (hit) return hit.data;
      return reply.code(502).send({ error: 'weather_unavailable', detail: err.message });
    }
  });
}
