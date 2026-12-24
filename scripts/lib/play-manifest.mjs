import { WorkflowError } from '../tools.mjs';

function requireFact(condition, field) {
  if (!condition)
    throw new WorkflowError(
      'PLAY_MANIFEST',
      'Unexpected packaged Android declaration for ' + field + '.',
    );
}

// The pinned aapt2 reports compiled values and indents each element below its parent.
// Keep the hierarchy: an unrelated receiver or a nested tag must not satisfy a check.
function xmlTree(output) {
  const root = { children: [], indent: -1 };
  const stack = [root];
  for (const line of output.split(/\r?\n/)) {
    const element = /^( *)E: ([\w.-]+)/.exec(line);
    if (element) {
      const indent = element[1].length;
      while (stack.at(-1).indent >= indent) stack.pop();
      const node = { tag: element[2], indent, attrs: {}, children: [] };
      stack.at(-1).children.push(node);
      stack.push(node);
      continue;
    }
    const attribute =
      /^ *A: (?:http:\/\/schemas\.android\.com\/apk\/res\/android:)?([\w.-]+)(?:\(0x[\da-f]+\))?=(?:"([^"]*)"|(\S+))/.exec(
        line,
      );
    if (attribute && stack.length > 1) {
      stack.at(-1).attrs[attribute[1]] = attribute[2] ?? attribute[3];
    }
  }
  return root;
}

function child(parent, tag, name) {
  const entries = parent.children.filter(
    (node) => node.tag === tag && (!name || node.attrs.name === name),
  );
  requireFact(entries.length === 1, name ?? tag);
  return entries[0];
}

function expectFields(node, fields) {
  for (const [key, expected] of Object.entries(fields)) {
    requireFact(node.attrs[key] === expected, (node.attrs.name ?? node.tag) + '.' + key);
  }
}

function checkExclusions(rules) {
  for (const domain of ['root', 'database', 'sharedpref', 'file']) {
    for (const prefix of ['', 'device_']) {
      requireFact(
        rules.children.some(
          ({ tag, attrs }) =>
            tag === 'exclude' && attrs.domain === prefix + domain && attrs.path === '.',
        ),
        rules.tag + ' exclusion for ' + prefix + domain,
      );
    }
  }
}

export async function inspectPlayManifest(resources, dumpXml) {
  // Resolve IDs and paths from this very APK. Release packaging can rename XML files.
  const entries = new Map();
  for (const section of resources.split(/(?:^|\r?\n)[ \t]*resource /)) {
    const header = /^(0x[\da-f]+) (?:\S+:)?((?:xml|string)\/[\w.]+)\s/.exec(section);
    if (header) entries.set(header[2], { ref: '@' + header[1], section });
  }
  const resource = (key) => {
    const entry = entries.get(key);
    requireFact(entry, key);
    return entry;
  };
  const linked = async (ref, name, tag) => {
    const entry = resource('xml/' + name);
    requireFact(entry.ref === ref, name);
    const files = [...entry.section.matchAll(/^\s*\(\) \(file\) (res\/[\w./-]+\.xml) type=XML/gm)];
    requireFact(files.length === 1 && entry.section.split('(file)').length === 2, name);
    return child(xmlTree(await dumpXml(files[0][1])), tag);
  };

  const manifest = child(xmlTree(await dumpXml('AndroidManifest.xml')), 'manifest');
  const app = child(manifest, 'application');
  expectFields(app, { allowBackup: 'false' });
  expectFields(child(app, 'meta-data', 'expo.modules.updates.ENABLED'), { value: 'false' });
  checkExclusions(await linked(app.attrs.fullBackupContent, 'backup_rules', 'full-backup-content'));
  const extraction = await linked(
    app.attrs.dataExtractionRules,
    'data_extraction_rules',
    'data-extraction-rules',
  );
  for (const mode of ['cloud-backup', 'device-transfer']) checkExclusions(child(extraction, mode));
  const locales = await linked(app.attrs.localeConfig, 'locale_config', 'locale-config');
  const languages = locales.children
    .filter(({ tag }) => tag === 'locale')
    .map(({ attrs }) => attrs.name)
    .sort();
  requireFact(languages.join(',') === 'en,zh-Hans', 'app languages');

  const directBoot = { directBootAware: 'true', exported: 'false' };
  const system = 'com.remilo.alarm.system.';
  expectFields(child(app, 'receiver', system + 'AlarmReceiver'), directBoot);
  expectFields(child(app, 'activity', system + 'AlarmActivity'), directBoot);
  expectFields(child(app, 'receiver', 'com.remilo.alarm.widget.RemiloWidgetReceiver'), directBoot);
  const service = child(app, 'service', system + 'RingingService');
  expectFields(service, directBoot);
  requireFact(
    Number(service.attrs.foregroundServiceType) === 0x400,
    'systemExempted ringing service',
  );
  const recovery = child(app, 'receiver', system + 'RecoveryReceiver');
  expectFields(recovery, { directBootAware: 'true', exported: 'true' });
  const filter = child(recovery, 'intent-filter');
  for (const action of [
    'LOCKED_BOOT_COMPLETED',
    'BOOT_COMPLETED',
    'USER_UNLOCKED',
    'MY_PACKAGE_REPLACED',
  ])
    child(filter, 'action', 'android.intent.action.' + action);

  const target = system + 'QuickAddActivity';
  expectFields(child(app, 'activity', target), {
    exported: 'false',
    taskAffinity: '',
    excludeFromRecents: 'true',
    noHistory: 'true',
  });
  const main = child(app, 'activity', 'com.remilo.app.MainActivity');
  const metadata = child(main, 'meta-data', 'android.app.shortcuts');
  const shortcuts = await linked(metadata.attrs.resource, 'shortcuts', 'shortcuts');
  const shortcut = child(shortcuts, 'shortcut');
  expectFields(shortcut, {
    shortcutId: 'new_reminder',
    shortcutShortLabel: resource('string/l10n_launcher_quick_add').ref,
    shortcutLongLabel: resource('string/l10n_create_reminder').ref,
  });
  requireFact(shortcut.attrs.enabled !== 'false', 'enabled shortcut');
  const intent = child(shortcut, 'intent');
  expectFields(intent, {
    targetClass: target,
    targetPackage: 'com.remilo.app',
    action: 'com.remilo.app.QUICK_ADD',
  });
  requireFact(!('data' in intent.attrs) && !intent.children.length, 'empty shortcut payload');
  return {
    languages,
    backupExclusions: ['full-backup-content', 'cloud-backup', 'device-transfer'],
    expoUpdates: false,
    directBoot: true,
    ringingServiceType: 'systemExempted',
    privateShortcut: shortcut.attrs.shortcutId,
  };
}
