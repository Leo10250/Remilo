import { Buffer } from 'node:buffer';
import { copyFileSync, existsSync, readdirSync, rmSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { root, localEvidence, checked, execute, WorkflowError } from '../tools.mjs';
import { fileHash, readJson, writeJson } from './files.mjs';
import { parseBadging, requireFiles, validateApk } from './android-tools.mjs';
import { runAlignedGradle, nativeReleaseChecks } from './build.mjs';
import { inspectPlayManifest } from './play-manifest.mjs';

export const bundletoolVersion = '1.18.3';
export const bundletoolSha256 = 'a099cfa1543f55593bc2ed16a70a7c67fe54b1747bb7301f37fdfd6d91028e29';
const bundleName = 'app-release.aab';
const devices = [
  { sdkVersion: 34, supportedAbis: ['x86_64'], supportedLocales: ['en-US'], screenDensity: 320 },
  { sdkVersion: 36, supportedAbis: ['arm64-v8a'], supportedLocales: ['en-US'], screenDensity: 480 },
];
const samples = [
  'ringing_target_time',
  'ringing_notification_time',
  'widget_name',
  'launcher_quick_add',
  'create_reminder',
];
const requiredLibraries = ['libreactnative.so', 'libhermesvm.so', 'libc++_shared.so'];
export const releasePermissions = [
  'android.permission.ACCESS_NETWORK_STATE',
  'android.permission.FOREGROUND_SERVICE',
  'android.permission.FOREGROUND_SERVICE_SYSTEM_EXEMPTED',
  'android.permission.INTERNET',
  'android.permission.POST_NOTIFICATIONS',
  'android.permission.READ_EXTERNAL_STORAGE:32',
  'android.permission.RECEIVE_BOOT_COMPLETED',
  'android.permission.SCHEDULE_EXACT_ALARM',
  'android.permission.USE_FULL_SCREEN_INTENT',
  'android.permission.VIBRATE',
  'android.permission.WAKE_LOCK',
  'android.permission.WRITE_EXTERNAL_STORAGE:32',
  'com.remilo.app.DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION',
];

export function playTools(tools) {
  requireFiles(tools, ['java', 'aapt', 'aapt2', 'signer', 'zipalign']);
  const bundletool =
    process.env.REMILO_BUNDLETOOL_JAR ||
    join(localEvidence, `bundletool-all-${bundletoolVersion}.jar`);
  if (!existsSync(bundletool) || fileHash(bundletool) !== bundletoolSha256)
    throw new WorkflowError(
      'BUNDLETOOL',
      `Provide the checksum-pinned bundletool ${bundletoolVersion} JAR. See verification guidance.`,
    );
  const tool = (...args) =>
    checked(tools.java, ['-jar', bundletool, ...args], {
      env: tools.env,
      timeout: 300_000,
    });
  const helper = async (command, ...args) => {
    const result = await execute(
      tools.java,
      [
        '-Dfile.encoding=UTF-8',
        '-cp',
        bundletool,
        join(root, 'scripts/lib/PlayArtifacts.java'),
        command,
        ...args,
      ],
      { env: tools.env, timeout: 300_000 },
    );
    if (result.status !== 0) {
      const message =
        command === 'archive'
          ? result.stderr.trim()
          : 'Check the private signing configuration and local tools.';
      throw new WorkflowError('PLAY_ARTIFACT', message || 'Artifact inspection failed.');
    }
    return result.stdout;
  };
  return { ...tools, tool, helper };
}

export function assertCertificate(value, expected, purpose) {
  if (!/^[0-9a-f]{64}$/.test(expected ?? '') || value !== expected)
    throw new WorkflowError(
      'PLAY_CERTIFICATE',
      `${purpose} certificate differs from the approved SHA-256 fingerprint.`,
    );
}

export async function playSigning(tools, unsigned, expected) {
  if (unsigned) return { bundleSigner: 'unsigned', inspectionSigner: null };
  const upload = join(root, 'android/play-upload.properties');
  const inspection = join(root, 'android/play-inspection.properties');
  const decisions = readJson(join(localEvidence, 'play-signing.json'));
  if (!existsSync(upload) || !existsSync(inspection) || !decisions)
    throw new WorkflowError(
      'PLAY_SIGNING_MISSING',
      'Provide approved Play upload and inspection signing inputs. See verification guidance.',
    );
  const publishedCodes = [decisions.highestCirculatedBetaCode, decisions.highestUploadedPlayCode];
  if (
    publishedCodes.some(
      (code) => !Number.isInteger(code) || code < 0 || code >= expected.versionCode,
    )
  )
    throw new WorkflowError(
      'PLAY_VERSION',
      'The candidate version code must exceed both confirmed beta and Play version histories.',
    );
  assertCertificate(
    decisions.playDeliveryCertificateSha256,
    decisions.betaCertificateSha256,
    'Play delivery continuity',
  );
  const bundleSigner = (await tools.helper('signer', upload, join(root, 'android/app'))).trim();
  assertCertificate(bundleSigner, decisions.uploadCertificateSha256, 'Upload');
  const inspectionSigner = (await tools.helper('signer', inspection, join(root, 'android'))).trim();
  assertCertificate(inspectionSigner, decisions.inspectionCertificateSha256, 'Inspection APK');
  return { bundleSigner, inspectionSigner, inspection };
}

export function releaseBundlePath(directory) {
  const outputs = existsSync(directory)
    ? readdirSync(directory).filter((name) => name.endsWith('.aab'))
    : [];
  if (outputs.length !== 1 || outputs[0] !== bundleName)
    throw new WorkflowError(
      'PLAY_BUNDLE_OUTPUT',
      'Expected exactly one fresh app-release.aab from Gradle.',
    );
  return join(directory, bundleName);
}

export async function buildPlayBundle(tools, directory, { unsigned, packagingOnly, json }) {
  const output = join(root, 'android/app/build/outputs/bundle/release');
  rmSync(join(output, bundleName), { force: true });
  const composeAlignment = await runAlignedGradle(
    tools,
    [...(packagingOnly ? [] : nativeReleaseChecks), ':app:bundleRelease'],
    [`-Premilo.playMode=${unsigned ? 'unsigned' : 'signed'}`],
    { json, quiet: !unsigned },
  );
  const path = join(directory, bundleName);
  copyFileSync(releaseBundlePath(output), path);
  return { path, sha256: fileHash(path), composeAlignment };
}

export function validateBundleConfig({ optimizations } = {}) {
  const dimensions = new Map(
    optimizations?.splitsConfig?.splitDimension?.map(({ value, negate }) => [
      value,
      negate !== true,
    ]),
  );
  if (
    dimensions.get('LANGUAGE') !== false ||
    dimensions.get('ABI') === false ||
    dimensions.get('SCREEN_DENSITY') === false ||
    optimizations?.uncompressNativeLibraries?.enabled !== true ||
    optimizations?.uncompressNativeLibraries?.alignment !== 'PAGE_ALIGNMENT_16K'
  )
    throw new WorkflowError(
      'PLAY_BUNDLE_CONFIG',
      'Expected ABI and density splits, both languages in base, and PAGE_ALIGNMENT_16K.',
    );
}

export function validateBaseApk(badging, expected, abi) {
  const apk = parseBadging(badging);
  validateApk({ ...apk, abis: [abi], bundledJs: true }, abi, expected, false);
  if (apk.launcher !== 'com.remilo.app.MainActivity')
    throw new WorkflowError('PLAY_LAUNCHER', 'Unexpected release launcher.');
  const permissions = [
    ...badging.matchAll(
      /^uses-permission(?:-sdk-23)?: name='([^']+)'(?: maxSdkVersion='(\d+)')?/gm,
    ),
  ]
    .map((match) => (match[2] ? `${match[1]}:${match[2]}` : match[1]))
    .sort();
  const missing = releasePermissions.filter((permission) => !permissions.includes(permission));
  const added = permissions.filter((permission) => !releasePermissions.includes(permission));
  if (missing.length || added.length || permissions.length !== releasePermissions.length)
    throw new WorkflowError(
      'PLAY_PERMISSIONS',
      `Release permissions differ from inventory. Added: ${added.join(', ') || 'none'}. Missing: ${missing.join(', ') || 'none'}.`,
    );
  return { ...apk, permissions };
}

