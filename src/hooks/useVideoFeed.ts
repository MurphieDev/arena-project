// src/hooks/useVideoFeed.ts
// All the LOGIC for the video page (loading, filtering broken links, likes, bookmarks, "open at this video").
// The page itself only has to draw what this returns, so a new design never breaks the behaviour.
import { useCallback, useEffect, useRef, useState } from 'react';
import { auth, db } from '../lib/firebase';
import { collection, getDocs, query as firestoreQuery, where, limit, doc, getDoc, writeBatch, increment, serverTimestamp } from 'firebase/firestore';

export interface VideoPost {
  id: string; userId: string; userName: string; userHandle: string; userAvatar?: string;
  videoUrl: string; caption: string; tag?: string; likes: number; comments: number; reposts: number; createdAt: any;
}

// ── Pure helpers (unit-tested) ──
export function normalizeVideos(rows: { id: string; data: any }[]): VideoPost[] {
  const seen = new Set<string>();
  const out: VideoPost[] = [];
  for (const { id, data } of rows) {
    if (seen.has(id)) continue;
    seen.add(id);
    const url: string = data.videoUrl || data.video || '';
    // temporary blob: links die on refresh, and anything that is not a real web address cannot play
    if (!url || url.startsWith('blob:') || !/^https?:\/\//.test(url)) continue;
    out.push({
      id, userId: data.userId || '', userName: data.userName || data.name || 'User',
      userHandle: data.userHandle || data.handle || data.username || '',
      userAvatar: data.userAvatar || data.avatar || data.profilePicture,
      videoUrl: url, caption: data.caption || data.content || '', tag: data.tag,
      likes: Number(data.likes) || 0, comments: Number(data.comments) || 0, reposts: Number(data.reposts) || 0, createdAt: data.createdAt,
    });
  }
  return out.sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0));
}
export const startIndexFor = (videos: VideoPost[], id?: string | null): number => {
  if (!id) return 0;
  const i = videos.findIndex((v) => v.id === id);
  return i >= 0 ? i : 0;
};

// ── The hook ──
export function useVideoFeed(startId?: string | null) {
  const [videos, setVideos] = useState<VideoPost[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [liked, setLiked] = useState<Record<string, boolean>>({});
  const [bookmarked, setBookmarked] = useState<Record<string, boolean>>({});
  const uid = () => auth.currentUser?.uid || '';
  const likedRef = useRef<Record<string, boolean>>({});         // always-current copies, so the actions below never change identity
  const bookmarkedRef = useRef<Record<string, boolean>>({});
  likedRef.current = liked; bookmarkedRef.current = bookmarked;

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const [a, b] = await Promise.all([
        getDocs(firestoreQuery(collection(db, 'posts'), where('video', '!=', null), limit(100))).catch(() => null),
        getDocs(firestoreQuery(collection(db, 'posts'), where('videoUrl', '!=', null), limit(100))).catch(() => null),
      ]);
      const rows = [...(a ? a.docs : []), ...(b ? b.docs : [])].map((d) => ({ id: d.id, data: d.data() }));
      setVideos(normalizeVideos(rows));
    } catch (e: any) { setError(e?.message || 'Could not load videos'); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  useEffect(() => {   // all bookmarks in one read
    const u = uid(); if (!u) return;
    getDocs(collection(db, 'users', u, 'bookmarks')).then((s) => {
      const m: Record<string, boolean> = {}; s.docs.forEach((d) => { m[d.id] = true; }); setBookmarked(m);
    }).catch(() => { /* none yet */ });
  }, []);

  // Call this when a video becomes the one on screen: finds out whether this user already liked it.
  const loadLikeState = useCallback(async (postId: string) => {
    const u = uid(); if (!u || postId in likedRef.current) return;
    try { const s = await getDoc(doc(db, 'posts', postId, 'likes', u)); setLiked((m) => ({ ...m, [postId]: s.exists() })); }
    catch { setLiked((m) => ({ ...m, [postId]: false })); }
  }, []);

  const toggleLike = useCallback(async (postId: string) => {
    const u = uid(); if (!u) return;
    const now = !likedRef.current[postId];
    likedRef.current = { ...likedRef.current, [postId]: now };   // so a fast double-tap cannot count twice
    const bump = (d: number) => setVideos((v) => v.map((x) => (x.id === postId ? { ...x, likes: Math.max(0, x.likes + d) } : x)));
    setLiked((m) => ({ ...m, [postId]: now })); bump(now ? 1 : -1);
    try {
      const batch = writeBatch(db);   // the like and the counter change together or not at all
      const likeRef = doc(db, 'posts', postId, 'likes', u);
      if (now) batch.set(likeRef, { userId: u, createdAt: serverTimestamp() }); else batch.delete(likeRef);
      batch.update(doc(db, 'posts', postId), { likes: increment(now ? 1 : -1) });
      await batch.commit();
    } catch { likedRef.current = { ...likedRef.current, [postId]: !now }; setLiked((m) => ({ ...m, [postId]: !now })); bump(now ? -1 : 1); }
  }, []);

  const toggleBookmark = useCallback(async (postId: string) => {
    const u = uid(); if (!u) return;
    const now = !bookmarkedRef.current[postId];
    bookmarkedRef.current = { ...bookmarkedRef.current, [postId]: now };
    setBookmarked((m) => ({ ...m, [postId]: now }));
    try {
      const batch = writeBatch(db);
      const ref = doc(db, 'users', u, 'bookmarks', postId);
      if (now) batch.set(ref, { postId, createdAt: serverTimestamp() }); else batch.delete(ref);
      await batch.commit();
    } catch { bookmarkedRef.current = { ...bookmarkedRef.current, [postId]: !now }; setBookmarked((m) => ({ ...m, [postId]: !now })); }
  }, []);

  return { videos, loading, error, startIndex: startIndexFor(videos, startId), liked, bookmarked, loadLikeState, toggleLike, toggleBookmark, reload: load };
}
