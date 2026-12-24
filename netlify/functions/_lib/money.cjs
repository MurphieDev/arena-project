'use strict';
// All money movement lives here. Every change to a balance happens inside ONE database
// transaction, and every payment/withdrawal has a unique record so nothing can be applied twice.
const { HttpError } = require('./http.cjs');

const DAY = 86400000;
const SUB_DAYS = 30;
const PAYOUT_COOLDOWN_MS = 24 * 3600 * 1000;   // pause withdrawals after the payout account changes
const MIN_FEE_KOBO = 5000;                      // ₦50 floor on the withdrawal fee

const clampPct = (v, d) => { const n = Number(v); return Number.isFinite(n) && n >= 0 && n <= 50 ? n : d; };
const safeId = (s) => String(s).replace(/[\/\s]/g, '_');

// Who does a Paystack payment belong to? Our references look like ARENA_<uid>_<time>
function depositOwner(d) {
  const meta = d && d.metadata && typeof d.metadata === 'object' ? d.metadata.userId : null;
  const m = String((d && d.reference) || '').match(/^ARENA_([A-Za-z0-9]+)_\d+/);
  const fromRef = m ? m[1] : null;
  if (meta && fromRef && meta !== fromRef) return null;
  return meta || fromRef || null;
}

// ───────────── Deposits ─────────────
// What the customer asked to deposit. If Paystack is set to pass its fee to customers, the reported
// `amount` includes that fee; the wallet must only be credited the requested part.
function creditableKobo(d) {
  const paid = Number(d && d.amount);
  const requested = Number(d && d.requested_amount);
  return Number.isFinite(requested) && requested > 0 ? Math.min(requested, paid) : paid;
}

const DEFAULT_MAX_DEPOSIT_NGN = 50000;   // change with platform/pricing.maxDepositNgn

async function creditDeposit(ctx, { uid, reference, amountKobo, source }) {
  const { db, FieldValue } = ctx;
  if (!uid || !reference || !(amountKobo > 0)) throw new HttpError(400, 'Invalid deposit');
  const id = safeId(reference);
  return db.runTransaction(async (tx) => {
    const payRef = db.collection('payments').doc(id);
    const walletRef = db.collection('wallets').doc(uid);
    const [pay, wallet, pricing, user] = await Promise.all([
      tx.get(payRef), tx.get(walletRef), tx.get(db.collection('platform').doc('pricing')), tx.get(db.collection('users').doc(uid)),
    ]);
    const before = wallet.exists ? (wallet.data().balanceKobo || 0) : 0;
    if (pay.exists) return { credited: false, held: pay.data().status === 'held', balanceKobo: before };   // already handled
    const ts = FieldValue.serverTimestamp();

    // A payment above the deposit limit is NOT credited. It is recorded and sent to the admins, who refund it in Paystack.
    const capNgn = pricing.exists && pricing.data().maxDepositNgn != null ? Number(pricing.data().maxDepositNgn) : DEFAULT_MAX_DEPOSIT_NGN;
    if (capNgn > 0 && amountKobo > Math.round(capNgn * 100)) {
      const u = user.exists ? user.data() : {};
      tx.set(payRef, { uid, amountKobo, source, status: 'held', reason: 'over_deposit_limit', createdAt: ts });
      tx.set(db.collection('supportTickets').doc('held_' + id), {
        uid, userName: u.displayName || u.name || '', email: u.email || '', type: 'deposit', reference, paystackStatus: 'success', amountKobo, status: 'open',
        message: `Deposit of ₦${(amountKobo / 100).toLocaleString()} is above the limit of ₦${capNgn.toLocaleString()} and was NOT credited. Refund it in the Paystack dashboard.`,
        createdAt: ts,
      });
      return { credited: false, held: true, balanceKobo: before };
    }

    tx.set(payRef, { uid, amountKobo, source, status: 'credited', createdAt: ts });
    tx.set(walletRef, { balanceKobo: FieldValue.increment(amountKobo), updatedAt: ts }, { merge: true });
    tx.set(db.collection('transactions').doc('dep_' + id), {
      userId: uid, type: 'credit', desc: 'Deposit', amount: amountKobo / 100, status: 'success', reference, createdAt: ts,
    });
    return { credited: true, balanceKobo: before + amountKobo };
  });
}

