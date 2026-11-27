'use strict';
const { getCtx } = require('./_lib/ctx.cjs');
const { handle, authUid, parseBody } = require('./_lib/http.cjs');
const ps = require('./_lib/paystack.cjs');
const money = require('./_lib/money.cjs');

exports.handler = handle(async (event) => {
  const ctx = getCtx();
  const uid = await authUid(event, ctx);
  const { bankCode, accountNumber } = parseBody(event);
  return money.savePayout(ctx, ps, { uid, bankCode, accountNumber });
});