export function validateNativeResources(output, messages) {
  for (const key of samples) {
    const section = output
      .split(/(?:^|\r?\n)[ \t]*resource /)
      .find(
        (entry) =>
          /^\S+ (?:\S+:)?string\//.test(entry) &&
          entry.split(/\r?\n/, 1)[0].endsWith(`string/l10n_${key}`),
      );
    const expected = messages[key];
    // Both sampled formatted messages have one string argument, the displayed alarm time.
    const english = expected.en.replace('{time}', '%1$s');
    const chinese = expected['zh-Hans'].replace('{time}', '%1$s');
    if (
      !section?.split(/\r?\n/).some((line) => line.trim() === `() "${english}"`) ||
      !section.split(/\r?\n/).some((line) => line.trim() === `(b+zh+Hans) "${chinese}"`)
    )
      throw new WorkflowError(
        'PLAY_LANGUAGE',
        `Base APK is missing the expected English or Simplified Chinese resource: l10n_${key}.`,
      );
  }
}

export function validateLibraries(bundleLibraries, apkLibraries, abi) {
  const prefix = `lib/${abi}/`;
  const expected = new Map([...bundleLibraries].filter(([path]) => path.startsWith(prefix)));
  for (const name of requiredLibraries)
    if (!expected.has(prefix + name))
      throw new WorkflowError('PLAY_LIBRARY', `Bundle is missing ${prefix}${name}.`);
  for (const [path, hash] of apkLibraries)
    if (expected.get(path) !== hash)
      throw new WorkflowError(
        'PLAY_LIBRARY',
        `Unexpected or different generated APK library: ${path}.`,
      );
  for (const path of expected.keys())
    if (!apkLibraries.has(path))
      throw new WorkflowError('PLAY_LIBRARY', `Generated APK set is missing ${path}.`);
}

