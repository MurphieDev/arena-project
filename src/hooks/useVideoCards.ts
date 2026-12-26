// src/hooks/useVideoCards.ts
// Gives the video page its videos in the exact shape the design expects (VideoCard),
// but from your REAL posts, with likes and bookmarks that are saved in the database.
import { useCallback, useMemo } from 'react';
import { useVideoFeed } from './useVideoFeed';
import type { VideoPost } from './useVideoFeed';
import type { VideoCard } from '../types/feed';

// ── helpers (unit-tested) ──
// Cloudinary can cut a poster picture out of the video itself.
export function thumbnailFor(url: string): string {
  const m = (url || '').match(/^(https:\/\/res\.cloudinary\.com\/[^/]+\/video\/upload\/)(.+?)(\.[A-Za-z0-9]+)?(\?.*)?$/);
  return m ? `${m[1]}so_0,c_fill,w_540,h_960,q_auto/${m[2]}.jpg` : '';
}
// The reel draws the avatar as TEXT, so a picture address becomes the first letter of the name.
export function avatarText(name: string, avatar?: string): string {
  const a = (avatar || '').trim();
  if (a && !/^(https?:|data:|\/)/.test(a) && Array.from(a).length <= 4) return a;
  return (name || 'U').trim().charAt(0).toUpperCase() || 'U';
}
export function toVideoCard(v: VideoPost, liked: boolean, bookmarked: boolean): VideoCard {
  const caption = (v.caption || '').trim();
  const handle = v.userHandle ? (v.userHandle.startsWith('@') ? v.userHandle : '@' + v.userHandle) : '@' + (v.userName || 'user').replace(/\s+/g, '').toLowerCase();
  const created = v.createdAt && typeof v.createdAt.toDate === 'function' ? v.createdAt.toDate().toISOString() : new Date().toISOString();
  return {
    id: v.id, type: 'video',
    user: { id: v.userId, name: v.userName, handle, avatar: avatarText(v.userName, v.userAvatar), verified: false, tipster: false },
    title: caption ? caption.split('\n')[0].slice(0, 60) : 'Video',
    description: caption,
    videoUrl: v.videoUrl, thumbnailUrl: thumbnailFor(v.videoUrl), duration: 0,
    likes: v.likes, comments: v.comments, shares: v.reposts, timestamp: created, liked, bookmarked,
  };
}

// ── hook ──
export function useVideoCards(startId?: string | null) {
  const f = useVideoFeed(startId);
  const cards = useMemo(() => f.videos.map((v) => toVideoCard(v, !!f.liked[v.id], !!f.bookmarked[v.id])), [f.videos, f.liked, f.bookmarked]);
  const refresh = useCallback(async () => { await f.reload(); }, [f.reload]);
  const loadMore = useCallback(async () => { /* everything is loaded at once for now */ }, []);
  const setActiveVideo = useCallback((id: string | null) => { if (id) void f.loadLikeState(id); }, [f.loadLikeState]);
  return {
    cards, loading: f.loading, hasMore: false, error: f.error || null, loadMore, refresh,
    likeCard: f.toggleLike, bookmarkCard: f.toggleBookmark, setActiveVideo, startIndex: f.startIndex,
  };
}
