// src/utils/feed/feedUtils.ts
// Small display helpers used by the video reel.
// ONLY add this file if your project does not already have it (see the note in the chat).

/** 125 -> "2:05" */
export function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** 1234 -> "1.2K", 2500000 -> "2.5M" */
export function formatNumber(n: number): string {
  const v = Number(n) || 0;
  const trim = (x: number) => String(Math.round(x * 10) / 10).replace(/\.0$/, '');
  if (v >= 1e9) return trim(v / 1e9) + 'B';
  if (v >= 1e6) return trim(v / 1e6) + 'M';
  if (v >= 1e3) return trim(v / 1e3) + 'K';
  return String(Math.round(v));
}

/** "2026-12-01T10:00:00Z" -> "now" / "5m" / "3h" / "2d" / "1 Dec" */
export function formatTime(iso: string): string {
  const ms = new Date(iso).getTime();
  if (!ms) return '';
  const s = Math.max(0, Math.floor((Date.now() - ms) / 1000));
  if (s < 60) return 'now';
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h`;
  if (s < 7 * 86400) return `${Math.floor(s / 86400)}d`;
  return new Date(ms).toLocaleDateString('en-NG', { day: 'numeric', month: 'short' });
}
