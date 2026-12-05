/** Simple line icons (own drawings, stroke = currentColor). */
const base = { width: 26, height: 26, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': 1.8, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' } as const;

export const IconDiscover = () => (
  <svg {...base}><circle cx="12" cy="12" r="9" /><path d="M15.5 8.5 13.5 13.5 8.5 15.5 10.5 10.5z" /></svg>
);
export const IconOffline = () => (
  <svg {...base}><path d="M7 18a4.5 4.5 0 0 1-.6-8.96A6 6 0 0 1 18 9a4 4 0 0 1-.5 8" /><path d="M12 11v8m-3-3 3 3 3-3" /></svg>
);
export const IconContent = () => (
  <svg {...base}><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /><path d="M7 14h4m-4-3h7" /></svg>
);
export const IconTools = () => (
  <svg {...base}><path d="m4 20 6-6" /><path d="M14.7 6.3a4 4 0 0 0 5 5L17 14l-7-7 2.7-2.7a4 4 0 0 0 2 2z" /><path d="m3 14 3 3m2-6 2 2" /></svg>
);
export const IconGo = () => (
  <svg {...base}><circle cx="17" cy="6" r="2.5" /><path d="M17 8.5V11a3 3 0 0 1-3 3H9a3 3 0 0 0 0 6h3" /><circle cx="6" cy="17" r="0" /><path d="M5 20h.01" /></svg>
);
export const IconMenu = () => (
  <svg {...base}><path d="M4 7h16M4 12h16M4 17h16" /></svg>
);
export const IconSearch = () => (
  <svg {...base}><circle cx="11" cy="11" r="6.5" /><path d="m20 20-4.2-4.2" /></svg>
);
export const IconLocate = () => (
  <svg {...base} width={30} height={30}><circle cx="12" cy="12" r="4" /><path d="M12 2v3m0 14v3M2 12h3m14 0h3" /><circle cx="12" cy="12" r="8" /></svg>
);
export const IconLayers = () => (
  <svg {...base}><path d="m12 3 9 5-9 5-9-5z" /><path d="m3 13 9 5 9-5" /></svg>
);
export const IconFilter = () => (
  <svg {...base}><path d="M5 6h14M8 12h8m-5 6h2" /></svg>
);
export const IconWheel = () => (
  <svg {...base} stroke-width={2}><circle cx="12" cy="12" r="8.5" /><circle cx="12" cy="12" r="3" /><path d="M12 3.5V9m0 6v5.5M3.5 12H9m6 0h5.5" /></svg>
);
export const IconRoute = () => (
  <svg {...base}><circle cx="6" cy="18" r="2.5" /><circle cx="18" cy="6" r="2.5" /><path d="M8.5 18H15a3 3 0 0 0 0-6H9a3 3 0 0 1 0-6h6.5" /></svg>
);
export const IconWeather = () => (
  <svg {...base}><path d="M7 18h10.5a3.5 3.5 0 0 0 .4-7A5.5 5.5 0 0 0 7.3 10 4 4 0 0 0 7 18z" /><path d="M9 21l1-1.5m3 1.5 1-1.5" /></svg>
);
export const IconGroup = () => (
  <svg {...base}><circle cx="9" cy="8" r="3.2" /><path d="M3 19a6 6 0 0 1 12 0" /><circle cx="17" cy="9" r="2.4" /><path d="M16 14.2a4.8 4.8 0 0 1 5.5 4.8" /></svg>
);
export const IconCar = () => (
  <svg {...base}><path d="M5 16V11l2-5h10l2 5v5" /><path d="M3.5 11h17" /><rect x="3.5" y="11" width="17" height="5" rx="1.5" /><circle cx="7.5" cy="18.5" r="1.5" /><circle cx="16.5" cy="18.5" r="1.5" /></svg>
);
export const IconCube = () => (
  <svg {...base}><path d="m12 3 8 4.5v9L12 21l-8-4.5v-9z" /><path d="m4 7.5 8 4.5 8-4.5M12 12v9" /></svg>
);
export const IconPlus = () => (
  <svg {...base}><path d="M12 5v14M5 12h14" /></svg>
);
export const IconUndo = () => (
  <svg {...base}><path d="M9 14 4 9l5-5" /><path d="M4 9h10a6 6 0 0 1 0 12h-3" /></svg>
);
export const IconRecord = () => (
  <svg {...base}><circle cx="12" cy="12" r="8" /><circle cx="12" cy="12" r="4" fill="currentColor" /></svg>
);
export const IconMinus = () => (
  <svg {...base}><path d="M5 12h14" /></svg>
);
export const IconClose = () => (
  <svg {...base}><path d="M6 6l12 12M18 6 6 18" /></svg>
);

