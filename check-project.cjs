// check-project.cjs — run from your project folder:   node check-project.cjs
// It tells you which files are missing or still the OLD version, before you spend a deploy finding out.
const fs = require('fs');
const path = require('path');

const root = process.cwd();
const read = (p) => { try { return fs.readFileSync(path.join(root, p), 'utf8'); } catch { return null; } };
function findInSrc(name) {            // find a file by name anywhere under src/
  const out = [];
  const walk = (dir) => {
    let entries = []; try { entries = fs.readdirSync(path.join(root, dir), { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (e.name === 'node_modules') continue;
      const rel = path.join(dir, e.name);
      if (e.isDirectory()) walk(rel); else if (e.name === name) out.push(rel.replace(/\\/g, '/'));
    }
  };
  walk('src'); return out;
}

let problems = 0;
const ok = (m) => console.log('  OK       ' + m);
const bad = (tag, m) => { problems++; console.log(`  ${tag.padEnd(8)} ${m}`); };

// [path (exact), text that proves it is the NEWEST version, text that must NOT be there]
const SERVER = [
  ['netlify/functions/_lib/ctx.cjs', 'lookupToken', "require('firebase-admin/auth')"],
  ['netlify/functions/_lib/http.cjs', 'friendlyServerError'],
  ['netlify/functions/_lib/paystack.cjs', 'signatureOk'],
  ['netlify/functions/_lib/money.cjs', 'approveWithdrawal'],
  ['netlify/functions/wallet-verify-deposit.cjs', 'held:'],
  ['netlify/functions/paystack-webhook.cjs', 'x-paystack-signature'],
  ['netlify/functions/channel-subscribe.cjs', 'subscribe'],
  ['netlify/functions/payout-banks.cjs', 'listBanks'],
  ['netlify/functions/payout-save.cjs', 'savePayout'],
  ['netlify/functions/wallet-withdraw.cjs', 'requestWithdrawal'],
  ['netlify/functions/wallet-maintenance.cjs', 'expireSubscriptions'],
  ['netlify/functions/payment-report.cjs', 'reportIssue'],
  ['netlify/functions/admin-withdrawal.cjs', 'approveWithdrawal'],
  ['netlify/functions/football.cjs', 'ALLOWED'],
  ['netlify/functions/ocr-proxy.cjs', 'authUid'],
  ['netlify/functions/health-check.cjs', 'cloudinaryCheck'],
  ['netlify/functions/trigger-tip-check.cjs', 'LATE_GRACE_MS'],
  ['netlify/functions/check-tips-scheduled.cjs', 'LATE_GRACE_MS'],
  ['netlify.toml', 'wallet-maintenance'],
];
// [file name (found anywhere under src/), text that proves it is the NEWEST version]
const WEB = [
  ['api.ts', 'footballFetch'], ['WalletPage.tsx', 'SupportCard'], ['PredictionsPage.tsx', 'channel-subscribe'],
  ['HomePage.tsx', 'CLOUDINARY_CLOUD'], ['VideoPage.tsx', 'useVideoCards'], ['LivePage.tsx', 'searchMatches'],
  ['Matchdetailpage.tsx', 'footballFetch'], ['PlayerProfilePage.tsx', 'footballFetch'], ['TeamDetailPage.tsx', 'footballFetch'],
  ['BettingSlipModal.tsx', 'footballFetch'], ['CreatePredictionModal.tsx', 'footballFetch'], ['MultiBetModal.tsx', 'footballFetch'],
  ['PayoutAccountPage.tsx', 'payout-save'], ['Header.tsx', 'Shield'], ['MainLayout.tsx', 'SHOW_FEED_PAGE'],
  ['AdminDashboard.tsx', 'WithdrawalReview'], ['SupportQueue.tsx', 'supportTickets'], ['WithdrawalReview.tsx', 'admin-withdrawal'],
  ['useVideoFeed.ts', 'normalizeVideos'], ['useVideoCards.ts', 'useVideoCards'], ['usePostComments.ts', 'usePostComments'],
  ['TikTokVideoReel.tsx', 'TikTokVideoReel'], ['useVideoPlayer.ts', 'useVideoPlayer'], ['feedUtils.ts', 'formatDuration'],
];
const SHOULD_NOT_EXIST = ['netlify/functions/test-firebase.cjs', 'netlify/functions/ocr-proxy.js', 'netlify/functions/check-tips-scheduled.js', 'netlify/functions/trigger-tip-check.js', 'ocr-proxy.js'];

console.log('\nSERVER FILES (these must be at exactly these paths)');
for (const [p, must, mustNot] of SERVER) {
  const t = read(p);
  if (t === null) bad('MISSING', p);
  else if (!t.includes(must)) bad('OLD', `${p}  (an older copy; replace it with the newest one)`);
  else if (mustNot && t.includes(mustNot)) bad('OLD', `${p}  (an older copy; replace it with the newest one)`);
  else ok(p);
}

console.log('\nWEBSITE FILES (found by name anywhere under src/)');
for (const [name, must] of WEB) {
  const hits = findInSrc(name);
  if (hits.length === 0) bad('MISSING', `${name}  (not found anywhere under src/)`);
  else {
    const fresh = hits.filter((h) => (read(h) || '').includes(must));
    if (fresh.length === 0) bad('OLD', `${hits[0]}  (an older copy; replace it with the newest one)`);
    else ok(fresh[0] + (hits.length > 1 ? `   (note: ${hits.length} files share this name; make sure the right one is used)` : ''));
  }
}

console.log('\nOLD FILES THAT SHOULD BE DELETED');
let anyOld = false;
for (const p of SHOULD_NOT_EXIST) if (read(p) !== null) { anyOld = true; bad('DELETE', p); }
if (!anyOld) ok('none left');

console.log('\nPROJECT');
const pkg = read('package.json');
if (!pkg) bad('MISSING', 'package.json  (run this from the project folder)'); else if (!pkg.includes('firebase-admin')) bad('MISSING', 'firebase-admin is not listed in package.json'); else ok('package.json lists firebase-admin');

console.log(problems === 0
  ? '\nALL GOOD. Now run:  npm run build   and if it finishes, push.\n'
  : `\n${problems} PROBLEM${problems === 1 ? '' : 'S'} FOUND. Fix the lines above, run this again, then run:  npm run build\n`);
process.exit(problems ? 1 : 0);
