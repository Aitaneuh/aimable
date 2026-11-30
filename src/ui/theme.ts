// Palette shared by SVG/chart code. Keep in sync with the CSS variables in styles.css.
export const T = {
  bg: '#0a0a0b',
  panel: '#121212',
  panel2: '#1a1918',
  line: '#2b2926',
  ivory: '#f3eee6',
  muted: '#8f8a81',
  gold: '#c9a96a',
  good: '#86b98c',
  bad: '#e2604c',
  mapBg: '#070707',
} as const;

export const chartAxis = { stroke: T.muted, fontSize: 11, fontFamily: 'Barlow, sans-serif' };
export const chartTooltip = {
  contentStyle: { background: T.panel2, border: `1px solid ${T.line}`, borderRadius: 2, fontFamily: 'Barlow, sans-serif' },
  labelStyle: { color: T.muted },
};
