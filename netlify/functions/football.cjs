'use strict';
// Football data for the whole site. The browser never sees the API key, and identical requests are shared
// and cached, so a busy match day costs a handful of API calls instead of one per visitor.
// This is also the ONLY place that knows which football provider is used.
const https = require('https');
const { getCtx } = require('./_lib/ctx.cjs');
const { handle, HttpError, authUid } = require('./_lib/http.cjs');

const ALLOWED = new Set(['fixtures', 'fixtures/events', 'fixtures/statistics', 'fixtures/lineups', 'fixtures/headtohead', 'teams', 'teams/statistics', 'players', 'players/squads', 'standings', 'leagues']);
const cache = new Map();      // path -> { at, ttl, body }
const inflight = new Map();   // path -> Promise (so 50 people asking at once cause ONE upstream call)

function ttlFor(path) {
  const base = path.split('?')[0].replace(/^\//, '');
  const q = path.includes('?') ? path.slice(path.indexOf('?') + 1) : '';
  if (base === 'fixtures' && /(^|&)(live|id)=/.test(q)) return 30e3;   // live scores, a single match
  if (base.startsWith('fixtures/')) return 30e3;                          // events, stats, lineups
  if (base === 'fixtures') return 10 * 60e3;                              // a day's list, a team's fixtures
  return 6 * 3600e3;                                                      // teams, players, standings, leagues
}

function upstream(path) {
  return new Promise((resolve, reject) => {
    const r = https.request({ hostname: 'v3.football.api-sports.io', path, headers: { 'x-apisports-key': process.env.API_FOOTBALL_KEY || '' } }, (res) => {
      let d = '';
      res.on('data', (c) => (d += c));
      res.on('end', () => { try { resolve(JSON.parse(d)); } catch { reject(new HttpError(502, 'Football data is unavailable right now')); } });
    });
    r.on('error', () => reject(new HttpError(502, 'Football data is unavailable right now')));
    r.setTimeout(10000, () => r.destroy(new Error('timeout')));
    r.end();
  });
}

exports.handler = handle(async (event) => {
  await authUid(event, getCtx());
  if (!process.env.API_FOOTBALL_KEY) throw new HttpError(503, 'Football data is not set up yet');
  const path = ((event.queryStringParameters || {}).path) || '';
  if (!/^\/[A-Za-z0-9/_?=&,.:\-%]{1,300}$/.test(path)) throw new HttpError(400, 'Bad request');
  const base = path.split('?')[0].replace(/^\//, '');
  if (!ALLOWED.has(base)) throw new HttpError(400, 'That data is not available');

  const hit = cache.get(path);
  if (hit && Date.now() - hit.at < hit.ttl) return hit.body;

  let p = inflight.get(path);
  if (!p) { p = upstream(path).finally(() => inflight.delete(path)); inflight.set(path, p); }
  const body = await p;
  const failed = body && body.errors && (Array.isArray(body.errors) ? body.errors.length : Object.keys(body.errors).length);
  if (cache.size > 500) cache.clear();
  cache.set(path, { at: Date.now(), ttl: failed ? 60e3 : ttlFor(path), body });   // a quota error is only remembered for a minute
  return body;
});
