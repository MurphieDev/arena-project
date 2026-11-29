'use strict';
// Open  https://<your-site>/.netlify/functions/health-check?secret=<ADMIN_SECRET>  to see what works.
// It never prints any secret value.
const https = require('https');
const { getCtx, lookupToken, webKey } = require('./_lib/ctx.cjs');
const ps = require('./_lib/paystack.cjs');

function footballStatus() {
  return new Promise((resolve, reject) => {
    const r = https.request({ hostname: 'v3.football.api-sports.io', path: '/status', headers: { 'x-apisports-key': process.env.API_FOOTBALL_KEY || '' } }, (res) => {
      let d = ''; res.on('data', (c) => (d += c));
      res.on('end', () => { try { resolve(JSON.parse(d)); } catch { reject(new Error('unreadable answer')); } });
    });
    r.on('error', reject); r.setTimeout(10000, () => r.destroy(new Error('timed out'))); r.end();
  });
}

exports.handler = async (event) => {
  const secret = ((event && event.queryStringParameters) || {}).secret;
  if (!process.env.ADMIN_SECRET || secret !== process.env.ADMIN_SECRET) return { statusCode: 401, body: 'Unauthorized' };

  const rows = [];
  const add = (name, ok, detail) => rows.push({ name, ok, detail });

  const nodeMajor = parseInt(process.versions.node.split('.')[0], 10);
  add('Server Node version', nodeMajor >= 22, `running Node ${process.versions.node}` + (nodeMajor >= 22 ? '' : ' — needs 22 or newer: set NODE_VERSION to 22 in Netlify, then redeploy'));

  for (const k of ['FIREBASE_PROJECT_ID', 'FIREBASE_CLIENT_EMAIL', 'FIREBASE_PRIVATE_KEY', 'PAYSTACK_SECRET_KEY', 'API_FOOTBALL_KEY', 'ADMIN_SECRET', 'OCR_SPACE_API_KEY']) {
    add(`Setting ${k}`, !!process.env[k], process.env[k] ? 'set' : 'MISSING');
  }
  const wk = webKey();
  add('Setting Firebase web key (FIREBASE_TOKEN)', !!wk, wk ? 'set' : 'MISSING');
  if (wk) {
    try {
      const r = await lookupToken('health-check-not-a-real-token', wk);
      const msg = (r.json && r.json.error && r.json.error.message) || '';
      const ok = r.status === 400 && /INVALID_ID_TOKEN|MISSING_ID_TOKEN|TOKEN_EXPIRED|CREDENTIAL_TOO_OLD/.test(msg);
      add('Login checking (Google accepts your web key)', ok, ok ? 'working' : `unexpected answer: HTTP ${r.status} ${String(msg).slice(0, 80)}`);
    } catch (e) { add('Login checking (Google accepts your web key)', false, e.message); }
  }
  const pk = (process.env.FIREBASE_PRIVATE_KEY || '').replace(/^"|"$/g, '');
  add('Firebase private key format', /BEGIN PRIVATE KEY/.test(pk), /BEGIN PRIVATE KEY/.test(pk) ? 'looks right' : 'does not look like a private key');
  const sk = process.env.PAYSTACK_SECRET_KEY || '';
  add('Paystack mode', sk.startsWith('sk_test_') || sk.startsWith('sk_live_'),
    sk.startsWith('sk_live_') ? 'LIVE — real money moves' : sk.startsWith('sk_test_') ? 'TEST — no real money' : 'key does not look like a Paystack secret key');

  try {
    const { db } = getCtx();
    const snap = await db.collection('channels').limit(1).get();
    add('Firebase Admin → database', true, `connected (read ${snap.size} channel)`);
  } catch (e) { add('Firebase Admin → database', false, String(e.message).slice(0, 140)); }

  try {
    const r = await ps.listBanks();
    add('Paystack reachable with your key', r.ok, r.ok ? `${(r.json.data || []).length} banks loaded` : `HTTP ${r.http}: ${(r.json && r.json.message) || 'failed'}`);
  } catch (e) { add('Paystack reachable with your key', false, e.message); }

  try {
    const j = await footballStatus();
    const sub = j.response && j.response.subscription, req = j.response && j.response.requests;
    const ok = !!sub && sub.active !== false && !(j.errors && Object.keys(j.errors).length);
    add('API-Football', ok, ok ? `plan ${sub.plan}, ${req ? req.current + '/' + req.limit_day : '?'} requests used today` : 'rejected the key (suspended or wrong)');
  } catch (e) { add('API-Football', false, e.message); }

  const all = rows.every((r) => r.ok);
  return {
    statusCode: 200, headers: { 'Content-Type': 'text/plain; charset=utf-8' },
    body: (all ? 'ALL GOOD\n\n' : 'SOMETHING NEEDS ATTENTION\n\n') + rows.map((r) => `${r.ok ? '✅' : '❌'} ${r.name} — ${r.detail}`).join('\n') + '\n',
  };
};
