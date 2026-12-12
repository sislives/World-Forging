'use strict';

// Keep every version label in step with package.json, the only place a version is written by hand.
//   node scripts/sync-version.cjs          stamp the version into the web page and the Android project
//   node scripts/sync-version.cjs --check  fail when any of them is out of step

const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const check = process.argv.includes('--check');

const version = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version;
const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(version);
if (!match) throw new Error(`package.json version must be major.minor.patch, got "${version}"`);
const [major, minor, patch] = match.slice(1).map(Number);
if (minor > 999 || patch > 999) {
  throw new Error('minor and patch must stay below 1000 so the Android version code keeps increasing');
}
// Android only compares this integer when updating an installed app, so it must always grow.
// Published builds used 1..99 (1.0.99 = 99); 1.0.1 continues from 1000001.
const versionCode = major * 1000000 + minor * 1000 + patch;

function read(file) {
  return fs.readFileSync(path.join(root, file), 'utf8');
}

// Returns the content a file should have; `changed` says whether it differs from what is on disk.
function plan(file, transform) {
  const before = read(file);
  const after = transform(before);
  return { file, before, after, changed: before !== after };
}

function stamp(text, buildStamp) {
  let assets = 0;
  let out = text.replace(/(\/?[\w.-]+\.(?:js|css))\?v=[\w.-]+/g, (whole, asset) => {
    assets++;
    return `${asset}?v=${version}`;
  });
  if (assets === 0) throw new Error('index.html has no versioned assets');
  if (buildStamp) out = out.replace(/(<meta name="wf-build" content=")\d+(")/, `$1${buildStamp}$2`);
  if (!/<meta name="wf-build" content="\d+"/.test(out)) throw new Error('index.html has no wf-build meta tag');
  return { text: out, assets };
}

function localStamp() {
  const now = new Date();
  const two = (value) => String(value).padStart(2, '0');
  return `${now.getFullYear()}${two(now.getMonth() + 1)}${two(now.getDate())}${two(now.getHours())}${two(now.getMinutes())}`;
}

const utilLine = /searchParams\.get\('v'\) \|\| '[\w.-]+' : '[\w.-]+';/;
const steps = [
  plan('www/index.html', (text) => {
    const stamped = stamp(text, check ? null : localStamp()).text;
    const label = /(data-action="wf-about" title="[^"]*">)v[\w.-]+ /;
    if (!label.test(stamped)) throw new Error('index.html no longer shows the version in the sidebar');
    return stamped.replace(label, `$1v${version} `);
  }),
  plan('www/js/util.js', (text) => {
    if (!utilLine.test(text)) throw new Error('util.js no longer carries the asset version fallback');
    return text.replace(utilLine, `searchParams.get('v') || '${version}' : '${version}';`);
  }),
  plan('android/app/build.gradle', (text) => text
    .replace(/^([ \t]*)versionCode \d+/m, `$1versionCode ${versionCode}`)
    .replace(/^([ \t]*)versionName "[^"]*"/m, `$1versionName "${version}"`)),
  plan('package-lock.json', (text) => {
    const lock = JSON.parse(text);
    lock.version = version;
    lock.packages[''].version = version;
    return JSON.stringify(lock, null, 2) + '\n';
  })
];

const stale = steps.filter((step) => step.changed);
if (check) {
  if (stale.length) {
    throw new Error(`Version labels are out of step with package.json (${version}): ${stale.map((step) => step.file).join(', ')}. Run "npm run version:sync".`);
  }
  console.log(`Version OK: ${version} everywhere (Android versionCode ${versionCode})`);
} else {
  for (const step of stale) fs.writeFileSync(path.join(root, step.file), step.after);
  const assets = stamp(read('www/index.html'), null).assets;
  console.log(`Version ${version} stamped into ${stale.length ? stale.map((step) => step.file).join(', ') : 'nothing (already in step)'}; ${assets} web assets, Android versionCode ${versionCode}`);
}
