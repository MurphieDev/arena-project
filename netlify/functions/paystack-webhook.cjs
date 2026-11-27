'use strict';
// Paystack calls this itself (even if the user closed the page mid-payment).
const { getCtx } = require('./_lib/ctx.cjs');
const ps = require('./_lib/paystack.cjs');
const money = require('./_lib/money.cjs');

exports.handler = async (event) => {
  const raw = event.isBase64Encoded ? Buffer.from(event.body || '', 'base64').toString('utf8') : (event.body || '');
  const sig = (event.headers || {})['x-paystack-signature'];
  if (!ps.signatureOk(raw, sig)) return { statusCode: 401, body: 'invalid signature' };
  let evt;
  try { evt = JSON.parse(raw); } catch { return { statusCode: 400, body: 'bad json' }; }
  try {
    const out = await money.handlePaystackEvent(getCtx(), evt);
    console.log('webhook', evt.event, JSON.stringify(out));
    return { statusCode: 200, body: 'ok' };
  } catch (e) {
    console.error('webhook failed', evt && evt.event, e);
    return { statusCode: 500, body: 'retry' };   // Paystack retries; everything here is safe to repeat
  }
};
