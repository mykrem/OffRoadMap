import type { Coord, TrackData, WaypointData } from './db';

const esc = (s: string) => s.replace(/[<>&'"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' }[c]!));

export function toGpx(tracks: TrackData[], waypoints: WaypointData[] = []): string {
  const out: string[] = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<gpx version="1.1" creator="OffRoadMap" xmlns="http://www.topografix.com/GPX/1/1">',
  ];
  for (const w of waypoints) {
    out.push(`  <wpt lat="${w.lat.toFixed(7)}" lon="${w.lon.toFixed(7)}">`);
    if (w.ele != null) out.push(`    <ele>${w.ele.toFixed(1)}</ele>`);
    out.push(`    <time>${new Date(w.createdAt).toISOString()}</time>`);
    out.push(`    <name>${esc(w.name)}</name>`);
    if (w.note) out.push(`    <desc>${esc(w.note)}</desc>`);
    out.push('  </wpt>');
  }
  for (const t of tracks) {
    out.push('  <trk>', `    <name>${esc(t.name)}</name>`, '    <trkseg>');
    for (const [lon, lat, ele, time] of t.coords) {
      let pt = `      <trkpt lat="${lat.toFixed(7)}" lon="${lon.toFixed(7)}">`;
      if (ele != null) pt += `<ele>${ele.toFixed(1)}</ele>`;
      if (time != null) pt += `<time>${new Date(time).toISOString()}</time>`;
      out.push(`${pt}</trkpt>`);
    }
    out.push('    </trkseg>', '  </trk>');
  }
  out.push('</gpx>');
  return out.join('\n');
}

export function downloadText(filename: string, text: string, mime = 'application/gpx+xml') {
  const url = URL.createObjectURL(new Blob([text], { type: mime }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export function safeFilename(name: string) {
  return name.replace(/[^\p{L}\p{N}_. -]+/gu, '_').slice(0, 80) || 'track';
}

const child = (el: Element, name: string) => {
  for (const c of Array.from(el.children)) if (c.localName === name) return c;
  return null;
};
const children = (el: Element, name: string) => Array.from(el.getElementsByTagNameNS('*', name));

function readPoint(p: Element): Coord {
  const ele = child(p, 'ele')?.textContent;
  const time = child(p, 'time')?.textContent;
  return [
    Number(p.getAttribute('lon')),
    Number(p.getAttribute('lat')),
    ele != null && ele !== '' ? Number(ele) : null,
    time ? Date.parse(time) || null : null,
  ];
}

export function parseGpx(text: string, fallbackName: string): { tracks: TrackData[]; waypoints: WaypointData[] } {
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  if (doc.getElementsByTagName('parsererror').length) throw new Error('Invalid GPX');
  const now = Date.now();
  const tracks: TrackData[] = [];
  const lines = [...children(doc.documentElement, 'trk'), ...children(doc.documentElement, 'rte')];
  lines.forEach((trk, i) => {
    const pts = [...children(trk, 'trkpt'), ...children(trk, 'rtept')].map(readPoint)
      .filter((c) => Number.isFinite(c[0]) && Number.isFinite(c[1]));
    if (pts.length < 2) return;
    const name = child(trk, 'name')?.textContent?.trim() || (lines.length > 1 ? `${fallbackName} ${i + 1}` : fallbackName);
    tracks.push({ name, createdAt: pts[0][3] || now, coords: pts, source: 'imported', visible: true });
  });
  const waypoints: WaypointData[] = children(doc.documentElement, 'wpt').map((w, i) => {
    const [lon, lat, ele, time] = readPoint(w);
    return {
      name: child(w, 'name')?.textContent?.trim() || `${fallbackName} #${i + 1}`,
      note: child(w, 'desc')?.textContent?.trim() || child(w, 'cmt')?.textContent?.trim() || undefined,
      lon, lat, ele, createdAt: time || now,
    };
  }).filter((w) => Number.isFinite(w.lon) && Number.isFinite(w.lat));
  return { tracks, waypoints };
}