// ───────────── "Payment not showing?" reports ─────────────
// Re-checks the payment with Paystack. A real payment that was never credited is credited right away
// (safe: each payment can only ever be credited once). Anything else becomes a support ticket for the admins.
async function reportIssue(ctx, ps, { uid, reference, message, type }) {
  const { db, FieldValue } = ctx;
  const text = String(message || '').trim().slice(0, 1000);
  const ref = typeof reference === 'string' ? reference.trim().slice(0, 100) : '';
  if (!ref && !text) throw new HttpError(400, 'Paste your payment reference or tell us what went wrong');

  const mine = await db.collection('supportTickets').where('uid', '==', uid).get();
  const recent = mine.docs.filter((d) => { const c = d.data().createdAt; return c && c.toMillis && Date.now() - c.toMillis() < 86400000; }).length;
  if (recent >= 5) throw new HttpError(429, "You've already sent several reports today. We're looking into them.");

  let paystackStatus = '';
  let amountKobo = null;
  if (ref) {
    let r = null;
    try { r = await ps.verifyTransaction(ref); } catch { r = null; }
    if (r && r.ok && r.json.data) {
      const d = r.json.data;
      paystackStatus = d.status || '';
      amountKobo = d.amount != null ? creditableKobo(d) : null;
      const owner = depositOwner(d);
      if (owner && owner !== uid) throw new HttpError(403, 'That payment belongs to another account');
      if (d.status === 'success' && d.currency === 'NGN' && owner === uid) {
        const res = await creditDeposit(ctx, { uid, reference: d.reference, amountKobo: creditableKobo(d), source: 'report' });
        return { result: res.held ? 'held' : res.credited ? 'credited' : 'already_credited', balanceKobo: res.balanceKobo };
      }
    } else {
      paystackStatus = r && r.http === 404 ? 'not_found' : 'unknown';
    }
  }

  const userDoc = await db.collection('users').doc(uid).get();
  const u = userDoc.exists ? userDoc.data() : {};
  const ticket = db.collection('supportTickets').doc();
  const ts = FieldValue.serverTimestamp();
  const kind = ['deposit', 'withdrawal', 'subscription', 'other'].includes(type) ? type : (ref ? 'deposit' : 'other');
  await ticket.set({
    uid, userName: u.displayName || u.name || '', email: u.email || '', type: kind,
    reference: ref, message: text, paystackStatus, amountKobo, status: 'open', createdAt: ts,
  });
  const admins = await db.collection('users').where('role', '==', 'admin').get();
  for (const a of admins.docs.slice(0, 10)) {
    await db.collection('notifications').add({
      userId: a.id, type: 'support', title: '🛟 New support request',
      message: `${u.displayName || 'A user'}: ${kind}${ref ? ' · ' + ref : ''}${paystackStatus ? ' · Paystack: ' + paystackStatus : ''}`,
      read: false, createdAt: ts,
    });
  }
  return { result: 'reported', ticketId: ticket.id, paystackStatus };
}

