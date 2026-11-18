'use strict';
const https = require('https');

const WEB_API_KEY = process.env.FIREBASE_TOKEN || 'AIzaSyDaegUsnDK9H1D0_r5Hnf-IAaCUqBT-BU4';
const API_FOOTBALL_KEY = process.env.API_FOOTBALL_KEY;
const PROJECT_ID = process.env.FIREBASE_PROJECT_ID || 'sport-x-af95c';
const VERIFY_EMAIL = process.env.VERIFY_EMAIL || 'tipverify@arena.app';
const VERIFY_PASSWORD = process.env.VERIFY_PASSWORD || 'ArenaVerify2026!';
const ADMIN_SECRET = process.env.ADMIN_SECRET || 'arena-admin-2024';

// ── HTTP helper ────────────────────────────────────────────────
function req(options, body) {
  return new Promise((resolve, reject) => {
    const r = https.request(options, res => {
      let d = '';
      res.on('data', c => d += c);
      res.on('end', () => { try { resolve(JSON.parse(d)); } catch { resolve({}); } });
    });
    r.on('error', reject);
    r.setTimeout(10000, () => { r.destroy(); resolve({}); });
    if (body) r.write(typeof body === 'string' ? body : JSON.stringify(body));
    r.end();
  });
}

// ── Firebase Auth ──────────────────────────────────────────────
async function getToken() {
  const body = JSON.stringify({ email: VERIFY_EMAIL, password: VERIFY_PASSWORD, returnSecureToken: true });
  const res = await req({
    hostname: 'identitytoolkit.googleapis.com',
    path: `/v1/accounts:signInWithPassword?key=${WEB_API_KEY}`,
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) }
  }, body);
  if (!res.idToken) throw new Error('Auth failed: ' + JSON.stringify(res));
  return res.idToken;
}

// ── Firestore helpers ──────────────────────────────────────────
const FS = `/v1/projects/${PROJECT_ID}/databases/(default)/documents`;

async function fsList(path, token) {
  const res = await req({
    hostname: 'firestore.googleapis.com',
    path: `${FS}/${path}?pageSize=300`,
    headers: { Authorization: `Bearer ${token}` }
  });
  return res.documents || [];
}

async function fsPatch(path, fields, token) {
  const mask = Object.keys(fields).map(k => `updateMask.fieldPaths=${encodeURIComponent(k)}`).join('&');
  const body = JSON.stringify({ fields });
  return req({
    hostname: 'firestore.googleapis.com',
    path: `${FS}/${path}?${mask}`,
    method: 'PATCH',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) }
  }, body);
}

async function fsAdd(path, fields, token) {
  const body = JSON.stringify({ fields });
  return req({
    hostname: 'firestore.googleapis.com',
    path: `${FS}/${path}`,
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) }
  }, body);
}

// ── Firestore value helpers ────────────────────────────────────
function tv(v) {
  if (v === null || v === undefined) return { nullValue: null };
  if (typeof v === 'boolean') return { booleanValue: v };
  if (typeof v === 'number') return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  if (typeof v === 'string') return { stringValue: v };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(tv) } };
  if (typeof v === 'object') return { mapValue: { fields: Object.fromEntries(Object.entries(v).map(([k, val]) => [k, tv(val)])) } };
  return { stringValue: String(v) };
}

function fv(v) {
  if (!v) return null;
  if ('stringValue' in v) return v.stringValue;
  if ('integerValue' in v) return parseInt(v.integerValue);
  if ('doubleValue' in v) return v.doubleValue;
  if ('booleanValue' in v) return v.booleanValue;
  if ('nullValue' in v) return null;
  if ('arrayValue' in v) return (v.arrayValue.values || []).map(fv);
  if ('mapValue' in v) return Object.fromEntries(Object.entries(v.mapValue.fields || {}).map(([k, val]) => [k, fv(val)]));
  return null;
}

function fromDoc(doc) {
  if (!doc || !doc.fields) return {};
  return Object.fromEntries(Object.entries(doc.fields).map(([k, v]) => [k, fv(v)]));
}

// ── API-Football ───────────────────────────────────────────────
function apiFootball(path) {
  return new Promise(resolve => {
    const r = https.request({
      hostname: 'v3.football.api-sports.io',
      path,
      headers: { 'x-apisports-key': API_FOOTBALL_KEY }
    }, res => {
      let d = '';
      res.on('data', c => d += c);
      res.on('end', () => { try { resolve(JSON.parse(d).response || []); } catch { resolve([]); } });
    });
    r.on('error', () => resolve([]));
    r.setTimeout(9000, () => { r.destroy(); resolve([]); });
    r.end();
  });
}

