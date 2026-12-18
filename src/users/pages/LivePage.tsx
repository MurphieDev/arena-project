import { useState, useEffect } from 'react';
import { footballFetch } from '../../lib/api';
import { motion, AnimatePresence } from 'framer-motion';
import { Zap, Clock, Calendar, Trophy, ChevronRight, Loader2, Search, X } from 'lucide-react';
import { cn } from '../../lib/utils';
import { MatchDetailPage } from './Matchdetailpage';

// ── Types ─────────────────────────────────────────────────────
interface Match {
  id: string;
  home: string;
  away: string;
  homeScore?: number;
  awayScore?: number;
  time: string;
  league: string;
  leagueEmoji: string;
  status: 'live' | 'today' | 'upcoming' | 'result';
  minute?: string;
  date?: string;
  stadium?: string;
  country?: string;
}

// ── API-Football helper ─────────────────────────────────────────

function getLeagueEmoji(country: string): string {
  const map: Record<string, string> = {
    England: '🏴󠁧󠁢󠁥󠁮󠁧󠁿', Spain: '🇪🇸', Germany: '🇩🇪', France: '🇫🇷',
    Italy: '🇮🇹', Netherlands: '🇳🇱', Portugal: '🇵🇹', Brazil: '🇧🇷',
    Argentina: '🇦🇷', USA: '🇺🇸', Nigeria: '🇳🇬', World: '🌍',
  };
  return map[country] || '⚽';
}

// ── Search helpers ──
// Ignores capitals, accents and punctuation; every word typed must appear somewhere in the match.
const fold = (v: string) => (v || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
function searchMatches(list: Match[], query: string): Match[] {
  const words = fold(query).split(' ').filter(Boolean);
  if (!words.length) return [];
  return list.filter((m) => {
    const hay = fold(`${m.home} ${m.away} ${m.league} ${m.country || ''}`);
    return words.every((w) => hay.includes(w));
  });
}
const STATUS_LABEL = { live: 'LIVE', today: 'TODAY', upcoming: 'UPCOMING', result: 'FINISHED' } as const;

async function fetchMatches(type: 'live' | 'today' | 'upcoming' | 'result', limit = 30): Promise<Match[]> {
  try {
    const today = new Date().toISOString().split('T')[0];
    const tomorrow = new Date(Date.now() + 86400000).toISOString().split('T')[0];
    const yesterday = new Date(Date.now() - 86400000).toISOString().split('T')[0];
    const twoDaysAgo = new Date(Date.now() - 172800000).toISOString().split('T')[0];

    let endpoint = '';
    if (type === 'live') endpoint = `/fixtures?live=all`;
    else if (type === 'today') endpoint = `/fixtures?date=${today}&status=NS`;
    else if (type === 'upcoming') endpoint = `/fixtures?date=${tomorrow}&status=NS`;
    else endpoint = `/fixtures?from=${twoDaysAgo}&to=${yesterday}&status=FT`;

    const res = await footballFetch(endpoint);
    const data = await res.json();
    const fixtures = data.response || [];

    return fixtures.slice(0, limit).map((f: any) => {
      const status = f.fixture.status.short;
      const isLive = ['1H', 'HT', '2H', 'ET', 'P', 'BT'].includes(status);
      const isFT = ['FT', 'AET', 'PEN'].includes(status);
      const date = new Date(f.fixture.date);
      const timeStr = date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

      let matchStatus: Match['status'] = 'today';
      if (isLive) matchStatus = 'live';
      else if (isFT) matchStatus = 'result';
      else if (type === 'upcoming') matchStatus = 'upcoming';

      const yesterday2 = new Date(Date.now() - 86400000).toLocaleDateString('en', { weekday: 'short', day: 'numeric', month: 'short' });
      const twoDaysAgoStr = new Date(Date.now() - 172800000).toLocaleDateString('en', { weekday: 'short', day: 'numeric', month: 'short' });
      const tomorrowStr = new Date(Date.now() + 86400000).toLocaleDateString('en', { weekday: 'short', day: 'numeric', month: 'short' });

      return {
        id: String(f.fixture.id),
        home: f.teams.home.name,
        away: f.teams.away.name,
        homeScore: f.goals.home ?? undefined,
        awayScore: f.goals.away ?? undefined,
        time: isLive ? `${f.fixture.status.elapsed}'` : isFT ? 'FT' : timeStr,
        league: f.league.name,
        country: f.league.country || '',
        leagueEmoji: getLeagueEmoji(f.league.country),
        status: matchStatus,
        minute: isLive ? `${f.fixture.status.elapsed}'` : undefined,
        date: matchStatus === 'result'
          ? date.toDateString() === new Date(Date.now() - 86400000).toDateString() ? 'Yesterday' : twoDaysAgoStr
          : matchStatus === 'upcoming' ? 'Tomorrow' : undefined,
        stadium: f.fixture.venue?.name || '',
      };
    });
  } catch (e) {
    console.error('API error:', e);
    return [];
  }
}

// ── Match Card ────────────────────────────────────────────────
function MatchCard({ match, onClick }: { match: Match; onClick: () => void }) {
  const isLive = match.status === 'live';
  const hasScore = match.homeScore !== undefined && match.awayScore !== undefined;

  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      onClick={onClick}
      className="px-4 py-3 border-b border-[#1f1f1f] hover:bg-white/[0.02] cursor-pointer transition-colors"
    >
      <div className="flex items-center justify-between mb-2">
        <div className="flex items-center gap-1.5">
          <span className="text-sm">{match.leagueEmoji}</span>
          <span className="text-xs text-[#71767b] font-semibold">{match.league}</span>
        </div>
        {isLive && (
          <div className="flex items-center gap-1 bg-[#ef4444]/15 px-2 py-0.5 rounded-full">
            <div className="w-1.5 h-1.5 rounded-full bg-[#ef4444] animate-pulse" />
            <span className="text-[10px] text-[#ef4444] font-bold">LIVE {match.minute}</span>
          </div>
        )}
        {match.status === 'result' && (
          <span className="text-[10px] text-[#71767b] font-semibold">{match.date}</span>
        )}
        {match.status === 'upcoming' && (
          <span className="text-[10px] text-[#71767b] font-semibold">{match.date}</span>
        )}
      </div>

      <div className="flex items-center justify-between gap-4">
        <div className="flex-1 text-right">
          <p className={cn('font-bold text-sm', hasScore && match.homeScore! > match.awayScore! ? 'text-white' : 'text-[#e7e9ea]')}>
            {match.home}
          </p>
        </div>

        <div className="flex flex-col items-center shrink-0 min-w-[60px]">
          {hasScore ? (
            <div className="flex items-center gap-2">
              <span className={cn('text-xl font-black', isLive ? 'text-[#ef4444]' : 'text-white')}>
                {match.homeScore}
              </span>
              <span className="text-[#71767b] text-sm">-</span>
              <span className={cn('text-xl font-black', isLive ? 'text-[#ef4444]' : 'text-white')}>
                {match.awayScore}
              </span>
            </div>
          ) : (
            <span className="text-sm font-bold text-[#ef4444]">{match.time}</span>
          )}
          {match.status === 'result' && (
            <span className="text-[10px] text-[#71767b] mt-0.5">Full Time</span>
          )}
          {match.status === 'today' && match.stadium && (
            <span className="text-[10px] text-[#71767b] mt-0.5 truncate max-w-[80px]">{match.stadium}</span>
          )}
        </div>

        <div className="flex-1">
          <p className={cn('font-bold text-sm', hasScore && match.awayScore! > match.homeScore! ? 'text-white' : 'text-[#e7e9ea]')}>
            {match.away}
          </p>
        </div>

        <ChevronRight className="w-4 h-4 text-[#71767b] shrink-0" />
      </div>
    </motion.div>
  );
}

