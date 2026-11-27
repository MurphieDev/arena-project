import { useEffect, useState } from 'react';
import { Building2, Loader2, ShieldCheck } from 'lucide-react';
import { useAuth } from '../../../auth/hooks/AuthContext';
import { db } from '../../../lib/firebase';
import { doc, onSnapshot } from 'firebase/firestore';
import { callFn } from '../../../lib/api';
import { useSettings } from './settingsComponents';

export function PayoutAccountPage() {
  const { user } = useAuth();
  const me = user as any;
  const userId: string = me?.id || me?.uid || '';
  const isTipster = me?.role === 'tipster' || me?.role === 'admin';
  const { showToast } = useSettings();

  const [banks, setBanks] = useState<{ name: string; code: string }[]>([]);
  const [saved, setSaved] = useState<any>(null);
  const [bankCode, setBankCode] = useState('');
  const [accountNumber, setAccountNumber] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!userId) return;
    const unsub = onSnapshot(doc(db, 'wallets', userId), (s) => setSaved(s.exists() ? (s.data() as any).payout || null : null), () => {});
    callFn<{ banks: { name: string; code: string }[] }>('payout-banks', undefined, 'GET')
      .then((r) => setBanks(r.banks))
      .catch((e) => showToast(e.message, 'error'))
      .finally(() => setLoading(false));
    return () => unsub();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId]);

  const save = async () => {
    if (!bankCode) return showToast('Choose your bank', 'error');
    if (!/^\d{10}$/.test(accountNumber)) return showToast('Account number must be 10 digits', 'error');
    setSaving(true);
    try {
      const r = await callFn<{ accountName: string; bankName: string; cooldownHours: number }>('payout-save', { bankCode, accountNumber });
      showToast(`Saved: ${r.accountName} (${r.bankName})` + (r.cooldownHours ? ' — withdrawals are paused for 24 hours' : ''));
      setAccountNumber('');
    } catch (e: any) { showToast(e.message, 'error'); }
    finally { setSaving(false); }
  };

  if (!isTipster) {
    return <p className="px-4 py-10 text-sm text-[#71767b] text-center">Only tipsters can add a payout account.</p>;
  }

  return (
    <div>
      <p className="px-4 py-3 text-xs text-[#71767b] leading-relaxed border-b border-[#1f1f1f]">
        Your earnings are paid to this bank account. We check the account with the bank and use the name the bank returns.
      </p>
      <div className="p-4 space-y-4">
        {saved && (
          <div className="flex items-center gap-3 p-4 bg-[#111] border border-[#1f1f1f] rounded-xl">
            <Building2 className="w-8 h-8 text-[#ef4444] shrink-0" />
            <div className="min-w-0">
              <p className="text-sm font-bold text-white truncate">{saved.accountName}</p>
              <p className="text-xs text-[#71767b]">{saved.bankName} · ••••{String(saved.accountNumber).slice(-4)}</p>
            </div>
          </div>
        )}
        <div>
          <label className="text-xs text-[#71767b] font-semibold mb-1 block">Bank</label>
          <select value={bankCode} onChange={(e) => setBankCode(e.target.value)} disabled={loading}
            className="w-full bg-[#111] border border-[#1f1f1f] rounded-xl px-4 py-2.5 text-sm text-white outline-none">
            <option value="">{loading ? 'Loading banks…' : 'Select your bank'}</option>
            {banks.map((b) => <option key={b.code} value={b.code}>{b.name}</option>)}
          </select>
        </div>
        <div>
          <label className="text-xs text-[#71767b] font-semibold mb-1 block">Account number</label>
          <input value={accountNumber} onChange={(e) => setAccountNumber(e.target.value.replace(/\D/g, '').slice(0, 10))} inputMode="numeric" placeholder="10-digit account number"
            className="w-full bg-[#111] border border-[#1f1f1f] focus:border-[#ef4444]/50 rounded-xl px-4 py-2.5 text-sm text-white placeholder:text-[#71767b] outline-none" />
        </div>
        <button onClick={save} disabled={saving}
          className="w-full py-2.5 bg-[#ef4444] rounded-full text-sm font-bold text-white hover:bg-[#dc2626] disabled:opacity-50 flex items-center justify-center gap-2">
          {saving ? <><Loader2 className="w-4 h-4 animate-spin" />Checking account…</> : 'Verify & save account'}
        </button>
        <div className="flex items-start gap-2 text-xs text-[#71767b]"><ShieldCheck className="w-4 h-4 shrink-0 text-green-400" />Changing your account pauses withdrawals for 24 hours, so nobody can redirect your earnings if your login is ever stolen.</div>
      </div>
    </div>
  );
}
