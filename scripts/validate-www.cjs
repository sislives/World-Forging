'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const webRoot = path.join(root, 'www');
const expected = [
  'index.html', 'style.css',
  ...[
    'aiworker', 'analyze-core', 'analyze-worker', 'app', 'askworld',
    'boards', 'calendar', 'collab', 'db', 'epub', 'fileimport', 'graph',
    'i18n', 'i18n-en', 'layout-worker', 'mammoth.min', 'mapgen-core', 'mapgen-worker', 'mapview',
    'markdown', 'mobile', 'namegen', 'outline', 'sample-enrich', 'share', 'snapshot',
    'studio', 'templates', 'types', 'util', 'wiki', 'writing'
  ].map(name => `js/${name}.js`),
  'js/vendor/three-0.160.1.min.js', 'js/vendor/three-LICENSE.txt'
].sort();
const allowedDirectories = new Set(['js', 'js/vendor']);
assert(fs.lstatSync(webRoot).isDirectory() && !fs.lstatSync(webRoot).isSymbolicLink(),
  'www must be a regular directory');

function walk(directory, prefix = '') {
  const files = [];
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const relative = prefix + entry.name;
    const absolute = path.join(directory, entry.name);
    const stat = fs.lstatSync(absolute);
    assert(!stat.isSymbolicLink(), `Links are not allowed: ${relative}`);
    if (stat.isDirectory()) {
      assert(allowedDirectories.has(relative), `Unexpected www directory: ${relative}`);
      files.push(...walk(absolute, relative + '/'));
    } else {
      assert(stat.isFile(), `Non-file entry: ${relative}`);
      files.push(relative);
    }
  }
  return files;
}

assert.deepEqual(walk(webRoot).sort(), expected, 'www must match the exact release whitelist');
const manifest = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
assert.deepEqual(manifest.build.files, ['electron-main.cjs', 'package.json']);
assert.equal(manifest.build.extraResources.length, 4);
const [web, icons] = manifest.build.extraResources;
assert.equal(web.from, 'www');
assert.equal(web.to, 'www');
assert.deepEqual([...web.filter].sort(), expected, 'Desktop resources must use the same whitelist');
assert.equal(icons.from, 'build-resources');
assert.equal(icons.to, 'build-resources');
assert.deepEqual([...icons.filter].sort(), ['worldforge-1024.png', 'worldforge.ico']);
for (const icon of icons.filter) assert(fs.statSync(path.join(root, icons.from, icon)).isFile());
assert(!Object.hasOwn(manifest.build, 'electronDist'), 'Do not hard-code electronDist');
assert(!Object.hasOwn(manifest.build, 'extraMetadata'), 'Use the root package metadata');
assert(!manifest.dependencies || Object.keys(manifest.dependencies).length === 0,
  'Build tools, including Capacitor, must stay in devDependencies');
for (const name of ['@capacitor/android', '@capacitor/cli', '@capacitor/core', 'electron', 'electron-builder']) {
  assert(/^\d+\.\d+\.\d+$/.test(manifest.devDependencies[name]), `Dependency must be pinned: ${name}`);
}
const html = fs.readFileSync(path.join(webRoot, 'index.html'), 'utf8');
for (const match of html.matchAll(/\b(?:src|href)\s*=\s*["']([^"']+)["']/gi)) {
  const reference = match[1];
  if (/^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/i.test(reference)) continue;
  const local = decodeURIComponent(reference.split(/[?#]/)[0]).replace(/^\.\//, '');
  if (local) assert(expected.includes(local), `HTML resource is outside the whitelist: ${local}`);
}
assert(!fs.readFileSync(path.join(webRoot, 'js/app.js'), 'utf8').includes('test.html'),
  'Remove the test panel menu from the release copy');
console.log(`www whitelist OK (${expected.length} files); desktop resources and pinned dependencies OK`);