// ── Team matching ──────────────────────────────────────────────
const ABBR = {
  'bha': 'brighton', 'mci': 'manchester city', 'bur': 'burnley', 'liv': 'liverpool',
  'mun': 'manchester united', 'bou': 'bournemouth', 'bre': 'brentford', 'che': 'chelsea',
  'ars': 'arsenal', 'for': 'nottingham forest', 'tot': 'tottenham', 'new': 'newcastle',
  'eve': 'everton', 'whu': 'west ham', 'avl': 'aston villa', 'wol': 'wolves',
  'cry': 'crystal palace', 'sou': 'southampton', 'lei': 'leicester', 'ful': 'fulham',
  'nfo': 'nottingham forest', 'mcy': 'manchester city', 'forrest': 'nottingham forest',
};

function norm(s) {
  if (!s) return '';
  const lower = s.toLowerCase().trim();
  if (ABBR[lower]) return ABBR[lower];
  return lower.replace(/\bfc\b|\bac\b|\bsc\b|\bcf\b/g, '').replace(/\s+/g, ' ').trim();
}

function teamMatch(a, b) {
  const na = norm(a), nb = norm(b);
  if (!na || !nb) return false;
  if (na === nb || na.includes(nb) || nb.includes(na)) return true;
  const wa = na.split(' ').filter(w => w.length > 2);
  const wb = nb.split(' ').filter(w => w.length > 2);
  return wa.length > 0 && wb.length > 0 && wb.some(w => wa.includes(w));
}

// ── Looking up a match (few API calls: results are cached for the whole run) ──
let dayCache = {};   // 'YYYY-MM-DD' -> fixtures (reset on every run so warm containers never serve stale scores)
let idCache = {};    // fixtureId -> fixture

async function fixturesOn(date) {
  if (!dayCache[date]) {
    dayCache[date] = await apiFootball(`/fixtures?date=${date}`);
    console.log(`  [API] ${date}: ${dayCache[date].length} fixtures`);
  }
  return dayCache[date];
}

async function fixtureById(id) {
  if (!(id in idCache)) {
    const r = await apiFootball(`/fixtures?id=${id}`);
    idCache[id] = r[0] || null;
  }
  return idCache[id];
}

function describe(f) {
  const s = f.fixture && f.fixture.status && f.fixture.status.short;
  const base = {
    fixtureId: f.fixture.id,
    kickoff: f.fixture.date,
    homeScore: (f.goals && f.goals.home) ?? 0,
    awayScore: (f.goals && f.goals.away) ?? 0,
  };
  if (['FT', 'AET', 'PEN'].includes(s)) return Object.assign({ status: 'finished' }, base);
  if (['1H', 'HT', '2H', 'ET', 'BT', 'P', 'LIVE'].includes(s)) {
    return Object.assign({ status: 'live', elapsed: (f.fixture.status && f.fixture.status.elapsed) || 0 }, base);
  }
  if (['CANC', 'PST', 'ABD'].includes(s)) return Object.assign({ status: 'void' }, base);
  return Object.assign({ status: 'scheduled' }, base);
}

async function checkMatch(home, away, fixtureId, kickoff, createdIso) {
  // 1. A saved fixture id is exact and costs one call
  if (fixtureId) {
    const f = await fixtureById(fixtureId);
    if (f) return describe(f);
  }
  // 2. Otherwise look through the few days this tip could belong to
  const anchor = new Date(kickoff || createdIso || Date.now());
  const base = isNaN(anchor.getTime()) ? new Date() : anchor;
  const dates = [];
  for (let i = -1; i <= 3; i++) {
    const d = new Date(base.getTime() + i * 86400000);
    if (d.getTime() <= Date.now() + 86400000) dates.push(d.toISOString().split('T')[0]);
  }
  for (const date of Array.from(new Set(dates))) {
    const list = await fixturesOn(date);
    const f = list.find(x => x && x.teams && teamMatch(x.teams.home && x.teams.home.name, home) && teamMatch(x.teams.away && x.teams.away.name, away));
    if (f) {
      console.log(`  [FOUND] ${f.teams.home.name} vs ${f.teams.away.name} on ${date} (id ${f.fixture.id})`);
      return describe(f);
    }
  }
  return { status: 'not_found' };
}

