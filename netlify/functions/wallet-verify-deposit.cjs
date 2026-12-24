'use strict';
// Called by the browser right after the Paystack popup says "success".
// We never trust the browser: we ask Paystack ourselves, then credit the amount PAYSTACK reports.
const { getCtx } = require('./_lib/ctx.cjs');
const { handle, HttpError, authUid, parseBody } = require('./_lib/http.cjs');
const ps = require('./_lib/paystack.cjs');
const money = require('./_lib/money.cjs');

exports.handler = handle(async (event) => {
  const ctx = getCtx();
  const uid = await authUid(event, ctx);
  const { reference } = parseBody(event);
  if (!reference || typeof reference !== 'string' || reference.length > 100) throw new HttpError(400, 'Missing payment reference');

  const r = await ps.verifyTransaction(reference);
  if (!r.ok || !r.json.data) throw new HttpError(502, "We couldn't confirm the payment with Paystack yet — try again in a moment");
  const d = r.json.data;
  if (d.status !== 'success') throw new HttpError(402, 'This payment was not successful');
  if (d.currency !== 'NGN') throw new HttpError(400, 'Unsupported currency');
  if (money.depositOwner(d) !== uid) throw new HttpError(403, 'This payment belongs to another account');

  const res = await money.creditDeposit(ctx, { uid, reference: d.reference, amountKobo: money.creditableKobo(d), source: 'verify' });
  return { credited: res.credited, held: !!res.held, balanceKobo: res.balanceKobo };
});
