'use strict';
// Settles tips against real results. It runs with server access, so a tipster can never settle their own tip.
const https = require('https');
const { getCtx } = require('./_lib/ctx.cjs');

const API_FOOTBALL_KEY = process.env.API_FOOTBALL_KEY;
const ADMIN_SECRET = process.env.ADMIN_SECRET;
const LATE_GRACE_MS = 5 * 60 * 1000;   // a tip must be posted before kick-off (5 minutes leeway)

function apiFootball(path) {
  return new Promise(resolve => {
    const r = https.request({ hostname: 'v3.football.api-sports.io', path, headers: { 'x-apisports-key': API_FOOTBALL_KEY } }, res => {
      let d = '';
      res.on('data', c => d += c);
      res.on('end', () => { try { resolve(JSON.parse(d).response || []); } catch { resolve([]); } });
    });
    r.on('error', () => resolve([]));
    r.setTimeout(9000, () => { r.destroy(); resolve([]); });
    r.end();
  });
}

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
  const wa = na.split(' ').filter(w => w.length > 2), wb = nb.split(' ').filter(w => w.length > 2);
  return wa.length > 0 && wb.length > 0 && wb.some(w => wa.includes(w));
}

// results are cached for ONE run only (a warm container must never serve old scores)
let dayCache = {};
let idCache = {};
async function fixturesOn(date) {
  if (!dayCache[date]) { dayCache[date] = await apiFootball(`/fixtures?date=${date}`); console.log(`  [API] ${date}: ${dayCache[date].length} fixtures`); }
  return dayCache[date];
}
async function fixtureById(id) {
  if (!(id in idCache)) { const r = await apiFootball(`/fixtures?id=${id}`); idCache[id] = r[0] || null; }
  return idCache[id];
}
function describe(f) {
  const s = f.fixture && f.fixture.status && f.fixture.status.short;
  const base = { fixtureId: f.fixture.id, kickoff: f.fixture.date, homeScore: (f.goals && f.goals.home) ?? 0, awayScore: (f.goals && f.goals.away) ?? 0 };
  if (['FT', 'AET', 'PEN'].includes(s)) return Object.assign({ status: 'finished' }, base);
  if (['1H', 'HT', '2H', 'ET', 'BT', 'P', 'LIVE'].includes(s)) return Object.assign({ status: 'live', elapsed: (f.fixture.status && f.fixture.status.elapsed) || 0 }, base);
  if (['CANC', 'PST', 'ABD'].includes(s)) return Object.assign({ status: 'void' }, base);
  return Object.assign({ status: 'scheduled' }, base);
}

async function checkMatch(home, away, fixtureId, kickoff, createdIso) {
  if (fixtureId) {
    const f = await fixtureById(fixtureId);
    // the id must really be THIS match: a tipster can't point a tip at some other finished game
    if (f && f.teams && teamMatch(f.teams.home && f.teams.home.name, home) && teamMatch(f.teams.away && f.teams.away.name, away)) return describe(f);
  }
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
    if (f) { console.log(`  [FOUND] ${f.teams.home.name} vs ${f.teams.away.name} on ${date} (id ${f.fixture.id})`); return describe(f); }
  }
  return { status: 'not_found' };
}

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

