'use strict';
const https = require('https');
const crypto = require('crypto');

// Thin wrapper over Paystack's REST API. The SECRET key only ever lives in Netlify settings.
function call(method, path, body) {
  return new Promise((resolve, reject) => {
    const key = process.env.PAYSTACK_SECRET_KEY;
    if (!key) return reject(new Error('PAYSTACK_SECRET_KEY is not set'));
    const data = body ? JSON.stringify(body) : null;
    const r = https.request({
      hostname: 'api.paystack.co', path, method,
      headers: Object.assign({ Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
        data ? { 'Content-Length': Buffer.byteLength(data) } : {}),
    }, (res) => {
      let d = '';
      res.on('data', (c) => (d += c));
      res.on('end', () => {
        let json = {};
        try { json = JSON.parse(d); } catch { /* not json */ }
        resolve({ http: res.statusCode, ok: res.statusCode < 300 && json.status === true, json });
      });
    });
    r.on('error', reject);
    r.setTimeout(20000, () => r.destroy(new Error('Paystack timed out')));
    if (data) r.write(data);
    r.end();
  });
}

module.exports = {
  verifyTransaction: (ref) => call('GET', '/transaction/verify/' + encodeURIComponent(ref)),
  listBanks: () => call('GET', '/bank?country=nigeria&currency=NGN&perPage=200'),
  resolveAccount: (acct, bank) => call('GET', `/bank/resolve?account_number=${encodeURIComponent(acct)}&bank_code=${encodeURIComponent(bank)}`),
  createRecipient: (name, acct, bank) => call('POST', '/transferrecipient', { type: 'nuban', name, account_number: acct, bank_code: bank, currency: 'NGN' }),
  initiateTransfer: ({ amountKobo, recipient, reference, reason }) =>
    call('POST', '/transfer', { source: 'balance', amount: amountKobo, recipient, reference, reason }),
  verifyTransfer: (ref) => call('GET', '/transfer/verify/' + encodeURIComponent(ref)),
  // Paystack signs every webhook: HMAC-SHA512 of the raw body with your secret key
  signatureOk(rawBody, signature) {
    const expected = crypto.createHmac('sha512', process.env.PAYSTACK_SECRET_KEY || '').update(rawBody).digest('hex');
    return !!signature && signature.length === expected.length &&
      crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(String(signature)));
  },
};
