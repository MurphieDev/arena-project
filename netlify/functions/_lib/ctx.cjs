'use strict';
// Server access to Firebase for the payment, OCR and tip-checking functions (tests swap it out with __override).
//
// NOTE: we deliberately do NOT load `firebase-admin/auth`. Its login-checking library (jwks-rsa 4 / jose 6) is an
// ES module that older Node versions cannot load, which crashed every function. Login tokens are checked by
// Google's own sign-in service instead (see verifyIdToken below). Only the database part is loaded here.
const https = require('https');

let override = null;
let cached = null;

function webKey() { return process.env.FIREBASE_WEB_API_KEY || process.env.FIREBASE_TOKEN || ''; }

// Asks Google's sign-in service about a login token.
function lookupToken(idToken, key) {
  return new Promise((resolve, reject) => {
    const body = JSON.stringify({ idToken });
    const r = https.request({
      hostname: 'identitytoolkit.googleapis.com',
      path: `/v1/accounts:lookup?key=${encodeURIComponent(key)}`,
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) },
    }, (res) => {
      let d = '';
      res.on('data', (c) => (d += c));
      res.on('end', () => { try { resolve({ status: res.statusCode, json: JSON.parse(d) }); } catch { reject(new Error('Google sent an unreadable answer')); } });
    });
    r.on('error', reject);
    r.setTimeout(10000, () => r.destroy(new Error('Google timed out')));
    r.write(body); r.end();
  });
}

function configError(message) { const e = new Error(message); e.config = true; return e; }

// Google checks the signature, the expiry and whether the account is disabled.
async function verifyIdToken(idToken) {
  const key = webKey();
  if (!key) throw configError('Firebase web API key setting is missing');
  const { status, json } = await lookupToken(idToken, key);
  const apiMessage = (json && json.error && json.error.message) || '';
  if (status === 403 || /API key/i.test(apiMessage)) throw configError('Firebase web API key was rejected by Google');
  const user = status === 200 && json.users && json.users[0];
  if (!user || !user.localId) throw new Error('invalid sign-in token');
  if (user.disabled) throw new Error('account disabled');
  return { uid: user.localId, email: user.email || '' };
}

function real() {
  const { initializeApp, getApps, cert } = require('firebase-admin/app');
  const { getFirestore, FieldValue, Timestamp } = require('firebase-admin/firestore');
  const key = (process.env.FIREBASE_PRIVATE_KEY || '').replace(/^"|"$/g, '').replace(/\\n/g, '\n');
  const app = getApps().length ? getApps()[0] : initializeApp({
    credential: cert({
      projectId: process.env.FIREBASE_PROJECT_ID,
      clientEmail: process.env.FIREBASE_CLIENT_EMAIL,
      privateKey: key,
    }),
  });
  return { db: getFirestore(app), FieldValue, Timestamp, verifyIdToken };
}

exports.getCtx = () => override || (cached = cached || real());
exports.__override = (o) => { override = o; };
exports.lookupToken = lookupToken;
exports.verifyIdToken = verifyIdToken;
exports.webKey = webKey;