async function processChannel(db, FieldValue, chDoc) {
  const chId = chDoc.id;
  const chData = chDoc.data();
  const chName = chData.name || chId;
  const tipsterId = chData.ownerId || '';
  let checked = 0, settled = 0;

  const tipsSnap = await chDoc.ref.collection('tips').get();
  const tips = tipsSnap.docs.map(d => ({ id: d.id, ref: d.ref, data: d.data(), createdMs: d.createTime ? d.createTime.toMillis() : 0 }));
  const pending = tips.filter(t => t.data.status === 'pending');
  if (pending.length) console.log(`Channel "${chName}": ${pending.length} pending`);

  const finalStatus = {};
  tips.forEach(t => { finalStatus[t.id] = t.data.status; });

  for (const tip of pending) {
    const tipData = tip.data;
    const matches = Array.isArray(tipData.matches) ? tipData.matches : [];
    if (!matches.length) continue;
    checked++;
    let allSettled = true, anyLost = false, anyWon = false;
    const updated = [];
    const createdIso = tip.createdMs ? new Date(tip.createdMs).toISOString() : '';
    const ageDays = tip.createdMs ? (Date.now() - tip.createdMs) / 86400000 : 0;

    for (const match of matches) {
      // Nothing a client wrote about a result is ever trusted (a tipster can write any flag on their own tip).
      // Every leg is worked out again from the real result; the stored status is only a display copy.
      const base = Object.assign({}, match, { status: 'pending' }, CLEAR_LIVE);
      delete base.homeScore; delete base.awayScore; delete base.verified;

      const home = match.home || '', away = match.away || '';
      const pred = match.prediction || tipData.prediction || '';
      const fId = match.fixtureId || null;
      let kickoff = match.kickoff || '';
      if (!kickoff && /^\d{4}-\d{2}-\d{2}$/.test(match.date || '')) kickoff = match.date + 'T00:00:00Z';

      if (kickoff && new Date(kickoff).getTime() > Date.now() + 10 * 60 * 1000) {
        console.log(`  "${home}" vs "${away}" → kick-off not reached yet`);
        allSettled = false; updated.push(base); continue;
      }
      if (!fId && ageDays > 7) {
        console.log(`  "${home}" vs "${away}" → not found after 7 days, no longer searching`);
        allSettled = false; updated.push(base); continue;
      }

      console.log(`  "${home}" vs "${away}" (fixtureId:${fId})`);
      const result = await checkMatch(home, away, fId, kickoff, createdIso);
      console.log(`  → ${result.status}`);
      const found = result.fixtureId ? { fixtureId: result.fixtureId, kickoff: result.kickoff || kickoff } : {};

      if (result.status === 'not_found') { allSettled = false; updated.push(base); continue; }
      if (result.status === 'scheduled') { allSettled = false; updated.push(Object.assign({}, base, found)); continue; }

      // A tip posted after the match started doesn't count (stops "predicting" known results)
      const kickMs = result.kickoff ? new Date(result.kickoff).getTime() : 0;
      if ((result.status === 'live' || result.status === 'finished') && tip.createdMs && kickMs && tip.createdMs > kickMs + LATE_GRACE_MS) {
        console.log('  ↩️ posted after kick-off → void');
        updated.push(Object.assign({}, base, found, { status: 'void', voidReason: 'Posted after kick-off' }));
        continue;
      }

      if (result.status === 'live') {
        allSettled = false;
        updated.push(Object.assign({}, base, found, { isLive: true, liveAt: Date.now(), elapsed: result.elapsed, currentHomeScore: result.homeScore, currentAwayScore: result.awayScore }));
        continue;
      }
      if (result.status === 'void') { updated.push(Object.assign({}, base, found, { status: 'void' })); continue; }

      if (result.status === 'finished') {
        const won = evaluate(pred, result.homeScore, result.awayScore);
        if (won === null) { console.log(`  ⚠️ can't evaluate prediction "${pred}"`); allSettled = false; updated.push(Object.assign({}, base, found)); continue; }
        const ns = won ? 'win' : 'lost';
        if (won) anyWon = true; else anyLost = true;
        updated.push(Object.assign({}, base, found, { status: ns, homeScore: result.homeScore, awayScore: result.awayScore }));
        console.log(`  ✅ ${home} ${result.homeScore}-${result.awayScore} ${away} → ${ns}`);
      }
    }

    if (anyLost) allSettled = true;   // one lost leg loses the whole accumulator
    const tipStatus = allSettled ? (anyLost ? 'lost' : (anyWon ? 'won' : 'void')) : 'pending';
    finalStatus[tip.id] = tipStatus;

    const clean = JSON.parse(JSON.stringify(updated));
    if (JSON.stringify(clean) !== JSON.stringify(matches) || tipStatus !== 'pending') {
      await tip.ref.update({ matches: clean, status: tipStatus });
    }
    if (tipStatus !== 'pending') {
      settled++;
      console.log(`📝 Tip ${tip.id} → ${tipStatus}`);
      if (tipsterId) {
        await db.collection('notifications').add({
          userId: tipsterId, type: 'tip_result',
          title: tipStatus === 'won' ? '✅ Tip Won!' : tipStatus === 'lost' ? '❌ Tip Lost' : '↩️ Tip Void',
          message: `Your tip in "${chName}" → ${tipStatus.toUpperCase()}`,
          read: false, createdAt: FieldValue.serverTimestamp(),
        });
      }
    }
  }

  // Accuracy comes from every settled tip, so it is always correct
  const settledTips = tips.map(t => ({ status: finalStatus[t.id], created: t.createdMs }))
    .filter(t => t.status === 'won' || t.status === 'lost').sort((a, b) => b.created - a.created);
  const wonCount = settledTips.filter(t => t.status === 'won').length;
  const lostCount = settledTips.length - wonCount;
  const winRate = settledTips.length ? Math.round((wonCount / settledTips.length) * 100) : 0;
  let streak = 0;
  for (const t of settledTips) { if (t.status === 'won') streak++; else break; }
  const stats = { winRate, streak, wonTips: wonCount, lostTips: lostCount };
  if (chData.winRate !== winRate || chData.streak !== streak || chData.wonTips !== wonCount || chData.lostTips !== lostCount) {
    await chDoc.ref.set(stats, { merge: true });
    if (tipsterId) await db.collection('users').doc(tipsterId).set(stats, { merge: true });
    console.log(`  📊 "${chName}" → ${winRate}% (${wonCount}W/${lostCount}L, streak ${streak})`);
  }
  return { checked, settled };
}

exports.handler = async function(event) {
  const qs = (event && event.queryStringParameters) || {};
  const hdrs = (event && event.headers) || {};
  const secret = qs.secret || hdrs['x-admin-secret'] || '';
  if (!ADMIN_SECRET || secret !== ADMIN_SECRET) return { statusCode: 401, body: 'Unauthorized' };
  dayCache = {}; idCache = {};
  try {
    console.log('🔄 Tip verification started:', new Date().toISOString());
    const { db, FieldValue } = getCtx();
    let checked = 0, settled = 0;
    const channels = await db.collection('channels').get();
    console.log('📡 Channels:', channels.size);
    for (const chDoc of channels.docs) {
      try { const r = await processChannel(db, FieldValue, chDoc); checked += r.checked; settled += r.settled; }
      catch (e) { console.error(`❌ channel ${chDoc.id} failed:`, e.message); }   // one bad channel must not stop the rest
    }
    console.log(`✅ Done. Checked: ${checked}, Settled: ${settled}`);
    return { statusCode: 200, body: JSON.stringify({ success: true, checked, settled }) };
  } catch (e) {
    console.error('❌ Error:', e.message);
    return { statusCode: 500, body: JSON.stringify({ error: 'Verification failed — see the function log' }) };
  }
};
