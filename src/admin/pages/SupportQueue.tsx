import { useEffect, useState } from 'react';
import { db } from '../../lib/firebase';
import { collection, onSnapshot, query as firestoreQuery, where, doc, updateDoc, serverTimestamp } from 'firebase/firestore';

// Open "payment not showing" / help requests. Resolving one only changes its status and note (the rules allow nothing else).
export function SupportQueue() {
  const [tickets, setTickets] = useState<any[]>([]);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState('');

  useEffect(() => {
    const q = firestoreQuery(collection(db, 'supportTickets'), where('status', '==', 'open'));
    const unsub = onSnapshot(q, (snap) => {
      setTickets(snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) }))
        .sort((a: any, b: any) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0)));
    }, () => {});
    return () => unsub();
  }, []);

  const resolve = async (id: string) => {
    setBusy(id);
    try { await updateDoc(doc(db, 'supportTickets', id), { status: 'resolved', adminNote: (notes[id] || '').trim(), resolvedAt: serverTimestamp() }); }
    catch (e: any) { alert('Could not resolve: ' + (e?.message || 'permission denied')); }
    finally { setBusy(''); }
  };

  return (
    <div className="mt-6 rounded-2xl border border-[#1f1f1f] bg-[#0d0d0d] p-4">
      <h2 className="text-base font-black text-white mb-3">Support requests <span className="text-[#ef4444]">({tickets.length} open)</span></h2>
      {tickets.length === 0 ? <p className="text-sm text-[#71767b]">Nothing waiting. 🎉</p> : tickets.map((t) => (
        <div key={t.id} className="border border-[#1f1f1f] rounded-xl p-3 mb-3 bg-[#111]">
          <div className="flex items-center justify-between gap-2">
            <p className="text-sm font-bold text-white truncate">{t.userName || t.email || t.uid}</p>
            <span className="text-[10px] font-bold uppercase text-yellow-400 shrink-0">{t.type}</span>
          </div>
          {t.email && <p className="text-xs text-[#71767b]">{t.email}</p>}
          {t.reference && <p className="text-xs text-[#a0a4a8] mt-1 break-all">Reference: {t.reference}</p>}
          <p className="text-xs text-[#a0a4a8]">{t.paystackStatus ? `Paystack says: ${t.paystackStatus}` : ''}{t.amountKobo ? ` · ₦${(t.amountKobo / 100).toLocaleString()}` : ''}</p>
          {t.message && <p className="text-sm text-white mt-2 whitespace-pre-wrap">{t.message}</p>}
          <input value={notes[t.id] || ''} onChange={(e) => setNotes((n) => ({ ...n, [t.id]: e.target.value }))} placeholder="Note to the user (optional)"
            className="w-full mt-3 bg-[#0a0a0a] border border-[#1f1f1f] rounded-lg px-3 py-2 text-sm text-white placeholder:text-[#71767b] outline-none" />
          <button onClick={() => resolve(t.id)} disabled={busy === t.id}
            className="mt-2 px-4 py-1.5 bg-[#ef4444] rounded-full text-xs font-bold text-white disabled:opacity-50">{busy === t.id ? 'Saving…' : 'Mark resolved'}</button>
        </div>
      ))}
    </div>
  );
}
