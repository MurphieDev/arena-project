// src/components/PredictionCard.tsx
// Channel tip card: OCR vs manual tips, platform logo beside the booking code,
// live / final scores, kick-off times and working reactions.
import { useState } from 'react';
import { Zap, Copy, Check, Share2 } from 'lucide-react';
import { cn } from '../lib/utils';
import { PlatformLogo } from './PlatformLogo';
import { getPlatform } from '../config/bettingPlatforms';

export interface PredictionCardMatch {
  team: string;
  odds?: string | number;
  status: 'win' | 'loss' | 'pending';
  isLive?: boolean;
  elapsed?: number;
  score?: string;
  matchTime?: string;
}

export interface PredictionCardReactions {
  like: number;
  heart: number;
  fire: number;
  laugh: number;
  wow: number;
}

export interface PredictionCardProps {
  code?: string;
  userAvatar?: string;
  userName: string;
  userHandle: string;
  userStats: { wins: number; losses: number; streak?: number };
  verified?: boolean;
  matches: PredictionCardMatch[];
  totalOdds?: number;
  timestamp: string;
  reactions: PredictionCardReactions;
  // Passed by the channel page
  postId?: string;
  source?: string;
  platform?: string;
  reasoning?: string;
  commentsCount?: number;
  myReaction?: string | null;
  onReact?: (type: string) => void;
  onComment?: () => void;
}

const REACTIONS: { key: keyof PredictionCardReactions; emoji: string }[] = [
  { key: 'like', emoji: '👍' },
  { key: 'heart', emoji: '❤️' },
  { key: 'fire', emoji: '🔥' },
  { key: 'laugh', emoji: '😂' },
  { key: 'wow', emoji: '😮' },
];

function Avatar({ name, image }: { name: string; image?: string }) {
  if (image) {
    return <img src={image} alt={name} className="w-10 h-10 rounded-full object-cover shrink-0" />;
  }
  return (
    <div className="w-10 h-10 rounded-full bg-gradient-to-br from-[#ef4444] to-[#b91c1c] flex items-center justify-center font-black text-white shrink-0">
      {name?.[0]?.toUpperCase() || 'T'}
    </div>
  );
}

function MatchRow({ m }: { m: PredictionCardMatch }) {
  // a settled match can never be live
  const live = m.status === 'pending' && !!m.isLive;
  const hasOdds = m.odds !== undefined && m.odds !== null && String(m.odds).trim() !== '' && Number(m.odds) !== 0;

  let sub = '';
  if (live) sub = 'LIVE' + (m.elapsed ? ` · ${m.elapsed}'` : '');
  else if (m.status !== 'pending' && m.score) sub = `Full time · ${m.score}`;
  else if (m.status === 'pending' && m.matchTime) sub = `Kick-off ${m.matchTime}`;

  return (
    <div
      className={cn(
        'flex items-center gap-2 rounded-xl px-3 py-2.5 border',
        m.status === 'win' && 'bg-green-500/5 border-green-500/20',
        m.status === 'loss' && 'bg-red-500/5 border-red-500/25',
        m.status === 'pending' && live && 'bg-red-500/10 border-red-500/30',
        m.status === 'pending' && !live && 'bg-[#1a1a1d] border-transparent'
      )}
    >
      <span className="w-5 flex items-center justify-center shrink-0 text-sm">
        {m.status === 'win' ? (
          <span className="text-green-400 font-black">✓</span>
        ) : m.status === 'loss' ? (
          <span className="text-red-400 font-black">✗</span>
        ) : live ? (
          <span className="inline-block w-2 h-2 rounded-full bg-red-500 animate-pulse" />
        ) : (
          <span>⏳</span>
        )}
      </span>
      <div className="flex-1 min-w-0">
        <p className="text-sm text-white font-semibold truncate">{m.team}</p>
        {sub && (
          <p className={cn('text-[10px] font-bold mt-0.5', live ? 'text-red-400' : 'text-[#71767b]')}>{sub}</p>
        )}
      </div>
      {live && m.score && <span className="text-xs font-black text-red-400 shrink-0">{m.score}</span>}
      {hasOdds && <span className="text-xs text-[#71767b] font-semibold shrink-0">{m.odds}</span>}
    </div>
  );
}

