import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { WorkflowError } from '../tools.mjs';
import { betaGradleProperties } from '../lib/build.mjs';
import {
  assertCertificate,
  releaseBundlePath,
  releasePermissions,
  validateBaseApk,
  validateBundleConfig,
  validateLibraries,
  validateNativeResources,
} from '../lib/play-bundle.mjs';
import { playFlags, preparePlay } from '../play-prepare.mjs';

test('Play has no ABI override or beta signing fallback and requires full checks for signed output', () => {
  assert.deepEqual(betaGradleProperties('x86_64', true), [
    '-Premilo.requireSigning=true',
    '-PreactNativeArchitectures=x86_64',
  ]);
  assert.deepEqual(betaGradleProperties('arm64-v8a', false), [
    '-PreactNativeArchitectures=arm64-v8a',
  ]);
  for (const flags of [['--abi', 'x86_64'], ['--packaging-only'], ['--device', 'fixture']])
    assert.throws(() => playFlags(flags), { code: 'ARGUMENT' });
});

test('a bundle has one known artifact path even with spaces in the checkout', (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'remilo play bundles '));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  assert.throws(() => releaseBundlePath(directory), { code: 'PLAY_BUNDLE_OUTPUT' });
  const path = join(directory, 'app-release.aab');
  writeFileSync(path, 'fixture');
  assert.equal(releaseBundlePath(directory), path);
  writeFileSync(join(directory, 'other.aab'), 'extra');
  assert.throws(() => releaseBundlePath(directory), { code: 'PLAY_BUNDLE_OUTPUT' });
});

test('mixed language splits and fallback alignment fail the bundle config check', () => {
  const config = {
    optimizations: {
      splitsConfig: {
        splitDimension: [
          { value: 'ABI' },
          { value: 'SCREEN_DENSITY' },
          { value: 'LANGUAGE', negate: true },
        ],
      },
      uncompressNativeLibraries: { enabled: true, alignment: 'PAGE_ALIGNMENT_16K' },
    },
  };
  validateBundleConfig(config);
  config.optimizations.splitsConfig.splitDimension[2].negate = false;
  assert.throws(() => validateBundleConfig(config), { code: 'PLAY_BUNDLE_CONFIG' });
  config.optimizations.splitsConfig.splitDimension[2].negate = true;
  config.optimizations.uncompressNativeLibraries.alignment = 'PAGE_ALIGNMENT_4K';
  assert.throws(() => validateBundleConfig(config), { code: 'PLAY_BUNDLE_CONFIG' });
});

test('base APK validates identity, launcher, SDK levels, debuggability and exact permissions', () => {
  const badging = [
    "package: name='com.remilo.app' versionCode='5' versionName='0.5.0'",
    "sdkVersion:'34'",
    "targetSdkVersion:'36'",
    "launchable-activity: name='com.remilo.app.MainActivity'",
    ...releasePermissions.map((permission) => {
      const [name, max] = permission.split(':');
      return `uses-permission: name='${name}'${max ? ` maxSdkVersion='${max}'` : ''}`;
    }),
  ].join('\n');
  const expected = { versionCode: 5, versionName: '0.5.0' };
  assert.equal(validateBaseApk(badging, expected, 'x86_64').permissions.length, 13);
  for (const [input, code] of [
    [badging.replace(/name='com\.remilo\.app'/, "name='com.example.app'"), 'APK_PACKAGE'],
    [badging.replace("versionCode='5'", "versionCode='4'"), 'APK_VERSION'],
    [badging.replace("sdkVersion:'34'", "sdkVersion:'33'"), 'APK_CONFIGURATION'],
    [badging + '\napplication-debuggable', 'APK_CONFIGURATION'],
    [badging.replace('MainActivity', 'OtherActivity'), 'PLAY_LAUNCHER'],
    [badging.replace(" maxSdkVersion='32'", ''), 'PLAY_PERMISSIONS'],
    [badging + "\nuses-permission: name='android.permission.CAMERA'", 'PLAY_PERMISSIONS'],
  ])
    assert.throws(() => validateBaseApk(input, expected, 'x86_64'), { code });
});

