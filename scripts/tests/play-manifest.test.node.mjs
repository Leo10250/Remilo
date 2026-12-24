import assert from 'node:assert/strict';
import { test } from 'node:test';
import { inspectPlayManifest } from '../lib/play-manifest.mjs';

// Match aapt2's nesting, including resource renaming and Android's compiled primitive values.
const resources =
  [
    'xml/backup_rules',
    'xml/data_extraction_rules',
    'xml/locale_config',
    'xml/shortcuts',
    'string/l10n_launcher_quick_add',
    'string/l10n_create_reminder',
  ]
    .map(
      (name, i) =>
        '  resource 0x7f0' +
        i +
        ' ' +
        name +
        '\n    () ' +
        (i < 4 ? '(file) res/' + i + '.xml type=XML' : '"label"'),
    )
    .join('\r\n') + '\n';
const privateBoot = '      A: exported=false\n      A: directBootAware=true';
const manifest = `E: manifest (line=1)
  E: application
    A: http://schemas.android.com/apk/res/android:allowBackup(0x01010280)=false
    A: fullBackupContent=@0x7f00
    A: dataExtractionRules=@0x7f01
    A: localeConfig=@0x7f02
    E: meta-data
      A: name="expo.modules.updates.ENABLED"
      A: value=false
    E: receiver
      A: name="com.remilo.alarm.system.AlarmReceiver"
${privateBoot}
    E: activity
      A: name="com.remilo.alarm.system.AlarmActivity"
${privateBoot}
    E: receiver
      A: name="com.remilo.alarm.widget.RemiloWidgetReceiver"
${privateBoot}
    E: service
      A: name="com.remilo.alarm.system.RingingService"
${privateBoot}
      A: foregroundServiceType=0x00000400
    E: receiver
      A: name="com.remilo.alarm.system.RecoveryReceiver"
      A: exported=true
      A: directBootAware=true
      E: intent-filter
        E: action
          A: name="android.intent.action.BOOT_COMPLETED"
        E: action
          A: name="android.intent.action.LOCKED_BOOT_COMPLETED"
        E: action
          A: name="android.intent.action.USER_UNLOCKED"
        E: action
          A: name="android.intent.action.MY_PACKAGE_REPLACED"
    E: activity
      A: name="com.remilo.app.MainActivity"
      E: meta-data
        A: name="android.app.shortcuts"
        A: resource=@0x7f03
    E: activity
      A: name="com.remilo.alarm.system.QuickAddActivity"
      A: exported=false
      A: taskAffinity="" (Raw: "")
      A: excludeFromRecents=true
      A: noHistory=true`;
const exclusions = ['root', 'database', 'sharedpref', 'file']
  .flatMap((domain) =>
    ['', 'device_'].map(
      (prefix) => '    E: exclude\n      A: domain="' + prefix + domain + '"\n      A: path="."',
    ),
  )
  .join('\n');
const files = {
  'AndroidManifest.xml': manifest,
  'res/0.xml': 'E: full-backup-content\n' + exclusions,
  'res/1.xml':
    'E: data-extraction-rules\n  E: cloud-backup\n' +
    exclusions +
    '\n  E: device-transfer\n' +
    exclusions,
  'res/2.xml':
    'E: locale-config\n  E: locale\n    A: name="en"\n  E: locale\n    A: name="zh-Hans"',
  'res/3.xml': `E: shortcuts
  E: shortcut
    A: shortcutId="new_reminder"
    A: shortcutShortLabel=@0x7f04
    A: shortcutLongLabel=@0x7f05
    E: intent
      A: targetClass="com.remilo.alarm.system.QuickAddActivity"
      A: targetPackage="com.remilo.app"
      A: action="com.remilo.app.QUICK_ADD"`,
};

test('Play checks the linked release XML, including the private shortcut, on each base APK', async () => {
  const facts = await inspectPlayManifest(resources, (file) => files[file]);
  assert.deepEqual(facts.languages, ['en', 'zh-Hans']);
  assert.equal(facts.privateShortcut, 'new_reminder');
  assert.equal(facts.ringingServiceType, 'systemExempted');
  for (const [file, before, after] of [
    ['AndroidManifest.xml', 'allowBackup(0x01010280)=false', 'allowBackup(0x01010280)=true'],
    ['AndroidManifest.xml', 'value=false', 'value=true'],
    ['AndroidManifest.xml', 'LOCKED_BOOT_COMPLETED', 'UNRELATED'],
    ['AndroidManifest.xml', 'directBootAware=true', 'directBootAware=false'],
    ['AndroidManifest.xml', '0x00000400', '0x00000001'],
    ['AndroidManifest.xml', 'resource=@0x7f03', 'resource=@0x7f02'],
    ['AndroidManifest.xml', 'taskAffinity=""', 'taskAffinity="com.remilo.app"'],
    [
      'AndroidManifest.xml',
      'QuickAddActivity"\n      A: exported=false',
      'QuickAddActivity"\n      A: exported=true',
    ],
    ['res/0.xml', 'path="."', 'path="subfolder"'],
    ['res/1.xml', 'device_database', 'database'],
    ['res/1.xml', 'device-transfer', 'cloud-backup'],
    ['res/2.xml', 'zh-Hans', 'zh-Hant'],
    ['res/3.xml', '@0x7f05', '@0x7f04'],
    ['res/3.xml', 'QuickAddActivity', 'MainActivity'],
    ['res/3.xml', 'E: intent', 'E: intent\n      E: extra'],
  ]) {
    await assert.rejects(
      inspectPlayManifest(resources, (name) =>
        name === file ? files[file].replace(before, after) : files[name],
      ),
      { code: 'PLAY_MANIFEST' },
      before,
    );
  }
});