/** Vehicle silhouettes (line icons). */
export function VehicleIcon(props: { v: string; size?: number }) {
  const s = props.size ?? 24;
  const p = { ...base, width: s, height: s };
  if (props.v === 'moto') {
    return <svg {...p}><circle cx="5.5" cy="16" r="3" /><circle cx="18.5" cy="16" r="3" /><path d="M5.5 16 9 10h5l2.5 6M14 10l-1-3h3M9 10l-2-2H5" /></svg>;
  }
  if (props.v === 'atv') {
    return <svg {...p}><circle cx="6" cy="16.5" r="2.8" /><circle cx="18" cy="16.5" r="2.8" /><path d="M3 13h18M7 13l2-4h6l2 4M10 9l1-2h3" /></svg>;
  }
  if (props.v === 'utv') {
    return <svg {...p}><circle cx="6.5" cy="17" r="2.5" /><circle cx="17.5" cy="17" r="2.5" /><path d="M3 14h18v-2l-3-1-2-5H8L6 11H3z" /><path d="M8 6v5m8-5v5" /></svg>;
  }
  return <svg {...p}><circle cx="7" cy="17" r="2.3" /><circle cx="17" cy="17" r="2.3" /><path d="M3 15v-3l2-5h10l3 4h2.5v4" /><path d="M9.3 17h5.4M5 11h13" /></svg>;
}
export const IconCommunity = () => (
  <svg {...base}><path d="M3 6.5l5.5-2.5 7 2.5L21 4v13.5L15.5 20l-7-2.5L3 20z" /><path d="M8.5 4v13.5M15.5 6.5V20" /></svg>
);
export const IconShare = () => (
  <svg {...base}><path d="M12 15V3.5M8 7.5l4-4 4 4" /><path d="M7 11H5.5v9.5h13V11H17" /></svg>
);
/** North arrow: red tip points north, rotated by the caller. */
export const IconCompass = (p: { rotate: number }) => (
  <svg width="26" height="26" viewBox="0 0 24 24" style={{ transform: `rotate(${p.rotate}deg)` }}>
    <path d="M12 2.5l4 9.5h-8z" fill="#ff3b30" />
    <path d="M12 21.5l-4-9.5h8z" fill="currentColor" opacity="0.55" />
  </svg>
);
/** Location arrow (following). */
export const IconLocArrow = (p: { filled?: boolean }) => (
  <svg width={26} height={26} viewBox="0 0 24 24" fill={p.filled ? 'currentColor' : 'none'} stroke="currentColor" stroke-width={1.8} stroke-linejoin="round">
    <path d="M20 4 4 11l7 2 2 7 7-16Z" />
  </svg>
);
/** Location arrow with a heading beam (map turns with you). */
export const IconLocHeading = () => (
  <svg width={28} height={28} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width={1.8} stroke-linecap="round" stroke-linejoin="round">
    <path d="M12 3.5 16.5 20 12 16.8 7.5 20 12 3.5Z" fill="currentColor" />
    <path d="M5 6.5a9.5 9.5 0 0 1 3-2.4M19 6.5a9.5 9.5 0 0 0-3-2.4" />
  </svg>
);
/** Compass rose glyph for the Tools list. */
export const IconCompassTool = () => (
  <svg width={26} height={26} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width={1.8} stroke-linejoin="round">
    <circle cx="12" cy="12" r="9" />
    <path d="M12 5.5 14.2 12h-4.4L12 5.5Z" fill="currentColor" />
    <path d="M12 18.5 9.8 12h4.4L12 18.5Z" />
  </svg>
);