test('Chinese strings must be localized in the base, and native libraries must match one ABI', () => {
  const keys = [
    'ringing_target_time',
    'ringing_notification_time',
    'widget_name',
    'launcher_quick_add',
    'create_reminder',
  ];
  const messages = Object.fromEntries(
    keys.map((key) => [key, { en: 'English', 'zh-Hans': '简体中文' }]),
  );
  const resources = keys
    .map(
      (key) => `  resource 0x1234 string/l10n_${key}\n   () "English"\n   (b+zh+Hans) "简体中文"\n`,
    )
    .join('');
  validateNativeResources(resources, messages);
  assert.throws(
    () => validateNativeResources(resources.replace('l10n_launcher_quick_add', 'absent'), messages),
    {
      code: 'PLAY_LANGUAGE',
    },
  );
  assert.throws(() => validateNativeResources(resources.replace('(b+zh+Hans)', '(en)'), messages), {
    code: 'PLAY_LANGUAGE',
  });
  for (const abi of ['arm64-v8a', 'x86_64']) {
    const bundle = new Map(
      ['reactnative', 'hermesvm', 'c++_shared'].map((name) => [
        `lib/${abi}/lib${name}.so`,
        'digest',
      ]),
    );
    validateLibraries(bundle, bundle, abi);
    const split = new Map([...bundle].slice(1));
    assert.throws(() => validateLibraries(bundle, split, abi), { code: 'PLAY_LIBRARY' });
    split.set('lib/other/libreactnative.so', 'digest');
    assert.throws(() => validateLibraries(bundle, split, abi), { code: 'PLAY_LIBRARY' });
  }
});

test('certificate check rejects missing, ambiguous or unexpected signing evidence', () => {
  const approved = 'a'.repeat(64);
  assertCertificate(approved, approved, 'Upload');
  for (const actual of ['', 'b'.repeat(64), approved + approved, undefined])
    assert.throws(() => assertCertificate(actual, approved, 'Upload'), {
      code: 'PLAY_CERTIFICATE',
    });
});

const workflow = {
  locked: () => [],
  inputs: () => ({ tools: {}, versions: {} }),
  toolsFor: () => ({}),
  signingFor: (_, unsigned) => ({ bundleSigner: unsigned ? 'unsigned' : 'a'.repeat(64) }),
  shared: () => [],
  build: (_, path) => ({ path: join(path, 'app-release.aab'), sha256: 'fixture' }),
  inspect: () => [],
};

test('cancelled, missing-tool and failed builds never report stale artifacts or private diagnostics', async () => {
  const privateText = 'fixture private path, password and phone serial';
  for (const [hook, code] of [
    ['toolsFor', 'TOOL_MISSING'],
    ['build', 'CANCELLED'],
    ['build', 'PROCESS_FAILED'],
  ]) {
    const report = await preparePlay({ json: true }, 'test path with spaces', {
      ...workflow,
      [hook]: () => {
        throw new WorkflowError(code, privateText);
      },
    });
    assert.equal(report.ok, false);
    assert.equal(report.localBuildReady, false);
    assert.equal(report.artifact, undefined);
    assert.equal(report.failure.code, code);
    assert.equal(JSON.stringify(report).includes(privateText), false);
  }
});

test('unsigned results remain distinct from signed preparation', async () => {
  const report = await preparePlay(
    { unsigned: true, 'packaging-only': true },
    'test path with spaces',
    { ...workflow, shared: () => assert.fail('packaging-only reran shared checks') },
  );
  assert.equal(report.ok, true);
  assert.equal(report.localBuildReady, false);
  assert.equal(report.artifact.uploadCertificateSha256, null);
  assert.equal(report.nativeVerification, 'unchecked');
});

test('failed APK inspection preserves completed checks but never offers the bundle', async () => {
  const completed = [{ command: 'shared tests', result: 'passed' }];
  const report = await preparePlay({ unsigned: true }, 'fixture', {
    ...workflow,
    shared: () => completed,
    inspect: (_, tools, signing, expected, step) =>
      step('API 34 x86_64 APK set', () => {
        throw new WorkflowError('PLAY_MANIFEST', 'Unexpected packaged Android declaration.');
      }),
  });
  assert.equal(report.ok, false);
  assert.equal(report.localBuildReady, false);
  assert.equal(report.artifact, undefined);
  assert.equal(report.failure.code, 'PLAY_MANIFEST');
  assert.deepEqual(report.sharedChecks, completed);
  assert.equal(report.nativeVerification, 'passed');
  assert.deepEqual(
    report.checks.slice(-2).map(({ result }) => result),
    ['failed', 'unchecked'],
  );
});
