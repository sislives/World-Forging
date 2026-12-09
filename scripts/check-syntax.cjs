'use strict';

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { spawnSync } = require('node:child_process');
const root = path.resolve(__dirname, '..');
const files = [path.join(root, 'electron-main.cjs')];

function collect(directory) {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const file = path.join(directory, entry.name);
    if (entry.isDirectory()) collect(file);
    else if (/\.(?:cjs|js)$/.test(entry.name)) files.push(file);
  }
}
collect(path.join(root, 'scripts'));
collect(path.join(root, 'www/js'));
for (const file of files) {
  const result = spawnSync(process.execPath, ['--check', file], { cwd: root, stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status || 1);
}
const html = fs.readFileSync(path.join(root, 'www/index.html'), 'utf8');
let inlineCount = 0;
for (const match of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)) {
  if (/\bsrc\s*=/i.test(match[1])) continue;
  const type = /\btype\s*=\s*["']([^"']+)["']/i.exec(match[1]);
  if (type && !/^(?:text|application)\/javascript$/i.test(type[1])) continue;
  new vm.Script(match[2], { filename: `index.html:inline-${++inlineCount}` });
}
console.log(`Syntax OK (${files.length} JavaScript files, ${inlineCount} inline scripts); no app code executed`);
