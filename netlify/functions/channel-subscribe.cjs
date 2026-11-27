'use strict';
const { getCtx } = require('./_lib/ctx.cjs');
const { handle, authUid, parseBody } = require('./_lib/http.cjs');
const money = require('./_lib/money.cjs');

exports.handler = handle(async (event) => {
  const ctx = getCtx();
  const uid = await authUid(event, ctx);
  const { channelId } = parseBody(event);
  return money.subscribe(ctx, { uid, channelId });
});
