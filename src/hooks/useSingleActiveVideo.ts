// src/hooks/useSingleActiveVideo.ts
// TikTok rule: only the video on screen plays. Everything else is paused, whatever tries to start it.
import { useEffect } from 'react';
import type { RefObject } from 'react';

// ── helper (unit-tested) ──
// Pauses every video that is not inside the slide at activeIndex. Returns how many it had to stop.
export function pauseOthers(root: ParentNode, activeIndex: number): number {
  let stopped = 0;
  root.querySelectorAll<HTMLElement>('[data-video-slide]').forEach((slide) => {
    if (Number(slide.dataset.index) === activeIndex) return;
    slide.querySelectorAll('video').forEach((v) => { if (!v.paused) { v.pause(); stopped++; } });
  });
  return stopped;
}
// ── hook ──
export function useSingleActiveVideo(containerRef: RefObject<HTMLElement>, activeIndex: number, extraDeps: unknown[] = []) {
  useEffect(() => {
    const root = containerRef.current;
    if (!root) return;
    pauseOthers(root, activeIndex);
    // A video that is not on screen may never start. "play" does not bubble, so listen while it travels down.
    const onPlay = (e: Event) => {
      const v = e.target as HTMLVideoElement | null;
      if (!v || v.tagName !== 'VIDEO') return;
      const slide = v.closest('[data-video-slide]') as HTMLElement | null;
      if (slide && Number(slide.dataset.index) !== activeIndex) v.pause();
    };
    root.addEventListener('play', onPlay, true);
    return () => root.removeEventListener('play', onPlay, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [containerRef, activeIndex, ...extraDeps]);
}
