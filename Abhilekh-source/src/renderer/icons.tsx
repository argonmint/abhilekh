import { h } from 'preact';
/** Stroke icons drawn on a 24px grid. */
const PATHS = {
  home: 'M3 11l9-8 9 8M5 10v10h5v-6h4v6h5V10', dashboard: 'M4 4h7v9H4zM13 4h7v5h-7zM13 11h7v9h-7zM4 15h7v5H4z', records: 'M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01',
  cabinets: 'M5 3h14v18H5zM5 9h14M5 15h14M10 6h4M10 12h4M10 18h4', followup: 'M12 3a9 9 0 100 18 9 9 0 000-18zM12 7v5l3 2', audit: 'M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6zM9 12l2 2 4-4',
  stickers: 'M3 12V4h8l10 10-8 8zM7.5 8h.01', sheets: 'M4 4h16v16H4zM4 9h16M4 14h16M10 4v16', settings: 'M4 7h10M18 7h2M4 17h4M12 17h8M16 5v4M10 15v4',
  search: 'M11 4a7 7 0 100 14 7 7 0 000-14zM21 21l-5-5', open: 'M3 6h6l2 2h10v11H3z', undo: 'M9 7L4 12l5 5M4 12h11a5 5 0 015 5v1', reload: 'M20 11a8 8 0 10-2 6M20 4v7h-7',
  plus: 'M12 5v14M5 12h14', print: 'M7 8V3h10v5M7 17H4V8h16v9h-3M7 14h10v7H7z', download: 'M12 4v11M7 11l5 5 5-5M5 20h14', columns: 'M4 4h16v16H4zM9 4v16M15 4v16', close: 'M6 6l12 12M18 6L6 18', lock: 'M6 11h12v9H6zM8 11V8a4 4 0 018 0v3', copy: 'M9 9h11v11H9zM5 15H4V4h11v1',
  panel: 'M4 4h16v16H4zM9 4v16M16 9l-3 3 3 3', sheet: 'M6 3h9l4 4v14H6zM15 3v4h4M9 12h7M9 16h7', left: 'M15 5l-7 7 7 7', right: 'M9 5l7 7-7 7',
} as const;
export type IconName = keyof typeof PATHS;
export const Icon = ({ name, size = 16 }: { name: IconName; size?: number }) =>
  <svg class="ic" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d={PATHS[name]} /></svg>;
