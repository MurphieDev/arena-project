import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import {
  ArrowDownLeft, ArrowUpRight, CreditCard, Building, Phone, ChevronRight,
  TrendingUp, Clock, Loader2, ShieldCheck, Landmark,
} from 'lucide-react';
import { cn } from '../../lib/utils';
import type { UserRole } from '../../core/types';
import { db, auth } from '../../lib/firebase';
import { collection, onSnapshot, query as firestoreQuery, orderBy, doc, getDoc, where, limit } from 'firebase/firestore';
import { useAuth } from '../../auth/hooks/AuthContext';
import { callFn } from '../../lib/api';

// Set VITE_PAYSTACK_PUBLIC_KEY in Netlify to your pk_test_… key while testing, pk_live_… when going live
const PAYSTACK_KEY: string = (import.meta as any).env?.VITE_PAYSTACK_PUBLIC_KEY || '';   // no fallback: never default to live keys

const methods = [
  { id: 'pm1', icon: CreditCard, label: 'Debit/Credit Card', desc: 'Visa, Mastercard, Verve', channels: ['card'] },
  { id: 'pm2', icon: Building, label: 'Bank Transfer', desc: 'Pay from your bank app', channels: ['bank', 'bank_transfer'] },
  { id: 'pm3', icon: Phone, label: 'USSD', desc: '*737#, *919# and more', channels: ['ussd'] },
];

const naira = (kobo: number) => `₦${(kobo / 100).toLocaleString('en-NG', { maximumFractionDigits: 2 })}`;

function loadPaystack(): Promise<void> {
  return new Promise((resolve, reject) => {
    if ((window as any).PaystackPop) return resolve();
    const existing = document.querySelector('script[src*="paystack"]');
    if (existing) { existing.addEventListener('load', () => resolve()); return; }
    const s = document.createElement('script');
    s.src = 'https://js.paystack.co/v1/inline.js';
    s.onload = () => resolve();
    s.onerror = () => reject(new Error('Could not load the payment window'));
    document.body.appendChild(s);
  });
}

