import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { dependencyChecks } from '../lib/dependencies.mjs';

test('doctor compares all direct locked versions and checks the local Expo shim', (t) => {
  const workspace = mkdtempSync(join(tmpdir(), 'remilo dependency checks '));
  t.after(() => rmSync(workspace, { recursive: true, force: true }));
  const write = (path, content, mode) => {
    const target = join(workspace, path);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, content, { mode });
  };
  const json = (path, value) => write(path, JSON.stringify(value));
  json('package.json', {
    dependencies: { '@tanstack/react-query': '^5.0.0', expo: '~57.0.0' },
    devDependencies: { vitest: '^5.0.0' },
  });
  json('package-lock.json', {
    packages: {
      'node_modules/@tanstack/react-query': { version: '5.104.1' },
      'node_modules/expo': { version: '57.0.34' },
      'node_modules/vitest': { version: '5.0.3' },
      'node_modules/expo/node_modules/expo-router': { version: '58.1.1' },
    },
  });
  json('node_modules/@tanstack/react-query/package.json', { version: '5.108.9' });
  json('node_modules/expo/package.json', { version: '57.0.34' });
  json('node_modules/vitest/package.json', { version: '5.0.3' });
  write('node_modules/.bin/expo.cmd', '@echo off');
  const checks = (platform) =>
    Object.fromEntries(dependencyChecks(workspace, platform).map((check) => [check.id, check]));
  assert.deepEqual(Object.keys(checks('win32')), [
    'dependency-@tanstack/react-query',
    'dependency-expo',
    'dependency-vitest',
    'expo-command',
  ]);
  const query = checks('win32')['dependency-@tanstack/react-query'];
  assert.equal(query.status, 'error');
  assert.match(query.detail, /5\.108\.9.*5\.104\.1/);
  assert.match(query.remedy, /npm ci/);
  assert.equal(checks('win32')['expo-command'].status, 'ok');
  assert.equal(checks('linux')['expo-command'].status, 'error');
  write('node_modules/.bin/expo', '#!/bin/sh\n', 0o755);
  assert.equal(checks('linux')['expo-command'].status, 'ok');
  json('node_modules/@tanstack/react-query/package.json', { version: '5.104.1' });
  assert.ok(Object.values(checks('win32')).every(({ status }) => status === 'ok'));
});
