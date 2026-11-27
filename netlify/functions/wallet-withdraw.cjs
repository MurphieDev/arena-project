'use strict';
const { getCtx } = require('./_lib/ctx.cjs');
const { handle, HttpError, authUid, parseBody } = require('./_lib/http.cjs');
const ps = require('./_lib/paystack.cjs');
const money = require('./_lib/money.cjs');

exports.handler = handle(async (event) => {
  const ctx = getCtx();
  const uid = await authUid(event, ctx);
  const { amountNaira } = parseBody(event);
  if (!Number.isInteger(amountNaira) || amountNaira < 1) throw new HttpError(400, 'Enter a whole-naira amount');
  return money.requestWithdrawal(ctx, ps, { uid, amountKobo: amountNaira * 100 });
});
