'use strict';
// Admins approve or reject a withdrawal that is waiting for review.
const { getCtx } = require('./_lib/ctx.cjs');
const { handle, HttpError, authUid, parseBody } = require('./_lib/http.cjs');
const ps = require('./_lib/paystack.cjs');
const money = require('./_lib/money.cjs');

exports.handler = handle(async (event) => {
  const ctx = getCtx();
  const uid = await authUid(event, ctx);
  const me = await ctx.db.collection('users').doc(uid).get();
  if (!me.exists || me.data().role !== 'admin') throw new HttpError(403, 'Admins only');
  const { id, action, note } = parseBody(event);
  if (typeof id !== 'string' || !id) throw new HttpError(400, 'Missing withdrawal');
  if (action === 'approve') return money.approveWithdrawal(ctx, ps, { id, adminUid: uid });
  if (action === 'reject') {
    const r = await money.closeWithdrawal(ctx, id, 'rejected', String(note || '').slice(0, 200));
    if (!r.changed) throw new HttpError(409, 'That withdrawal was already handled');
    return { status: 'rejected' };
  }
  throw new HttpError(400, 'Unknown action');
});
