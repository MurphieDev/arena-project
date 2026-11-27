'use strict';
const { getCtx } = require('./_lib/ctx.cjs');
const { handle, HttpError, authUid } = require('./_lib/http.cjs');
const ps = require('./_lib/paystack.cjs');

let cache = { at: 0, banks: [] };

exports.handler = handle(async (event) => {
  await authUid(event, getCtx());
  if (Date.now() - cache.at > 6 * 3600 * 1000 || !cache.banks.length) {
    const r = await ps.listBanks();
    if (!r.ok || !Array.isArray(r.json.data)) throw new HttpError(502, "Couldn't load the bank list — try again");
    cache = { at: Date.now(), banks: r.json.data.map((b) => ({ name: b.name, code: String(b.code) })).sort((a, b) => a.name.localeCompare(b.name)) };
  }
  return { banks: cache.banks };
});
