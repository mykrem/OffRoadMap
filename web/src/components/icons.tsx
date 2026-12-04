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
