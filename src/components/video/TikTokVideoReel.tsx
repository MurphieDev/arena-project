import { useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Heart,
  MessageCircle,
  Share2,
  Bookmark,
  Play,
  Volume2,
  VolumeX,
  Check,
  Radio,
  Trophy,
} from 'lucide-react';
import { cn } from '../../lib/utils';
import type { VideoCard as VideoCardType } from '../../types/feed';
import { formatDuration, formatNumber, formatTime } from '../../utils/feed/feedUtils';
import { useVideoPlayer } from '../../hooks/feed/useVideoPlayer';

interface TikTokVideoReelProps {
  card: VideoCardType;
  index: number;
  isActive: boolean;
  isMuted: boolean;
  onToggleMute: () => void;
  onAutoplayMutedFallback: () => void;
  onLike: (id: string) => void;
  onBookmark: (id: string) => void;
  onOpenComments: (card: VideoCardType) => void;
  onShare: (card: VideoCardType) => void;
  onUserClick: (handle: string) => void;
  onMatchClick: (matchId: string) => void;
}

export function TikTokVideoReel({
  card,
  index,
  isActive,
  isMuted,
  onToggleMute,
  onAutoplayMutedFallback,
  onLike,
  onBookmark,
  onOpenComments,
  onShare,
  onUserClick,
  onMatchClick,
}: TikTokVideoReelProps) {
  const { videoRef, isPlaying, progress, duration, currentTime, togglePlay, seek } = useVideoPlayer({
    isVisible: isActive,
    autoplay: true,
    loop: true,
    muted: isMuted,
    onAutoplayMutedFallback,
  });

  const [videoError, setVideoError] = useState(false);
  const [captionExpanded, setCaptionExpanded] = useState(false);
  const [following, setFollowing] = useState(false);
  const [showHeartBurst, setShowHeartBurst] = useState(false);
  const [justShared, setJustShared] = useState(false);
  const lastTapRef = useRef<number>(0);
  const singleTapTimerRef = useRef<number | null>(null);

  const liked = Boolean(card.liked);
  const bookmarked = Boolean(card.bookmarked);

  useEffect(() => {
    return () => {
      if (singleTapTimerRef.current !== null) {
        window.clearTimeout(singleTapTimerRef.current);
      }
    };
  }, []);

  const handleSurfaceTap = () => {
    const now = Date.now();
    const isDoubleTap = now - lastTapRef.current < 260;
    lastTapRef.current = now;

    if (isDoubleTap) {
      if (singleTapTimerRef.current !== null) {
        window.clearTimeout(singleTapTimerRef.current);
        singleTapTimerRef.current = null;
      }
      if (!liked) {
        onLike(card.id);
      }
      setShowHeartBurst(true);
      window.setTimeout(() => setShowHeartBurst(false), 650);
      return;
    }

    singleTapTimerRef.current = window.setTimeout(() => {
      togglePlay();
      singleTapTimerRef.current = null;
    }, 220);
  };

  const handleSeek = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0 || duration <= 0) return;
    const percent = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    seek(percent * duration);
  };

  const handleSeekKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      seek(currentTime + 5);
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      seek(currentTime - 5);
    } else if (e.key === 'Home') {
      e.preventDefault();
      seek(0);
    } else if (e.key === 'End') {
      e.preventDefault();
      seek(duration);
    }
  };

  const handleShareClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    onShare(card);
    setJustShared(true);
    window.setTimeout(() => setJustShared(false), 1500);
  };

  return (
    <section
      data-video-slide
      data-video-id={card.id}
      data-index={index}
      aria-label={card.title}
      className="relative h-full w-full shrink-0 snap-start snap-always flex items-center justify-center bg-black sm:py-3 sm:px-6"
    >
      {/* Centered 9:16 Reel Frame on tablet/desktop, full-bleed on mobile */}
      <div className="relative w-full h-full sm:h-full sm:w-auto sm:aspect-[9/16] sm:max-w-[min(100%-4rem,460px)] sm:rounded-2xl overflow-hidden bg-[#0a0a0d] sm:border sm:border-[#1f1f1f] sm:shadow-2xl select-none">
        {/* Video Layer */}
        {videoError ? (
          <div
            onClick={() => {
              setVideoError(false);
              videoRef.current?.load();
            }}
            className="w-full h-full flex flex-col items-center justify-center bg-[#0d0d11] text-center px-6 cursor-pointer"
          >
            <div className="w-14 h-14 rounded-full bg-[#ef4444]/15 flex items-center justify-center mb-3">
              <Play className="w-7 h-7 text-[#ef4444]" />
            </div>
            <p className="text-sm font-bold text-white mb-1">Couldn&apos;t load video</p>
            <p className="text-xs text-[#71767b]">Tap to retry playback</p>
          </div>
        ) : (
          <video
            ref={videoRef}
            src={card.videoUrl}
            poster={card.thumbnailUrl || undefined}
            className="w-full h-full object-cover cursor-pointer"
            preload={isActive ? 'auto' : 'metadata'}
            playsInline
            loop
            muted={isMuted}
            onClick={handleSurfaceTap}
            onError={() => setVideoError(true)}
          />
        )}

        {/* Live Badge */}
        {card.isLive && (
          <div className="pointer-events-none absolute top-14 left-4 z-20 flex items-center gap-1.5 bg-[#ef4444]/90 backdrop-blur-md px-2.5 py-1 rounded-full shadow-lg">
            <Radio className="w-3 h-3 text-white animate-pulse" />
            <span className="text-[11px] font-black tracking-wide text-white">LIVE</span>
          </div>
        )}

        {/* Center Paused Indicator */}
        <AnimatePresence>
          {!isPlaying && !videoError && (
            <motion.button
              type="button"
              initial={{ opacity: 0, scale: 0.85 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.85 }}
              transition={{ duration: 0.15 }}
              onClick={togglePlay}
              aria-label="Play video"
              className="absolute inset-0 z-10 m-auto w-16 h-16 rounded-full bg-black/55 backdrop-blur-sm border border-white/20 flex items-center justify-center shadow-2xl"
            >
              <Play className="w-7 h-7 text-white fill-white ml-1" />
            </motion.button>
          )}
        </AnimatePresence>

        {/* Double-tap Like Heart Burst */}
        <AnimatePresence>
          {showHeartBurst && (
            <motion.div
              initial={{ opacity: 0, scale: 0.5 }}
              animate={{ opacity: 1, scale: 1.25 }}
              exit={{ opacity: 0, scale: 1.5 }}
              transition={{ duration: 0.35 }}
              className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center"
            >
              <Heart className="w-20 h-20 text-[#ef4444] fill-[#ef4444] drop-shadow-[0_4px_24px_rgba(239,68,68,0.65)]" />
            </motion.div>
          )}
        </AnimatePresence>

        {/* Bottom Scrim & Creator Metadata */}
        <div className="pointer-events-none absolute inset-x-0 bottom-0 z-10 bg-gradient-to-t from-black/90 via-black/50 to-transparent pt-20 pb-5 pl-4 pr-16">
          <div className="pointer-events-auto space-y-2.5">
            {/* Creator Row */}
            <div className="flex items-center gap-2.5 flex-wrap">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onUserClick(card.user.handle.replace(/^@/, ''));
                }}
                className="flex items-center gap-2 text-left group"
              >
                <span className="w-9 h-9 rounded-full bg-white/15 border border-white/20 flex items-center justify-center text-base shrink-0">
                  {card.user.avatar}
                </span>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="text-sm font-bold text-white group-hover:underline truncate">
                      {card.user.name}
                    </span>
                    {card.user.verified && (
                      <span className="w-3.5 h-3.5 rounded-full bg-[#ef4444] inline-flex items-center justify-center shrink-0">
                        <Check className="w-2.5 h-2.5 text-white" />
                      </span>
                    )}
                    {card.user.tipster && (
                      <span className="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-[#ef4444]/20 text-[#ef4444] border border-[#ef4444]/30">
                        Tipster
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-white/70">
                    {card.user.handle} · {formatTime(card.timestamp)}
                  </p>
                </div>
              </button>

              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setFollowing((prev) => !prev);
                }}
                className={cn(
                  'px-3 py-1 rounded-full text-xs font-bold transition-colors',
                  following
                    ? 'bg-white/15 text-white border border-white/25'
                    : 'bg-[#ef4444] text-white hover:bg-[#dc2626]'
                )}
              >
                {following ? 'Following' : 'Follow'}
              </button>
            </div>

            {/* Title & Expandable Caption */}
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setCaptionExpanded((prev) => !prev);
              }}
              className="block text-left w-full"
            >
              <h3 className="text-sm font-bold text-white leading-snug">{card.title}</h3>
              <p
                className={cn(
                  'text-xs text-white/80 mt-1 leading-relaxed',
                  !captionExpanded && 'line-clamp-2'
                )}
              >
                {card.description}
              </p>
            </button>

            {/* Match Tag */}
            {card.match && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onMatchClick(card.match!.id);
                }}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/10 hover:bg-white/15 backdrop-blur-md border border-white/15 text-[11px] font-semibold text-white transition-colors"
              >
                <Trophy className="w-3 h-3 text-[#ef4444]" />
                <span>
                  {card.match.home} vs {card.match.away}
                </span>
                {card.match.status === 'live' &&
                  card.match.homeScore !== undefined &&
                  card.match.awayScore !== undefined && (
                  <span className="text-[#ef4444] font-bold">
                    · {card.match.homeScore}-{card.match.awayScore}
                  </span>
                )}
              </button>
            )}
          </div>
        </div>

        {/* Right Action Rail (TikTok style) */}
        <div className="absolute right-2.5 bottom-16 z-20 flex flex-col items-center gap-4">
          {/* Like */}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onLike(card.id);
            }}
            aria-label={liked ? 'Unlike video' : 'Like video'}
            className="flex flex-col items-center gap-1 group"
          >
            <div
              className={cn(
                'w-11 h-11 rounded-full bg-black/45 backdrop-blur-md border border-white/10 flex items-center justify-center transition-transform active:scale-90 group-hover:scale-105',
                liked ? 'text-[#ef4444]' : 'text-white'
              )}
            >
              <Heart className={cn('w-5 h-5', liked && 'fill-[#ef4444]')} />
            </div>
            <span className="text-[11px] font-bold text-white drop-shadow">
              {formatNumber(card.likes)}
            </span>
          </button>

          {/* Comments */}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onOpenComments(card);
            }}
            aria-label="Open comments"
            className="flex flex-col items-center gap-1 group"
          >
            <div className="w-11 h-11 rounded-full bg-black/45 backdrop-blur-md border border-white/10 flex items-center justify-center text-white transition-transform active:scale-90 group-hover:scale-105">
              <MessageCircle className="w-5 h-5" />
            </div>
            <span className="text-[11px] font-bold text-white drop-shadow">
              {formatNumber(card.comments ?? 0)}
            </span>
          </button>

          {/* Bookmark */}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onBookmark(card.id);
            }}
            aria-label={bookmarked ? 'Remove bookmark' : 'Bookmark video'}
            className="flex flex-col items-center gap-1 group"
          >
            <div
              className={cn(
                'w-11 h-11 rounded-full bg-black/45 backdrop-blur-md border border-white/10 flex items-center justify-center transition-transform active:scale-90 group-hover:scale-105',
                bookmarked ? 'text-[#ef4444]' : 'text-white'
              )}
            >
              <Bookmark className={cn('w-5 h-5', bookmarked && 'fill-[#ef4444]')} />
            </div>
            <span className="text-[11px] font-bold text-white drop-shadow">Save</span>
          </button>

          {/* Share */}
          <button
            type="button"
            onClick={handleShareClick}
            aria-label="Share video"
            className="flex flex-col items-center gap-1 group"
          >
            <div className="w-11 h-11 rounded-full bg-black/45 backdrop-blur-md border border-white/10 flex items-center justify-center text-white transition-transform active:scale-90 group-hover:scale-105">
              {justShared ? <Check className="w-5 h-5 text-emerald-400" /> : <Share2 className="w-5 h-5" />}
            </div>
            <span className="text-[11px] font-bold text-white drop-shadow">
              {justShared ? 'Copied' : formatNumber(card.shares ?? 0)}
            </span>
          </button>

          {/* Mute Toggle */}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onToggleMute();
            }}
            aria-label={isMuted ? 'Unmute video' : 'Mute video'}
            className="flex flex-col items-center gap-1 group"
          >
            <div className="w-11 h-11 rounded-full bg-black/45 backdrop-blur-md border border-white/10 flex items-center justify-center text-white transition-transform active:scale-90 group-hover:scale-105">
              {isMuted ? <VolumeX className="w-5 h-5" /> : <Volume2 className="w-5 h-5" />}
            </div>
          </button>
        </div>

        {/* Bottom Interactive Progress Bar */}
        <div
          className="absolute inset-x-0 bottom-0 z-20 px-3 pb-2 pt-3 cursor-pointer touch-none group"
          onPointerDown={handleSeek}
          role="slider"
          aria-label="Video progress"
          aria-valuemin={0}
          aria-valuemax={Math.round(duration)}
          aria-valuenow={Math.round(currentTime)}
          aria-valuetext={`${formatDuration(currentTime)} of ${formatDuration(duration)}`}
          tabIndex={0}
          onKeyDown={handleSeekKeyDown}
        >
          <div className="w-full h-1 group-hover:h-1.5 bg-white/25 rounded-full overflow-hidden transition-all">
            <div
              className="h-full bg-[#ef4444] rounded-full transition-[width] duration-100"
              style={{ width: `${progress}%` }}
            />
          </div>
        </div>
      </div>
    </section>
  );
}