// "Payment not showing?" — re-checks with Paystack; a real payment is credited at once, anything else goes to the support team.
function SupportCard({ userId }: { userId: string }) {
  const [open, setOpen] = useState(false);
  const [reference, setReference] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [tickets, setTickets] = useState<any[]>([]);
  const supportEmail: string = (import.meta as any).env?.VITE_SUPPORT_EMAIL || '';

  useEffect(() => {
    try { const last = localStorage.getItem('arena:lastDepositRef'); if (last) setReference(last); } catch { /* private mode */ }
  }, [open]);

  useEffect(() => {
    if (!userId) return;
    const q = firestoreQuery(collection(db, 'supportTickets'), where('uid', '==', userId));
    const unsub = onSnapshot(q, (snap) => {
      setTickets(snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) }))
        .sort((a: any, b: any) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0)).slice(0, 5));
    }, () => {});
    return () => unsub();
  }, [userId]);

  const send = async () => {
    setBusy(true); setResult(null);
    try {
      const r = await callFn<{ result: string; balanceKobo?: number; ticketId?: string }>('payment-report', { reference: reference.trim(), message: message.trim() });
      if (r.result === 'credited') setResult({ ok: true, text: `Found it. The payment is now in your wallet (balance ${naira(r.balanceKobo || 0)}).` });
      else if (r.result === 'already_credited') setResult({ ok: true, text: 'That payment is already in your wallet. Check your History tab.' });
      else if (r.result === 'held') setResult({ ok: false, text: 'That payment is above our current deposit limit, so it was not added to your wallet. Our team has been told and will refund or review it.' });
      else setResult({ ok: true, text: "Thanks. We've sent this to our team and will look into it. You can follow it below." });
      if (r.result === 'reported') setMessage('');
    } catch (e: any) { setResult({ ok: false, text: e.message }); }
    finally { setBusy(false); }
  };

  const mailto = supportEmail
    ? `mailto:${supportEmail}?subject=${encodeURIComponent('Arena payment help')}&body=${encodeURIComponent(`Payment reference: ${reference}\n\nWhat happened:\n`)}`
    : '';

  return (
    <div className="mx-4 my-6 rounded-2xl border border-[#1f1f1f] bg-[#0d0d0d]">
      <button onClick={() => setOpen((o) => !o)} className="w-full flex items-center justify-between px-4 py-3 text-left">
        <span className="text-sm font-bold text-white">Payment not showing? Get help</span>
        <span className="text-xs text-[#71767b]">{open ? 'Hide' : 'Open'}</span>
      </button>
      {open && (
        <div className="px-4 pb-4 space-y-3">
          <p className="text-xs text-[#71767b] leading-relaxed">If you paid but your wallet did not update, press the button. We check with Paystack. A real payment is added straight away; anything else is sent to our team.</p>
          <input value={reference} onChange={(e) => setReference(e.target.value)} placeholder="Payment reference (from your Paystack receipt)"
            className="w-full bg-[#111] border border-[#1f1f1f] focus:border-[#ef4444]/50 rounded-xl px-3 py-2.5 text-sm text-white placeholder:text-[#71767b] outline-none" />
          <textarea value={message} onChange={(e) => setMessage(e.target.value)} rows={3} placeholder="Anything else we should know? (optional)"
            className="w-full bg-[#111] border border-[#1f1f1f] focus:border-[#ef4444]/50 rounded-xl px-3 py-2.5 text-sm text-white placeholder:text-[#71767b] outline-none resize-none" />
          <button onClick={send} disabled={busy || (!reference.trim() && !message.trim())}
            className="w-full py-2.5 bg-[#ef4444] rounded-full text-sm font-bold text-white hover:bg-[#dc2626] disabled:opacity-40 flex items-center justify-center gap-2">
            {busy ? <><Loader2 className="w-4 h-4 animate-spin" />Checking…</> : 'Check my payment'}
          </button>
          {result && <p className={cn('text-xs rounded-lg px-3 py-2 border', result.ok ? 'text-green-300 bg-green-500/10 border-green-500/30' : 'text-red-300 bg-[#ef4444]/10 border-[#ef4444]/30')}>{result.text}</p>}
          {mailto && <a href={mailto} className="block text-center text-xs font-bold text-[#ef4444]">Or email our support team</a>}
          {tickets.length > 0 && (
            <div className="pt-2 border-t border-[#1f1f1f] space-y-2">
              <p className="text-[10px] uppercase font-black tracking-wider text-[#71767b]">Your reports</p>
              {tickets.map((t) => (
                <div key={t.id} className="text-xs rounded-lg bg-[#111] border border-[#1f1f1f] px-3 py-2">
                  <div className="flex items-center justify-between">
                    <span className="text-white font-semibold truncate">{t.reference || t.type}</span>
                    <span className={cn('font-bold shrink-0 ml-2', t.status === 'resolved' ? 'text-green-400' : 'text-yellow-400')}>{t.status === 'resolved' ? 'Resolved' : 'Open'}</span>
                  </div>
                  {t.adminNote && <p className="text-[#a0a4a8] mt-1">{t.adminNote}</p>}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

interface WalletPageProps { userRole: UserRole; }

export function WalletPage({ userRole }: WalletPageProps) {
  const { user } = useAuth();
  const me = user as any;
  const userId: string = me?.id || me?.uid || '';
  const userEmail: string = me?.email || '';
  const navigate = useNavigate();
  const isTipster = userRole === 'tipster' || userRole === 'admin';

  const [balanceKobo, setBalanceKobo] = useState(0);
  const [earningsKobo, setEarningsKobo] = useState(0);
  const [payout, setPayout] = useState<any>(null);
  const [txs, setTxs] = useState<any[]>([]);
  const [feePct, setFeePct] = useState(1.5);
  const [minWithdraw, setMinWithdraw] = useState(1000);
  const [maxDeposit, setMaxDeposit] = useState(50000);
  const [tab, setTab] = useState('overview');
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    if (!userId) return;
    const unsub = onSnapshot(doc(db, 'wallets', userId), (s) => {
      const d: any = s.exists() ? s.data() : {};
      setBalanceKobo(d.balanceKobo || 0);
      setEarningsKobo(d.earningsKobo || 0);
      setPayout(d.payout || null);
    }, (err: any) => {
      // A brand-new user simply has no wallet yet; anything else is a real problem and must not look like "₦0"
      console.error('Could not read wallet:', err);
      const tail = (v: string) => (v ? '…' + v.slice(-6) : 'none');
      setNotice({ ok: false, text: `We could not load your balance (${err?.code || 'error'}). Your money is safe. Use "Payment not showing? Get help" below and tell us. [wallet ID ${tail(userId)} · login ID ${tail(auth.currentUser?.uid || '')}]` });
    });
    getDoc(doc(db, 'platform', 'pricing')).then((s) => {
      if (s.exists()) {
        const d: any = s.data();
        if (d.payoutProcessingFeePercent != null) setFeePct(Number(d.payoutProcessingFeePercent));
        if (d.minWithdrawalNgn != null) setMinWithdraw(Number(d.minWithdrawalNgn));
        if (d.maxDepositNgn != null && Number(d.maxDepositNgn) > 0) setMaxDeposit(Number(d.maxDepositNgn));
      }
    }).catch(() => {});
    return () => unsub();
  }, [userId]);

  useEffect(() => {
    if (!userId) return;
    const q = firestoreQuery(collection(db, 'transactions'), where('userId', '==', userId), orderBy('createdAt', 'desc'), limit(50));
    const unsub = onSnapshot(q, (snap) => {
      setTxs(snap.docs.map((d) => {
        const x: any = d.data();
        const date: Date = x.createdAt?.toDate?.() || new Date();
        const diff = Math.floor((Date.now() - date.getTime()) / 1000);
        const time = diff < 3600 ? `${Math.max(1, Math.floor(diff / 60))}m ago` : diff < 86400 ? `${Math.floor(diff / 3600)}h ago` : `${Math.floor(diff / 86400)}d ago`;
        return { id: d.id, ...x, time };
      }));
    }, () => {});
    return () => unsub();
  }, [userId]);

  const confirmDeposit = async (reference: string) => {
    try {
      const r = await callFn<{ credited: boolean; held?: boolean; balanceKobo: number }>('wallet-verify-deposit', { reference });
      if (r.held) {
        setNotice({ ok: false, text: `This payment is above the current deposit limit (₦${maxDeposit.toLocaleString()}), so it was not added to your wallet. Our team has been told and will refund or review it.` });
        setAmount(''); setMethod(null);
        return;
      }
      setNotice({ ok: true, text: r.credited ? `Deposit confirmed. Your balance is now ${naira(r.balanceKobo)}.` : 'That deposit was already added to your balance.' });
      setAmount(''); setMethod(null); setTab('overview');
    } catch (e: any) {
      // The payment may still have gone through — Paystack also tells our server directly.
      setNotice({ ok: false, text: `We're still confirming your payment (${e.message}). If you were charged, your balance updates within a few minutes — don't pay twice.` });
    } finally { setBusy(false); }
  };

  const handleDeposit = async () => {
    const n = Number(amount);
    if (!PAYSTACK_KEY) return setNotice({ ok: false, text: 'Payments are not set up yet. Please try again later.' });
    if (!userId || !userEmail) return setNotice({ ok: false, text: 'Please sign in again.' });
    if (!Number.isInteger(n) || n < 100) return setNotice({ ok: false, text: 'Enter a whole-naira amount of at least ₦100.' });
    if (n > maxDeposit) return setNotice({ ok: false, text: `The maximum deposit for now is ₦${maxDeposit.toLocaleString()}.` });
    if (!method) return setNotice({ ok: false, text: 'Choose how you want to pay.' });
    setNotice(null); setBusy(true);
    try {
      await loadPaystack();
      const reference = `ARENA_${userId}_${Date.now()}`;
      try { localStorage.setItem('arena:lastDepositRef', reference); } catch { /* private mode */ }
      const handler = (window as any).PaystackPop.setup({
        key: PAYSTACK_KEY,
        email: userEmail,
        amount: n * 100,
        currency: 'NGN',
        ref: reference,
        channels: methods.find((m) => m.id === method)?.channels,
        metadata: { userId, custom_fields: [{ display_name: 'Arena account', variable_name: 'userId', value: userId }] },
        callback: function (response: any) { void confirmDeposit(response.reference); },
        onClose: function () { setBusy(false); },
      });
      handler.openIframe();
    } catch (e: any) {
      setBusy(false); setNotice({ ok: false, text: e.message || 'Could not open the payment window.' });
    }
  };

  const wd = Number(amount);
  const feeNgn = Number.isInteger(wd) && wd > 0 ? Math.max(Math.round(wd * feePct) / 100, 50) : 0;

  const handleWithdraw = async () => {
    if (!Number.isInteger(wd) || wd < minWithdraw) return setNotice({ ok: false, text: `Minimum withdrawal is ₦${minWithdraw.toLocaleString()}.` });
    if (wd * 100 > earningsKobo) return setNotice({ ok: false, text: 'That is more than your available earnings.' });
    setNotice(null); setBusy(true);
    try {
      const r = await callFn<{ status: string; netKobo: number }>('wallet-withdraw', { amountNaira: wd });
      setNotice({ ok: true, text: r.status === 'pending_review' ? 'Your withdrawal is waiting for approval. We usually review within 24 hours. Your money is held safely and goes back to your earnings if it is not approved.' : r.status === 'success' ? `${naira(r.netKobo)} has been sent to your bank.` : `Withdrawal started. ${naira(r.netKobo)} is on its way and usually arrives within minutes.` });
      setAmount(''); setTab('history');
    } catch (e: any) { setNotice({ ok: false, text: e.message }); }
    finally { setBusy(false); }
  };

  const tabs = [{ key: 'overview', label: 'Overview' }, { key: 'deposit', label: 'Deposit' }, { key: 'withdraw', label: 'Withdraw' }, { key: 'history', label: 'History' }];
  const input = 'w-full bg-transparent text-xl font-black text-white outline-none';

  return (
    <div>
      <div className="sticky top-0 z-20 bg-black/90 backdrop-blur-md border-b border-[#1f1f1f]">
        <div className="px-4 py-3">
          <h1 className="text-lg font-black text-white mb-3">Wallet</h1>
          <div className="flex items-center gap-1 overflow-x-auto scrollbar-hide">
            {tabs.map((t) => (
              <button key={t.key} onClick={() => { setTab(t.key); setNotice(null); }}
                className={cn('px-3 py-1.5 rounded-full text-xs font-bold whitespace-nowrap shrink-0 transition-all',
                  tab === t.key ? 'bg-[#ef4444] text-white' : 'text-[#71767b] hover:text-white hover:bg-white/5')}>{t.label}</button>
            ))}
          </div>
        </div>
      </div>

      {notice && (
        <div className={cn('mx-4 mt-4 rounded-xl border px-4 py-3 text-sm', notice.ok ? 'bg-green-500/10 border-green-500/30 text-green-300' : 'bg-[#ef4444]/10 border-[#ef4444]/30 text-red-300')}>
          {notice.text}
        </div>
      )}

      <AnimatePresence mode="wait">
        <motion.div key={tab} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.15 }}>

          {tab === 'overview' && (
            <div className="p-4 space-y-4">
              <div className="bg-gradient-to-br from-[#ef4444]/20 to-[#dc2626]/5 border border-[#ef4444]/20 rounded-2xl p-5 text-white">
                <p className="text-sm opacity-70 mb-1">Wallet balance</p>
                <p className="text-4xl font-black">{naira(balanceKobo)}</p>
                <p className="text-xs opacity-60 mt-2">Use it to subscribe to paid channels.</p>
              </div>
              {isTipster && (
                <div className="bg-[#111] border border-[#1f1f1f] rounded-2xl p-5">
                  <div className="flex items-center gap-2 text-green-400 mb-1"><TrendingUp className="w-4 h-4" /><span className="text-xs font-bold">Your earnings</span></div>
                  <p className="text-3xl font-black text-white">{naira(earningsKobo)}</p>
                  <p className="text-xs text-[#71767b] mt-1">Money from your subscribers, after Arena's commission. You can withdraw this to your bank.</p>
                </div>
              )}
              <div className="flex gap-3">
                <button onClick={() => setTab('deposit')} className="flex-1 py-3 bg-[#ef4444] rounded-full text-sm font-bold text-white hover:bg-[#dc2626]">+ Deposit</button>
                {isTipster && <button onClick={() => setTab('withdraw')} className="flex-1 py-3 border border-[#1f1f1f] rounded-full text-sm font-bold text-white hover:bg-white/5">Withdraw</button>}
              </div>
              <div className="flex items-start gap-2 text-xs text-[#71767b]"><ShieldCheck className="w-4 h-4 shrink-0 text-green-400" />Payments are processed by Paystack. Every deposit is confirmed with Paystack before it reaches your balance.</div>
            </div>
          )}

          {tab === 'deposit' && (
            <div className="p-4 space-y-4">
              <div>
                <p className="text-sm font-bold text-white mb-2">Amount <span className="text-[10px] font-normal text-[#71767b]">(maximum ₦{maxDeposit.toLocaleString()})</span></p>
                <div className="flex items-center gap-2 bg-[#111] border border-[#1f1f1f] focus-within:border-[#ef4444]/50 rounded-xl px-4 py-3 mb-3">
                  <span className="text-[#71767b] font-bold">₦</span>
                  <input type="number" inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0" className={input} />
                </div>
                <div className="grid grid-cols-4 gap-2">
                  {[1000, 2000, 5000, 10000].map((a) => (
                    <button key={a} onClick={() => setAmount(String(a))}
                      className={cn('py-2 rounded-xl text-xs font-bold border', amount === String(a) ? 'bg-[#ef4444]/15 border-[#ef4444]/40 text-[#ef4444]' : 'bg-[#111] border-[#1f1f1f] text-[#71767b]')}>₦{a.toLocaleString()}</button>
                  ))}
                </div>
              </div>
              <div className="space-y-2">
                <p className="text-sm font-bold text-white">Pay with</p>
                {methods.map((m) => {
                  const Icon = m.icon;
                  return (
                    <button key={m.id} onClick={() => setMethod(m.id)}
                      className={cn('w-full flex items-center gap-3 p-3 rounded-xl border transition-all', method === m.id ? 'bg-[#ef4444]/10 border-[#ef4444]/30' : 'bg-[#111] border-[#1f1f1f]')}>
                      <div className={cn('w-9 h-9 rounded-xl flex items-center justify-center', method === m.id ? 'bg-[#ef4444]/20' : 'bg-white/5')}><Icon className={cn('w-4 h-4', method === m.id ? 'text-[#ef4444]' : 'text-[#71767b]')} /></div>
                      <div className="flex-1 text-left"><p className="text-sm font-bold text-white">{m.label}</p><p className="text-xs text-[#71767b]">{m.desc}</p></div>
                      <ChevronRight className="w-4 h-4 text-[#71767b]" />
                    </button>
                  );
                })}
              </div>
              <button onClick={handleDeposit} disabled={busy}
                className="w-full py-3 bg-gradient-to-r from-[#dc2626] to-[#ef4444] rounded-full text-sm font-bold text-white disabled:opacity-40 flex items-center justify-center gap-2">
                {busy ? <><Loader2 className="w-4 h-4 animate-spin" />Confirming…</> : `Deposit ₦${amount ? Number(amount).toLocaleString() : '0'}`}
              </button>
            </div>
          )}

          {tab === 'withdraw' && (
            <div className="p-4 space-y-4">
              {!isTipster ? (
                <div className="bg-[#111] border border-[#1f1f1f] rounded-2xl p-5 text-sm text-[#a0a4a8]">
                  Withdrawals are for tipster earnings. The money you deposit is used to subscribe to channels. Become a tipster to earn from your own channel.
                </div>
              ) : (
                <>
                  <div className="bg-[#111] border border-[#1f1f1f] rounded-2xl p-4">
                    <p className="text-xs text-[#71767b]">Available to withdraw</p>
                    <p className="text-2xl font-black text-white">{naira(earningsKobo)}</p>
                  </div>
                  {payout ? (
                    <div className="flex items-center gap-3 bg-[#111] border border-[#1f1f1f] rounded-xl p-3">
                      <Landmark className="w-5 h-5 text-[#ef4444] shrink-0" />
                      <div className="flex-1 min-w-0"><p className="text-sm font-bold text-white truncate">{payout.accountName}</p><p className="text-xs text-[#71767b]">{payout.bankName} · ••••{String(payout.accountNumber).slice(-4)}</p></div>
                      <button onClick={() => navigate('/settings/account/payout')} className="text-xs font-bold text-[#ef4444]">Change</button>
                    </div>
                  ) : (
                    <button onClick={() => navigate('/settings/account/payout')} className="w-full py-3 rounded-xl border border-[#ef4444]/40 text-sm font-bold text-[#ef4444]">Add your bank account first</button>
                  )}
                  <div>
                    <p className="text-sm font-bold text-white mb-2">Amount to withdraw</p>
                    <div className="flex items-center gap-2 bg-[#111] border border-[#1f1f1f] focus-within:border-[#ef4444]/50 rounded-xl px-4 py-3">
                      <span className="text-[#71767b] font-bold">₦</span>
                      <input type="number" inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0" className={input} />
                    </div>
                    {wd > 0 && <p className="text-xs text-[#71767b] mt-2">Fee ₦{feeNgn.toLocaleString()} · you receive ₦{Math.max(wd - feeNgn, 0).toLocaleString()}</p>}
                    <p className="text-[10px] text-[#71767b] mt-1">Minimum ₦{minWithdraw.toLocaleString()}. Changing your bank account pauses withdrawals for 24 hours.</p>
                  </div>
                  <button onClick={handleWithdraw} disabled={busy || !payout}
                    className="w-full py-3 bg-gradient-to-r from-[#dc2626] to-[#ef4444] rounded-full text-sm font-bold text-white disabled:opacity-40 flex items-center justify-center gap-2">
                    {busy ? <><Loader2 className="w-4 h-4 animate-spin" />Processing…</> : 'Withdraw to bank'}
                  </button>
                </>
              )}
            </div>
          )}

          {tab === 'history' && (
            <div>
              {txs.length === 0 ? (
                <div className="flex flex-col items-center py-16 text-center"><p className="text-3xl mb-2">💳</p><p className="font-bold text-white">No transactions yet</p></div>
              ) : txs.map((t) => (
                <div key={t.id} className="flex items-center gap-3 px-4 py-3 border-b border-[#1f1f1f]">
                  <div className={cn('w-9 h-9 rounded-full flex items-center justify-center shrink-0', t.type === 'credit' ? 'bg-green-500/20' : 'bg-[#ef4444]/20')}>
                    {t.type === 'credit' ? <ArrowDownLeft className="w-4 h-4 text-green-400" /> : <ArrowUpRight className="w-4 h-4 text-[#ef4444]" />}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm text-white font-semibold truncate">{t.desc}</p>
                    <div className="flex items-center gap-2">
                      <p className="text-xs text-[#71767b]">{t.time}</p>
                      {t.status === 'pending' && <span className="text-[10px] text-yellow-400 font-bold flex items-center gap-0.5"><Clock className="w-2.5 h-2.5" />Processing</span>}
                      {t.status === 'review' && <span className="text-[10px] text-yellow-400 font-bold">Awaiting approval</span>}
                      {t.status === 'failed' && <span className="text-[10px] text-red-400 font-bold">Failed — returned</span>}
                    </div>
                  </div>
                  <p className={cn('text-sm font-black shrink-0', t.type === 'credit' ? 'text-green-400' : 'text-[#ef4444]')}>{t.type === 'credit' ? '+' : '-'}₦{Number(t.amount || 0).toLocaleString()}</p>
                </div>
              ))}
            </div>
          )}
        </motion.div>
      </AnimatePresence>

      <SupportCard userId={userId} />
    </div>
  );
}
