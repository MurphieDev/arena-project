import { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { X, Send, Upload, Loader2 } from 'lucide-react';
import { cn } from '../../lib/utils';
import { callFn } from '../../lib/api';
import { BETTING_PLATFORMS, detectPlatform } from '../../config/bettingPlatforms';
import { PlatformLogo } from '../PlatformLogo';

interface BettingSlipModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSubmit: (data: any) => void;
}

const PREDICTIONS = ['1', 'X', '2', '1X', 'X2', '12', 'GG', 'NG', 'Over 0.5', 'Over 1.5', 'Over 2.5', 'Over 3.5', 'Under 1.5', 'Under 2.5', 'Under 3.5'];

// Reads the market / selection out of a piece of slip text. Returns '' when it can't tell.
function detectPrediction(raw: string): string {
  const t = raw.toLowerCase().replace(/,/g, '.');
  const ou = t.match(/\b(over|under)\s*([0-9]+(?:\.[0-9]+)?)/);
  if (ou) return `${ou[1] === 'over' ? 'Over' : 'Under'} ${ou[2]}`;
  if (/home\s*(?:or|\/|&|-)\s*draw/.test(t)) return '1X';
  if (/draw\s*(?:or|\/|&|-)\s*away/.test(t)) return 'X2';
  if (/home\s*(?:or|\/|&|-)\s*away/.test(t)) return '12';
  if (/\b(?:gg|btts)\b|both\s+teams\s+to\s+score/.test(t)) return 'GG';
  if (/\b(?:ng|no\s+goal)\b/.test(t)) return 'NG';
  if (/\bhome\b/.test(t)) return '1';
  if (/\baway\b/.test(t)) return '2';
  if (/\bdraw\b/.test(t)) return 'X';
  return '';
}

function parseOCRText(text: string) {
  // drop stray icon characters the OCR puts in front of a line
  const lines = text.split(/\r?\n/).map(l => l.replace(/^[^A-Za-z0-9]+/, '').trim()).filter(Boolean);
  const vsRe = /^(.+?)\s+(?:vs\.?|v)\s+(.+)$/i;
  const oddsRe = /\b([1-9]\d{0,2}\.\d{2})\b/;
  const matches: any[] = [];
  let prevVs = -1;

  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(vsRe);
    if (!m) continue;
    let home = m[1].trim();
    let awayRaw = m[2].trim();
    let prediction = '';
    let odds = '';

    // "Over 2.5 1.47 Team A vs Team B" written on one line
    const inline = home.match(/^(home|away|draw|(?:over|under)\s*[0-9.,]+)\s+([0-9]+\.[0-9]{2})\s+(.+)$/i);
    if (inline) { prediction = detectPrediction(inline[1]); odds = inline[2]; home = inline[3].trim(); }

    // the selection + odds normally sit in the lines just above, but never read into the previous match
    for (let j = i - 1; j > prevVs && j >= i - 3; j--) {
      if (!prediction) prediction = detectPrediction(lines[j]);
      if (!odds) { const o = lines[j].match(oddsRe); if (o) odds = o[1]; }
    }

    const tail = awayRaw.match(/\s+([0-9]+\.[0-9]{2})\s*$/);
    if (tail) { if (!odds) odds = tail[1]; awayRaw = awayRaw.replace(/\s+[0-9]+\.[0-9]{2}\s*$/, ''); }
    if (!odds && lines[i + 1]) { const o = lines[i + 1].match(/^([1-9]\d{0,2}\.\d{2})$/); if (o) odds = o[1]; }

    const away = awayRaw.trim();
    prevVs = i;
    if (home.length < 2 || away.length < 2 || /^[0-9.\s]+$/.test(home)) continue;
    if (matches.find(x => x.home === home && x.away === away)) continue;
    // an empty prediction is deliberate: the tipster is asked to pick it instead of us guessing
    matches.push({ home, away, odds, prediction, status: 'pending' });
  }

  // fallback: any "A vs B" anywhere in the text
  if (matches.length === 0) {
    const vsPattern = /([A-Za-z][\w\s.\-&']{1,35})\s+vs\.?\s+([A-Za-z][\w\s.\-&']{1,35})/gi;
    let mm;
    while ((mm = vsPattern.exec(text)) !== null) {
      const home = mm[1].trim();
      const away = mm[2].replace(/\s+[\d.]+.*/, '').trim();
      if (home.length > 2 && away.length > 2) {
        const ctx = text.slice(Math.max(0, mm.index - 60), mm.index);
        const oddsM = ctx.match(oddsRe);
        matches.push({ home, away, odds: oddsM ? oddsM[1] : '', prediction: detectPrediction(ctx), status: 'pending' });
      }
    }
  }

  const codeMatch = text.match(/(?:booking code|booking|code|ref)[:\s]*([A-Z0-9]{4,15})/i);
  const oddsMatch = text.match(/(?:total odds|odds)[:\s]*([\d.]+)/i);

  return {
    matches,
    bookingCode: codeMatch?.[1] || '',
    totalOdds: oddsMatch?.[1] || '',
  };
}