function archiveDetails(output, prefix = '') {
  const files = new Set();
  const libraries = new Map();
  for (const line of output.trimEnd().split(/\r?\n/)) {
    const [kind, entry, digest] = line.split('\t');
    if (kind === 'file') files.add(entry);
    if (kind === 'library') libraries.set(entry.slice(prefix.length), digest);
  }
  return { files, libraries };
}

export async function inspectBundle(bundle, tools, signing, expected, step) {
  const bundleArg = `--bundle=${bundle.path}`;
  const { messages } = readJson(join(root, 'localization/catalog.json'));
  const js = messages.ui_export_backup_privacy;
  const inspectArchive = async (path, signer, prefix) =>
    archiveDetails(
      await tools.helper(
        'archive',
        path,
        signer,
        Buffer.from(js.en).toString('base64'),
        Buffer.from(js['zh-Hans']).toString('base64'),
      ),
      prefix,
    );
  const archive = await step('bundle integrity, signer, and contents', async () => {
    await tools.tool('validate', bundleArg);
    const archive = await inspectArchive(bundle.path, signing.bundleSigner, 'base/');
    for (const entry of [
      'base/assets/index.android.bundle',
      'base/manifest/AndroidManifest.xml',
      'base/resources.pb',
      'base/dex/classes.dex',
    ])
      if (!archive.files.has(entry))
        throw new WorkflowError('PLAY_CONTENT', `Bundle is missing ${entry}.`);
    if (
      [...archive.files].some(
        (entry) => /\/manifest\/AndroidManifest\.xml$/.test(entry) && !entry.startsWith('base/'),
      )
    )
      throw new WorkflowError('PLAY_CONTENT', 'Unexpected additional bundle module.');
    const abis = new Set([...archive.libraries.keys()].map((path) => path.split('/')[1]));
    if (abis.size !== devices.length || devices.some(({ supportedAbis: [abi] }) => !abis.has(abi)))
      throw new WorkflowError('PLAY_ABIS', 'Bundle does not contain exactly arm64-v8a and x86_64.');
    return archive;
  });
  await step('bundle splits and 16 KB configuration', async () => {
    const result = await tools.tool('dump', 'config', bundleArg);
    validateBundleConfig(JSON.parse(result.stdout));
  });
  const sets = [];
  for (const device of devices) {
    const abi = device.supportedAbis[0];
    sets.push(
      await step(`API ${device.sdkVersion} ${abi} APK set`, async () => {
        const directory = join(dirname(bundle.path), abi);
        const spec = join(directory, 'device.json');
        const path = join(directory, 'device.apks');
        const extracted = join(directory, 'apks');
        writeJson(spec, device);
        await tools.helper(
          'apks',
          bundle.path,
          spec,
          path,
          ...(signing.inspection ? [signing.inspection] : []),
        );
        await tools.tool(
          'extract-apks',
          `--apks=${path}`,
          `--device-spec=${spec}`,
          `--output-dir=${extracted}`,
        );
        const names = readdirSync(extracted)
          .filter((name) => name.endsWith('.apk'))
          .sort();
        const density = device.screenDensity === 320 ? 'xhdpi' : 'xxhdpi';
        const expectedNames = [
          `base-${abi.replaceAll('-', '_')}.apk`,
          `base-${density}.apk`,
          'base-master.apk',
        ].sort();
        if (JSON.stringify(names) !== JSON.stringify(expectedNames))
          throw new WorkflowError('PLAY_SPLITS', `Expected only base, ${abi} and ${density} APKs.`);
        const libraries = new Map();
        let metadata;
        for (const name of names) {
          const apk = join(extracted, name);
          const { files, libraries: native } = await inspectArchive(apk, 'apk');
          for (const [library, hash] of native) {
            if (libraries.has(library))
              throw new WorkflowError('PLAY_LIBRARY', `Duplicate library in set: ${library}.`);
            libraries.set(library, hash);
          }
          const aligned = await execute(tools.zipalign, ['-c', '-P', '16', '4', apk], {
            env: tools.env,
          });
          if (aligned.status !== 0) {
            const details = await execute(tools.zipalign, ['-c', '-v', '-P', '16', '4', apk], {
              env: tools.env,
            });
            const offenders = details.stdout
              .split(/\r?\n/)
              .filter((line) => /BAD|FAILED/.test(line));
            throw new WorkflowError(
              'PLAY_ZIP_ALIGNMENT',
              `16 KB APK ZIP alignment failed for ${abi}/${name}. ${offenders.join(' ')}`,
            );
          }
          const signature = await execute(
            tools.java,
            ['-jar', tools.signer, 'verify', '--print-certs', apk],
            { env: tools.env },
          );
          if (signing.inspectionSigner) {
            const fingerprints = [
              ...signature.stdout.matchAll(/certificate SHA-256 digest:\s*([a-f0-9]{64})/gi),
            ];
            assertCertificate(
              signature.status === 0 && fingerprints.length === 1 && fingerprints[0][1],
              signing.inspectionSigner,
              'Generated APK',
            );
          } else if (
            signature.status === 0 ||
            !/No JAR signatures|No APK Signature|DOES NOT VERIFY/i.test(signature.stderr)
          ) {
            throw new WorkflowError(
              'PLAY_APK_SIGNATURE',
              'Generated APK was expected to be unsigned.',
            );
          }
          if (name === 'base-master.apk') {
            if (!files.has('assets/index.android.bundle'))
              throw new WorkflowError(
                'PLAY_CONTENT',
                'Generated base APK is missing bundled JavaScript.',
              );
            const badging = await checked(tools.aapt, ['dump', 'badging', apk], { env: tools.env });
            metadata = validateBaseApk(badging.stdout, expected, abi);
            const resources = await checked(tools.aapt2, ['dump', 'resources', apk], {
              env: tools.env,
            });
            validateNativeResources(resources.stdout, messages);
            metadata.manifest = await inspectPlayManifest(resources.stdout, async (file) => {
              const tree = await checked(tools.aapt2, ['dump', 'xmltree', '--file', file, apk], {
                env: tools.env,
              });
              return tree.stdout;
            });
          }
        }
        validateLibraries(archive.libraries, libraries, abi);
        return {
          device,
          path,
          sha256: fileHash(path),
          apks: names,
          metadata,
          libraries: [...libraries.keys()].map((path) => basename(path)).sort(),
          nativeResourceSamples: samples,
          inspectionCertificateSha256: signing.inspectionSigner,
        };
      }),
    );
  }
  if (fileHash(bundle.path) !== bundle.sha256)
    throw new WorkflowError('PLAY_ARTIFACT_CHANGED', 'Bundle bytes changed during inspection.');
  return sets;
}