// ───────────── Paid channel subscriptions ─────────────
async function subscribe(ctx, { uid, channelId }) {
  const { db, FieldValue, Timestamp } = ctx;
  if (!channelId) throw new HttpError(400, 'Missing channel');
  return db.runTransaction(async (tx) => {
    const chRef = db.collection('channels').doc(channelId);
    const memRef = chRef.collection('members').doc(uid);
    const buyerRef = db.collection('wallets').doc(uid);
    const [ch, mem, buyer, pricing, buyerUser] = await Promise.all([
      tx.get(chRef), tx.get(memRef), tx.get(buyerRef),
      tx.get(db.collection('platform').doc('pricing')), tx.get(db.collection('users').doc(uid)),
    ]);
    if (!ch.exists) throw new HttpError(404, 'Channel not found');
    const c = ch.data();
    if (c.type !== 'paid' || !(Number(c.price) > 0)) throw new HttpError(400, 'This channel is free to join');
    if (!c.ownerId) throw new HttpError(400, 'This channel has no owner');
    if (c.ownerId === uid) throw new HttpError(400, 'You own this channel');

    const priceKobo = Math.round(Number(c.price) * 100);
    const balance = buyer.exists ? (buyer.data().balanceKobo || 0) : 0;
    if (balance < priceKobo) throw new HttpError(402, 'Not enough balance — deposit first');

    const pct = clampPct(pricing.exists ? pricing.data().subscriptionCommissionPercent : undefined, 10);
    const commissionKobo = Math.round(priceKobo * pct / 100);
    const netKobo = priceKobo - commissionKobo;

    const now = Date.now();
    const existing = mem.exists ? mem.data() : null;
    const currentExpiry = existing && existing.expiresAt && existing.expiresAt.toMillis ? existing.expiresAt.toMillis() : 0;
    const start = currentExpiry > now ? currentExpiry : now;          // renewing early adds to the time left
    const expiresAt = Timestamp.fromMillis(start + SUB_DAYS * DAY);
    const ts = FieldValue.serverTimestamp();
    const buyerName = (buyerUser.exists && buyerUser.data().displayName) || 'Someone';

    tx.set(buyerRef, { balanceKobo: FieldValue.increment(-priceKobo), updatedAt: ts }, { merge: true });
    tx.set(db.collection('wallets').doc(c.ownerId), {
      earningsKobo: FieldValue.increment(netKobo), totalEarnedKobo: FieldValue.increment(netKobo), updatedAt: ts,
    }, { merge: true });
    tx.set(db.collection('platform').doc('revenue'), { commissionKobo: FieldValue.increment(commissionKobo), updatedAt: ts }, { merge: true });
    tx.set(memRef, {
      userId: uid, plan: 'paid', expiresAt, amountKobo: priceKobo, lastPaidAt: ts,
      subscribedAt: existing && existing.subscribedAt ? existing.subscribedAt : ts,
    }, { merge: true });
    if (!existing) tx.set(chRef, { subscribers: FieldValue.increment(1) }, { merge: true });

    tx.set(db.collection('transactions').doc(), { userId: uid, type: 'debit', desc: `Subscription: ${c.name || 'channel'}`, amount: priceKobo / 100, status: 'success', createdAt: ts });
    tx.set(db.collection('transactions').doc(), { userId: c.ownerId, type: 'credit', desc: `Subscriber: ${buyerName}`, amount: netKobo / 100, status: 'success', createdAt: ts });
    tx.set(db.collection('platformLedger').doc(), { type: 'commission', channelId, fromUid: uid, amountKobo: commissionKobo, percent: pct, createdAt: ts });
    tx.set(db.collection('notifications').doc(), { userId: c.ownerId, type: 'subscriber', title: '💰 New subscriber', message: `${buyerName} subscribed to ${c.name || 'your channel'}`, read: false, createdAt: ts });
    return { balanceKobo: balance - priceKobo, expiresAt: expiresAt.toMillis() };
  });
}

