import { mkdirSync, mkdtempSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { localEvidence, root, WorkflowError } from './tools.mjs';
import { allowedOptions, cli, options } from './lib/cli.mjs';
import { releaseInputs, verifyShared } from './lib/build.mjs';
import { dependencyChecks } from './lib/dependencies.mjs';
import { writeJson } from './lib/files.mjs';
import {
  buildPlayBundle,
  bundletoolSha256,
  bundletoolVersion,
  inspectBundle,
  playSigning,
  playTools,
} from './lib/play-bundle.mjs';

export function playFlags(args) {
  const flags = options(args);
  allowedOptions(flags, ['unsigned', 'packaging-only', 'json', 'help']);
  if (flags['packaging-only'] && !flags.unsigned)
    throw new WorkflowError(
      'ARGUMENT',
      '--packaging-only requires --unsigned. Signed preparation runs all checks.',
    );
  return flags;
}

export async function preparePlay(
  flags,
  directory,
  {
    locked = dependencyChecks,
    inputs = releaseInputs,
    toolsFor = playTools,
    signingFor = playSigning,
    shared = verifyShared,
    build = buildPlayBundle,
    inspect = inspectBundle,
  } = {},
) {
  const unsigned = !!flags.unsigned;
  const packagingOnly = !!flags['packaging-only'];
  const checks = [
    'locked dependencies and tools',
    'signing inputs',
    'shared verification',
    'release bundle build',
    'bundle integrity, signer, and contents',
    'bundle splits and 16 KB configuration',
    'API 34 x86_64 APK set',
    'API 36 arm64-v8a APK set',
  ].map((name) => ({ name, result: 'unchecked' }));
  const report = {
    schemaVersion: 1,
    preparedAt: new Date().toISOString(),
    mode: unsigned ? 'unsigned-packaging' : 'signed-preparation',
    ok: false,
    localBuildReady: false,
    nativeVerification: 'unchecked',
    checks,
    external: [
      'Publisher, public identity, package registration, account and Health apps classification',
      'Support contact and public privacy policy',
      'Play App Signing enrollment and device delivery certificate',
      'Device traffic, offline language switching, alarms, widgets and ARM64 16 KB runtime',
      'A Play-delivered upgrade over a circulated beta',
    ],
  };
  let active;
  const step = async (name, run) => {
    active = checks.find((check) => check.name === name);
    const value = await run();
    active.result = 'passed';
    return value;
  };
  try {
    const { tools, expected } = await step('locked dependencies and tools', async () => {
      const invalid = locked()
        .filter(({ status }) => status !== 'ok')
        .map(({ id }) => id);
      if (invalid.length)
        throw new WorkflowError(
          'PLAY_DEPENDENCIES',
          `Run npm ci with the pinned Node. Failed: ${invalid.join(', ')}.`,
        );
      const { tools, expected, versions } = await inputs();
      report.tools = {
        node: versions.node,
        java: versions.java,
        androidBuildTools: versions.buildTools,
        bundletool: bundletoolVersion,
        bundletoolSha256,
      };
      return { tools: toolsFor(tools), expected };
    });
    const signing = await step('signing inputs', () => signingFor(tools, unsigned, expected));
    if (unsigned) {
      checks.find(({ name }) => name === 'signing inputs').result = 'unchecked';
      checks.find(({ name }) => name === 'signing inputs').detail = 'Unsigned packaging mode';
    }
    if (!packagingOnly)
      report.sharedChecks = await step('shared verification', () => shared({ json: flags.json }));
    const bundle = await step('release bundle build', () =>
      build(tools, directory, {
        unsigned,
        packagingOnly,
        json: flags.json,
      }),
    );
    if (!packagingOnly) report.nativeVerification = 'passed';
    const sets = await inspect(bundle, tools, signing, expected, step);
    report.artifact = {
      ...bundle,
      path: relative(root, bundle.path),
      uploadCertificateSha256: unsigned ? null : signing.bundleSigner,
    };
    report.apkSets = sets.map((set) => ({ ...set, path: relative(root, set.path) }));
    report.ok = true;
    report.localBuildReady = !unsigned;
  } catch (error) {
    if (active) active.result = 'failed';
    const code = error.code ?? 'PLAY_UNEXPECTED';
    // Raw child-process errors can include local paths, signing aliases and credentials.
    // Only workflow messages constructed from known safe inputs enter the report.
    const safeCodes = new Set([
      'PLAY_DEPENDENCIES',
      'BUNDLETOOL',
      'PLAY_SIGNING_MISSING',
      'PLAY_CERTIFICATE',
      'PLAY_VERSION',
      'PLAY_CONTENT',
      'PLAY_ABIS',
      'PLAY_SPLITS',
      'PLAY_BUNDLE_CONFIG',
      'PLAY_LAUNCHER',
      'PLAY_MANIFEST',
      'PLAY_PERMISSIONS',
      'PLAY_LANGUAGE',
      'PLAY_LIBRARY',
      'PLAY_BUNDLE_OUTPUT',
      'PLAY_ZIP_ALIGNMENT',
      'PLAY_APK_SIGNATURE',
      'PLAY_ARTIFACT',
      'PLAY_ARTIFACT_CHANGED',
      'APK_CONFIGURATION',
      'APK_VERSION',
      'APK_PACKAGE',
    ]);
    report.failure = {
      code,
      message:
        code === 'CANCELLED'
          ? 'Play preparation was cancelled.'
          : safeCodes.has(code)
            ? error.message
            : 'The step did not complete. Check required tools or the verification output.',
    };
  }
  return report;
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(import.meta.filename))
  await cli(async () => {
    const flags = playFlags(process.argv.slice(2));
    if (flags.help) {
      console.log(
        'npm run play:prepare -- [--unsigned [--packaging-only]] [--json]\n' +
          'Build and inspect a two-ABI Play bundle without installation or distribution. ' +
          'Default requires approved upload and inspection keys. --unsigned builds unsigned artifacts. ' +
          '--packaging-only skips shared and native verification already run by CI.',
      );
      return;
    }
    const parent = join(localEvidence, 'play');
    mkdirSync(parent, { recursive: true });
    const directory = mkdtempSync(join(parent, 'preflight-'));
    const report = await preparePlay(flags, directory);
    const path = join(directory, 'report.json');
    report.report = relative(root, path);
    writeJson(path, report);
    if (flags.json) console.log(JSON.stringify(report));
    else {
      for (const { name, result } of report.checks) console.log(`${result}: ${name}`);
      if (report.failure) console.error(`${report.failure.code}: ${report.failure.message}`);
      if (report.artifact) console.log(`Bundle: ${report.artifact.path}`);
      console.log(`Report: ${report.report}`);
    }
    if (!report.ok) process.exitCode = report.failure?.code === 'CANCELLED' ? 130 : 1;
  });
