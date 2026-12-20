#!/usr/bin/env node
// Checks every app's libraries (website, server, phone app, kiosk, tablet) for
// newer versions and known security problems, and writes the report that
// Settings → Site Setup → Dependencies shows: server/reports/dependencies.json.
//
//   node server/scripts/check-dependencies.cjs           # check only
//   node server/scripts/check-dependencies.cjs --update  # also apply safe updates
//   node server/scripts/check-dependencies.cjs --update --only=client,server
//
// "Safe" means within the version ranges package.json already allows (npm
// update) plus security fixes that don't need a major upgrade (npm audit fix).
// Expo apps use `npx expo install --fix` so their libraries stay matched to the
// Expo SDK. Major upgrades are listed, never applied here: they need a person
// (or a Claude session) to read the release notes and test.
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const APPS = [
  { id: 'client', name: 'Website', dir: 'client' },
  { id: 'server', name: 'Server (API)', dir: 'server' },
  { id: 'mobile', name: 'Phone app', dir: 'mobile', expo: true },
  { id: 'kiosk', name: 'Kiosk', dir: 'kiosk', expo: true },
  { id: 'tablet', name: 'Tablet', dir: 'tablet', expo: true }
];
const OUT = path.join(ROOT, 'server', 'reports', 'dependencies.json');
const update = process.argv.includes('--update');
// --only=client,server checks/updates just those apps (the others keep their last report).
const only = (process.argv.find((arg) => arg.startsWith('--only=')) || '').slice(7).split(',').filter(Boolean);

function run(cmd, args, cwd, { allowFail = true } = {}) {
  try {
    return execFileSync(cmd, args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 * 1024 * 1024, timeout: 10 * 60 * 1000 });
  } catch (error) {
    // npm outdated / audit exit 1 when they find something; their output is still the answer.
    if (allowFail && error.stdout) return error.stdout;
    if (allowFail) return '';
    throw error;
  }
}
const json = (text, fallback) => {
  try {
    return text ? JSON.parse(text) : fallback;
  } catch {
    return fallback;
  }
};
const major = (version) => Number(String(version || '').replace(/^[^\d]*/, '').split('.')[0]);
const minor = (version) => Number(String(version || '').replace(/^[^\d]*/, '').split('.')[1]);
const parts = (version) => String(version || '').replace(/^[^\d]*/, '').split(/[.-]/).slice(0, 3).map(Number);
// Negative when a is older than b.
function compare(a, b) {
  const [x, y] = [parts(a), parts(b)];
  for (let i = 0; i < 3; i += 1) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) - (y[i] || 0);
  return 0;
}
function kindOf(current, latest) {
  // npm sometimes reports an older "latest" (e.g. Expo's previous SDK); never call a downgrade an update.
  if (!current || !latest || compare(latest, current) <= 0) return 'current';
  if (major(latest) > major(current)) return 'major';
  // Before 1.0, a minor bump (0.81 → 0.86) can break things like a major one.
  if (major(current) === 0 && minor(latest) > minor(current)) return 'major';
  if (minor(latest) > minor(current)) return 'minor';
  return 'patch';
}

// npm audit sometimes "fixes" by going back to an old version (e.g. Expo 52); that isn't a fix.
function fixText(fix, installedVersions) {
  if (fix === true) return 'npm audit fix';
  if (!fix || typeof fix !== 'object') return 'No fix yet';
  const have = installedVersions[fix.name]?.version;
  if (have && compare(fix.version, have) < 0) return 'No fix yet (npm only suggests going back to an older version)';
  return `${fix.name} ${fix.version}${fix.isSemVerMajor ? ' (major upgrade)' : ''}`;
}