export function BettingSlipModal({ isOpen, onClose, onSubmit }: BettingSlipModalProps) {
  const [imageBase64, setImageBase64] = useState('');
  const [preview, setPreview] = useState('');
  const [caption, setCaption] = useState('');
  const [loading, setLoading] = useState(false);
  const [ocrResult, setOcrResult] = useState<any>(null);
  const [platform, setPlatform] = useState('');
  const [platformAuto, setPlatformAuto] = useState(false);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async (event) => {
      const base64 = event.target?.result as string;
      setPreview(base64);
      setImageBase64(base64);
      setLoading(true);
      try {
        const data: any = await callFn('ocr-proxy', { imageBase64: base64 });
        const text = data?.ParsedResults?.[0]?.ParsedText || '';
        const parsed = parseOCRText(text);
        const detected = detectPlatform(text);
        if (detected) { setPlatform(detected); setPlatformAuto(true); }

        // Try to enrich with fixtureIds from API-Football
        const today = new Date().toISOString().split('T')[0];
        const tomorrow = new Date(Date.now() + 86400000).toISOString().split('T')[0];
        const yesterday = new Date(Date.now() - 86400000).toISOString().split('T')[0];

        const enriched = await Promise.all(parsed.matches.map(async (m: any) => {
          if (!m.home || !m.away) return m;
          try {
            for (const date of [today, tomorrow, yesterday]) {
              const r = await fetch(
                `https://v3.football.api-sports.io/fixtures?date=${date}`,
                { headers: { 'x-apisports-key': '16940a5340166f6cb3d9b9a36d9460b2' } }
              );
              const d = await r.json();
              const fixture = (d.response || []).find((f: any) => {
                const fh = (f.teams?.home?.name || '').toLowerCase();
                const fa = (f.teams?.away?.name || '').toLowerCase();
                const mh = m.home.toLowerCase();
                const ma = m.away.toLowerCase();
                return (fh.includes(mh) || mh.includes(fh)) && (fa.includes(ma) || ma.includes(fa));
              });
              if (fixture) {
                const fixtureDate = fixture.fixture.date ? new Date(fixture.fixture.date) : null;
                const matchTime = fixtureDate 
                  ? fixtureDate.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) 
                  : '';
                const matchDateStr = fixtureDate
                  ? fixtureDate.toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' })
                  : '';
                return {
                  ...m,
                  fixtureId: fixture.fixture.id,
                  kickoff: fixture.fixture.date || '',
                  leagueId: fixture.league.id,
                  league: fixture.league.name,
                  home: fixture.teams.home.name,
                  away: fixture.teams.away.name,
                  matchTime,
                  matchDate: matchDateStr,
                  status: fixture.fixture.status?.short || 'NS',
                };
              }
            }
          } catch {}
          return m;
        }));

        setOcrResult({ ...parsed, matches: enriched });
      } catch (e) {
        console.error('OCR error:', e);
      } finally {
        setLoading(false);
      }
    };
    reader.readAsDataURL(file);
  };

  const missingCount = (ocrResult?.matches || []).filter((m: any) => !m.prediction).length;

  const handleSubmit = () => {
    if (missingCount > 0) { alert('Choose a prediction for every match first.'); return; }
    if (!imageBase64) { alert('Please upload a betting slip image'); return; }
    const matches = (ocrResult?.matches || []).map((m: any) => ({
      home: m.home || '',
      away: m.away || '',
      odds: m.odds || '',
      prediction: m.prediction || '',
      fixtureId: m.fixtureId || null,
      kickoff: m.kickoff || '',
      leagueId: m.leagueId || null,
      league: m.league || '',
      matchTime: m.matchTime || '',
      status: 'pending',
    }));
    onSubmit({
      imageUrl: imageBase64,
      caption,
      matches,
      bookingCode: ocrResult?.bookingCode || '',
      totalOdds: ocrResult?.totalOdds || '',
      platform: platform || 'other',
      source: 'ocr',
    });
    setImageBase64('');
    setPreview('');
    setCaption('');
    setOcrResult(null);
    setPlatform('');
    setPlatformAuto(false);
    onClose();
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <>
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            className="fixed inset-0 bg-black/70 backdrop-blur-sm z-40" onClick={onClose} />
          <motion.div initial={{ opacity: 0, scale: 0.95, y: 20 }} animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95, y: 20 }} transition={{ type: 'spring', damping: 25, stiffness: 300 }}
            className="fixed inset-0 z-50 flex items-center justify-center p-4" onClick={e => e.stopPropagation()}>
            <div className="w-full max-w-xl max-h-[90vh] bg-[#0d0d0d] border border-[#1f1f1f] rounded-2xl shadow-2xl overflow-hidden flex flex-col">

              {/* Header */}
              <div className="flex items-center justify-between px-6 py-4 border-b border-[#1f1f1f] bg-black/50">
                <div>
                  <h2 className="text-xl font-black text-white">🎫 Betting Slip</h2>
                  <p className="text-xs text-[#71767b] mt-0.5">Upload your slip — OCR extracts matches automatically</p>
                </div>
                <button onClick={onClose} className="p-1.5 rounded-lg bg-white/5 hover:bg-white/10">
                  <X className="w-5 h-5 text-[#71767b]" />
                </button>
              </div>

              {/* Body */}
              <div className="flex-1 overflow-y-auto px-6 py-4 space-y-4">
                {!preview ? (
                  <label className="block">
                    <div className="border-2 border-dashed border-[#1f1f1f] rounded-xl p-8 text-center cursor-pointer hover:border-[#ef4444]/50 transition-colors">
                      <Upload className="w-8 h-8 text-[#71767b] mx-auto mb-2" />
                      <p className="text-sm text-white font-semibold">Tap to upload betting slip</p>
                      <p className="text-xs text-[#71767b] mt-1">Works with Sportybet, Betking, Bet9ja, 1xBet</p>
                    </div>
                    <input type="file" accept="image/*" onChange={handleFileChange} className="hidden" />
                  </label>
                ) : (
                  <div className="space-y-3">
                    <img src={preview} alt="Betslip" className="w-full max-h-64 object-contain rounded-xl bg-[#111]" />
                    <div className="flex items-center gap-3">
                      <label className="text-xs text-[#71767b] hover:text-white cursor-pointer font-semibold">
                        Change image
                        <input type="file" accept="image/*" onChange={handleFileChange} className="hidden" />
                      </label>
                      {loading && (
                        <span className="flex items-center gap-1 text-xs text-[#ef4444]">
                          <Loader2 className="w-3 h-3 animate-spin" />Scanning...
                        </span>
                      )}
                    </div>

                    {ocrResult && (
                      <div className="bg-[#111] border border-[#1f1f1f] rounded-xl p-3 space-y-3">
                        <div className="flex items-center justify-between">
                          <p className="text-xs font-bold text-white">Extracted Matches</p>
                          {ocrResult.bookingCode && (
                            <span className="text-xs text-[#71767b]">Code: <span className="text-white font-bold">{ocrResult.bookingCode}</span></span>
                          )}
                        </div>

                        {ocrResult.matches.length === 0 ? (
                          <p className="text-xs text-yellow-400">No matches detected. Try a clearer image.</p>
                        ) : ocrResult.matches.map((m: any, i: number) => (
                          <div key={i} className="bg-[#0a0a0a] rounded-xl p-2.5 space-y-2">
                            <div className="flex items-center justify-between">
                              <p className="text-xs text-white font-semibold">{m.home} vs {m.away}</p>
                              {m.odds && <span className="text-xs text-[#71767b]">{m.odds}</span>}
                            </div>
                            {m.league && <p className="text-[10px] text-[#71767b]">{m.league} {m.matchTime ? '· ' + m.matchTime : ''}</p>}
                            <div>
                              <p className={cn('text-[10px] mb-1', m.prediction ? 'text-[#71767b]' : 'text-red-400 font-bold')}>{m.prediction ? 'Prediction (tap to change):' : 'Prediction not detected — choose one:'}</p>
                              <div className="flex flex-wrap gap-1">
                                {(!m.prediction || PREDICTIONS.includes(m.prediction) ? PREDICTIONS : [...PREDICTIONS, m.prediction]).map(pred => (
                                  <button key={pred}
                                    onClick={() => {
                                      const updated = [...ocrResult.matches];
                                      updated[i] = { ...updated[i], prediction: pred };
                                      setOcrResult({ ...ocrResult, matches: updated });
                                    }}
                                    className={cn('px-2 py-0.5 rounded-full text-[10px] font-bold transition-all',
                                      m.prediction === pred
                                        ? 'bg-[#ef4444] text-white'
                                        : 'bg-[#1f1f1f] text-[#71767b] hover:text-white'
                                    )}>
                                    {pred}
                                  </button>
                                ))}
                              </div>
                            </div>
                          </div>
                        ))}

                        {ocrResult.totalOdds && (
                          <div className="flex items-center justify-between pt-1 border-t border-[#1f1f1f]">
                            <span className="text-xs text-[#71767b]">Total Odds</span>
                            <span className="text-sm font-black text-[#ef4444]">{ocrResult.totalOdds}</span>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}

                <div>
                  <label className="text-xs font-bold text-[#71767b] uppercase mb-2 block">Betting platform</label>
                  <div className="flex flex-wrap gap-2">
                    {BETTING_PLATFORMS.map(p => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => { setPlatform(p.id); setPlatformAuto(false); }}
                        className={cn(
                          'flex items-center gap-1.5 px-2.5 py-1.5 rounded-full border text-xs font-bold transition-all',
                          platform === p.id
                            ? 'border-[#ef4444] bg-[#ef4444]/10 text-white'
                            : 'border-[#1f1f1f] bg-[#111] text-[#71767b] hover:text-white'
                        )}
                      >
                        <PlatformLogo platform={p.id} size={16} />
                        {p.name}
                      </button>
                    ))}
                  </div>
                  {platformAuto && platform && (
                    <p className="text-[10px] text-green-400 mt-1">Detected from your slip — tap another to change it</p>
                  )}
                </div>

                <div>
                  <label className="text-xs font-bold text-[#71767b] uppercase mb-2 block">Caption (optional)</label>
                  <textarea value={caption} onChange={e => setCaption(e.target.value)}
                    placeholder="Add your analysis or context..."
                    className="w-full h-20 bg-[#111] border border-[#1f1f1f] rounded-xl px-3 py-2 text-white placeholder:text-[#71767b] outline-none focus:border-[#ef4444]/50 resize-none text-sm" />
                </div>
              </div>

              {/* Footer */}
              <div className="px-6 py-4 border-t border-[#1f1f1f] bg-black/50 flex gap-3">
                <button onClick={onClose} className="px-4 py-2 rounded-xl bg-[#111] border border-[#1f1f1f] text-white text-sm font-semibold">
                  Cancel
                </button>
                <button onClick={handleSubmit} disabled={!imageBase64 || missingCount > 0}
                  className={cn('flex-1 px-4 py-2 rounded-xl font-bold flex items-center justify-center gap-2 text-sm transition-all',
                    imageBase64 && missingCount === 0
                      ? 'bg-gradient-to-r from-[#dc2626] to-[#ef4444] text-white hover:opacity-90'
                      : 'bg-[#111] border border-[#1f1f1f] text-[#71767b] cursor-not-allowed'
                  )}>
                  <Send className="w-4 h-4" />{missingCount > 0 ? `Choose ${missingCount} prediction${missingCount > 1 ? 's' : ''}` : 'Post Slip'}
                </button>
              </div>
            </div>
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
}
