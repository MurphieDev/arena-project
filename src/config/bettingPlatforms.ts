// src/config/bettingPlatforms.ts
// Accent colours below are placeholders for the fallback badge — adjust to taste.
// Real logos: put PNG files in /public/platforms/<id>.png (e.g. sportybet.png).
// If a logo file is missing, <PlatformLogo> falls back to a coloured letter badge.

export interface BettingPlatform {
  id: string;
  name: string;
  accent: string;
  logo: string;
  keywords: string[];
}

export const BETTING_PLATFORMS: BettingPlatform[] = [
  { id: 'sportybet', name: 'SportyBet', accent: '#e4002b', logo: '/platforms/sportybet.png', keywords: ['sportybet', 'sporty bet'] },
  { id: 'bet9ja',    name: 'Bet9ja',    accent: '#1a9c3d', logo: '/platforms/bet9ja.png',    keywords: ['bet9ja'] },
  { id: '1xbet',     name: '1xBet',     accent: '#1e5bd8', logo: '/platforms/1xbet.png',     keywords: ['1xbet'] },
  { id: 'betking',   name: 'BetKing',   accent: '#f58220', logo: '/platforms/betking.png',   keywords: ['betking'] },
  { id: 'betway',    name: 'Betway',    accent: '#14a44d', logo: '/platforms/betway.png',    keywords: ['betway'] },
  { id: 'nairabet',  name: 'NairaBet',  accent: '#0b6bcb', logo: '/platforms/nairabet.png',  keywords: ['nairabet'] },
  { id: 'msport',    name: 'MSport',    accent: '#e11d48', logo: '/platforms/msport.png',    keywords: ['msport'] },
  { id: 'other',     name: 'Other',     accent: '#71767b', logo: '',                         keywords: [] },
];

export function getPlatform(id?: string): BettingPlatform {
  return BETTING_PLATFORMS.find(p => p.id === id) || BETTING_PLATFORMS[BETTING_PLATFORMS.length - 1];
}

// Look for a platform name anywhere in the OCR text
export function detectPlatform(text: string): string | null {
  const t = (text || '').toLowerCase().replace(/\s+/g, ' ');
  for (const p of BETTING_PLATFORMS) {
    if (p.keywords.some(k => t.includes(k))) return p.id;
  }
  return null;
}