export function PredictionCard({
  code, userAvatar, userName, userHandle, userStats, verified, matches, totalOdds,
  timestamp, reactions, source, platform, reasoning, commentsCount, myReaction, onReact, onComment,
}: PredictionCardProps) {
  const [expanded, setExpanded] = useState(false);
  const [copied, setCopied] = useState(false);

  const isOcr = source === 'ocr' || source === 'betslip';
  const visible = expanded ? matches : matches.slice(0, 3);
  const extra = matches.length - 3;

  const flashCopied = () => {
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  const copyCode = async () => {
    if (!code) return;
    try { await navigator.clipboard.writeText(code); } catch { /* clipboard blocked */ }
    flashCopied();
  };

  const share = async () => {
    const text = `${userName} on Arena: ${matches.map(m => m.team).join(', ')}${code ? ` — code ${code}` : ''}`;
    if (typeof navigator !== 'undefined' && navigator.share) {
      try { await navigator.share({ title: 'Arena tip', text }); } catch { /* cancelled */ }
      return;
    }
    try { await navigator.clipboard.writeText(text); } catch { /* clipboard blocked */ }
    flashCopied();
  };

  return (
    <div className="rounded-3xl border border-[#ef4444]/25 bg-[#0f0f11] overflow-hidden">
      {/* Header */}
      <div className="flex items-center gap-3 px-4 py-3 border-b border-[#1f1f1f]">
        <Avatar name={userName} image={userAvatar} />
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-1.5">
            <p className="font-black text-sm text-white truncate">{userName}</p>
            {verified && (
              <span className="w-4 h-4 rounded-full bg-[#ef4444] flex items-center justify-center shrink-0">
                <Zap className="w-2.5 h-2.5 text-white" />
              </span>
            )}
          </div>
          <p className="text-xs text-[#71767b] truncate">@{userHandle}</p>
        </div>
        <div className="text-right shrink-0">
          <p className="text-xs font-black text-green-400">{userStats?.wins ?? 0}W</p>
          <p className="text-xs font-bold text-[#71767b]">{userStats?.losses ?? 0}L</p>
        </div>
      </div>

      {/* Source + booking code */}
      <div className="flex items-center justify-between gap-2 px-4 pt-3">
        <div className="flex items-center gap-2 flex-wrap min-w-0">
          {isOcr ? (
            <span className="text-[10px] font-bold px-2 py-1 rounded-full bg-blue-500/10 text-blue-300 border border-blue-500/20">
              📷 Posted with OCR
            </span>
          ) : (
            <span className="text-[10px] font-bold px-2 py-1 rounded-full bg-purple-500/10 text-purple-300 border border-purple-500/20">
              ✍️ Analysis
            </span>
          )}
          {isOcr && code ? (
            <button
              onClick={copyCode}
              className="flex items-center gap-1.5 rounded-lg border border-[#ef4444]/30 bg-[#ef4444]/5 px-2 py-1 hover:bg-[#ef4444]/10 transition-colors"
            >
              <PlatformLogo platform={platform} size={18} />
              <span className="text-xs font-black text-[#ef4444] tracking-wide">{code}</span>
              {copied ? <Check className="w-3 h-3 text-green-400" /> : <Copy className="w-3 h-3 text-[#71767b]" />}
            </button>
          ) : null}
        </div>
        <span className="text-[10px] text-[#71767b] shrink-0">{timestamp}</span>
      </div>
      {isOcr && code && platform ? (
        <p className="px-4 mt-1 text-[10px] text-[#71767b]">Booking code for {getPlatform(platform).name}</p>
      ) : null}

      {/* Tipster's analysis (manual tips) */}
      {reasoning ? (
        <p className="px-4 pt-3 text-sm text-[#e7e9ea] leading-relaxed whitespace-pre-wrap">{reasoning}</p>
      ) : null}

      {/* Matches */}
      <div className="px-4 pt-3 space-y-2">
        {visible.map((m, i) => <MatchRow key={i} m={m} />)}
        {extra > 0 && (
          <button
            onClick={() => setExpanded(e => !e)}
            className="w-full rounded-xl border border-[#ef4444]/30 py-2 text-xs font-bold text-[#ef4444] hover:bg-[#ef4444]/10 transition-colors"
          >
            {expanded ? 'Show less' : `Show ${extra} more`}
          </button>
        )}
      </div>

      {/* Total odds — only when there are odds */}
      {typeof totalOdds === 'number' && totalOdds > 0 ? (
        <div className="mx-4 mt-3 rounded-xl border border-[#ef4444]/20 bg-[#ef4444]/5 px-4 py-3">
          <p className="text-xs text-[#71767b]">Total Odds</p>
          <p className="text-2xl font-black text-[#ef4444]">{totalOdds.toFixed(2)}</p>
        </div>
      ) : null}

      {/* Reactions */}
      <div className="flex items-center justify-between px-3 pt-3">
        {REACTIONS.map(({ key, emoji }) => (
          <button
            key={key}
            onClick={() => onReact && onReact(key)}
            disabled={!onReact}
            className={cn(
              'flex items-center gap-1 rounded-full px-2 py-1 text-xs font-semibold transition-all',
              myReaction === key ? 'bg-[#ef4444]/15 text-white ring-1 ring-[#ef4444]/40' : 'text-[#71767b] hover:bg-white/5'
            )}
          >
            <span className="text-base leading-none">{emoji}</span>
            <span>{reactions?.[key] ?? 0}</span>
          </button>
        ))}
      </div>

      {/* Actions */}
      <div className="flex items-center gap-2 px-4 py-3">
        <button
          onClick={() => onReact && onReact('heart')}
          disabled={!onReact}
          className={cn(
            'flex-1 flex items-center justify-center gap-1.5 rounded-xl py-2.5 text-sm font-bold transition-colors',
            myReaction === 'heart' ? 'bg-[#ef4444]/15 text-[#ef4444]' : 'bg-[#1a1a1d] text-white hover:bg-[#232326]'
          )}
        >
          <span>❤️</span>
          {myReaction === 'heart' ? 'Liked' : 'Like'}
        </button>
        {onComment && (
          <button
            onClick={onComment}
            className="flex-1 flex items-center justify-center gap-1.5 rounded-xl py-2.5 text-sm font-bold bg-[#1a1a1d] text-white hover:bg-[#232326] transition-colors"
          >
            <span>💬</span>
            {commentsCount || 0}
          </button>
        )}
        <button
          onClick={share}
          className="px-4 rounded-xl bg-[#1a1a1d] hover:bg-[#232326] flex items-center justify-center transition-colors"
          aria-label="Share"
        >
          {copied ? <Check className="w-4 h-4 text-green-400" /> : <Share2 className="w-4 h-4 text-white" />}
        </button>
      </div>
    </div>
  );
}

export default PredictionCard;
