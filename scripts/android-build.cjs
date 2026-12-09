'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const task = process.argv[2];
if (!['assembleRelease', 'bundleRelease', 'assembleDebug'].includes(task)) {
  throw new Error('Expected assembleRelease, bundleRelease, or assembleDebug');
}
const android = path.resolve(__dirname, '../android');
let command;
let args;
if (process.platform === 'win32') {
  command = process.env.ComSpec || 'cmd.exe';
  args = ['/d', '/s', '/c', `gradlew.bat ${task}`];
} else {
  command = path.join(android, 'gradlew');
  fs.chmodSync(command, fs.statSync(command).mode | 0o111);
  args = [task];
}
const result = spawnSync(command, args, { cwd: android, stdio: 'inherit' });
if (result.error) throw result.error;
process.exit(result.status === null ? 1 : result.status);