// ── Evaluate prediction ────────────────────────────────────────
function evaluate(pred, h, a) {
  const p = (pred || '').toLowerCase().trim();
  if (!p) return null;
  if (p === '1' || p === 'home' || p === 'home win') return h > a;
  if (p === 'x' || p === 'draw') return h === a;
  if (p === '2' || p === 'away' || p === 'away win') return a > h;
  if (p === '1x') return h >= a;
  if (p === 'x2') return a >= h;
  if (p === '12') return h !== a;
  if (p === 'gg' || p === 'btts') return h > 0 && a > 0;
  if (p === 'ng') return h === 0 || a === 0;
  const over = p.match(/over\s*([\d.]+)/);
  if (over) return (h + a) > parseFloat(over[1]);
  const under = p.match(/under\s*([\d.]+)/);
  if (under) return (h + a) < parseFloat(under[1]);
  return null;
}

const CLEAR_LIVE = { isLive: false, liveAt: null, elapsed: null, currentHomeScore: null, currentAwayScore: null };

// ── Main ───────────────────────────────────────────────────────
exports.handler = async function(event) {
  const qs = (event && event.queryStringParameters) || {};
  const hdrs = (event && event.headers) || {};
  const secret = qs.secret || hdrs['x-admin-secret'] || '';
  if (secret !== ADMIN_SECRET) {
    return { statusCode: 401, body: 'Unauthorized' };
  }
  dayCache = {}; idCache = {};
  try {
    console.log('🔄 Tip verification started:', new Date().toISOString());
    const token = await getToken();
    console.log('✅ Auth OK');

    let checked = 0, settled = 0;

    const channels = await fsList('channels', token);
    console.log('📡 Channels:', channels.length);

    for (const ch of channels) {
      const chId = ch.name.split('/').pop();
      const chData = fromDoc(ch);
      const chName = chData.name || chId;
      const tipsterId = chData.ownerId || '';

      const tips = await fsList(`channels/${chId}/tips`, token);
      const pending = tips.filter(t => fromDoc(t).status === 'pending');
      if (pending.length) console.log(`Channel "${chName}": ${pending.length} pending`);

      // latest status of every tip, so accuracy includes tips settled in this run
      const finalStatus = {};
      tips.forEach(t => { finalStatus[t.name.split('/').pop()] = fromDoc(t).status; });

      for (const tip of pending) {
        const tipId = tip.name.split('/').pop();
        const tipData = fromDoc(tip);
        const matches = tipData.matches || [];
        if (!matches.length) continue;

        checked++;
        let allSettled = true, anyLost = false, anyWon = false;
        const updated = [];
        const ageDays = tip.createTime ? (Date.now() - new Date(tip.createTime).getTime()) / 86400000 : 0;

        for (const match of matches) {
          const st = match.status || 'pending';

          // already settled: just make sure no stale LIVE flag is left behind
          if (['win', 'lost', 'void'].includes(st)) {
            if (st === 'lost') anyLost = true;
            if (st === 'win') anyWon = true;
            updated.push(match.isLive ? Object.assign({}, match, CLEAR_LIVE) : match);
            continue;
          }

          const home = match.home || '';
          const away = match.away || '';
          const pred = match.prediction || tipData.prediction || '';
          const fId = match.fixtureId || null;
          let kickoff = match.kickoff || '';
          if (!kickoff && /^\d{4}-\d{2}-\d{2}$/.test(match.date || '')) kickoff = match.date + 'T00:00:00Z';

          // not started yet: don't spend an API call
          if (kickoff && new Date(kickoff).getTime() > Date.now() + 10 * 60 * 1000) {
            console.log(`  "${home}" vs "${away}" → kick-off not reached yet`);
            allSettled = false; updated.push(match); continue;
          }
          // never located and old: stop spending API calls on it
          if (!fId && ageDays > 7) {
            console.log(`  "${home}" vs "${away}" → not found after 7 days, no longer searching`);
            allSettled = false; updated.push(match); continue;
          }

          console.log(`  "${home}" vs "${away}" (fixtureId:${fId})`);
          const result = await checkMatch(home, away, fId, kickoff, tip.createTime);
          console.log(`  → ${result.status}`);
          // remember the fixture so every later run is one exact lookup
          const found = result.fixtureId ? { fixtureId: result.fixtureId, kickoff: result.kickoff || kickoff } : {};

          if (result.status === 'not_found') { allSettled = false; updated.push(match); continue; }

          if (result.status === 'scheduled') {
            allSettled = false;
            updated.push(Object.assign({}, match, found, match.isLive ? CLEAR_LIVE : {}));
            continue;
          }

          if (result.status === 'live') {
            allSettled = false;
            updated.push(Object.assign({}, match, found, {
              isLive: true, liveAt: Date.now(), elapsed: result.elapsed,
              currentHomeScore: result.homeScore, currentAwayScore: result.awayScore,
            }));
            continue;
          }

          if (result.status === 'void') {
            updated.push(Object.assign({}, match, found, CLEAR_LIVE, { status: 'void' }));
            continue;
          }

          if (result.status === 'finished') {
            const won = evaluate(pred, result.homeScore, result.awayScore);
            if (won === null) {
              console.log(`  ⚠️ can't evaluate prediction "${pred}"`);
              allSettled = false;
              updated.push(Object.assign({}, match, found, CLEAR_LIVE, { homeScore: result.homeScore, awayScore: result.awayScore }));
              continue;
            }
            const ns = won ? 'win' : 'lost';
            if (won) anyWon = true; else anyLost = true;
            updated.push(Object.assign({}, match, found, CLEAR_LIVE, { status: ns, homeScore: result.homeScore, awayScore: result.awayScore }));
            console.log(`  ✅ ${home} ${result.homeScore}-${result.awayScore} ${away} → ${ns}`);
          }
        }

        if (anyLost) allSettled = true;   // one lost leg loses the whole accumulator
        const tipStatus = allSettled ? (anyLost ? 'lost' : (anyWon ? 'won' : 'void')) : 'pending';
        finalStatus[tipId] = tipStatus;

        if (JSON.stringify(updated) !== JSON.stringify(matches) || tipStatus !== 'pending') {
          await fsPatch(`channels/${chId}/tips/${tipId}`, { matches: tv(updated), status: tv(tipStatus) }, token);
        }

        if (tipStatus !== 'pending') {
          settled++;
          console.log(`📝 Tip ${tipId} → ${tipStatus}`);
          if (tipsterId) {
            await fsAdd('notifications', {
              userId: tv(tipsterId),
              type: tv('tip_result'),
              title: tv(tipStatus === 'won' ? '✅ Tip Won!' : tipStatus === 'lost' ? '❌ Tip Lost' : '↩️ Tip Void'),
              message: tv(`Your tip in "${chName}" → ${tipStatus.toUpperCase()}`),
              read: tv(false),
              createdAt: { timestampValue: new Date().toISOString() },
            }, token);
          }
        }
      }

      // ── Accuracy: computed from every settled tip, so it is always correct ──
      const settledTips = tips
        .map(t => ({ id: t.name.split('/').pop(), created: t.createTime }))
        .map(t => Object.assign({}, t, { status: finalStatus[t.id] }))
        .filter(t => t.status === 'won' || t.status === 'lost')
        .sort((a, b) => new Date(b.created) - new Date(a.created));
      const wonCount = settledTips.filter(t => t.status === 'won').length;
      const lostCount = settledTips.length - wonCount;
      const winRate = settledTips.length ? Math.round((wonCount / settledTips.length) * 100) : 0;
      let streak = 0;
      for (const t of settledTips) { if (t.status === 'won') streak++; else break; }

      const statFields = { winRate: tv(winRate), streak: tv(streak), wonTips: tv(wonCount), lostTips: tv(lostCount) };
      const statsChanged = chData.winRate !== winRate || chData.streak !== streak
        || chData.wonTips !== wonCount || chData.lostTips !== lostCount;
      if (statsChanged) {
        const r1 = await fsPatch(`channels/${chId}`, statFields, token);
        console.log(r1 && r1.error
          ? `  ⚠️ Could not update channel stats: ${r1.error.message}`
          : `  📊 "${chName}" → ${winRate}% (${wonCount}W/${lostCount}L, streak ${streak})`);
        if (tipsterId) {
          const r2 = await fsPatch(`users/${tipsterId}`, statFields, token);
          if (r2 && r2.error) console.log(`  ⚠️ Could not update tipster stats: ${r2.error.message}`);
        }
      }
    }

    console.log(`✅ Done. Checked: ${checked}, Settled: ${settled}`);
    return { statusCode: 200, body: JSON.stringify({ success: true, checked, settled }) };
  } catch (e) {
    console.error('❌ Error:', e.message);
    return { statusCode: 500, body: JSON.stringify({ error: e.message }) };
  }
};
