// src/hooks/usePostComments.ts
// REAL comments for a post: the same place and format the post page already uses (posts/{id}/comments).
import { useCallback, useEffect, useState } from 'react';
import { auth, db } from '../lib/firebase';
import { useAuth } from '../auth/hooks/AuthContext';
import { collection, doc, onSnapshot, serverTimestamp, writeBatch, increment } from 'firebase/firestore';

export interface CommentItem { id: string; author: string; text: string; time: string; }

// ── helpers (unit-tested) ──
export function timeAgo(createdAt: any, now: number): string {
  const ms = createdAt && typeof createdAt.toMillis === 'function' ? createdAt.toMillis() : createdAt && createdAt.seconds ? createdAt.seconds * 1000 : 0;
  if (!ms) return 'now';
  const s = Math.max(0, Math.floor((now - ms) / 1000));
  if (s < 60) return 'now';
  if (s < 3600) return Math.floor(s / 60) + 'm';
  if (s < 86400) return Math.floor(s / 3600) + 'h';
  return Math.floor(s / 86400) + 'd';
}
export function toCommentItems(rows: { id: string; data: any }[], now: number): CommentItem[] {
  const stamp = (d: any) => (d.createdAt && typeof d.createdAt.toMillis === 'function' ? d.createdAt.toMillis() : (d.createdAt && d.createdAt.seconds ? d.createdAt.seconds * 1000 : 0));
  return rows
    .filter((r) => String(r.data.text || r.data.content || '').trim())
    .sort((a, b) => stamp(b.data) - stamp(a.data))
    .slice(0, 100)
    .map((r) => ({ id: r.id, author: r.data.userName || 'User', text: String(r.data.text || r.data.content), time: timeAgo(r.data.createdAt, now) }));
}

// ── hook ──
export function usePostComments(postId: string | null) {
  const { user } = useAuth();
  const me = user as any;
  const [comments, setComments] = useState<CommentItem[]>([]);

  useEffect(() => {
    if (!postId) { setComments([]); return; }
    const unsub = onSnapshot(collection(db, 'posts', postId, 'comments'),
      (snap) => setComments(toCommentItems(snap.docs.map((d) => ({ id: d.id, data: d.data() })), Date.now())),
      () => setComments([]));
    return () => unsub();
  }, [postId]);

  // The comment and the post's comment counter are saved together or not at all.
  const addComment = useCallback(async (text: string, ownerId?: string): Promise<boolean> => {
    const myId: string = me?.id || me?.uid || auth.currentUser?.uid || '';
    const clean = text.trim().slice(0, 500);
    if (!postId || !myId || !clean) return false;
    const myName: string = me?.name || me?.displayName || 'User';
    try {
      const batch = writeBatch(db);
      batch.set(doc(collection(db, 'posts', postId, 'comments')), {
        userId: myId, userName: myName, userAvatar: me?.avatar || me?.profilePicture || null,
        text: clean, image: null, likes: 0, repliesCount: 0, createdAt: serverTimestamp(),
      });
      batch.update(doc(db, 'posts', postId), { comments: increment(1) });
      if (ownerId && ownerId !== myId) {
        batch.set(doc(collection(db, 'notifications')), {
          userId: ownerId, type: 'comment', fromUserId: myId, fromUserName: myName,
          message: `${myName} commented on your video`, read: false, createdAt: serverTimestamp(),
        });
      }
      await batch.commit();
      return true;
    } catch { return false; }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [postId, me?.id, me?.uid, me?.name, me?.displayName, me?.avatar, me?.profilePicture]);

  return { comments, addComment };
}
