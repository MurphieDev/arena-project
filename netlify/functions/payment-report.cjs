'use strict';
// "Payment not showing?" — re-checks the payment with Paystack; if it is real it is credited,
// otherwise a support ticket is created for the admins.
const { getCtx } = require('./_lib/ctx.cjs');
const { handle, authUid, parseBody } = require('./_lib/http.cjs');
const ps = require('./_lib/paystack.cjs');
const money = require('./_lib/money.cjs');

exports.handler = handle(async (event) => {
  const ctx = getCtx();
  const uid = await authUid(event, ctx);
  const { reference, message, type } = parseBody(event);
  return money.reportIssue(ctx, ps, { uid, reference, message, type });
});
