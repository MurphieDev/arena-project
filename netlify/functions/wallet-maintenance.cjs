'use strict';
// Runs every hour: removes expired paid subscriptions and settles any withdrawal Paystack never confirmed.
const { getCtx } = require('./_lib/ctx.cjs');
const ps = require('./_lib/paystack.cjs');
const money = require('./_lib/money.cjs');

exports.handler = async () => {
  const ctx = getCtx();
  const a = await money.expireSubscriptions(ctx);
  const b = await money.reconcileWithdrawals(ctx, ps);
  console.log('maintenance', JSON.stringify(Object.assign({}, a, b)));
  return { statusCode: 200, body: JSON.stringify(Object.assign({}, a, b)) };
};
