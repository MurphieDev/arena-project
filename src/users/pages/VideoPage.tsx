import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ChevronLeft, ChevronUp, ChevronDown, RefreshCw, X, Send, Volume2, VolumeX } from 'lucide-react';
import { useVideoCards } from '../../hooks/useVideoCards';
import { usePostComments } from '../../hooks/usePostComments';
import { useSingleActiveVideo } from '../../hooks/useSingleActiveVideo';
import { TikTokVideoReel } from '../../components/video/TikTokVideoReel';
import type { VideoCard as VideoCardType } from '../../types/feed';
import { cn } from '../../lib/utils';

function VideoFeedStage() {
  const navigate = useNavigate();
  // Real videos from the posts collection; likes and bookmarks are saved to the database.
  const [searchParams] = useSearchParams();
  const {
    cards: videoCards, loading, hasMore, error, loadMore, refresh,
    likeCard, bookmarkCard, setActiveVideo, startIndex,
  } = useVideoCards(searchParams.get('v'));

  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const [activeIndex, setActiveIndex] = useState(0);
  const [isMuted, setIsMuted] = useState(true);
  const [commentCard, setCommentCard] = useState<VideoCardType | null>(null);
  const [draftComment, setDraftComment] = useState('');

  // Only the video on screen may play (the others are paused, even if something tries to start them)
  useSingleActiveVideo(scrollContainerRef, activeIndex, [videoCards.length]);

  // Track which snap slide is currently visible inside the scroll container
  useEffect(() => {
    const root = scrollContainerRef.current;
    if (!root || videoCards.length === 0) return;

    const slides = Array.from(root.querySelectorAll<HTMLElement>('[data-video-slide]'));
    if (slides.length === 0) return;

    const observer = new IntersectionObserver(
      (entries) => {
        let bestEntry: IntersectionObserverEntry | null = null;
        for (const entry of entries) {
          if (entry.isIntersecting && (!bestEntry || entry.intersectionRatio > bestEntry.intersectionRatio)) {
            bestEntry = entry;
          }
        }
        if (bestEntry) {
          const idx = Number((bestEntry.target as HTMLElement).dataset.index ?? 0);
          const id = (bestEntry.target as HTMLElement).dataset.videoId ?? null;
          if (!Number.isNaN(idx)) {
            setActiveIndex(idx);
          }
          setActiveVideo(id);
        }
      },
      {
        root,
        threshold: [0.55, 0.75],
      }
    );

    slides.forEach((slide) => observer.observe(slide));
    return () => observer.disconnect();
  }, [videoCards.length, setActiveVideo]);

  // Preload next batch smoothly before the user hits the final slide
  useEffect(() => {
    if (videoCards.length > 0 && activeIndex >= videoCards.length - 3 && hasMore && !loading) {
      void loadMore();
    }
  }, [activeIndex, videoCards.length, hasMore, loading, loadMore]);

  const scrollToIndex = useCallback(
    (nextIndex: number) => {
      const root = scrollContainerRef.current;
      if (!root) return;
      const clamped = Math.max(0, Math.min(nextIndex, videoCards.length - 1));
      const target = root.querySelector<HTMLElement>(`[data-index="${clamped}"]`);
      target?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    },
    [videoCards.length]
  );

  // Open straight at the video that was tapped or shared (?v=<id>)
  const openedRef = useRef(false);
  useEffect(() => {
    if (openedRef.current || videoCards.length === 0) return;
    openedRef.current = true;
    if (startIndex > 0) {
      requestAnimationFrame(() => {
        scrollContainerRef.current?.querySelector<HTMLElement>(`[data-index="${startIndex}"]`)?.scrollIntoView({ block: 'start' });
      });
    }
  }, [videoCards.length, startIndex]);

  // Keyboard navigation for desktop (ArrowUp / ArrowDown / M to mute)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) {
        return;
      }
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        scrollToIndex(activeIndex + 1);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        scrollToIndex(activeIndex - 1);
      } else if (e.key.toLowerCase() === 'm') {
        e.preventDefault();
        setIsMuted((prev) => !prev);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [activeIndex, scrollToIndex]);

  const handleShare = useCallback(async (card: VideoCardType) => {
    const shareUrl = `${window.location.origin}/videos?v=${card.id}`;
    try {
      if (navigator.share) {
        await navigator.share({ title: card.title, text: card.description, url: shareUrl });
        return;
      }
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(shareUrl);
      }
    } catch {
      // Ignore cancelled share sheets
    }
  }, []);

  // Real comments (posts/{id}/comments), the same ones the post page shows
  const { comments: activeComments, addComment } = usePostComments(commentCard ? commentCard.id : null);

  const handleAddComment = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = draftComment.trim();
    if (!commentCard || !text) return;
    setDraftComment('');
    const saved = await addComment(text, commentCard.user.id);
    if (!saved) setDraftComment(text);   // keep what they typed if it could not be saved
  };

  return (
    <div className="fixed inset-0 z-[60] bg-black overflow-hidden">
      {/* Floating Top Bar */}
      <div className="pointer-events-none absolute top-0 left-0 right-0 z-30 flex items-center justify-between px-4 py-3 bg-gradient-to-b from-black/80 via-black/40 to-transparent">
        <div className="pointer-events-auto flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => navigate(-1)}
            aria-label="Go back"
            className="w-9 h-9 rounded-full bg-black/50 backdrop-blur-md border border-white/10 flex items-center justify-center hover:bg-white/15 transition-colors"
          >
            <ChevronLeft className="w-5 h-5 text-white" />
          </button>
          <div>
            <h1 className="text-base font-bold text-white leading-tight drop-shadow">Videos</h1>
            {videoCards.length > 0 && (
              <p className="text-[11px] text-white/70">
                {Math.min(activeIndex + 1, videoCards.length)} / {videoCards.length}
              </p>
            )}
          </div>
        </div>

        <div className="pointer-events-auto flex items-center gap-2">
          <button
            type="button"
            onClick={() => setIsMuted((prev) => !prev)}
            aria-label={isMuted ? 'Unmute reels' : 'Mute reels'}
            className="w-9 h-9 rounded-full bg-black/50 backdrop-blur-md border border-white/10 flex items-center justify-center text-white hover:bg-white/15 transition-colors"
          >
            {isMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveIndex(0);
              scrollContainerRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
              void refresh();
            }}
            aria-label="Refresh video feed"
            className="w-9 h-9 rounded-full bg-black/50 backdrop-blur-md border border-white/10 flex items-center justify-center text-white hover:bg-white/15 transition-colors"
          >
            <RefreshCw className={cn('w-4 h-4', loading && 'animate-spin')} />
          </button>
        </div>
      </div>

      {/* Desktop Prev / Next Reel Controls */}
      {videoCards.length > 1 && (
        <div className="hidden md:flex flex-col gap-2 absolute right-5 top-1/2 -translate-y-1/2 z-30">
          <button
            type="button"
            onClick={() => scrollToIndex(activeIndex - 1)}
            disabled={activeIndex === 0}
            aria-label="Previous video"
            className="w-10 h-10 rounded-full bg-white/10 hover:bg-white/20 disabled:opacity-30 disabled:pointer-events-none backdrop-blur-md border border-white/15 flex items-center justify-center text-white transition-colors"
          >
            <ChevronUp className="w-5 h-5" />
          </button>
          <button
            type="button"
            onClick={() => scrollToIndex(activeIndex + 1)}
            disabled={activeIndex >= videoCards.length - 1 && !hasMore}
            aria-label="Next video"
            className="w-10 h-10 rounded-full bg-white/10 hover:bg-white/20 disabled:opacity-30 disabled:pointer-events-none backdrop-blur-md border border-white/15 flex items-center justify-center text-white transition-colors"
          >
            <ChevronDown className="w-5 h-5" />
          </button>
        </div>
      )}

      {/* Initial Loading State */}
      {loading && videoCards.length === 0 && (
        <div className="h-full w-full flex flex-col items-center justify-center gap-3 bg-black" role="status" aria-live="polite">
          <div className="w-10 h-10 rounded-full border-2 border-[#ef4444]/30 border-t-[#ef4444] animate-spin" />
          <p className="text-sm text-[#71767b]">Loading reels...</p>
        </div>
      )}

      {/* Error State (empty) */}
      {error && videoCards.length === 0 && !loading && (
        <div className="h-full w-full flex flex-col items-center justify-center gap-3 px-6 text-center bg-black">
          <p className="font-bold text-white">Couldn&apos;t load videos</p>
          <p className="text-sm text-[#71767b]">{error}</p>
          <button
            type="button"
            onClick={() => void refresh()}
            className="mt-1 rounded-full bg-[#ef4444] px-5 py-2 text-sm font-bold text-white hover:bg-[#dc2626]"
          >
            Try again
          </button>
        </div>
      )}

      {/* Vertical Snap Scroll Feed */}
      {videoCards.length > 0 && (
        <div
          ref={scrollContainerRef}
          className="h-full w-full overflow-y-auto snap-y snap-mandatory scrollbar-none overscroll-y-contain"
        >
          {videoCards.map((card, index) => (
            <TikTokVideoReel
              key={card.id}
              card={card}
              index={index}
              isActive={index === activeIndex}
              isMuted={isMuted}
              onToggleMute={() => setIsMuted((prev) => !prev)}
              onAutoplayMutedFallback={() => setIsMuted(true)}
              onLike={likeCard}
              onBookmark={bookmarkCard}
              onOpenComments={setCommentCard}
              onShare={handleShare}
              onUserClick={(handle) => navigate(`/user/${handle}`)}
              onMatchClick={() => navigate('/predictions')}
            />
          ))}

          {/* End / Loading More Slide */}
          <div className="h-32 w-full shrink-0 snap-end flex flex-col items-center justify-center gap-2 bg-black text-center px-4">
            {loading ? (
              <>
                <div className="w-6 h-6 rounded-full border-2 border-[#ef4444]/30 border-t-[#ef4444] animate-spin" />
                <p className="text-xs text-[#71767b]">Loading more videos...</p>
              </>
            ) : !hasMore ? (
              <>
                <p className="text-xs text-[#71767b]">You&apos;ve watched all available highlights</p>
                <button
                  type="button"
                  onClick={() => scrollToIndex(0)}
                  className="text-xs font-bold text-[#ef4444] hover:underline"
                >
                  Back to top
                </button>
              </>
            ) : null}
          </div>
        </div>
      )}

      {/* Slide-up Comments Drawer */}
      {commentCard && (
        <div
          className="absolute inset-0 z-40 bg-black/60 backdrop-blur-xs flex items-end justify-center"
          onClick={() => setCommentCard(null)}
        >
          <div
            className="w-full max-w-md bg-[#0f0f13] border-t sm:border border-[#232329] rounded-t-2xl sm:rounded-2xl sm:mb-4 max-h-[70%] flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-4 py-3 border-b border-[#1f1f1f]">
              <h2 className="text-sm font-bold text-white">
                Comments ({activeComments.length})
              </h2>
              <button
                type="button"
                onClick={() => setCommentCard(null)}
                aria-label="Close comments"
                className="p-1.5 rounded-full hover:bg-white/10 text-[#a1a1aa] hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-3">
              {activeComments.map((item) => (
                <div key={item.id} className="space-y-0.5">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold text-white">{item.author}</span>
                    <span className="text-[10px] text-[#71767b]">{item.time}</span>
                  </div>
                  <p className="text-xs text-[#d4d4d8]">{item.text}</p>
                </div>
              ))}
            </div>

            <form onSubmit={handleAddComment} className="p-3 border-t border-[#1f1f1f] flex items-center gap-2">
              <input
                type="text"
                value={draftComment}
                onChange={(e) => setDraftComment(e.target.value)}
                placeholder="Add a comment..."
                className="flex-1 bg-[#18181f] border border-[#27272f] rounded-full px-3.5 py-2 text-xs text-white placeholder:text-[#71767b] focus:outline-none focus:border-[#ef4444]"
              />
              <button
                type="submit"
                disabled={!draftComment.trim()}
                aria-label="Send comment"
                className="w-9 h-9 rounded-full bg-[#ef4444] disabled:opacity-40 flex items-center justify-center text-white hover:bg-[#dc2626] transition-colors"
              >
                <Send className="w-4 h-4" />
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

export function VideoPage() {
  return <VideoFeedStage />;
}
