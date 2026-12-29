// Central design tokens — the single source of truth for the terminal
// palette, fonts, and spacing. Screens and components import from here so
// the developer-tool look stays consistent and no color is hard-coded in
// two places.
import { Platform } from 'react-native';

export const mono = Platform.OS === 'ios' ? 'Menlo' : 'monospace';

// The dark theme of Anothertask (anothertask_web, src/index.css), so both
// apps look like one family. Its neon is two colors: glow-a (blue, the
// accent here) and glow-b (pink).
export const colors = {
  bg: '#121212',
  surface: '#1f1f1f',
  surfacePressed: '#2a2a2a',
  inputBg: '#1a1a1a',
  border: '#333333',
  borderStrong: '#444444',
  divider: '#262626',
  textPrimary: '#ffffff',
  textBody: '#e2e2e6',
  textDim: '#b3b3b3',
  textFaint: '#999999',
  accent: '#7f96ff',
  accentLine: 'rgba(127,150,255,0.35)',
  accentFill: 'rgba(127,150,255,0.12)',
  onAccent: '#0e1024', // text and icons on a filled button
  pink: '#e879f9',
  user: '#5fd788',
  tool: '#a3a3ad',
  stat: '#5fd788',
  codeBg: '#1c1e2e',
  codeText: '#b4c0ff',
  error: '#ff6b6b',
  errorLine: 'rgba(255,107,107,0.55)',
  errorFill: 'rgba(255,107,107,0.12)',
  warn: '#e0b34d',
  warnLine: 'rgba(224,179,77,0.45)',
  warnFill: 'rgba(224,179,77,0.10)',
  off: 'rgba(153,153,153,0.10)',
  offLine: 'rgba(153,153,153,0.25)',
  floating: 'rgba(18,18,18,0.92)',
  overMedia: 'rgba(18,18,18,0.65)',
  backdrop: 'rgba(0,0,0,0.55)',
  // Talk mode: the phone's voice (ticket 38).
  talk: '#e879f9',
} as const;

const blue = (alpha: number) => `rgba(127,150,255,${alpha})`;
const pink = (alpha: number) => `rgba(232,121,249,${alpha})`;

// Anothertask's Neon Mode, same blur and strength (--neon-edge, --neon-lit,
// --neon-text and the picked row). A phone has no hover, so: work in
// progress gets the circling light (components/Neon.tsx), picked and filled
// things stay lit, and a touch lights the rest.
export const neon = {
  edge: { boxShadow: `0 0 0 1px ${blue(0.4)}, 0 0 10px ${blue(0.45)}, 0 0 22px ${pink(0.25)}` },
  lit: { boxShadow: `0 0 8px ${blue(0.5)}, 0 0 18px ${pink(0.22)}` },
  button: { boxShadow: `0 0 12px ${blue(0.55)}, 0 0 26px ${pink(0.35)}` },
  sheet: {
    borderColor: blue(0.55),
    boxShadow: `0 14px 36px rgba(0,0,0,0.5), 0 0 16px ${blue(0.35)}, 0 0 34px ${pink(0.18)}`,
  },
  picked: {
    borderColor: 'transparent',
    boxShadow: `0 0 14px ${pink(0.3)}, 0 0 26px ${blue(0.18)}`,
    experimental_backgroundImage: `linear-gradient(90deg, ${pink(0.09)}, ${blue(0.07)})`,
  },
  text: { textShadowColor: blue(0.75), textShadowRadius: 8, textShadowOffset: { width: 0, height: 0 } },
  // iOS cuts a text's glow at its own box: room for it that moves nothing.
  room: { padding: 10, margin: -10 },
} as const;

// The same glow in another color, as "#rrggbb" (talk mode's steps).
export const glowOf = (color: string) => ({ boxShadow: `0 0 8px ${color}80, 0 0 18px ${color}38` });
export const textGlowOf = (color: string) => ({ ...neon.text, textShadowColor: `${color}bf` });

export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 20 } as const;

export const font = {
  tiny: 11,
  small: 12,
  body: 13,
  meta: 13,
  title: 16,
  h3: 15,
  h2: 17,
  h1: 20,
} as const;
