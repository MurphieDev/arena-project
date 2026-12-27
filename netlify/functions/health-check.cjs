'use strict';
// Open  https://<your-site>/.netlify/functions/health-check?secret=<ADMIN_SECRET>  to see what works.
// It never prints any secret value.
const https = require('https');
const { getCtx, lookupToken, webKey } = require('./_lib/ctx.cjs');
const ps = require('./_lib/paystack.cjs');
const crypto = require('crypto');

const b64url = (b) => Buffer.from(b).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

function httpJson({ hostname, path, method = 'GET', headers = {}, body }) {
  return new Promise((resolve, reject) => {
    const r = https.request({ hostname, path, method, headers: Object.assign({}, headers, body ? { 'Content-Length': Buffer.byteLength(body) } : {}) }, (res) => {
      let d = '';
      res.on('data', (c) => (d += c));
      res.on('end', () => { let json = {}; try { json = JSON.parse(d); } catch { /* not json */ } resolve({ status: res.statusCode, json }); });
    });
    r.on('error', reject);
    r.setTimeout(10000, () => r.destroy(new Error('timed out')));
    if (body) r.write(body);
    r.end();
  });
}

// Asks Google, step by step, why a service account might be refused. Prints reasons, never the key itself.
async function serviceAccountCheck(add) {
  const email = process.env.FIREBASE_CLIENT_EMAIL || '';
  const pid = process.env.FIREBASE_PROJECT_ID || '';
  const pem = (process.env.FIREBASE_PRIVATE_KEY || '').replace(/^"|"$/g, '').replace(/\\n/g, '\n');

  const emailProject = (email.match(/@([^.]+)\.iam\.gserviceaccount\.com$/) || [])[1] || '';
  add('Service-account email matches your project', !!emailProject && emailProject === pid,
    emailProject ? `email is for project "${emailProject}", FIREBASE_PROJECT_ID is "${pid}"` : 'FIREBASE_CLIENT_EMAIL does not look like a service-account email');

  let keyObj;
  try {
    keyObj = crypto.createPrivateKey(pem);
    add('Private key text is readable', true, `${keyObj.asymmetricKeyType} key, ${pem.split('\n').filter(Boolean).length} lines`);
  } catch (e) { add('Private key text is readable', false, 'the pasted key is damaged: ' + String(e.message).slice(0, 90)); return; }

  const now = Math.floor(Date.now() / 1000);
  const unsigned = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' })) + '.' + b64url(JSON.stringify({
    iss: email, scope: 'https://www.googleapis.com/auth/datastore', aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600,
  }));
  const jwt = unsigned + '.' + b64url(crypto.createSign('RSA-SHA256').update(unsigned).sign(keyObj));
  const form = `grant_type=${encodeURIComponent('urn:ietf:params:oauth:grant-type:jwt-bearer')}&assertion=${jwt}`;

  let tok;
  try { tok = await httpJson({ hostname: 'oauth2.googleapis.com', path: '/token', method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: form }); }
  catch (e) { add('Google accepts the service-account key', false, e.message); return; }
  if (!tok.json.access_token) {
    add('Google accepts the service-account key', false, `${tok.json.error || 'HTTP ' + tok.status}: ${tok.json.error_description || ''}`.slice(0, 170));
    return;
  }
  add('Google accepts the service-account key', true, 'access token issued');

  try {
    const f = await httpJson({ hostname: 'firestore.googleapis.com', path: `/v1/projects/${encodeURIComponent(pid)}/databases/(default)/documents/channels?pageSize=1`, headers: { Authorization: 'Bearer ' + tok.json.access_token } });
    add('Firestore answers that key', f.status === 200, f.status === 200 ? 'yes' : `HTTP ${f.status}: ${((f.json.error && f.json.error.message) || '').slice(0, 110)}`);
  } catch (e) { add('Firestore answers that key', false, e.message); }
}

function footballStatus() {
  return new Promise((resolve, reject) => {
    const r = https.request({ hostname: 'v3.football.api-sports.io', path: '/status', headers: { 'x-apisports-key': process.env.API_FOOTBALL_KEY || '' } }, (res) => {
      let d = ''; res.on('data', (c) => (d += c));
      res.on('end', () => { try { resolve(JSON.parse(d)); } catch { reject(new Error('unreadable answer')); } });
    });
    r.on('error', reject); r.setTimeout(10000, () => r.destroy(new Error('timed out'))); r.end();
  });
}

// Cloudinary checks the cloud name and the preset BEFORE it looks at the file, so a deliberately empty upload
// shows exactly which of the two is wrong without storing anything.
async function cloudinaryCheck(add) {
  const cloud = process.env.VITE_CLOUDINARY_CLOUD || 'dqkjsrjeh';
  const preset = process.env.VITE_CLOUDINARY_VIDEO_PRESET || 'arena_videos';
  const form = `file=${encodeURIComponent('data:video/mp4;base64,AAAA')}&upload_preset=${encodeURIComponent(preset)}`;
  const label = `Cloudinary video uploads (cloud "${cloud}", preset "${preset}")`;
  try {
    const r = await httpJson({ hostname: 'api.cloudinary.com', path: `/v1_1/${encodeURIComponent(cloud)}/video/upload`, method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: form });
    const msg = (r.json && r.json.error && r.json.error.message) || '';
    const configProblem = /cloud_name|api key|preset|unsigned|whitelist|not found|disabled|invalid cloud/i.test(msg);
    add(label, !configProblem, configProblem ? msg.slice(0, 150) : 'cloud name and preset are accepted');
  } catch (e) { add(label, false, e.message); }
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

  try { await serviceAccountCheck(add); } catch (e) { add('Service-account checks', false, e.message); }

  try {
    const { db } = getCtx();
    const snap = await db.collection('channels').limit(1).get();
    add('Firebase Admin → database', true, `connected (read ${snap.size} channel)`);
  } catch (e) { add('Firebase Admin → database', false, String(e.message).slice(0, 140)); }

  try {
    const r = await ps.listBanks();
    add('Paystack reachable with your key', r.ok, r.ok ? `${(r.json.data || []).length} banks loaded` : `HTTP ${r.http}: ${(r.json && r.json.message) || 'failed'}`);
  } catch (e) { add('Paystack reachable with your key', false, e.message); }

  await cloudinaryCheck(add);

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
