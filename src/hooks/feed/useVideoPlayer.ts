// src/hooks/feed/useVideoPlayer.ts
// Controls one <video> for the reel: plays when on screen, pauses when not, reports progress.
// ONLY add this file if your project does not already have it (see the note in the chat).
import { useCallback, useEffect, useRef, useState } from 'react';

interface UseVideoPlayerOptions {
  isVisible: boolean;
  autoplay?: boolean;
  loop?: boolean;
  muted?: boolean;
  onAutoplayMutedFallback?: () => void;
}

export function useVideoPlayer({ isVisible, autoplay = true, loop = true, muted = true, onAutoplayMutedFallback }: UseVideoPlayerOptions) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const fallbackRef = useRef(onAutoplayMutedFallback);
  fallbackRef.current = onAutoplayMutedFallback;

  // keep the element in step with the settings
  useEffect(() => {
    const v = videoRef.current;
    if (v) { v.loop = loop; v.muted = muted; }
  }, [loop, muted]);

  // play when it is the video on screen, pause when it is not
  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    if (isVisible && autoplay) {
      const attempt = v.play();
      if (attempt && typeof attempt.catch === 'function') {
        attempt.catch(() => {
          if (!v.muted) {   // the browser refused sound: play muted instead and tell the page
            v.muted = true;
            fallbackRef.current?.();
            v.play().catch(() => setIsPlaying(false));
          } else { setIsPlaying(false); }
        });
      }
    } else {
      v.pause();
      if (!isVisible) { try { v.currentTime = 0; } catch { /* not ready yet */ } }
    }
  }, [isVisible, autoplay]);

  // listen to the video so the progress bar and play button stay correct
  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    const onPlay = () => setIsPlaying(true);
    const onPause = () => setIsPlaying(false);
    const onTime = () => setCurrentTime(v.currentTime);
    const onMeta = () => setDuration(Number.isFinite(v.duration) ? v.duration : 0);
    v.addEventListener('play', onPlay);
    v.addEventListener('pause', onPause);
    v.addEventListener('timeupdate', onTime);
    v.addEventListener('loadedmetadata', onMeta);
    v.addEventListener('durationchange', onMeta);
    onMeta(); setIsPlaying(!v.paused);
    return () => {
      v.removeEventListener('play', onPlay);
      v.removeEventListener('pause', onPause);
      v.removeEventListener('timeupdate', onTime);
      v.removeEventListener('loadedmetadata', onMeta);
      v.removeEventListener('durationchange', onMeta);
    };
  }, []);

  const togglePlay = useCallback(() => {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) { void v.play().catch(() => setIsPlaying(false)); } else { v.pause(); }
  }, []);

  const seek = useCallback((seconds: number) => {
    const v = videoRef.current;
    if (!v) return;
    const d = Number.isFinite(v.duration) ? v.duration : 0;
    v.currentTime = Math.max(0, d > 0 ? Math.min(seconds, d) : seconds);
    setCurrentTime(v.currentTime);
  }, []);

  const progress = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;   // a percentage, 0 to 100
  return { videoRef, isPlaying, progress, duration, currentTime, togglePlay, seek };
}