// ───────────── Payout account ─────────────
async function savePayout(ctx, ps, { uid, bankCode, accountNumber }) {
  const { db, FieldValue } = ctx;
  if (!/^\d{10}$/.test(String(accountNumber || ''))) throw new HttpError(400, 'Account number must be 10 digits');
  if (!/^\d{2,6}$/.test(String(bankCode || ''))) throw new HttpError(400, 'Choose your bank');
  const user = await db.collection('users').doc(uid).get();
  const role = user.exists ? user.data().role : null;
  if (role !== 'tipster' && role !== 'admin') throw new HttpError(403, 'Only tipsters can add a payout account');

  const resolved = await ps.resolveAccount(accountNumber, bankCode);
  if (!resolved.ok || !resolved.json.data || !resolved.json.data.account_name)
    throw new HttpError(400, "Couldn't verify that account — check the bank and account number");
  const accountName = resolved.json.data.account_name;

  const banks = await ps.listBanks();
  const bank = banks.ok && Array.isArray(banks.json.data) ? banks.json.data.find((b) => String(b.code) === String(bankCode)) : null;
  const recipient = await ps.createRecipient(accountName, accountNumber, bankCode);
  if (!recipient.ok || !recipient.json.data) throw new HttpError(502, "Couldn't register that account with Paystack — try again");

  const walletRef = db.collection('wallets').doc(uid);
  const wallet = await walletRef.get();
  const old = wallet.exists ? wallet.data().payout : null;
  const changed = !!old && (old.accountNumber !== accountNumber || String(old.bankCode) !== String(bankCode));
  const payout = {
    bankCode: String(bankCode), bankName: bank ? bank.name : '', accountNumber, accountName,
    recipientCode: recipient.json.data.recipient_code,
  };
  if (changed) payout.changedAt = FieldValue.serverTimestamp();
  else if (old && old.changedAt) payout.changedAt = old.changedAt;
  await walletRef.set({ payout, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
  return { bankName: payout.bankName, accountName, last4: accountNumber.slice(-4), cooldownHours: changed ? 24 : 0 };
}

// ───────────── Withdrawals ─────────────
function newWithdrawalId(uid) {
  const u = String(uid).toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 12);
  return `wd_${u}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;   // Paystack wants 16-50 chars
}

async function closeWithdrawal(ctx, id, outcome, note) {
  const { db, FieldValue } = ctx;
  return db.runTransaction(async (tx) => {
    const wdRef = db.collection('withdrawals').doc(id);
    const wd = await tx.get(wdRef);
    if (!wd.exists) return { changed: false, reason: 'unknown withdrawal' };
    const w = wd.data();
    const allowed = outcome === 'reversed' ? ['processing', 'success'] : outcome === 'rejected' ? ['pending_review'] : ['processing'];
    if (!allowed.includes(w.status)) return { changed: false, reason: 'already ' + w.status };
    const ts = FieldValue.serverTimestamp();
    if (outcome === 'success') {
      tx.set(wdRef, { status: 'success', paidAt: ts, updatedAt: ts }, { merge: true });
      tx.set(db.collection('transactions').doc('wd_' + id), { status: 'success' }, { merge: true });
      tx.set(db.collection('notifications').doc(), { userId: w.uid, type: 'payout', title: '✅ Withdrawal sent', message: `₦${(w.netKobo / 100).toLocaleString()} is on its way to ${w.bank && w.bank.bankName || 'your bank'}`, read: false, createdAt: ts });
    } else {
      tx.set(wdRef, { status: outcome, note: note || '', updatedAt: ts }, { merge: true });
      tx.set(db.collection('wallets').doc(w.uid), { earningsKobo: FieldValue.increment(w.amountKobo), updatedAt: ts }, { merge: true });
      tx.set(db.collection('transactions').doc('wd_' + id), { status: 'failed' }, { merge: true });
      tx.set(db.collection('transactions').doc('wdrefund_' + id), { userId: w.uid, type: 'credit', desc: 'Withdrawal returned to your earnings', amount: w.amountKobo / 100, status: 'success', reference: id, createdAt: ts });
      tx.set(db.collection('notifications').doc(), { userId: w.uid, type: 'payout', title: '↩️ Withdrawal returned', message: outcome === 'rejected' ? `Your withdrawal was not approved${note ? ': ' + note : ''}. The money is back in your earnings.` : 'Your withdrawal could not be completed and the money is back in your earnings.', read: false, createdAt: ts });
    }
    return { changed: true };
  });
}

async function notifyAdmins(ctx, { title, message, type }) {
  const { db, FieldValue } = ctx;
  const admins = await db.collection('users').where('role', '==', 'admin').get();
  const ts = FieldValue.serverTimestamp();
  for (const a of admins.docs.slice(0, 10)) {
    await db.collection('notifications').add({ userId: a.id, type: type || 'admin', title, message, read: false, createdAt: ts });
  }
}

// Asks Paystack to send the money for a withdrawal that is already marked "processing".
async function sendTransfer(ctx, ps, { id, netKobo, feeKobo, recipientCode }) {
  const { db, FieldValue } = ctx;
  let res;
  try {
    res = await ps.initiateTransfer({ amountKobo: netKobo, recipient: recipientCode, reference: id, reason: 'Arena earnings withdrawal' });
  } catch (e) {
    // We can't tell whether Paystack received it, so do NOT refund. The hourly check settles it safely.
    console.error('Transfer call failed, left as processing:', e.message);
    return { id, status: 'processing', netKobo, feeKobo };
  }
  if (!res.ok && res.http >= 400 && res.http < 500) {
    await closeWithdrawal(ctx, id, 'failed', (res.json && res.json.message) || 'Rejected by Paystack');
    throw new HttpError(502, 'The withdrawal could not be started, so the money was returned to the earnings');
  }
  const data = (res.json && res.json.data) || {};
  await db.collection('withdrawals').doc(id).set({ transferCode: data.transfer_code || null, paystackStatus: data.status || null, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
  if (data.status === 'success') await closeWithdrawal(ctx, id, 'success');
  return { id, status: data.status === 'success' ? 'success' : 'processing', netKobo, feeKobo };
}

async function requestWithdrawal(ctx, ps, { uid, amountKobo }) {
  const { db, FieldValue } = ctx;
  if (!Number.isInteger(amountKobo) || amountKobo <= 0) throw new HttpError(400, 'Enter a valid amount');
  const id = newWithdrawalId(uid);
  const prior = await db.collection('withdrawals').where('uid', '==', uid).get();
  const hasBeenPaid = prior.docs.some((d) => d.data().status === 'success');

  const info = await db.runTransaction(async (tx) => {
    const wRef = db.collection('wallets').doc(uid);
    const [w, pricing, user] = await Promise.all([tx.get(wRef), tx.get(db.collection('platform').doc('pricing')), tx.get(db.collection('users').doc(uid))]);
    if (!w.exists) throw new HttpError(400, "You don't have any earnings yet");
    const wd = w.data();
    const payout = wd.payout;
    if (!payout || !payout.recipientCode) throw new HttpError(400, 'Add your payout account first');
    const changedAt = payout.changedAt && payout.changedAt.toMillis ? payout.changedAt.toMillis() : 0;
    if (changedAt && Date.now() - changedAt < PAYOUT_COOLDOWN_MS)
      throw new HttpError(403, 'You changed your payout account recently — withdrawals are paused for 24 hours for your safety');

    const cfg = pricing.exists ? pricing.data() : {};
    const minKobo = Math.round((cfg.minWithdrawalNgn != null ? Number(cfg.minWithdrawalNgn) : 1000) * 100);
    if (amountKobo < minKobo) throw new HttpError(400, `Minimum withdrawal is ₦${(minKobo / 100).toLocaleString()}`);
    if (amountKobo > (wd.earningsKobo || 0)) throw new HttpError(402, 'That is more than your available earnings');

    const pct = clampPct(cfg.payoutProcessingFeePercent, 1.5);
    const feeKobo = Math.max(Math.round(amountKobo * pct / 100), MIN_FEE_KOBO);
    const netKobo = amountKobo - feeKobo;
    if (netKobo <= 0) throw new HttpError(400, 'Amount is too small after fees');

    // Review rules. With no auto-approve limit set (the default) EVERY withdrawal waits for an admin.
    const autoMaxKobo = Math.round(Number(cfg.withdrawalAutoApproveMaxNgn != null ? cfg.withdrawalAutoApproveMaxNgn : 0) * 100);
    let reviewReason = '';
    if (!(autoMaxKobo > 0)) reviewReason = 'review_all';
    else if (!hasBeenPaid) reviewReason = 'first_withdrawal';
    else if (amountKobo > autoMaxKobo) reviewReason = 'over_limit';

    const u = user.exists ? user.data() : {};
    const ts = FieldValue.serverTimestamp();
    tx.set(wRef, { earningsKobo: FieldValue.increment(-amountKobo), updatedAt: ts }, { merge: true });
    tx.set(db.collection('withdrawals').doc(id), {
      uid, userName: u.displayName || u.name || '', amountKobo, feeKobo, netKobo,
      status: reviewReason ? 'pending_review' : 'processing', reviewReason, recipientCode: payout.recipientCode,
      bank: { bankName: payout.bankName, accountName: payout.accountName, last4: String(payout.accountNumber).slice(-4) },
      createdAt: ts, updatedAt: ts,
    });
    tx.set(db.collection('transactions').doc('wd_' + id), { userId: uid, type: 'debit', desc: 'Withdrawal to bank', amount: amountKobo / 100, status: reviewReason ? 'review' : 'pending', reference: id, createdAt: ts });
    return { recipientCode: payout.recipientCode, netKobo, feeKobo, reviewReason, name: u.displayName || u.name || 'A tipster' };
  });

  if (info.reviewReason) {
    try { await notifyAdmins(ctx, { type: 'withdrawal_review', title: '💸 Withdrawal needs review', message: `${info.name} asked to withdraw ₦${(amountKobo / 100).toLocaleString()}` }); } catch (e) { console.error('admin notice failed', e.message); }
    return { id, status: 'pending_review', netKobo: info.netKobo, feeKobo: info.feeKobo };
  }
  return sendTransfer(ctx, ps, { id, netKobo: info.netKobo, feeKobo: info.feeKobo, recipientCode: info.recipientCode });
}

// An admin approves a withdrawal that is waiting for review: only now is Paystack asked to send the money.
async function approveWithdrawal(ctx, ps, { id, adminUid }) {
  const { db, FieldValue } = ctx;
  const info = await db.runTransaction(async (tx) => {
    const ref = db.collection('withdrawals').doc(id);
    const [wd, pricing] = await Promise.all([tx.get(ref), tx.get(db.collection('platform').doc('pricing'))]);
    if (!wd.exists) throw new HttpError(404, 'Withdrawal not found');
    const w = wd.data();
    if (w.status !== 'pending_review') throw new HttpError(409, `This withdrawal is already ${w.status}`);
    const selfOk = pricing.exists && pricing.data().allowSelfWithdrawalApproval === true;
    if (w.uid === adminUid && !selfOk) throw new HttpError(403, 'You cannot approve your own withdrawal. Ask another admin.');
    const ts = FieldValue.serverTimestamp();
    tx.set(ref, { status: 'processing', approvedBy: adminUid, approvedAt: ts, updatedAt: ts }, { merge: true });
    tx.set(db.collection('transactions').doc('wd_' + id), { status: 'pending' }, { merge: true });
    return { netKobo: w.netKobo, feeKobo: w.feeKobo, recipientCode: w.recipientCode };
  });
  return sendTransfer(ctx, ps, { id, ...info });
}

// Settles withdrawals Paystack never told us about (missed webhook, crashed request)
async function reconcileWithdrawals(ctx, ps) {
  const snap = await ctx.db.collection('withdrawals').where('status', '==', 'processing').get();
  let closed = 0;
  for (const d of snap.docs) {
    const w = d.data();
    const age = Date.now() - (w.createdAt && w.createdAt.toMillis ? w.createdAt.toMillis() : 0);
    if (age < 10 * 60000) continue;
    let r;
    try { r = await ps.verifyTransfer(d.id); } catch { continue; }
    if (r.ok) {
      const st = r.json.data && r.json.data.status;
      if (st === 'success') { if ((await closeWithdrawal(ctx, d.id, 'success')).changed) closed++; }
      else if (st === 'failed' || st === 'reversed') { if ((await closeWithdrawal(ctx, d.id, st, 'Paystack: ' + st)).changed) closed++; }
    } else if (r.http === 404 && age > 30 * 60000) {
      if ((await closeWithdrawal(ctx, d.id, 'failed', 'Transfer was never created')).changed) closed++;
    }
  }
  return { withdrawalsClosed: closed };
}

// ───────────── Expire paid subscriptions ─────────────
async function expireSubscriptions(ctx) {
  const { db, FieldValue, Timestamp } = ctx;
  const now = Date.now();
  const channels = await db.collection('channels').where('type', '==', 'paid').get();
  let removed = 0;
  for (const ch of channels.docs) {
    const expired = await ch.ref.collection('members').where('expiresAt', '<', Timestamp.fromMillis(now)).get();
    for (const m of expired.docs) {
      const did = await db.runTransaction(async (tx) => {
        const cur = await tx.get(m.ref);
        const exp = cur.exists && cur.data().expiresAt && cur.data().expiresAt.toMillis ? cur.data().expiresAt.toMillis() : Infinity;
        if (!cur.exists || exp >= now) return false;      // renewed in the meantime
        tx.delete(m.ref);
        tx.set(ch.ref, { subscribers: FieldValue.increment(-1) }, { merge: true });
        return true;
      });
      if (did) removed++;
    }
  }
  return { subscriptionsExpired: removed };
}

// ───────────── Paystack webhook events ─────────────
async function handlePaystackEvent(ctx, evt) {
  const type = evt && evt.event;
  const d = (evt && evt.data) || {};
  if (type === 'charge.success') {
    if (d.status !== 'success' || d.currency !== 'NGN') return { ignored: 'not a successful NGN charge' };
    const uid = depositOwner(d);
    if (!uid) return { ignored: 'not an Arena deposit' };
    return creditDeposit(ctx, { uid, reference: d.reference, amountKobo: creditableKobo(d), source: 'webhook' });
  }
  if (type === 'transfer.success') return closeWithdrawal(ctx, d.reference, 'success');
  if (type === 'transfer.failed') return closeWithdrawal(ctx, d.reference, 'failed', 'Paystack: transfer failed');
  if (type === 'transfer.reversed') return closeWithdrawal(ctx, d.reference, 'reversed', 'Paystack: transfer reversed');
  return { ignored: type || 'unknown event' };
}

module.exports = {
  depositOwner, creditableKobo, creditDeposit, reportIssue, subscribe, savePayout, requestWithdrawal, approveWithdrawal, notifyAdmins, closeWithdrawal,
  reconcileWithdrawals, expireSubscriptions, handlePaystackEvent,
};