function checkApp(app) {
  const cwd = path.join(ROOT, app.dir);
  const pkg = json(fs.existsSync(path.join(cwd, 'package.json')) ? fs.readFileSync(path.join(cwd, 'package.json'), 'utf8') : '', null);
  if (!pkg) return { ...app, missing: true };
  const installed = fs.existsSync(path.join(cwd, 'node_modules'));
  const result = { id: app.id, name: app.name, dir: app.dir, expo: Boolean(app.expo), installed, applied: [], packages: [], vulnerabilities: { total: 0 }, advisories: [] };
  if (!installed) {
    result.note = 'Libraries are not installed on the checking computer (npm install), so versions could not be compared.';
    return result;
  }

  if (update) {
    const before = json(run('npm', ['ls', '--depth=0', '--json'], cwd), {}).dependencies || {};
    if (app.expo) run('npx', ['--yes', 'expo', 'install', '--fix'], cwd);
    else run('npm', ['update', '--save'], cwd);
    run('npm', ['audit', 'fix'], cwd);
    const after = json(run('npm', ['ls', '--depth=0', '--json'], cwd), {}).dependencies || {};
    for (const [name, info] of Object.entries(after)) {
      if (before[name]?.version && info.version && before[name].version !== info.version) result.applied.push({ name, from: before[name].version, to: info.version });
    }
  }

  const direct = { ...(pkg.dependencies || {}), ...(pkg.devDependencies || {}) };
  const installedVersions = json(run('npm', ['ls', '--depth=0', '--json'], cwd), {}).dependencies || {};
  const outdated = json(run('npm', ['outdated', '--json'], cwd), {});
  for (const [name, range] of Object.entries(direct)) {
    // npm lists one entry per dependent when several packages depend on it; use this app's own.
    const entries = [].concat(outdated[name] || []);
    const info = entries.find((entry) => !entry.dependent || entry.dependent === path.basename(cwd) || entry.dependent === pkg.name) || entries[0] || {};
    const current = info.current || installedVersions[name]?.version || '';
    const latest = info.latest && compare(info.latest, current) > 0 ? info.latest : current;
    result.packages.push({
      name, range, dev: Boolean(pkg.devDependencies?.[name]), current, wanted: info.wanted || current, latest,
      update: kindOf(current, latest)
    });
  }
  result.packages.sort((a, b) => ['major', 'minor', 'patch', 'current'].indexOf(a.update) - ['major', 'minor', 'patch', 'current'].indexOf(b.update) || a.name.localeCompare(b.name));

  const audit = json(run('npm', ['audit', '--json'], cwd), {});
  result.vulnerabilities = audit.metadata?.vulnerabilities || { total: 0 };
  result.advisories = Object.values(audit.vulnerabilities || {}).map((entry) => ({
    name: entry.name,
    severity: entry.severity,
    direct: Boolean(entry.isDirect),
    title: (entry.via || []).map((via) => (typeof via === 'object' ? via.title : '')).filter(Boolean)[0] || `Through ${(entry.via || []).filter((via) => typeof via === 'string').join(', ')}`,
    fix: fixText(entry.fixAvailable, installedVersions)
  })).sort((a, b) => ['critical', 'high', 'moderate', 'low', 'info'].indexOf(a.severity) - ['critical', 'high', 'moderate', 'low', 'info'].indexOf(b.severity));
  result.engines = pkg.engines || null;
  return result;
}

const earlier = json(fs.existsSync(OUT) ? fs.readFileSync(OUT, 'utf8') : '', null);
const apps = APPS.map((app) => {
  if (only.length && !only.includes(app.id)) return earlier?.apps?.find((entry) => entry.id === app.id) || { id: app.id, name: app.name, dir: app.dir, installed: false, packages: [], vulnerabilities: { total: 0 }, advisories: [], applied: [] };
  process.stdout.write(`Checking ${app.name}… `);
  const result = checkApp(app);
  const outdatedCount = (result.packages || []).filter((entry) => entry.update !== 'current').length;
  console.log(result.installed === false ? 'not installed' : `${outdatedCount} to update, ${result.vulnerabilities.total || 0} security notices${result.applied?.length ? `, ${result.applied.length} updated` : ''}`);
  return result;
});

const previous = earlier;
const report = {
  checkedAt: new Date().toISOString(),
  checkedWith: { node: process.version, npm: run('npm', ['-v'], ROOT).trim() },
  updated: update,
  apps,
  history: [
    { checkedAt: new Date().toISOString(), updated: update, applied: apps.reduce((sum, app) => sum + (app.applied?.length || 0), 0), vulnerabilities: apps.reduce((sum, app) => sum + (app.vulnerabilities?.total || 0), 0), outdated: apps.reduce((sum, app) => sum + (app.packages || []).filter((entry) => entry.update !== 'current').length, 0) },
    ...((previous?.history) || [])
  ].slice(0, 26)
};
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, `${JSON.stringify(report, null, 2)}\n`);
console.log(`Wrote ${path.relative(ROOT, OUT)}`);
