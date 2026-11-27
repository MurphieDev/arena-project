'use strict';
// Firebase Admin access for the payment functions (tests swap this out with __override).
let override = null;
let cached = null;

function real() {
  const { initializeApp, getApps, cert } = require('firebase-admin/app');
  const { getFirestore, FieldValue, Timestamp } = require('firebase-admin/firestore');
  const { getAuth } = require('firebase-admin/auth');
  const key = (process.env.FIREBASE_PRIVATE_KEY || '').replace(/^"|"$/g, '').replace(/\\n/g, '\n');
  const app = getApps().length ? getApps()[0] : initializeApp({
    credential: cert({
      projectId: process.env.FIREBASE_PROJECT_ID,
      clientEmail: process.env.FIREBASE_CLIENT_EMAIL,
      privateKey: key,
    }),
  });
  return { db: getFirestore(app), FieldValue, Timestamp, verifyIdToken: (t) => getAuth(app).verifyIdToken(t) };
}

exports.getCtx = () => override || (cached = cached || real());
exports.__override = (o) => { override = o; };