// ── Live Page ─────────────────────────────────────────────────
export function LivePage() {
  const [activeTab, setActiveTab] = useState<'live' | 'today' | 'upcoming' | 'results'>('live');
  const [selectedMatchId, setSelectedMatchId] = useState<string | null>(null);
  const [matches, setMatches] = useState<Match[]>([]);
  const [loading, setLoading] = useState(true);
  const [liveCount, setLiveCount] = useState(0);
  const [todayCount, setTodayCount] = useState(0);
  const [query, setQuery] = useState('');
  const [pool, setPool] = useState<Match[] | null>(null);
  const [poolLoading, setPoolLoading] = useState(false);
  const searching = query.trim().length >= 2;

  // While someone is searching, every list is loaded so the search covers all tabs (the server shares these, so it is cheap)
  useEffect(() => {
    if (!searching) return;
    let cancelled = false;
    const load = () => {
      if (document.hidden && pool) return;
      setPoolLoading(true);
      Promise.all((['live', 'today', 'upcoming', 'result'] as const).map((t) => fetchMatches(t, 300).catch(() => [] as Match[])))
        .then((lists) => {
          if (cancelled) return;
          const seen = new Set<string>();
          const all: Match[] = [];
          lists.forEach((l) => l.forEach((m) => { if (!seen.has(m.id)) { seen.add(m.id); all.push(m); } }));   // live is first, so a live match keeps its live label
          setPool(all);
        })
        .finally(() => { if (!cancelled) setPoolLoading(false); });
    };
    load();
    const id = setInterval(load, 60000);
    return () => { cancelled = true; clearInterval(id); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searching]);
  const found = searching && pool ? searchMatches(pool, query) : [];

  // Fetch matches when tab changes
  useEffect(() => {
    setLoading(true);
    const apiType = activeTab === 'results' ? 'result' : activeTab;
    fetchMatches(apiType as any).then(data => {
      setMatches(data);
      setLoading(false);
    });
  }, [activeTab]);

  // Get live count for badge
  useEffect(() => {
    fetchMatches('live').then(data => setLiveCount(data.length));
    fetchMatches('today').then(data => setTodayCount(data.length));
  }, []);

  // Auto refresh live matches every 60s
  useEffect(() => {
    if (activeTab !== 'live') return;
    const interval = setInterval(() => {
      if (document.hidden) return;   // nobody is looking: save the API call
      fetchMatches('live').then(data => {
        setMatches(data);
        setLiveCount(data.length);
      });
    }, 60000);
    return () => clearInterval(interval);
  }, [activeTab]);

  if (selectedMatchId) {
    return <MatchDetailPage onBack={() => setSelectedMatchId(null)} matchId={selectedMatchId} />;
  }

  const tabs = [
    { key: 'live',     label: 'Live',     icon: Zap,      count: liveCount },
    { key: 'today',    label: 'Today',    icon: Clock,    count: todayCount },
    { key: 'upcoming', label: 'Upcoming', icon: Calendar, count: null },
    { key: 'results',  label: 'Results',  icon: Trophy,   count: null },
  ] as const;

  return (
    <div>
      <div className="sticky top-0 z-20 bg-black/90 backdrop-blur-md border-b border-[#1f1f1f]">
        <div className="px-4 py-3">
          <h1 className="text-lg font-black text-white mb-3">Matches</h1>
          <div className="relative mb-3">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[#71767b]" />
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search team, league or country…"
              className="w-full bg-[#111] border border-[#1f1f1f] focus:border-[#ef4444]/50 rounded-full pl-9 pr-9 py-2 text-sm text-white placeholder:text-[#71767b] outline-none" />
            {query && (
              <button onClick={() => setQuery('')} aria-label="Clear search" className="absolute right-3 top-1/2 -translate-y-1/2 text-[#71767b] hover:text-white">
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
          <div className="flex items-center gap-1.5">
            {tabs.map(tab => {
              const Icon = tab.icon;
              const isActive = activeTab === tab.key;
              return (
                <button key={tab.key} onClick={() => setActiveTab(tab.key)}
                  className={cn(
                    'flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-bold transition-all',
                    isActive ? 'bg-[#ef4444] text-white' : 'text-[#71767b] hover:text-white hover:bg-white/5'
                  )}>
                  <Icon className="w-3.5 h-3.5" />
                  {tab.label}
                  {tab.count !== null && tab.count > 0 && (
                    <span className={cn('text-[9px] px-1.5 py-0.5 rounded-full font-black',
                      isActive ? 'bg-white/20 text-white' : 'bg-[#ef4444]/20 text-[#ef4444]'
                    )}>{tab.count}</span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {searching ? (
        <div>
          <div className="px-4 py-2 border-b border-[#1f1f1f]">
            <p className="text-xs text-[#71767b]">
              {poolLoading && !pool ? 'Searching all matches…' : `${found.length} match${found.length === 1 ? '' : 'es'} for “${query.trim()}”`}
            </p>
          </div>
          {poolLoading && !pool ? (
            <div className="flex justify-center py-20"><Loader2 className="w-6 h-6 text-[#ef4444] animate-spin" /></div>
          ) : found.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-20 text-center px-8">
              <p className="text-4xl mb-3">🔎</p>
              <p className="font-bold text-white mb-1">No matches found</p>
              <p className="text-sm text-[#71767b]">Try a team name, league or country, for example “Arsenal” or “Nigeria”.</p>
            </div>
          ) : (
            found.map((match) => (
              <div key={match.id}>
                <div className="px-4 pt-3">
                  <span className={cn('text-[9px] font-black tracking-wider px-1.5 py-0.5 rounded', match.status === 'live' ? 'bg-[#ef4444]/20 text-[#ef4444]' : 'bg-white/5 text-[#a0a4a8]')}>{STATUS_LABEL[match.status]}</span>
                </div>
                <MatchCard match={match} onClick={() => setSelectedMatchId(match.id)} />
              </div>
            ))
          )}
        </div>
      ) : (
      <AnimatePresence mode="wait">
        <motion.div key={activeTab} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }}>
          {activeTab === 'live' && !loading && (
            <div className="px-4 py-2 bg-[#ef4444]/5 border-b border-[#ef4444]/10">
              <p className="text-xs text-[#ef4444] font-bold flex items-center gap-1.5">
                <span className="w-1.5 h-1.5 rounded-full bg-[#ef4444] animate-pulse inline-block" />
                {matches.length} matches live right now · Auto-refreshes every 60s
              </p>
            </div>
          )}

          {loading ? (
            <div className="flex justify-center py-20">
              <Loader2 className="w-6 h-6 text-[#ef4444] animate-spin" />
            </div>
          ) : matches.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-20 text-center px-8">
              <p className="text-4xl mb-3">⚽</p>
              <p className="font-bold text-white mb-1">No matches right now</p>
              <p className="text-sm text-[#71767b]">Check back soon for upcoming fixtures</p>
            </div>
          ) : (
            matches.map(match => (
              <MatchCard key={match.id} match={match} onClick={() => setSelectedMatchId(match.id)} />
            ))
          )}
        </motion.div>
      </AnimatePresence>
      )}
    </div>
  );
}
