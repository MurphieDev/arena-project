import { useEffect, useState } from 'react';
import { db } from '../../lib/firebase';
import { callFn } from '../../lib/api';
import { collection, onSnapshot, query as firestoreQuery, where } from 'firebase/firestore';

const REASONS: Record<string, string> = {
  review_all: 'All withdrawals are being reviewed',
  first_withdrawal: "This person's first withdrawal",
  over_limit: 'Above the auto-approve limit',
};

// Withdrawals waiting for a human. Approving is what makes Paystack send the money.
export function WithdrawalReview() {
  const [items, setItems] = useState<any[]>([]);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    const q = firestoreQuery(collection(db, 'withdrawals'), where('status', '==', 'pending_review'));
    const unsub = onSnapshot(q, (snap) => {
      setItems(snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) }))
        .sort((a: any, b: any) => (a.createdAt?.toMillis?.() || 0) - (b.createdAt?.toMillis?.() || 0)));
    }, () => {});
    return () => unsub();
  }, []);

  const act = async (id: string, action: 'approve' | 'reject') => {
    if (action === 'approve' && !window.confirm("Send this money to the tipster's bank account now?")) return;
    setBusy(id); setMsg(null);
    try {
      await callFn('admin-withdrawal', { id, action, note: notes[id] || '' });
      setMsg({ ok: true, text: action === 'approve' ? 'Approved. Paystack has been asked to send the money.' : "Rejected. The money went back to the tipster's earnings." });
    } catch (e: any) { setMsg({ ok: false, text: e.message }); }
    finally { setBusy(''); }
  };

  const money = (kobo: number) => `₦${((kobo || 0) / 100).toLocaleString()}`;
  return (
    <div className="mt-6 rounded-2xl border border-[#1f1f1f] bg-[#0d0d0d] p-4">
      <h2 className="text-base font-black text-white mb-3">Withdrawals to review <span className="text-[#ef4444]">({items.length})</span></h2>
      {msg && <p className={`text-xs rounded-lg px-3 py-2 mb-3 border ${msg.ok ? 'text-green-300 bg-green-500/10 border-green-500/30' : 'text-red-300 bg-[#ef4444]/10 border-[#ef4444]/30'}`}>{msg.text}</p>}
      {items.length === 0 ? <p className="text-sm text-[#71767b]">Nothing waiting for approval.</p> : items.map((w) => (
        <div key={w.id} className="border border-[#1f1f1f] rounded-xl p-3 mb-3 bg-[#111]">
          <div className="flex items-center justify-between gap-2">
            <p className="text-sm font-bold text-white truncate">{w.userName || w.uid}</p>
            <span className="text-[10px] font-bold uppercase text-yellow-400 shrink-0">{REASONS[w.reviewReason] || 'Review'}</span>
          </div>
          <p className="text-sm text-white mt-2">Requested {money(w.amountKobo)} · fee {money(w.feeKobo)} · <span className="font-bold">send {money(w.netKobo)}</span></p>
          <p className="text-xs text-[#a0a4a8] mt-1">Pay to: {w.bank?.accountName} · {w.bank?.bankName} · ••••{w.bank?.last4}</p>
          <p className="text-[11px] text-[#71767b] mt-1">Check that the account name matches the tipster before approving.</p>
          <input value={notes[w.id] || ''} onChange={(e) => setNotes((n) => ({ ...n, [w.id]: e.target.value }))} placeholder="Reason if rejecting (the tipster will see it)"
            className="w-full mt-3 bg-[#0a0a0a] border border-[#1f1f1f] rounded-lg px-3 py-2 text-sm text-white placeholder:text-[#71767b] outline-none" />
          <div className="flex gap-2 mt-2">
            <button onClick={() => act(w.id, 'approve')} disabled={busy === w.id} className="px-4 py-1.5 bg-green-600 rounded-full text-xs font-bold text-white disabled:opacity-50">{busy === w.id ? 'Working…' : 'Approve & send'}</button>
            <button onClick={() => act(w.id, 'reject')} disabled={busy === w.id} className="px-4 py-1.5 bg-[#ef4444] rounded-full text-xs font-bold text-white disabled:opacity-50">Reject</button>
          </div>
        </div>
      ))}
    </div>
  );
}
