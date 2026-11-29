'use strict';

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

// Every payment endpoint needs a signed-in user: the browser sends its Firebase ID token.
async function authUid(event, ctx) {
  const h = (event && event.headers) || {};
  const m = (h.authorization || h.Authorization || '').match(/^Bearer (.+)$/);
  if (!m) throw new HttpError(401, 'Please sign in first');
  try {
    const decoded = await ctx.verifyIdToken(m[1]);
    return decoded.uid;
  } catch (e) {
    if (e && e.config) throw e;   // a setup problem is a server error, not "please sign in again"
    throw new HttpError(401, 'Your session expired — sign in again');
  }
}

function parseBody(event) {
  try { return JSON.parse((event && event.body) || '{}'); } catch { throw new HttpError(400, 'Bad request'); }
}

// Unexpected server failures: say what kind of problem it is, without leaking any secret
function friendlyServerError(e) {
  const m = String((e && e.message) || '');
  if (/PAYSTACK_SECRET_KEY/.test(m)) return 'Payments are not set up on the server yet (the site owner needs to check the Netlify settings).';
  if (/private key|credential|UNAUTHENTICATED|PERMISSION_DENIED|firebase|invalid_grant|metadata/i.test(m)) return 'The server could not reach the database (the site owner should open the health-check page).';
  return 'Something went wrong — please try again';
}

function handle(fn) {
  return async (event) => {
    const headers = { 'Content-Type': 'application/json' };
    try {
      const result = await fn(event);
      return { statusCode: 200, headers, body: JSON.stringify(result) };
    } catch (e) {
      const status = e.status || 500;
      if (status >= 500) console.error('❌', e);
      return { statusCode: status, headers, body: JSON.stringify({ error: status >= 500 && !e.status ? friendlyServerError(e) : e.message }) };
    }
  };
}

module.exports = { HttpError, authUid, parseBody, handle };
