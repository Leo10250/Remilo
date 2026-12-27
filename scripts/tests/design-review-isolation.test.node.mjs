import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import * as path from 'node:path';
import { runInNewContext } from 'node:vm';

const require = createRequire(import.meta.url);
const ts = require('typescript');
const root = path.resolve(import.meta.dirname, '../..');
const read = (file) => readFileSync(path.join(root, file), 'utf8');

function findSyntax(node, predicate) {
  return predicate(node) ? node : ts.forEachChild(node, (child) => findSyntax(child, predicate));
}

function readKotlin(file) {
  return read(file)
    .replace(/,\s*(?=\))/g, '')
    .replace(/\s*;\s*/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/\(\s+|\s+\)/g, (match) => match.trim())
    .replace(/\s*(\?\.|\.)\s*(?=\w)/g, '$1');
}

function metroResolver(preview) {
  const fallback = (context, name, platform) => context.resolveRequest(context, name, platform);
  const module = { exports: { resolver: { resolveRequest: fallback } } };
  runInNewContext(
    read('metro.config.js'),
    {
      __dirname: root,
      module,
      process: { env: preview == null ? {} : { REMILO_UI_PREVIEW: preview } },
      require: (name) => {
        if (name === 'node:path') return path;
        if (name === 'expo/metro-config')
          return { getDefaultConfig: () => ({ resolver: { resolveRequest: fallback } }) };
        throw new Error('Unexpected Metro configuration dependency: ' + name);
      },
    },
    { filename: 'metro.config.js' },
  );
  return module.exports.resolver.resolveRequest;
}

const context = {
  resolveRequest: (_context, name, platform) => ({
    type: 'normal',
    filePath: platform + ':' + name,
  }),
};
const names = [
  '../../modules/remilo-alarm/src/RemiloAlarmModule',
  '../ui/theme',
  '../ui/presentation-preview',
  'expo-file-system',
  'expo-sharing',
  'expo-document-picker',
  '@react-native-community/datetimepicker',
  '../ui/scroll-continuation',
];
for (const preview of [undefined, '0', 'true', '']) {
  test(`preview environment ${String(preview)} preserves normal web and native resolution`, () => {
    const resolve = metroResolver(preview);
    for (const platform of ['web', 'android', 'ios'])
      for (const name of names) {
        assert.deepEqual(resolve(context, name, platform), {
          type: 'normal',
          filePath: platform + ':' + name,
        });
      }
  });
}
test('only the explicit preview web bundle substitutes the fixture bridge, leaving native and other modules normal', () => {
  const resolve = metroResolver('1');
  assert.deepEqual(
    { ...resolve(context, names[0], 'web') },
    { type: 'sourceFile', filePath: path.join(root, 'verification/ui/preview-engine.ts') },
  );
  assert.deepEqual(
    { ...resolve(context, names[2], 'web') },
    { type: 'sourceFile', filePath: path.join(root, 'verification/ui/presentation-preview.tsx') },
  );
  assert.deepEqual(
    { ...resolve(context, names[3], 'web') },
    { type: 'sourceFile', filePath: path.join(root, 'verification/ui/preview-files.ts') },
  );
  assert.deepEqual(
    { ...resolve(context, names[4], 'web') },
    { type: 'sourceFile', filePath: path.join(root, 'verification/ui/preview-sharing.ts') },
  );
  assert.deepEqual(
    { ...resolve(context, names[5], 'web') },
    { type: 'sourceFile', filePath: path.join(root, 'verification/ui/preview-document-picker.ts') },
  );
  assert.deepEqual(
    { ...resolve(context, names[6], 'web') },
    { type: 'sourceFile', filePath: path.join(root, 'verification/ui/preview-time-picker.ts') },
  );
  assert.deepEqual(
    { ...resolve(context, names[7], 'web') },
    { type: 'sourceFile', filePath: path.join(root, 'verification/ui/scroll-continuation.tsx') },
  );
  for (const platform of ['android', 'ios'])
    for (const name of names) {
      assert.deepEqual(resolve(context, name, platform), {
        type: 'normal',
        filePath: platform + ':' + name,
      });
    }
  assert.deepEqual(resolve(context, names[1], 'web'), {
    type: 'normal',
    filePath: 'web:' + names[1],
  });
});

function compile(file, dependencies = {}, globals = {}) {
  const module = { exports: {} };
  const result = ts.transpileModule(read(file), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      jsx: ts.JsxEmit.ReactJSX,
      target: ts.ScriptTarget.ES2022,
    },
    fileName: file,
  });
  runInNewContext(
    result.outputText,
    {
      ...globals,
      module,
      exports: module.exports,
      require: (name) => {
        if (file === 'src/ui/contained-style.tsx' && name === './text-style')
          return compile('src/ui/text-style.ts', {
            './atmosphere.generated': dependencies['./atmosphere.generated'],
          });
        if (name === '../localization' || name === '../../src/localization')
          return localizationFixture();
        if (name === '../localization/react')
          return {
            useLocale: () => localizationFixture().currentLanguage(),
            useTranslation: () =>
              localizationFixture().createTranslator(localizationFixture().currentLanguage()),
            useLocalizedState:
              dependencies.react?.useState ??
              ((initial) => [typeof initial === 'function' ? initial() : initial, () => {}]),
          };
        assert.ok(Object.hasOwn(dependencies, name), 'Unexpected presentation dependency: ' + name);
        return dependencies[name];
      },
    },
    { filename: file },
  );
  return module.exports;
}
let translations;
function localizationFixture() {
  return (translations ??= compile('src/localization/index.ts', {
    './catalog.generated': compile('src/localization/catalog.generated.ts'),
  }));
}

test('Agenda decorates the title from the resolved scene independently of the displayed date', () => {
  const generated = compile('src/ui/atmosphere.generated.ts');
  const { atmosphereColors } = compile('src/ui/colors.ts', { './atmosphere.generated': generated });
  const jsx = (type, props) => ({ type, props });
  let scene, brightness, scale;
  const shared = {
    react: { useMemo: (fn) => fn(), useState: (initial) => [initial, () => {}] },
    'react/jsx-runtime': { jsx, jsxs: jsx },
    'react-native': {
      Platform: { OS: 'android' },
      View: 'View',
      Text: 'Text',
      useWindowDimensions: () => ({ fontScale: scale }),
    },
    './theme': {
      useTheme: () => atmosphereColors(scene, brightness),
      useAtmosphere: () => ({ scene, brightness }),
      useFontScaleOverride: () => 1,
    },
  };
  const style = compile('src/ui/contained-style.tsx', {
    ...shared,
    './atmosphere.generated': generated,
  });
  const { AppBar } = compile('src/ui/app-bar.tsx', {
    ...shared,
    './contained-style': style,
    './time-display': { useTimeDisplay: () => ({ localeTag: 'en-US', deviceZoneId: 'UTC' }) },
    './icons': {},
    './tokens': compile('src/ui/tokens.ts', { './atmosphere.generated': generated }),
    './colors': {},
    'expo-linear-gradient': {},
    './segment-picker': {},
    './scroll-continuation': {},
    './floating-surface': {},
    'react-native-safe-area-context': {},
  });
  const header = () => {
    const tree = AppBar({ title: 'Agenda', root: true, date: new Date('2030-05-01T23:00:00Z') });
    return tree.props.children[1].props.children[0].props.children;
  };
  scene = 'plain';
  scale = 1;
  for (brightness of ['light', 'dark']) assert.equal(header()[1], false);
  for (const [name, code] of Object.entries({
    sunrise: 0xe1c6,
    sky: 0xe430,
    evening: 0xee00,
    night: 0xf34f,
  })) {
    scene = name;
    for (brightness of ['light', 'dark']) {
      scale = 1.25;
      const [title, mark] = header();
      assert.equal(title.props.accessibilityRole, 'header');
      assert.equal(mark.props['aria-hidden'], true);
      assert.equal(mark.props.pointerEvents, 'none');
      const icon = mark.props.children;
      const glyph = icon.type(icon.props);
      assert.equal(glyph.props.children.codePointAt(0), code);
      assert.equal(glyph.props.style.color, style.useContainedColors().accent);
      assert.equal(glyph.props.allowFontScaling, false);
      scale = 2;
      assert.equal(header()[1], false);
    }
  }
});

test('browse controls stay outside the results with stable labels, targets and navigation', () => {
  const generated = compile('src/ui/atmosphere.generated.ts');
  const colors = compile('src/ui/colors.ts', { './atmosphere.generated': generated });
  const navigation = compile('src/domain/navigation.ts');
  const jsx = (type, props) => ({ type, props });
  let scale = 1,
    guarded = false,
    searches = 0;
  const destinations = [];
  const dependencies = {
    react: {
      useMemo: (get) => get(),
      useRef: (current) => ({ current }),
      useState: (initial) => [initial, () => {}],
      useCallback: (fn) => fn,
      useLayoutEffect: () => {},
    },
    'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'Fragment' },
    'react-native': {
      Platform: { OS: 'android' },
      StyleSheet: { hairlineWidth: 1 },
      View: 'View',
      Pressable: 'Pressable',
      Text: 'Text',
      Keyboard: { dismiss: () => {} },
      useWindowDimensions: () => ({ width: 320, height: 640, fontScale: scale }),
    },
    'react-native-safe-area-context': {
      useSafeAreaInsets: () => ({ top: 24, left: 4, right: 8, bottom: 16 }),
    },
    'expo-router': { router: { push: (target) => destinations.push(target) } },
    '../domain/navigation': navigation,
    './theme': {
      useTheme: () => colors.atmosphereColors('sky', 'light'),
      useFontScaleOverride: () => 1,
      useAtmosphere: () => ({ scene: 'sky' }),
    },
    './atmosphere.generated': generated,
    './colors': colors,
    './root-state': {},
    './route-focus': {
      useRouteFocus: () => ({ isFocused: () => true }),
      useChildRouteReturnFocus: () => () => {},
    },
    './confirmation-state': { rememberConfirmationFocus: () => {} },
    './tokens': compile('src/ui/tokens.ts', { './atmosphere.generated': generated }),
    './time-display': {},
  };
  dependencies['./contained-style'] = compile('src/ui/contained-style.tsx', dependencies);
  const measured = [];
  const report = dependencies['./contained-style'].onVisibleWidth((width) => measured.push(width));
  for (const width of [390, 0, 0, 320]) report({ nativeEvent: { layout: { width } } });
  assert.deepEqual(measured, [390, 320], 'Hiding a route does not force compact controls.');
  dependencies['./icons'] = compile('src/ui/icons.tsx', dependencies);
  const material = JSON.parse(read('node_modules/expo-symbols/src/android/symbols.json'));
  for (const name of ['history', 'info', 'delete', 'checklist', 'repeat', 'edit']) {
    const icon = dependencies['./icons'].Icon({ name, size: 22 });
    const firstFrame = icon.type(icon.props);
    assert.equal(firstFrame.type, 'Text');
    assert.equal(firstFrame.props.children.codePointAt(0), material[name], name);
    assert.equal(firstFrame.props.style.fontFamily, 'RemiloSymbols');
    assert.equal(firstFrame.props.style.fontSize, 22);
    assert.equal(firstFrame.props.allowFontScaling, false);
    assert.equal(firstFrame.props['aria-hidden'], true);
  }
  dependencies['expo-linear-gradient'] = { LinearGradient: 'LinearGradient' };
  dependencies['./floating-surface'] = compile('src/ui/floating-surface.tsx', dependencies);
  dependencies['./segment-picker'] = compile('src/ui/segment-picker.tsx', dependencies);
  dependencies['./scroll-continuation'] = { ScrollContinuation: 'ScrollContinuation' };
  dependencies['./app-bar'] = compile('src/ui/app-bar.tsx', dependencies);
  const { PageFrame, BrowseTabs, AppBar } = dependencies['./app-bar'];
  const { BrowseActions, BrowseSearchBar } = compile('src/ui/browse-search.tsx', dependencies);
  const controls = (node) => {
    if (Array.isArray(node)) return Array.from(node).flatMap(controls);
    if (!node?.props) return [];
    if (typeof node.type === 'function') return controls(node.type(node.props));
    return node.type === 'Pressable' ? [node.props] : controls(node.props.children);
  };
  const entries = ['All', 'Today', 'Upcoming'].map((label) => ({ value: label, label }));
  for (scale of [1, 2]) {
    for (const lang of ['en', 'zh-Hans']) {
      localizationFixture().confirmLanguage(lang);
      for (const query of ['', 'work']) {
        const bar = BrowseSearchBar({
          origin: { kind: 'agenda' },
          query,
          filter: jsx('Filter', {}),
          inputRef: { current: null },
        });
        const [toolbar] = bar.props.children;
        assert.equal(toolbar?.type === AppBar, scale === 2);
        const commands = controls(bar).map((button) => button.accessibilityLabel);
        assert.ok(commands.includes(lang === 'en' ? 'Exit search' : '退出搜索'));
        assert.ok(commands.includes(lang === 'en' ? 'Settings' : '设置'));
        assert.equal(commands.includes(lang === 'en' ? 'Clear query' : '清空搜索内容'), !!query);
      }
      for (const kind of ['agenda', 'completed', 'trash', 'lists', 'list']) {
        const origin = kind === 'list' ? { kind, listId: 'work' } : { kind };
        const scope = kind === 'list' ? 'Work / 夜间' : undefined;
        let opened = 0;
        const menu = scope && {
          name: scope,
          trigger: { current: null },
          open: false,
          onOpen: () => opened++,
          onClose: () => {},
        };
        const actions = BrowseActions({
          origin,
          menu,
          isGuarded: () => guarded,
          onSearch: () => searches++,
        });
        const group = controls(actions);
        const [search, settings, overflow] = group;
        const lists = kind === 'lists';
        assert.deepEqual(
          group.map((button) => button.children.props.name),
          scope ? ['search', 'settings', 'more_vert'] : ['search', 'settings'],
        );
        if (scope) {
          assert.equal(
            overflow.accessibilityLabel,
            lang === 'en' ? 'More actions for ' + scope : '更多操作：' + scope,
          );
          assert.equal(overflow.accessibilityState.expanded, false);
          overflow.onPress({});
          assert.equal(opened, 1);
        }
        if (!lists) {
          const row = BrowseTabs({
            entries,
            value: 'All',
            disabled: false,
            onChange: () => {},
            filter: jsx(dependencies['./icons'].IconButton, { icon: 'tune' }),
          });
          const commands = controls(row).filter(
            (control) => control.accessibilityRole === 'button',
          );
          assert.deepEqual(
            commands.map((button) => button.children.props.name),
            ['tune'],
          );
        }
        const field = BrowseSearchBar({
          origin,
          query: 'tea',
          filter: !lists && jsx(dependencies['./icons'].IconButton, { icon: 'tune' }),
          inputRef: { current: null },
          menu,
        });
        const fixedActions = controls(field)
          .map((button) => button.children.props.name)
          .filter((name) => name !== 'arrow_back' && name !== 'close');
        assert.deepEqual(fixedActions, [
          ...(!lists ? ['tune'] : []),
          'settings',
          ...(scope ? ['more_vert'] : []),
        ]);
        assert.equal(
          search.accessibilityLabel,
          lang === 'en'
            ? lists
              ? 'Search lists'
              : 'Search reminders'
            : lists
              ? '搜索清单'
              : '搜索提醒',
        );
        assert.equal(settings.accessibilityLabel, lang === 'en' ? 'Settings' : '设置');
        for (const button of group) {
          const box = Object.assign({}, ...button.style({ pressed: false }));
          assert.ok(box.minWidth >= 48 && box.minHeight >= 48);
          assert.equal(button.children.props.size, 24);
        }
        const before = searches;
        search.onPress({});
        assert.equal(searches, before + 1);
        guarded = true;
        search.onPress({});
        assert.equal(searches, before + 1);
        settings.onPress({});
        assert.equal(destinations.length, 0);
        guarded = false;
        settings.onPress({});
        const to = destinations.pop();
        assert.equal(to.pathname, '/settings');
        assert.deepEqual({ ...to.params }, { ...navigation.originParams(origin) });
      }
    }
    let value = 'All';
    const prepared = [];
    const tabs = BrowseTabs({
      entries,
      value,
      disabled: false,
      onPrepare: (next) => prepared.push(next),
      onChange: (next) => {
        value = next;
      },
    });
    const page = PageFrame({
      header: 'header',
      tabs,
      continuationId: 'agenda-viewport',
      children: jsx('Results', {}),
    });
    const [fixed, body] = page.props.children;
    assert.equal(page.props.style.paddingTop, 24);
    assert.equal(page.props.style.paddingLeft, 4);
    assert.equal(page.props.style.paddingRight, 8);
    assert.equal(page.props.style.paddingBottom, undefined);
    const [edge] = fixed.props.children[1].props.children;
    assert.equal(edge.type, 'ScrollContinuation');
    assert.equal(edge.props.viewportId, 'agenda-viewport');
    assert.equal(edge.props.above, true);
    assert.equal(edge.props.style.height - edge.props.inset, 48);
    assert.equal(controls(body).length, 0);
    const options = controls(fixed);
    const fill = (control) => control.children({ pressed: false }).props.style.backgroundColor;
    const accent = colors.atmosphereColors('sky', 'light').accent;
    // Before measurement and on wrapped rows, the selected tab still has a complete pill.
    assert.deepEqual(options.map(fill), [accent, 'transparent', 'transparent']);
    assert.deepEqual(
      options.map((control) => control.accessibilityState.selected),
      [true, false, false],
    );
    for (const option of options) {
      assert.equal(option.accessibilityRole, 'tab');
      assert.ok(option.style({ pressed: false }).minHeight >= 48);
    }
    assert.equal(options[0].onPressIn, undefined);
    options[1].onPressIn();
    assert.deepEqual(prepared, ['Today']);
    assert.equal(value, 'All', 'A cancelled touch can warm results but never changes tabs.');
    options[2].onPress();
    assert.equal(value, 'Upcoming');
    const changed = controls(BrowseTabs({ entries, value, disabled: false, onChange: () => {} }));
    assert.deepEqual(changed.map(fill), ['transparent', 'transparent', accent]);
    assert.deepEqual(
      changed.map((control) => control.accessibilityState.selected),
      [false, false, true],
    );
    assert.deepEqual(
      changed.map((c) => c.style({ pressed: false })),
      options.map((c) => c.style({ pressed: false })),
    );

    // A newly mounted History collection used to change its label positions
    // after measuring, and the sliding overlay painted a second set of labels.
    for (const available of [300, 180]) {
      const presses = [];
      const { SegmentPicker } = compile('src/ui/segment-picker.tsx', {
        ...dependencies,
        'react-native': {
          ...dependencies['react-native'],
          Keyboard: { dismiss: () => presses.push('dismiss') },
        },
        react: {
          ...dependencies.react,
          useState: (v) => [v === 0 ? available : v, () => {}],
        },
        './contained-style': {
          ...dependencies['./contained-style'],
          useTextWidths: () => ({ widths: [20, 44, 72].map((w) => w * scale) }),
        },
      });
      for (const tabs of [true, false]) {
        const selectedRef = { current: null };
        const choices = (value, disabled = false) =>
          controls(
            SegmentPicker({
              ...(tabs ? { tabs } : { label: 'Date range', selectedRef }),
              entries,
              value,
              disabled,
              onPrepare: () => {},
              onChange: (value) => presses.push(value),
            }),
          );
        const initial = choices('All');
        initial[1].onPress();
        assert.deepEqual(presses.splice(0), tabs ? ['Today'] : ['dismiss', 'Today']);
        for (const [index, choice] of entries.entries()) {
          const current = choices(choice.value);
          assert.equal(current.length, entries.length);
          for (const [i, button] of current.entries()) {
            const selected = index === i;
            assert.equal(button.accessibilityRole, tabs ? 'tab' : 'radio');
            assert.equal(button.accessibilityState[tabs ? 'selected' : 'checked'], selected);
            assert.equal(button.ref, !tabs && selected ? selectedRef : undefined);
            const box = button.style({ pressed: false });
            // The measured and initial renders run in separate VM contexts.
            assert.deepEqual(
              { ...box },
              { ...(tabs ? options : initial)[i].style({ pressed: false }) },
            );
            assert.ok(box.minWidth >= 48 && box.minHeight >= 48);
            for (const pressed of [true, false]) {
              const pill = button.children({ pressed });
              assert.equal(
                pill.props.collapsable,
                false,
                'Keep the radius on transparent Android cells',
              );
              assert.equal(
                pill.props.style.borderRadius,
                dependencies['./tokens'].shape.roundAction,
              );
              const text = pill.props.children;
              assert.equal(text.type, dependencies['./contained-style'].ContainedText);
              assert.equal(text.props.children, entries[i].label);
              assert.equal(text.props.role, 'segment');
              if (!pressed)
                assert.equal(pill.props.style.backgroundColor, selected ? accent : 'transparent');
            }
          }
          const blocked = choices(choice.value, true);
          assert.ok(blocked.every((button) => button.disabled));
          assert.ok(blocked.every((button) => !button.onPressIn));
          assert.notEqual(fill(blocked[index]), fill(blocked[(index + 1) % entries.length]));
        }
      }
    }
  }
  localizationFixture().confirmLanguage('en');
});

test('inline exercise units preserve numeric drafts, including incomplete decimals, in both languages', () => {
  const target = compile('src/domain/exercise-target.ts');
  const jsx = (type, props) => ({ type, props });
  for (const language of ['en', 'zh-Hans']) {
    localizationFixture().confirmLanguage(language);
    const state = [];
    let slot = 0;
    const { ExerciseTargetFieldsView } = compile('src/ui/exercise-target-fields.tsx', {
      react: {
        useState: (initial) => {
          const index = slot++;
          state[index] ??= typeof initial === 'function' ? initial() : initial;
          return [state[index], (value) => (state[index] = value)];
        },
        useRef: (current) => ({ current }),
        useImperativeHandle: (ref, get) => (ref.current = get()),
      },
      'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'Fragment' },
      'react-native': { View: 'View', useWindowDimensions: () => ({ width: 320, fontScale: 2 }) },
      '../domain/exercise-target': target,
      './components': { Field: 'Field', Sheet: 'Sheet', singleLineFieldMetrics: () => ({}) },
      './confirmation': { useAppearanceConfirmation: () => () => assert.fail('Unexpected dialog') },
      './segment-picker': { SegmentPicker: 'Units' },
      './theme': { useFontScaleOverride: () => 1 },
    });
    const formRef = {};
    const exercise = { name: 'Side plank', notes: '', target: '' };
    const render = (disabled = false) => {
      slot = 0;
      const controls = [];
      const collect = (node) => {
        if (Array.isArray(node)) node.forEach(collect);
        else if (node?.props) {
          assert.notEqual(node.type, 'Sheet');
          if (node.type === 'Units' || node.type === 'Field') controls.push(node.props);
          collect(node.props.children);
        }
      };
      collect(
        ExerciseTargetFieldsView({
          exercise,
          general: false,
          disabled,
          formRef,
          onChange: (patch) => Object.assign(exercise, patch),
        }),
      );
      return controls;
    };
    const units = (disabled) => render(disabled).filter((control) => control.entries);
    const [time, weight] = units();
    assert.deepEqual(
      Array.from(time.entries, (e) => e.label),
      language === 'en' ? ['Seconds', 'Minutes', 'Hours'] : ['秒', '分钟', '小时'],
    );
    assert.deepEqual(
      Array.from(weight.entries, (e) => e.label),
      ['kg', 'lb'],
    );
    assert.ok(units(true).every((control) => control.disabled));
    const field = (key) => render().find((c) => c.label === localizationFixture().t(key));
    field('exercise_time').onChangeText('.');
    units()[0].onChange('min');
    assert.equal(field('exercise_time').value, '.');
    assert.equal(formRef.current.validate(), undefined);
    field('exercise_time').onChangeText('.5');
    field('exercise_weight').onChangeText('12,5');
    units()[1].onChange('lb');
    assert.deepEqual(
      units().map((control) => control.value),
      ['min', 'lb'],
    );
    const saved = formRef.current.validate();
    assert.deepEqual({ ...saved.exerciseTarget.duration }, { value: 0.5, unit: 'min' });
    assert.deepEqual({ ...saved.exerciseTarget.weight }, { value: 12.5, unit: 'lb' });
    assert.equal(saved.name, 'Side plank');
  }
  localizationFixture().confirmLanguage('en');
});

test('a reminder tab shares its read, yields at most one frame and discards superseded switches', async () => {
  const query = require('@tanstack/react-query');
  const client = new query.QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } });
  const frames = new Map();
  const reads = [],
    selected = [];
  let cleanup,
    stopPreparation,
    id = 0;
  const AppState = { currentState: 'active' };
  const navigation = compile('src/domain/navigation.ts');
  const { useReminderTabs, retainedReminderFilter } = compile(
    'src/ui/reminder-tabs.ts',
    {
      '../domain/browse-filters': compile('src/domain/browse-filters.ts'),
      '../domain/navigation': navigation,
      'react-native': { AppState },
      react: {
        useRef: (current) => ({ current }),
        useEffect: (mount) => {
          stopPreparation = mount();
        },
        useLayoutEffect: (mount) => {
          cleanup = mount();
        },
      },
      '@tanstack/react-query': { ...query, useQueryClient: () => client },
      './native': {
        nativeAvailable: true,
        engine: () => ({
          queryReminders: (filter, cursor) =>
            new Promise((resolve) => reads.push({ filter, cursor, resolve })),
        }),
      },
    },
    {
      requestAnimationFrame: (fn) => {
        frames.set(++id, fn);
        return id;
      },
      cancelAnimationFrame: (key) => frames.delete(key),
    },
  );
  const scoped = navigation.collectionKey('deleted', null);
  navigation.writeRootSnapshot(scoped + ':search', 'walk');
  navigation.writeRootSnapshot('agenda:view', 'upcoming');
  assert.equal(retainedReminderFilter('agenda').view, 'upcoming');
  assert.equal(retainedReminderFilter('deleted').search, '');
  assert.deepEqual(
    { ...retainedReminderFilter('deleted', null) },
    { view: 'deleted', search: 'walk', listId: null },
  );
  assert.equal(retainedReminderFilter('completed', null).search, '');
  const tabs = useReminderTabs({
    value: 'agenda',
    active: true,
    filterFor: (view) => ({ view, listId: 'work' }),
    select: (value) => selected.push(value),
  });
  const touch = tabs.onPrepare('today');
  tabs.onChange('today');
  assert.equal(reads.length, 1);
  assert.deepEqual(reads[0].filter, { view: 'today', listId: 'work' });
  assert.equal(reads[0].cursor, null);
  assert.deepEqual(selected, []);
  reads[0].resolve({ total: 0, nextCursor: null });
  await touch;
  await new Promise(setImmediate);
  assert.deepEqual(selected, ['today']);
  assert.equal(frames.size, 0);
  tabs.onChange('upcoming');
  tabs.onChange('today');
  assert.equal(frames.size, 0, 'A cached choice immediately cancels a pending one.');
  assert.deepEqual(selected, ['today', 'today']);
  tabs.onChange('upcoming');
  const next = frames.get(id);
  frames.delete(id);
  next();
  assert.deepEqual(selected, ['today', 'today', 'upcoming'], 'Slow reads never block navigation.');
  tabs.onChange('upcoming');
  cleanup();
  assert.equal(frames.size, 0);
  assert.equal(reads.length, 2);
  reads[1].resolve({ total: 0, nextCursor: null });
  await new Promise(setImmediate);
  assert.equal(selected.length, 3, 'A late response cannot change tabs after blur.');
  client.clear();

  const visible = {
    value: 'agenda',
    active: true,
    prepareWhenReady: ['agenda', 'today', 'upcoming'],
    filterFor: (view) => ({ view, listId: 'studio' }),
    select: (value) => selected.push(value),
  };
  const draw = () => {
    const frame = frames.get(id);
    frames.delete(id);
    frame();
  };
  useReminderTabs({ ...visible, active: false });
  assert.equal(frames.size, 0, 'Hidden screens do not prepare pages.');
  useReminderTabs(visible);
  assert.equal(reads.length, 2, 'Visible content gets its frame before preparation.');
  AppState.currentState = 'background';
  draw();
  assert.equal(reads.length, 2, 'Backgrounding before the frame prevents a read.');
  stopPreparation();
  AppState.currentState = 'active';
  const prepared = useReminderTabs(visible);
  draw();
  assert.equal(reads.length, 3, 'Only one missing page starts at a time.');
  assert.deepEqual(reads[2].filter, { view: 'today', listId: 'studio' });
  assert.equal(reads[2].cursor, null);
  const press = prepared.onPrepare('today');
  assert.equal(reads.length, 3, 'Touch joins the same in-flight query.');
  stopPreparation();
  reads[2].resolve({ total: 0, nextCursor: null });
  await press;
  await new Promise(setImmediate);
  assert.equal(reads.length, 3, 'Blur cancels the queued sibling.');
  const revisited = useReminderTabs(visible);
  draw();
  assert.deepEqual(reads[3].filter, { view: 'upcoming', listId: 'studio' });
  assert.equal(selected.length, 3, 'Loading a sibling does not move the selection.');
  revisited.onChange('today');
  assert.equal(frames.size, 0, 'A prepared tab needs no extra frame.');
  assert.equal(selected.at(-1), 'today');
  stopPreparation();
  reads[3].resolve({ total: 0, nextCursor: null });
  await new Promise(setImmediate);
  client.clear();
});

test('fresh search resets only its result position and retained search keeps the query and row', () => {
  const navigation = compile('src/domain/navigation.ts');
  const { readRootSnapshot: read, writeRootSnapshot: write } = navigation;
  const react = {
    useState: (initial) => {
      let value = typeof initial === 'function' ? initial() : initial;
      return [value, (next) => (value = typeof next === 'function' ? next(value) : next)];
    },
    useRef: (current) => ({ current }),
    useCallback: (fn) => fn,
    useEffect: () => {},
  };
  const dependencies = { react, '../domain/navigation': navigation };
  const { useBrowseSearch } = compile('src/ui/browse-search.tsx', {
    ...dependencies,
    'react/jsx-runtime': {},
    'react-native': { Keyboard: { dismiss: () => {} } },
    'expo-router': {},
    './root-state': compile('src/ui/root-state.ts', dependencies),
    './route-focus': { useRouteFocus: () => ({ focused: true, isFocused: () => true }) },
    './theme': { useAppearanceHold: () => {} },
    './app-bar': {},
    './colors': {},
    './floating-surface': {},
    './icons': {},
    './tokens': {},
    './contained-style': {},
  });
  for (const [key, scope] of [
    ['agenda', 'today'],
    ['completed', 'work'],
    ['lists', 'lists'],
  ]) {
    const SearchFixture = () => useBrowseSearch(key, scope);
    const results = scope + ':results';
    const anchor = { id: 'parcel', within: 8 };
    write(scope + ':scroll', 500);
    write(scope + ':anchor', anchor);
    SearchFixture().showSearch();
    const open = SearchFixture();
    assert.equal(open.scrollKey, results);
    open.setSearch('包裹');
    write(results + ':scroll', 436);
    write(results + ':anchor', anchor);
    const restored = SearchFixture();
    assert.equal(restored.searching, true);
    assert.equal(restored.search, '包裹');
    assert.equal(read(restored.scrollKey + ':scroll'), 436);
    assert.equal(read(restored.scrollKey + ':anchor'), anchor);
    restored.closeSearch();
    const closed = SearchFixture();
    assert.equal(closed.search, '');
    assert.equal(closed.scrollKey, scope);
    closed.showSearch();
    assert.equal(read(results + ':scroll'), 0);
    assert.equal(read(results + ':anchor'), null);
    assert.equal(read(scope + ':scroll'), 500);
    assert.equal(read(scope + ':anchor'), anchor);
  }
});

test('Agenda clock and probe render the same inline day period and preserve plain labels', () => {
  const jsx = (type, props, key) => ({ type, props, key });
  for (const scale of [1, 2]) {
    const style = compile('src/ui/contained-style.tsx', {
      react: {},
      'react/jsx-runtime': { jsx, jsxs: jsx },
      'react-native': { Text: 'Text', View: 'View' },
      './theme': { useFontScaleOverride: () => scale },
      './atmosphere.generated': compile('src/ui/atmosphere.generated.ts'),
    });
    const clock = [
      { kind: 'clock', text: '6:19' },
      { kind: 'periodGap', text: '\u00a0' },
      { kind: 'period', text: 'PM' },
    ];
    const displayed = style.ContainedClock({ clock, style: { color: '#a12c40' } });
    const visible = displayed.type(displayed.props);
    const [, gap, period] = visible.props.children;
    const gapText = gap.type(gap.props);
    const periodText = period.type(period.props);
    assert.equal(visible.props.style[0].fontSize, 18 * scale);
    assert.equal(visible.props.children[0], clock[0].text);
    assert.equal(gapText.props.style[0].fontSize, 8 * scale);
    assert.equal(gapText.props.children, '\u00a0');
    assert.equal(periodText.props.style[0].fontSize, 12 * scale);
    assert.equal(periodText.props.style[0].fontFamily, 'RemiloTitle');
    assert.equal(periodText.props.children, 'PM');
    const samples = [
      { role: 'clock', text: '6:19\u202fPM' },
      { role: 'clock', text: '6:19\u202fPM', clock },
      { role: 'dock', text: 'Agenda' },
    ];
    const measured = [];
    const probe = style.TextWidthProbe({
      samples,
      onMeasure: (...args) => measured.push(args),
    });
    const [original, refined, dock] = probe.props.children;
    assert.notEqual(original.key, refined.key);
    assert.equal(original.type, style.ContainedText);
    assert.equal(refined.type, style.ContainedClock);
    assert.equal(dock.type, style.ContainedText);
    const rendered = refined.type(refined.props);
    assert.equal(rendered.props.children[1].props.role, gap.props.role);
    assert.equal(rendered.props.children[2].props.role, period.props.role);
    refined.props.onLayout({ nativeEvent: { layout: { width: 78.5 } } });
    assert.deepEqual(measured, [[1, 79]]);
    for (const plain of ['上午9:00', '18:19', 'All day']) {
      const label = style.ContainedClock({ clock: plain });
      assert.equal(label.type(label.props).props.children, plain);
    }
  }
});

test('shared width probe publishes complete measurements and rejects superseded samples', () => {
  const pending = { current: null };
  let measured;
  let publications = 0;
  let previous;
  const style = compile('src/ui/contained-style.tsx', {
    react: {
      useRef: () => pending,
      useState: () => [
        measured,
        (value) => {
          measured = value;
          publications++;
        },
      ],
      useLayoutEffect: (effect, deps) => {
        if (!previous || deps.some((value, index) => value !== previous[index])) {
          previous = deps;
          effect();
        }
      },
      useCallback: (callback) => callback,
    },
    'react/jsx-runtime': {},
    'react-native': {},
    './theme': {},
    './atmosphere.generated': compile('src/ui/atmosphere.generated.ts'),
  });
  const old = style.useTextWidths('English 12-hour', 3);
  old.report(0, 140);
  old.report(1, 88);
  assert.equal(publications, 0);
  const current = style.useTextWidths('Chinese 12-hour', 2);
  old.report(2, 79);
  assert.equal(publications, 0);
  current.report(0, 140);
  current.report(1, 95);
  current.report(1, 95);
  assert.equal(publications, 1);
  assert.deepEqual(Array.from(style.useTextWidths('Chinese 12-hour', 2).widths), [140, 95]);
  assert.equal(style.useTextWidths('English 24-hour', 2).widths, undefined);
});
function loadPresentation() {
  const generated = compile('src/ui/atmosphere.generated.ts');
  const colors = compile('src/ui/colors.ts', { './atmosphere.generated': generated });
  const appearance = compile('src/domain/appearance.ts');
  const tokens = compile('src/ui/tokens.ts', { './atmosphere.generated': generated });
  const environment = { system: 'light', setting: 'system', atmosphere: 'sky' };
  const contexts = [];
  const theme = compile('src/ui/theme.tsx', {
    react: {
      createContext: (value) => {
        const context = { value, Provider: Symbol('Provider') };
        contexts.push(context);
        return context;
      },
      useContext: (context) => context.value,
      useState: (value) => [typeof value === 'function' ? value() : value, () => {}],
      useRef: (value) => ({ current: value }),
      useMemo: (compute) => compute(),
      useEffect: () => {}, // Host fixture does not run foreground timers/native observation.
    },
    'react/jsx-runtime': { jsx: (type, props) => ({ type, props }) },
    'react-native': {
      useColorScheme: () => environment.system,
      AppState: { currentState: 'active' },
    },
    '../../modules/remilo-alarm/src/RemiloAlarmModule': {},
    './native': {
      useSettings: () => ({
        data:
          environment.setting == null
            ? undefined
            : { theme: environment.setting, atmosphere: environment.atmosphere },
      }),
    },
    './colors': colors,
    '../domain/appearance': appearance,
    './tokens': tokens,
    './atmosphere.generated': generated,
  });
  return { theme, colors, appearance, environment, contexts };
}

function loadPreview(search) {
  const time = compile('src/domain/time.ts');
  return compile(
    'verification/ui/preview-engine.ts',
    {
      './preview-routines': compile(
        'verification/ui/preview-routines.ts',
        { '../../src/domain/time': time },
        { structuredClone },
      ),
      '../../src/domain/time': time,
      '../../src/domain/repeat': compile('src/domain/repeat.ts'),
      '../../src/domain/alert-eligibility': compile('src/domain/alert-eligibility.ts'),
    },
    { URLSearchParams, ...(search == null ? {} : { window: { location: { search } } }) },
  ).default;
}

test('Next fixture retains the earliest eligible instant across pages and filters', async () => {
  const engine = loadPreview('?reviewNext=paged');
  const first = await engine.queryReminders({ view: 'agenda' }, null);
  const second = await engine.queryReminders({ view: 'agenda' }, first.nextCursor);
  assert.equal(first.earliestScheduledAlertMs, second.earliestScheduledAlertMs);
  assert.equal(first.items.filter((item) => item.isNext).length, 1);
  assert.equal(second.items.filter((item) => item.isNext).length, 1);
  for (const scope of [{ search: 'Later' }, { listId: 'work' }, { view: 'today' }]) {
    const filtered = await engine.queryReminders({ view: 'agenda', ...scope }, null);
    assert.equal(filtered.earliestScheduledAlertMs, first.earliestScheduledAlertMs);
    assert.equal(
      filtered.items.some((item) => item.isNext),
      false,
    );
  }
});

test('fixture scene/brightness controls recognize all ten pairs and ignore unknown or missing values', async () => {
  for (const scene of ['sunrise', 'sky', 'evening', 'night', 'plain'])
    for (const brightness of ['light', 'dark']) {
      const settings = await loadPreview(
        `?reviewScene=${scene}&reviewBrightness=${brightness}`,
      ).getSettings();
      assert.equal(settings.atmosphere, scene);
      assert.equal(settings.theme, brightness);
    }
  for (const search of [undefined, '?reviewScene=retired-palette&reviewBrightness=invalid']) {
    const settings = await loadPreview(search).getSettings();
    assert.equal(settings.atmosphere, 'automatic');
    assert.equal(settings.theme, 'light');
  }
  const settings = await loadPreview(
    '?reviewScene=automatic&reviewBrightness=system',
  ).getSettings();
  assert.equal(settings.atmosphere, 'automatic');
  assert.equal(settings.theme, 'system');
});

test('fixture language changes emit a confirmed snapshot and preserve authored content, clock and receipt identity', async () => {
  const preview = loadPreview('?reviewSystemLanguages=fr,zh-Hant-TW,zh-SG&reviewClock=24');
  assert.equal((await preview.getTimeDisplayPreferences()).resolvedLanguage, 'zh-Hans');
  const before = await preview.getOccurrence('review'),
    snapshots = [];
  const listener = preview.addListener('onTimeDisplayPreferencesChanged', (value) =>
    snapshots.push(value),
  );
  const command = {
    kind: 'Settings',
    expectedRevision: 1,
    operationId: 'language-command',
    language: 'en',
  };
  await preview.applyCommand(command);
  await preview.applyCommand(command);
  assert.equal((await preview.getTimeDisplayPreferences()).resolvedLanguage, 'en');
  assert.equal((await preview.getTimeDisplayPreferences()).uses24HourClock, true);
  assert.equal((await preview.getSettings()).revision, 2);
  assert.ok(snapshots.some((value) => value.resolvedLanguage === 'en'));
  assert.deepEqual(await preview.getOccurrence('review'), before);
  listener.remove();
});

test('startup and permission retry fixtures recover only on the next operation', async () => {
  const preview = loadPreview(
    '?reviewStartup=retry&reviewLanguage=zh-Hans&reviewPermissions=retry',
  );
  await assert.rejects(preview.getTimeDisplayPreferences(), /language unavailable/);
  assert.equal((await preview.getTimeDisplayPreferences()).resolvedLanguage, 'zh-Hans');
  // The first permission query has one automatic retry before the user action.
  await assert.rejects(preview.getCapabilities(), /could not be checked/);
  await assert.rejects(preview.getCapabilities(), /could not be checked/);
  assert.equal((await preview.getCapabilities()).notifications, true);
});

test('review fixtures cover empty/single lists and unavailable/blocked permission queries', async () => {
  assert.equal((await loadPreview('?reviewLists=empty').queryLists()).length, 0);
  assert.equal((await loadPreview('?reviewLists=single').queryLists()).length, 1);
  await assert.rejects(
    loadPreview('?reviewPermissions=error').getCapabilities(),
    /could not be checked/,
  );
  const blocked = await loadPreview('?reviewPermissions=blocked').getCapabilities();
  assert.equal(blocked.exactAlarms, false);
  assert.equal(blocked.notifications, false);
});

test('test lost-reply fixture retries the identified reminder without creating a duplicate', async () => {
  const engine = loadPreview('?reviewLostReply=1');
  await assert.rejects(engine.scheduleTestAlarm('tile-review-test'), /reply lost/);
  const confirmed = await engine.scheduleTestAlarm('tile-review-test');
  const repeated = await engine.scheduleTestAlarm('tile-review-test');
  assert.ok(confirmed.occurrence);
  assert.equal(repeated.occurrence.id, confirmed.occurrence.id);
});

test('export review stays in memory and retries a synthetic share failure', async () => {
  const { Directory, File, Paths } = compile('verification/ui/preview-files.ts');
  const file = new File(new Directory(Paths.cache, 'exports'), 'fixture.json');
  file.create();
  file.write('synthetic backup');
  assert.match(file.uri, /^memory:\/\//);
  assert.equal(await file.text(), 'synthetic backup');
  await assert.rejects(File.pickFileAsync(), /requires the Android app/);
  const sharing = compile(
    'verification/ui/preview-sharing.ts',
    {},
    { URLSearchParams, window: { location: { search: '?reviewShare=failed-once' } } },
  );
  assert.equal(await sharing.isAvailableAsync(), true);
  await assert.rejects(sharing.shareAsync(file.uri), /unavailable/);
  await sharing.shareAsync(file.uri);
});

test('preference saves keep the toolbar footprint stable and reserve inline feedback for recovery', () => {
  const jsx = (type, props) => ({ type, props });
  const settings = { saving: true, preferenceFields: ['vibration'] };
  const retry = () => {};
  const { PreferenceFeedback, PreferenceProgress } = compile('src/ui/preference-feedback.tsx', {
    'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'Fragment' },
    'react-native': { View: 'View', ActivityIndicator: 'ActivityIndicator' },
    'expo-router': { useIsFocused: () => true },
    './components': { ActionFeedback: 'Feedback', Button: 'Button', DelayedProgress: 'Delayed' },
    './native': { useSettings: () => settings, preferences: { retry } },
    './theme': { useTheme: () => ({ accent: '#111111' }) },
  });
  const idle = PreferenceProgress({ saving: false });
  const active = PreferenceProgress({ saving: true });
  assert.deepEqual(active.props.style, idle.props.style);
  assert.equal(active.props.children.type, 'Delayed');
  assert.equal(active.props.children.props.children.props.accessibilityRole, 'progressbar');
  assert.equal(PreferenceFeedback({ fields: ['vibration'] }), null);

  settings.saving = false;
  settings.saveError = 'Could not save this change.';
  assert.equal(PreferenceFeedback({ fields: ['theme'] }), null);
  const [feedback, button] = PreferenceFeedback({ fields: ['vibration'] }).props.children;
  assert.equal(feedback.props.message, settings.saveError);
  assert.equal(button.props.onPress, retry);
});

test('Settings prepares only on confirmation and hands off the captured backup on explicit retries', async () => {
  const { HandoffScope } = compile('src/domain/handoff.ts');
  const scope = new HandoffScope(true);
  scope.focus(true);
  const slots = [],
    shared = [];
  let index = 0,
    attempts = 0,
    buttons;
  const sharing = {
    isAvailableAsync: async () => true,
    shareAsync: async (uri, options) => {
      shared.push([uri, options.mimeType]);
      if (shared.length === 1) throw new Error('Share failed');
    },
  };
  const copies = [];
  let confirmSave;
  const { useBackupExport: renderExport } = compile('src/ui/backup-export.tsx', {
    'react/jsx-runtime': {},
    'react-native': {},
    react: {
      useEffect: () => {},
      useRef: (value) => (slots[index++] ??= { current: value }),
      useState: () => {
        const slot = index++;
        return [slots[slot], (value) => (slots[slot] = value)];
      },
    },
    'expo-file-system': compile('verification/ui/preview-files.ts'),
    'expo-sharing': sharing,
    './components': {},
    './form-viewport': {},
    './route-focus': {},
    './tokens': {},
    './confirmation': {
      useAppearanceConfirmation: () => (_title, _message, choices) => (buttons = choices),
    },
    './handoff': {
      usePageHandoff: () => ({
        scope,
        commit: (ticket, apply) => {
          if (scope.canPublish(ticket)) apply();
        },
      }),
    },
    './native': {
      engine: () => ({
        prepareBackupExport: async () => {
          attempts++;
          if (attempts === 2) throw new Error('Replacement failed');
          return { uri: 'memory://backup/' + attempts, bytes: 124 };
        },
        saveBackupCopy: (uri, bytes) => {
          copies.push([uri, bytes]);
          return new Promise((resolve) => (confirmSave = resolve));
        },
      }),
    },
  });
  const render = () => {
    index = 0;
    return renderExport();
  };
  render().request();
  assert.equal(attempts, 0);
  buttons.find((choice) => choice.style === 'cancel').onPress?.();
  assert.equal(attempts, 0);
  render().request();
  const create = buttons.find((choice) => choice.style !== 'cancel').onPress;
  const first = create();
  assert.equal(render().operation, 'prepare');
  await Promise.all([first, create()]);
  assert.equal(attempts, 1);
  assert.equal(render().result.status, 'ready');
  assert.deepEqual(shared, []);
  const share = render().share;
  await Promise.all([share(), share()]);
  assert.equal(render().result.status, 'shareFailed');
  await render().share();
  assert.equal(render().result.status, 'returned');
  await render().create();
  assert.equal(render().result.prepared.previous, true);
  const save = render().save;
  const cancelled = save();
  await save();
  assert.equal(render().operation, 'save');
  assert.deepEqual(copies, [['memory://backup/1', 124]]);
  confirmSave('cancelled');
  await cancelled;
  assert.equal(render().result.status, 'cancelled');
  assert.equal(render().result.prepared.previous, true);
  const failed = render().save();
  confirmSave('closeFailed');
  await failed;
  assert.equal(render().result.status, 'closeFailed');
  assert.equal(render().result.prepared.previous, true);
  await render().share();
  assert.deepEqual(shared, Array(3).fill(['memory://backup/1', 'application/zip']));
  assert.equal(attempts, 2);
  await render().create();
  const stale = render().share();
  scope.focus(false);
  scope.focus(true);
  await stale;
  assert.equal(shared.length, 3);
  assert.equal(render().result.status, 'idle');
  const interrupted = render().create();
  scope.foregroundChanged(false);
  scope.foregroundChanged(true);
  await interrupted;
  assert.equal(render().result.status, 'idle');
  assert.equal(render().result.prepared.previous, true);
  await render().share();
  assert.deepEqual(shared[3], ['memory://backup/3', 'application/zip']);
  render().result.prepared.file.exists = false;
  await render().share();
  assert.equal(render().result.status, 'expired');
  assert.equal(render().result.prepared, undefined);
  assert.equal(shared.length, 4);
});

test('long-text fixture supplies bounded English/Chinese content consistently across list membership and repeats', async () => {
  const engine = loadPreview('?reviewText=long'),
    lists = await engine.queryLists();
  assert.ok(lists.every((list) => list.name.includes('家庭') && list.name.length <= 60));
  const item = await engine.getOccurrence('review');
  assert.match(item.title, /Check every detail/);
  assert.match(item.title, /检查全部细节/);
  assert.ok(item.title.length <= 200);
  assert.match(item.notes, /original Event, Due and Next alert/);
  assert.match(item.notes, /光标/);
  assert.ok(item.notes.length < 4000);
  assert.equal(item.listName, lists.find((list) => list.id === item.listId).name);
  const repeat = await engine.getSeries('daily');
  assert.match(repeat.template.title, /检查全部细节/);
  assert.match(repeat.template.notes, /光标/);
  assert.ok(
    !(await loadPreview('?reviewText=unknown').getOccurrence('review')).title.includes(
      '检查全部细节',
    ),
  );
});

test('lost-reply fixture commits once and acknowledges the same receipt on retries', async () => {
  const engine = loadPreview('?reviewLostReply=1'),
    command = {
      kind: 'Create',
      title: 'Lost reply review',
      operationId: 'same-save',
      eventStartMs: Date.now() + 600_000,
    };
  await assert.rejects(engine.applyCommand(command), /reply was lost/);
  const after = await engine.queryReminders({ view: 'agenda', search: command.title }, null);
  assert.equal(after.total, 1);
  const retry = await engine.applyCommand(command),
    again = await engine.applyCommand(command);
  assert.equal(retry.occurrence.id, after.items[0].id);
  assert.equal(again.occurrence.revision, retry.occurrence.revision);
  assert.equal(
    (await engine.queryReminders({ view: 'agenda', search: command.title }, null)).total,
    1,
  );
  assert.equal(
    (await engine.applyCommand({ ...command, title: '', operationId: 'invalid-save' })).status,
    'Rejected',
  );
  const ordinary = loadPreview('?reviewLostReply=true');
  assert.equal((await ordinary.applyCommand(command)).status, 'Scheduled');
});

test('presentation stress scale is isolated, SSR-safe and retained through fixture navigation', () => {
  const ordinary = compile('src/ui/presentation-preview.tsx', {
    'react/jsx-runtime': { Fragment: 'fragment', jsx: (type, props) => ({ type, props }) },
  }).default;
  const ordinaryTree = ordinary({ children: 'ordinary' });
  assert.equal(ordinaryTree.type, 'fragment');
  assert.equal(ordinaryTree.props.children, 'ordinary');
  const colors = { fixture: true },
    provider = Symbol('presentation');
  for (const [search, expected] of [
    [undefined, undefined],
    ['?reviewScale=1.15', 1.15],
    ['?reviewScale=2', 2],
    ['?reviewScale=3', undefined],
  ]) {
    let initialized = false,
      retained;
    const window = { location: { search } };
    const preview = compile(
      'verification/ui/presentation-preview.tsx',
      {
        ...Object.fromEntries(
          [
            ...read('verification/ui/presentation-preview.tsx').matchAll(
              /require\('([^']+\.ttf)'\)/g,
            ),
          ].map((match) => [match[1], match[1]]),
        ),
        'expo-font': {
          useFonts: (fonts) => {
            assert.deepEqual(Object.keys(fonts).sort(), [
              'RemiloClock',
              'RemiloDisplay',
              'RemiloSymbols',
              'RemiloText',
              'RemiloTitle',
            ]);
            return [true, null];
          },
        },
        react: {
          useState: (initialize) => {
            if (!initialized) {
              initialized = true;
              retained = initialize();
            }
            return [retained, () => {}];
          },
        },
        'react/jsx-runtime': { jsx: (type, props) => ({ type, props }) },
        '../../src/ui/theme': { useTheme: () => colors, PresentationProvider: provider },
        './confirmation-preview': { ConfirmationPreview: 'ConfirmationPreview' },
      },
      { URLSearchParams, ...(search == null ? {} : { window }) },
    ).default;
    const rendered = preview({ children: 'fixture' });
    assert.equal(rendered.type, provider);
    assert.equal(rendered.props.colors, colors);
    assert.equal(rendered.props.fontScale, expected);
    window.location.search = '';
    assert.equal(preview({ children: 'next page' }).props.fontScale, rendered.props.fontScale);
  }
});

test('ordinary atmosphere and brightness settings resolve independently with safe fallbacks', () => {
  const { theme, colors, appearance, environment } = loadPresentation();
  for (const [setting, system, expected] of [
    ['light', 'dark', 'light'],
    ['dark', 'light', 'dark'],
    ['system', 'dark', 'dark'],
    ['system', 'light', 'light'],
    ['system', null, 'light'],
    [undefined, 'dark', 'dark'],
  ]) {
    Object.assign(environment, { setting, system });
    const provider = theme.ThemeProvider({ children: 'content' });
    assert.equal(provider.props.value.brightness, expected);
    const expectedScene =
      setting == null ? appearance.resolveAtmosphere(undefined, new Date()) : 'sky';
    assert.equal(provider.props.value.scene, expectedScene);
    assert.deepEqual(
      provider.props.children.props.children.props.foundation.colors,
      colors.atmosphereColors(expectedScene, expected),
    );
  }
  for (const atmosphere of ['sunrise', 'sky', 'evening', 'night', 'plain']) {
    Object.assign(environment, { setting: 'dark', system: 'light', atmosphere });
    const provider = theme.ThemeProvider({ children: 'content' });
    assert.equal(provider.props.value.scene, atmosphere);
    assert.equal(provider.props.value.brightness, 'dark');
    assert.deepEqual(
      provider.props.children.props.children.props.foundation.colors,
      colors.atmosphereColors(atmosphere, 'dark'),
    );
  }
  assert.equal(theme.useFontScaleOverride(), 1);
  assert.equal(theme.useReducedMotionOverride(), undefined);
  assert.equal(theme.useFoundationStyle(), null);
  assert.equal(theme.usePresentationState(), 'default');
});

test('contained text and essential controls keep contrast in every atmosphere and brightness', () => {
  const generated = compile('src/ui/atmosphere.generated.ts');
  const { atmosphereColors } = compile('src/ui/colors.ts', {
    './atmosphere.generated': generated,
  });
  function luminance(hex) {
    return [1, 3, 5].reduce((sum, index, channel) => {
      const srgb = Number.parseInt(hex.slice(index, index + 2), 16) / 255;
      const linear = srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
      return sum + linear * [0.2126, 0.7152, 0.0722][channel];
    }, 0);
  }
  for (const scene of ['sunrise', 'sky', 'evening', 'night', 'plain']) {
    for (const brightness of ['light', 'dark']) {
      const { useContainedColors: resolveColors, segmentColors } = compile(
        'src/ui/contained-style.tsx',
        {
          react: { useMemo: (initialize) => initialize() },
          'react/jsx-runtime': {},
          'react-native': {},
          './theme': {
            useTheme: () => atmosphereColors(scene, brightness),
            useAtmosphere: () => ({ scene, brightness }),
          },
          './atmosphere.generated': generated,
        },
      );
      const colors = resolveColors();
      const palette = atmosphereColors(scene, brightness);
      assert.equal(colors.sheetRow, palette.surface);
      assert.equal(colors.track, palette.track);
      assert.equal(colors.selectedSurface, palette.selectedSurface);
      assert.notEqual(colors.selectedSurface, colors.sheetRow);
      assert.equal(colors.accent, palette.accent);
      const pressedLuminance = luminance(colors.tonalPressed);
      // Compare each state against its own resting fill.
      for (const [rest, press] of [
        ['surface', 'tonalPressed'],
        ['sheetRow', 'tonalPressed'],
        ['soft', 'trackPressed'],
        ['selectedSurface', 'selectedPressed'],
      ]) {
        const pressedLuminance = luminance(colors[press]);
        const before = luminance(colors[rest]);
        const difference =
          brightness === 'dark'
            ? (pressedLuminance + 0.05) / (before + 0.05)
            : (before + 0.05) / (pressedLuminance + 0.05);
        assert.ok(difference >= 1.15, `${scene}-${brightness}: press should intensify ${rest}`);
      }
      for (const [role, ink] of Object.entries(colors.tonalPressedInk)) {
        const [low, high] = [luminance(ink), pressedLuminance].sort((a, b) => a - b);
        assert.ok((high + 0.05) / (low + 0.05) >= 4.5, `${scene}-${brightness}: pressed ${role}`);
      }
      for (const selected of [false, true])
        for (const pressed of [false, true])
          for (const disabled of [false, true]) {
            const { color, backgroundColor } = segmentColors(colors, selected, pressed, disabled);
            if (pressed && !disabled)
              assert.equal(backgroundColor, selected ? colors.primaryPressed : colors.trackPressed);
            const [low, high] = [luminance(color), luminance(backgroundColor)].sort(
              (a, b) => a - b,
            );
            assert.ok(
              (high + 0.05) / (low + 0.05) >= 4.5,
              JSON.stringify({ scene, brightness, selected, pressed, disabled }),
            );
          }
      const page = luminance(colors.background),
        card = luminance(colors.surface),
        track = luminance(colors.track);
      assert.ok(brightness === 'light' ? card > page && page > track : page < card && card < track);
      for (const [ink, surface, minimum = 4.5] of [
        ['ink', 'background'],
        ['ink', 'surface'],
        ['muted', 'surface'],
        ['ink', 'sheetRow'],
        ['muted', 'sheetRow'],
        ['danger', 'sheetRow'],
        ['disabledInk', 'sheetRow'],
        ['accent', 'sheetRow', 3],
        ['ink', 'tonalPressed'],
        ['focus', 'tonalPressed', 3],
        ['muted', 'tonalPressed', 3],
        ['danger', 'tonalPressed', 3],
        ['muted', 'soft'],
        ['accent', 'soft', 3],
        ['muted', 'track'],
        ['accentInk', 'accent'],
        ['selectedInk', 'selectedSurface'],
        ['segmentInk', 'segment'],
        ['next', 'surface'],
        ['warning', 'track'],
        ['warning', 'surface'],
        ['disabledInk', 'disabledSurface'],
        ['checkOutline', 'surface', 3],
        ['selectedInk', 'selectedSurface'],
        ['pressedOutline', 'selectedPressed', 3],
        ['focus', 'surface', 3],
        ['focus', 'track', 3],
        ['focus', 'background', 3],
        ['focus', 'selectedSurface', 3],
        ['checkOutline', 'selectedSurface', 3],
        ['selectedInk', 'track'],
        ['ink', 'track'],
        ['muted', 'selectedSurface'],
        ['warning', 'selectedSurface'],
      ]) {
        const [low, high] = [luminance(colors[ink]), luminance(colors[surface])].sort(
          (a, b) => a - b,
        );
        assert.ok(
          (high + 0.05) / (low + 0.05) >= minimum,
          `${scene}-${brightness}: ${ink}/${surface}`,
        );
      }
    }
  }
});

test('optional presentation inherits scale and motion and preserves an explicit false motion override', () => {
  const { theme, colors, contexts } = loadPresentation();
  contexts.find((context) => context.value === 1).value = 1.5;
  contexts.find((context) => context.value === undefined).value = true;
  const inherited = theme.PresentationProvider({
    colors: colors.palettes.dark,
    children: 'content',
  });
  assert.equal(inherited.props.value, colors.palettes.dark);
  assert.equal(inherited.props.children.props.value, 1.5);
  assert.equal(inherited.props.children.props.children.props.value, true);
  const explicit = theme.PresentationProvider({
    colors: colors.palettes.light,
    fontScale: 2,
    reducedMotion: false,
    children: 'content',
  });
  assert.equal(explicit.props.children.props.value, 2);
  assert.equal(explicit.props.children.props.children.props.value, false);
});

test('a modal returns focus once to a live owner after dismissal, never through a successor or blur', () => {
  const refs = [],
    timers = new Map(),
    frames = new Set(),
    delays = [],
    calls = [];
  let index = 0,
    confirmation = null,
    focused = true,
    allowed = true;
  const route = compile(
    'src/ui/route-focus.ts',
    {
      './confirmation-state': { confirmations: { getSnapshot: () => confirmation } },
      'expo-router/react-navigation': {},
      expo: {},
      'react-native': { Platform: { OS: 'web' } },
      './atmosphere.generated': compile('src/ui/atmosphere.generated.ts'),
      react: {
        useContext: () => ({ isFocused: () => focused }),
        useCallback: (f) => f,
        useSyncExternalStore: (_, get) => get(),
        useRef: (value) => (refs[index++] ??= { current: value }),
        useEffect: (effect) => effect(),
      },
    },
    {
      setTimeout: (fn, ms) => {
        delays.push(ms);
        timers.set(fn, fn);
        return fn;
      },
      clearTimeout: (id) => timers.delete(id),
      requestAnimationFrame: (fn) => frames.add(fn),
      cancelAnimationFrame: (fn) => frames.delete(fn),
    },
  );
  const trigger = { current: { focus: (options) => calls.push(options.preventScroll) } };
  const render = (visible, pending = false, reduced = false) => {
    index = 0;
    route.useModalReturnFocus(visible, trigger, () => allowed, reduced, pending);
  };
  const flush = () => {
    for (const fn of timers.values()) fn();
    timers.clear();
  };
  render(true);
  render(false, true);
  flush();
  assert.equal(calls.length, 0);
  render(false);
  flush();
  assert.deepEqual(calls, [true]);
  assert.ok(delays.at(-1) > 0);
  // Let an older timer fire even after a rapid reopen or a new modal takes ownership.
  render(true);
  render(false);
  render(true);
  flush();
  render(false);
  focused = false;
  flush();
  focused = true;
  render(true);
  render(false);
  allowed = false;
  flush();
  allowed = true;
  render(true);
  confirmation = {};
  render(false);
  confirmation = null;
  flush();
  render(true);
  render(false);
  confirmation = {};
  flush();
  confirmation = null;
  render(true);
  render(false);
  trigger.current.isConnected = false;
  flush();
  trigger.current.isConnected = true;
  render(true);
  render(false);
  trigger.current.disabled = true;
  flush();
  assert.deepEqual(calls, [true]);
  trigger.current.disabled = false;
  render(true);
  render(false, false, true);
  flush();
  assert.equal(delays.at(-1), 0);
  assert.deepEqual(calls, [true]);
  for (const frame of frames) frame();
  assert.deepEqual(calls, [true, true]);
});

// Keep the actual sheet, including its header, in the presentation tree. Only
// the native gesture recognizer and animation runtime are simulated here.
function sheetSurface(dependencies, animations = {}) {
  function chain() {
    return this;
  }
  const shared = (value) => ({ get: () => value, set: (next) => (value = next) });
  const handle = (key) =>
    function (callback) {
      this[key] = callback;
      return this;
    };
  return compile('src/ui/sheet-surface.tsx', {
    ...dependencies,
    './sheet-drag': compile('src/ui/sheet-drag.ts'),
    './sheet-motion': compile('src/ui/sheet-motion.ts'),
    'react-native-gesture-handler': {
      GestureDetector: 'GestureDetector',
      State: { BEGAN: 2 },
      Gesture: {
        Pan: () => ({
          enabled: chain,
          maxPointers: chain,
          activeOffsetY: chain,
          failOffsetY: chain,
          failOffsetX: chain,
          manualActivation: chain,
          onBegin: handle('begin'),
          onStart: handle('start'),
          onFinalize: handle('finalize'),
          onTouchesDown: handle('down'),
          onTouchesMove: handle('move'),
          onUpdate: handle('update'),
          onEnd: handle('end'),
        }),
      },
    },
    'react-native-reanimated': {
      default: { View: 'AnimatedView' },
      Easing: { out: (curve) => curve, cubic: (t) => t ** 3 },
      cancelAnimation: () => {},
      createAnimatedComponent: (component) => component,
      useSharedValue: shared,
      useDerivedValue: (get) => ({ get }),
      useAnimatedReaction: () => {},
      useAnimatedRef: () => () => {},
      useScrollOffset: () => shared(0),
      useAnimatedStyle: (style) => style(),
      withTiming: (target) => target,
      ...animations,
    },
    'react-native-worklets': {
      scheduleOnRN: (callback) => callback(),
      scheduleOnUI: (callback) => callback(),
    },
  });
}

function sheetMotionDriver(props = {}, parent = null) {
  const values = [],
    reactions = [],
    flights = [];
  const calls = { closeRequests: 0, removals: 0 };
  let slot = 0;
  const cleanups = [];
  const cleanup = () => cleanups.splice(0).forEach((release) => release());
  const jsx = (type, props) => ({ type, props });
  const surface = sheetSurface(
    {
      react: {
        createContext: () => ({ Provider: 'Provider' }),
        useContext: () => parent,
        useRef: (current) => (values[slot++] ??= { current }),
        useReducer: (reduce, initial) => {
          const index = slot++;
          const state = (values[index] ??= { value: initial });
          state.dispatch ??= (change) => (state.value = reduce(state.value, change));
          return [state.value, state.dispatch];
        },
        useLayoutEffect: (fn) => {
          const release = fn();
          if (release) cleanups.push(release);
        },
      },
      'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'Fragment' },
      'react-native': { StyleSheet: { create: (styles) => styles } },
      'react-native-safe-area-context': { SafeAreaView: 'SafeAreaView' },
      './sheet-presence': { SheetExit: { Provider: 'Provider' } },
      './tokens': { space: {} },
      './contained-style': { contained: { layout: {} } },
      './confirmation-state': { confirmations: { getSnapshot: () => null } },
      './route-focus': {
        useRouteFocus: () => ({ isFocused: () => true }),
        useWebInert: (inactive) => ({ inactive }),
      },
    },
    {
      useSharedValue: (value) =>
        (values[slot++] ??= {
          get: () => value,
          set: (next) => {
            value = next;
          },
        }),
      useAnimatedReaction: (read, react) => {
        let previous = null;
        reactions.push(() => {
          const value = read();
          react(value, previous);
          previous = value;
        });
      },
      useAnimatedStyle: (read) => read,
      withTiming: (target, config, complete) => {
        flights.push({ target, config, complete });
        return target;
      },
    },
  );
  const render = (closing) => {
    cleanup();
    slot = 0;
    reactions.length = 0;
    return surface.SheetSurface({
      onClose: () => calls.closeRequests++,
      onExited: closing ? () => calls.removals++ : undefined,
      reduced: false,
      ...props,
    }).props.children;
  };
  return { render, cleanup, flights, calls, measure: () => reactions.forEach((run) => run()) };
}

test('nested modals and transparent routes shade the mounted parent and release it after exit', () => {
  for (const route of [false, true]) {
    const stack = new Map();
    const parent = sheetMotionDriver({
      routeLink: route ? { stack, key: 'detail', depth: 0 } : undefined,
    });
    const [, panel] = parent.render(false);
    panel.props.onLayout({ nativeEvent: { layout: { height: 400 } } });
    parent.measure();
    const context = panel.props.children[1].props.children.props.value;
    const child = sheetMotionDriver(
      {
        reveal: 64,
        routeLink: route ? { stack, key: 'edit', parentKey: 'detail', depth: 1 } : undefined,
      },
      route ? null : context,
    );
    const [backdrop, foreground] = child.render(false);
    foreground.props.onLayout({ nativeEvent: { layout: { height: 600 } } });
    child.measure();
    const [background, covered] = parent.render(false);
    const motion = () => covered.props.style.at(-1)();
    const shade = () => covered.props.children.at(-1).props.style.at(-1)().opacity;
    assert.equal(motion().opacity, 1);
    assert.equal(motion().transform[0].translateY, -264, 'A taller child leaves a header visible');
    assert.equal(background.props.children.props.style.at(-1)().opacity, 1);
    assert.equal(backdrop.props.children.props.style.at(-1)().opacity, 0);
    assert.equal(shade(), 1);
    assert.equal(covered.props.importantForAccessibility, 'no-hide-descendants');
    assert.equal(covered.props.pointerEvents, 'none');
    assert.equal(covered.props['aria-hidden'], true);
    assert.equal(covered.props.ref.inactive, true);
    background.props.onPress();
    assert.equal(parent.calls.closeRequests, 0);
    const drag = foreground.props.children[0].props.gesture;
    drag.start();
    drag.update({ translationY: 300 });
    assert.equal(shade(), 0.5);
    assert.equal(motion().transform[0].translateY, 0);
    child.cleanup();
    const [, restored] = parent.render(false);
    assert.equal(restored.props.pointerEvents, 'auto');
    assert.equal(restored.props.importantForAccessibility, 'auto');
    assert.equal(restored.props['aria-hidden'], false);
    assert.equal(restored.props.ref.inactive, false);
    assert.equal(restored.props.style.at(-1)().transform[0].translateY, 0);
    parent.cleanup();
    assert.equal(stack.size, 0);
  }
});

test('a moving editor keeps its travel distance through keyboard resize and adopts the new height at rest', () => {
  let progress = 1;
  const driver = sheetMotionDriver({
    anchoredTop: true,
    routeProgress: { get: () => progress, set: (value) => (progress = value) },
  });
  const [, sheet] = driver.render(false);
  const position = () => sheet.props.style.at(-1)().transform[0].translateY;
  const resize = (height) => {
    sheet.props.onLayout({ nativeEvent: { layout: { height } } });
    driver.measure();
  };
  resize(824);
  assert.equal(driver.flights.length, 1);
  progress = 0.5;
  assert.equal(position(), 412);
  resize(612);
  resize(500);
  assert.equal(position(), 412);
  assert.equal(driver.flights.length, 1);
  progress = 0;
  driver.measure();
  assert.equal(position(), 0);
  const drag = sheet.props.children[0].props.gesture;
  drag.start();
  drag.update({ translationY: 100 });
  assert.equal(position(), 100);
  assert.equal(progress, 0.2);
  driver.render(true);
  assert.equal(position(), 500);
});

test('sheet exit keeps the drag position and background until completion and ignores stale completions', () => {
  const { render, measure, flights, calls } = sheetMotionDriver();
  const [backdrop, sheet] = render(false);
  const position = () => sheet.props.style.at(-1)().transform[0].translateY;
  const opacity = () => backdrop.props.children.props.style.at(-1)().opacity;
  sheet.props.onLayout({ nativeEvent: { layout: { height: 480 } } });
  measure();
  assert.equal(position(), 0);
  const drag = sheet.props.children[0].props.gesture;
  const event = { translationX: 0, translationY: 120, velocityY: 1200 };
  drag.start();
  drag.update(event);
  drag.end(event, true);
  assert.equal(calls.closeRequests, 1);
  assert.equal(position(), 120);
  assert.equal(opacity(), 0.75);
  render(true);
  const first = flights.at(-1);
  assert.equal(first.target, 1);
  assert.ok(first.config.easing(0.01) > 0);
  assert.equal(position(), 480);
  assert.equal(opacity(), 0);
  assert.equal(calls.removals, 0);
  render(false);
  first.complete(true);
  assert.equal(calls.removals, 0);
  assert.equal(position(), 0);
  render(true);
  flights.at(-1).complete(true);
  assert.equal(calls.removals, 1);
});

test('sheets restore surface foregrounds and controls across all ten appearance pairs', () => {
  for (const language of ['en', 'zh-Hans'])
    for (const fontScale of [1, 2])
      for (const scene of ['sunrise', 'sky', 'evening', 'night', 'plain'])
        for (const brightness of ['light', 'dark']) {
          localizationFixture().confirmLanguage(language);
          const { theme, colors, contexts } = loadPresentation();
          contexts.find((context) => context.value?.scene === 'sky').value = { scene, brightness };
          const palette = colors.atmosphereColors(scene, brightness);
          const generated = compile('src/ui/atmosphere.generated.ts');
          const tokens = compile('src/ui/tokens.ts', { './atmosphere.generated': generated });
          const jsx = (type, props, key) => ({ type, props, key });
          let controlFocused = true;
          const formEvents = [];
          let windowHeight = 915;
          const dependencies = {
            ...Object.fromEntries(
              [...read('src/ui/components.tsx').matchAll(/require\('([^']+\.webp)'\)/g)].map(
                (match) => [match[1], 'fixture-artwork'],
              ),
            ),
            react: {
              createContext: (value) => {
                const context = { value, Provider: Symbol('Provider') };
                contexts.push(context);
                return context;
              },
              useContext: (context) => context.value,
              useState: (value) => [value === false ? controlFocused : value, () => {}],
              useReducer: (_, value) => [value, () => {}],
              useLayoutEffect: () => {},
              useRef: (value) => ({ current: value }),
              useCallback: (callback) => callback,
              useEffect: () => {},
              useSyncExternalStore: (_, snapshot) => snapshot(),
              Children: {
                toArray: (children) =>
                  [children]
                    .flat(Infinity)
                    .filter((child) => child != null && typeof child !== 'boolean'),
              },
              isValidElement: (child) => child?.type != null,
            },
            'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'Fragment' },
            'react-native': {
              View: 'View',
              Text: 'Text',
              TextInput: 'TextInput',
              Pressable: 'Pressable',
              Modal: 'Modal',
              Keyboard: { dismiss: () => formEvents.push('dismiss') },
              Platform: { OS: 'web' },
              StyleSheet: { create: (styles) => styles, absoluteFill: { position: 'absolute' } },
              useWindowDimensions: () => ({ width: 412, height: windowHeight, fontScale: 1 }),
            },
            '@react-native-community/datetimepicker': {},
            'expo-router': {},
            'expo-linear-gradient': { LinearGradient: 'Gradient' },
            './header-transition': compile('src/ui/header-transition.ts'),
            'react-native-safe-area-context': { SafeAreaView: 'SafeAreaView' },
            'react-native-gesture-handler': { GestureHandlerRootView: 'GestureHandlerRootView' },
            './theme': theme,
            './contained-style': compile('src/ui/contained-style.tsx', {
              react: {
                useMemo: (initialize) => initialize(),
                useState: (value) => [value === false ? controlFocused : value, () => {}],
              },
              'react/jsx-runtime': { jsx, jsxs: jsx },
              'react-native': { Text: 'Text', View: 'View', Pressable: 'Pressable' },
              './theme': theme,
              './atmosphere.generated': generated,
            }),
            './tokens': tokens,
            './colors': colors,
            './time-display': { useTimeDisplay: () => ({}), useTimeFormatting: () => ({}) },
            '../domain/time-display': {},
            '../domain/time': {},
            './native': {},
            './motion': { useReducedMotion: () => theme.useReducedMotionOverride() },
            './route-focus': {
              useWebInert: () => null,
              useModalReturnFocus: (visible) => ({ visible, isFocused: () => true }),
              useRouteFocus: () => ({ focused: true, isFocused: () => true }),
            },
            './form-viewport': {
              FormViewport: (props) =>
                jsx('Viewport', {
                  scrollY: sheets.SheetBodyContext.value.scrollY,
                  children: [props.children, props.footer],
                }),
              useRevealInput: () => () => {},
              useFocusedGroup: () => null,
            },
            './atmosphere.generated': generated,
            './segment-picker': {},
            './scroll-continuation': { ScrollContinuation: 'ScrollContinuation' },
            './floating-surface': { FloatingSurface: 'FloatingSurface' },
            './snackbar-timeout': {},
            './confirmation-state': compile('src/ui/confirmation-state.ts'),
            '../domain/launcher-draft': compile('src/domain/launcher-draft.ts'),
            './disclosure-state': compile('src/ui/disclosure-state.ts'),
          };
          dependencies['./sheet-presence'] = compile('src/ui/sheet-presence.tsx', dependencies);
          const sheets = sheetSurface(dependencies);
          dependencies['./icons'] = compile('src/ui/icons.tsx', dependencies);
          dependencies['./app-bar'] = compile('src/ui/app-bar.tsx', dependencies);
          const components = compile('src/ui/components.tsx', {
            ...dependencies,
            './sheet-surface': sheets,
          });
          const loading = components.QueryState({ loading: true });
          assert.equal(loading.type, components.DelayedProgress);
          assert.equal(loading.props.children.props.loading, true);
          const failed = components.QueryState({ loading: false, error: new Error('local read') });
          assert.equal(failed.props.children[0].props.tone, 'danger');
          // Model a foreground override at the trigger. A modal inherits React context.
          contexts.find((context) => context.value === 'default').value = 'focused';
          let pressedLabel;
          const render = (node) => {
            if (Array.isArray(node)) return node.map(render);
            if (node == null || typeof node !== 'object') return node;
            const context = contexts.find((candidate) => candidate.Provider === node.type);
            if (context) {
              const previous = context.value;
              context.value = node.props.value;
              const rendered = render(node.props.children);
              context.value = previous;
              return rendered;
            }
            if (typeof node.type === 'function') return render(node.type(node.props));
            const { children, accessibilityLabel } = node.props;
            const content =
              node.type === 'Pressable' && typeof children === 'function'
                ? children({ pressed: pressedLabel != null && accessibilityLabel === pressedLabel })
                : children;
            return { ...node, props: { ...node.props, children: render(content) } };
          };
          const collect = (node) =>
            Array.isArray(node)
              ? node.flatMap(collect)
              : node && typeof node === 'object'
                ? [node, ...collect(node.props.children)]
                : [];
          const isGlyph = (node) =>
            node.type === 'Text' && node.props.style?.fontFamily === 'RemiloSymbols';
          let closes = 0;
          const content = jsx(components.Sheet, {
            purpose: 'commands',
            title: 'More',
            visible: true,
            onClose: () => closes++,
            children: jsx(components.SettingRow, {
              intent: 'navigation',
              label: 'Settings',
              icon: 'settings',
              description: 'App preferences',
              onPress: () => {},
            }),
            footer: jsx(components.Copy, { children: 'Footer' }),
          });
          const header = jsx(theme.PresentationProvider, {
            colors: { ...palette, ink: '#FFFFFF', muted: '#FFFFFF' },
            fontScale,
            reducedMotion: true,
            children: content,
          });
          const nodes = collect(
            render(
              jsx(theme.FoundationStyleProvider, {
                foundation: { colors: palette },
                children: header,
              }),
            ),
          );
          const styleOfText = (tree, label) =>
            Object.assign(
              {},
              ...[
                tree.find(
                  (node) =>
                    node.type === 'Text' &&
                    node.props.children === label &&
                    (label !== 'More' || node.props.accessibilityRole === 'header'),
                ).props.style,
              ].flat(),
            );
          const surface = palette;
          const titleStyle = styleOfText(nodes, 'More');
          assert.equal(titleStyle.color, surface.ink, scene + '/' + brightness);
          assert.equal(styleOfText(nodes, 'Settings').color, surface.ink);
          assert.equal(styleOfText(nodes, 'App preferences').color, surface.muted);
          assert.equal(styleOfText(nodes, 'Footer').color, surface.ink);
          assert.equal(
            titleStyle.fontSize,
            generated.presentation.contained.type.sheet.size * fontScale,
            'Text scale survives the boundary.',
          );
          if (language === 'zh-Hans') {
            assert.equal(titleStyle.lineHeight, 30 * fontScale);
            assert.equal(titleStyle.fontWeight, '500');
            assert.equal(styleOfText(nodes, 'Settings').lineHeight, 24 * fontScale);
            assert.equal(styleOfText(nodes, 'App preferences').lineHeight, 22 * fontScale);
          }
          assert.equal(
            nodes.find((node) => node.type === 'Modal').props.animationType,
            'none',
            'Reduced-motion context survives the boundary.',
          );
          const close = nodes.find(
            (node) =>
              node.type === 'Pressable' &&
              node.props.accessibilityLabel ===
                (language === 'zh-Hans' ? '关闭More' : 'Close More'),
          );
          assert.equal(
            close.props.style({ pressed: false })[0].borderColor,
            surface.focus,
            'Close uses surface focus treatment rather than scenic white.',
          );
          const detector = nodes.find((node) => node.type === 'GestureDetector');
          assert.ok(collect(detector).includes(close));
          assert.ok(!collect(detector).some((node) => node.type === 'Viewport'));
          const headerSpace = detector.props.children;
          assert.equal(headerSpace.props.accessible, false);
          headerSpace.props.onPress();
          assert.deepEqual(formEvents.splice(0), ['dismiss']);
          const editorControls = render(
            jsx(components.ControlSurface.Provider, {
              value: 'form',
              children: [
                jsx(components.Toggle, {
                  label: 'All day',
                  value: false,
                  layout: 'field',
                  onChange: (value) => formEvents.push(value),
                }),
                jsx(components.PickerField, {
                  label: 'Time',
                  accessibilityLabel: 'Time',
                  value: '09:00',
                  onPress: () => formEvents.push('pick'),
                }),
                jsx(components.Button, { label: 'Save', onPress: () => formEvents.push('save') }),
              ],
            }),
          );
          for (const control of collect(editorControls).filter((item) => item.type === 'Pressable'))
            control.props.onPress({ currentTarget: {} });
          assert.deepEqual(formEvents, ['dismiss', true, 'dismiss', 'pick', 'dismiss', 'save']);
          const pull = { translationX: 1, translationY: 120, velocityY: 0 };
          detector.props.gesture.update(pull);
          detector.props.gesture.end(pull, false);
          assert.equal(closes, 0, 'A cancelled pull leaves the sheet open.');
          detector.props.gesture.end(pull, true);
          assert.equal(closes, 1, 'Reduced motion still permits pull-down dismissal.');
          const backdrop = nodes.find(
            (node) =>
              node.props.accessibilityLabel === (language === 'zh-Hans' ? '关闭' : 'Dismiss'),
          );
          backdrop.props.onPress();
          assert.equal(closes, 2, 'The backdrop uses the same close action.');
          const body = nodes.find((node) => node.type === 'GestureDetector' && node !== detector);
          const { scrollY } = collect(body).find((node) => node.type === 'Viewport').props;
          const gesture = body.props.gesture;
          const touch = (x, y) => ({
            state: 2,
            numberOfTouches: 1,
            allTouches: [{ absoluteX: x, absoluteY: y }],
          });
          const decisions = [];
          const manager = {
            activate: () => decisions.push('pull'),
            fail: () => decisions.push('pass'),
          };
          const down = touch(80, 200);
          scrollY.set(50);
          gesture.down(down, manager);
          assert.deepEqual(decisions, ['pass'], 'A scrolled body yields for the entire touch.');
          scrollY.set(0);
          gesture.down(down, manager);
          gesture.move(touch(81, 197), manager);
          assert.equal(decisions.length, 1, 'A tap with slight movement stays a tap.');
          gesture.move(touch(81, 185), manager);
          assert.equal(decisions.at(-1), 'pass', 'An upward drag scrolls.');
          gesture.down(down, manager);
          gesture.move(touch(81, 224), manager);
          assert.equal(decisions.at(-1), 'pull');
          gesture.end(pull, true);
          assert.equal(closes, 3, 'The body shares the Close action at the top.');
          assert.ok(
            nodes.some(
              (node) =>
                isGlyph(node) &&
                node.props.children === '\ue8b8' && // settings
                node.props.style.color === surface.muted &&
                node.props.allowFontScaling === false,
            ),
          );
          const state = contexts.find((context) => context.value === 'focused');
          state.value = 'default';
          controlFocused = false;
          const renderSheet = (props) =>
            collect(
              render(
                jsx(theme.FoundationStyleProvider, {
                  foundation: { colors: palette, tokens: generated.presentation },
                  children: jsx(theme.PresentationProvider, {
                    ...header.props,
                    children: jsx(components.Sheet, { ...content.props, ...props }),
                  }),
                }),
              ),
            );
          const decision = jsx(components.Button, { label: 'Delete', variant: 'danger' });
          const cancel = () => {};
          for (windowHeight of [240, 915]) {
            const { props } = components.ConfirmationSheet({
              title: 'Review',
              visible: true,
              onClose: cancel,
              confirm: decision,
              children: 'Warning',
            });
            assert.equal(props.children[0], 'Warning');
            const pinned = windowHeight === 915;
            assert.equal(!!props.footer, pinned);
            assert.equal(!!props.children[1], !pinned);
            const pair = pinned ? props.footer.props.children : props.children[1];
            assert.equal(pair.type, components.ActionPair);
            const [dismiss, confirm] = pair.props.children;
            assert.equal(dismiss.props.onPress, cancel);
            assert.equal(dismiss.props.label, language === 'en' ? 'Cancel' : '取消');
            assert.equal(confirm, decision);
          }
          const editor = renderSheet({ children: jsx(components.Field, { label: 'Title' }) });
          const [, editorBody, field] = editor.filter((node) => node.type === 'GestureDetector');
          assert.ok(collect(field).some((node) => node.type === 'TextInput'));
          field.props.gesture.begin();
          editorBody.props.gesture.down(down, manager);
          editorBody.props.gesture.move(touch(81, 245), manager);
          assert.equal(decisions.at(-1), 'pass', 'A selection drag stays in the text field.');
          field.props.gesture.finalize();
          editorBody.props.gesture.down(down, manager);
          editorBody.props.gesture.move(touch(81, 245), manager);
          assert.equal(decisions.at(-1), 'pull', 'A new drag outside the field can dismiss.');
          const reviewed = renderSheet({
            children: jsx(components.ConnectedGroup, {
              children: [
                content.props.children,
                ...['Move to Trash', 'Delete permanently', 'Unavailable'].map((label, index) =>
                  jsx(components.SettingRow, {
                    label,
                    intent: 'action',
                    icon: 'delete',
                    onPress: () => {},
                    destructive: index !== 0,
                    disabled: index === 2,
                  }),
                ),
              ],
            }),
            footer: ['primary', 'outlined', 'danger', 'dangerOutline', 'neutral'].map((variant) =>
              jsx(components.Button, {
                variant,
                label: variant,
                accessibilityLabel: variant,
                onPress: () => {},
              }),
            ),
          });
          const styleOf = (text) => styleOfText(reviewed, text);
          const han = language === 'zh-Hans';
          const title = styleOf('More'),
            row = styleOf('Settings'),
            action = styleOf('primary');
          assert.equal(title.color, surface.ink);
          assert.equal(row.color, surface.ink);
          assert.equal(title.fontSize, 21 * fontScale);
          assert.equal(title.lineHeight, (han ? 30 : 28) * fontScale);
          assert.equal(row.lineHeight, (han ? 24 : 22) * fontScale);
          assert.equal(action.lineHeight, (han ? 24 : 22) * fontScale);
          assert.equal(han ? title.fontWeight : title.fontFamily, han ? '500' : 'RemiloTitle');
          assert.equal(han ? row.fontWeight : row.fontFamily, han ? '400' : 'RemiloText');
          assert.equal(han ? action.fontWeight : action.fontFamily, han ? '500' : 'RemiloTitle');
          const controls = reviewed.filter((node) => node.type === 'Pressable');
          const connectedRows = reviewed.filter(
            (node) =>
              node.type === 'View' &&
              node.props.style?.borderTopLeftRadius != null &&
              node.props.children?.type === 'Pressable',
          );
          assert.equal(connectedRows.length, 4);
          connectedRows.forEach(({ props }, index) => {
            assert.equal(props.style.backgroundColor, surface.surface);
            assert.notEqual(props.style.backgroundColor, surface.background);
            assert.equal(
              props.style.borderTopLeftRadius,
              index === 0 ? tokens.shape.group : tokens.shape.connectedInner,
            );
            assert.equal(
              props.style.borderBottomLeftRadius,
              index === 3 ? tokens.shape.group : tokens.shape.connectedInner,
            );
          });
          for (const [label, ink, iconInk] of [
            ['Move to Trash', surface.ink, surface.muted],
            ['Delete permanently', surface.danger, surface.danger],
            ['Unavailable', palette.disabledInk, palette.disabledInk],
          ]) {
            const control = controls.find((node) => node.props.accessibilityLabel === label);
            assert.equal(control.props.accessibilityState.disabled, label === 'Unavailable');
            assert.equal(styleOf(label).color, ink);
            assert.equal(collect(control).find(isGlyph).props.style.color, iconInk);
            assert.equal(control.props.style({ pressed: false }).backgroundColor, 'transparent');
            if (control.props.disabled)
              assert.equal(control.props.style({ pressed: true }).backgroundColor, 'transparent');
            else
              assert.equal(
                control.props.style({ pressed: true }).backgroundColor,
                surface.tonalPressed,
              );
          }
          const dismiss = controls.find(
            (node) => node.props.accessibilityLabel === close.props.accessibilityLabel,
          );
          assert.equal(dismiss.props.style({ pressed: false })[0].minWidth, 48);
          const buttons = controls.filter((node) => node.props.accessibilityState?.busy === false);
          assert.equal(buttons.length, 5);
          const buttonStyle = (button, pressed) =>
            Object.assign({}, ...button.props.style({ pressed }));
          const tonal = buttons.find((button) => button.props.accessibilityLabel === 'neutral');
          assert.equal(buttonStyle(tonal, false).backgroundColor, palette.soft);
          assert.equal(buttonStyle(tonal, false).borderColor, 'transparent');
          assert.equal(buttonStyle(tonal, true).backgroundColor, surface.trackPressed);
          for (const button of buttons) {
            const rest = buttonStyle(button, false),
              pressed = buttonStyle(button, true);
            for (const style of [rest, pressed]) {
              assert.equal(style.minHeight, 56);
              assert.equal(style.borderRadius, tokens.shape.roundAction);
              assert.equal(style.borderWidth, 2);
              assert.equal(style.transform, undefined);
            }
            assert.notDeepEqual(
              [rest.backgroundColor, rest.borderColor],
              [pressed.backgroundColor, pressed.borderColor],
            );
          }
          const picker = renderSheet({
            purpose: 'picker',
            children: jsx(components.ConnectedGroup, {
              radioGroup: true,
              children: ['This occurrence', 'This and following', 'Entire series'].map(
                (label, index) =>
                  jsx(components.Choice, {
                    label,
                    description: 'Scope details',
                    selected: index === 1,
                    onPress: () => {},
                  }),
              ),
            }),
          });
          const group = picker.find((node) => node.props.accessibilityRole === 'radiogroup');
          const radios = collect(group).filter((node) => node.props.accessibilityRole === 'radio');
          assert.deepEqual(
            radios.map(({ props }) => props.accessibilityState.checked),
            [false, true, false],
          );
          assert.equal(radios[1].props.accessibilityLabel, 'This and following, Scope details');
          assert.equal(
            radios[1].props.style({ pressed: false }).backgroundColor,
            surface.selectedSurface,
          );
          for (const radio of radios)
            assert.equal(
              radio.props.style({ pressed: true }).backgroundColor,
              radio.props.accessibilityState.checked
                ? surface.selectedPressed
                : surface.tonalPressed,
            );
          assert.equal(styleOfText(picker, 'Scope details').color, surface.muted);

          const filters = renderSheet({
            purpose: 'form',
            children: jsx(components.ConnectedGroup, {
              children: [
                jsx(components.CheckRow, { label: 'Overdue', selected: false, onPress: () => {} }),
                jsx(components.Choice, { label: 'No list', selected: false, onPress: () => {} }),
              ],
            }),
          });
          const rowStyles = ['checkbox', 'radio'].map((role) => {
            const control = filters.find((node) => node.props.accessibilityRole === role);
            assert.equal(control.props.accessibilityState.checked, false);
            assert.equal(
              control.props.style({ pressed: true }).backgroundColor,
              surface.tonalPressed,
            );
            return control.props.style({ pressed: false });
          });
          assert.equal(rowStyles[0].minHeight, 60);
          assert.notEqual(rowStyles[0].backgroundColor, 'transparent');
          assert.equal(rowStyles[0].backgroundColor, surface.surface);
          assert.notEqual(rowStyles[0].backgroundColor, surface.background);
          for (const key of [
            'minHeight',
            'paddingVertical',
            'paddingHorizontal',
            'backgroundColor',
          ])
            assert.equal(rowStyles[0][key], rowStyles[1][key]);
          assert.deepEqual(styleOfText(filters, 'Overdue'), styleOfText(filters, 'No list'));

          const form = renderSheet({
            purpose: 'form',
            children: jsx(components.ConnectedGroup, {
              children: [
                jsx(components.Toggle, { label: 'All day', value: false, onChange: () => {} }),
                content.props.children,
              ],
            }),
            footer: [false, true].map((guarded) =>
              jsx(components.Button, { label: 'Save', guarded, onPress: () => {} }),
            ),
          });
          const tiles = form.filter(
            ({ props }) =>
              props.style?.borderTopLeftRadius != null && props.children?.type === 'Pressable',
          );
          assert.deepEqual(
            tiles.map(({ props }) => props.children.props.accessibilityRole),
            ['switch', 'button'],
          );
          for (const { props } of tiles) {
            assert.equal(props.style.backgroundColor, rowStyles[0].backgroundColor);
            assert.equal(
              props.children.props.style({ pressed: true }).backgroundColor,
              surface.tonalPressed,
            );
          }
          const list = localizationFixture().t('m_6f202f54a7b2');
          const value = localizationFixture().t('m_eacd31d849f9');
          const listGroup = jsx(components.ConnectedGroup, {
            children: [
              jsx(components.SettingRow, {
                label: list,
                value,
                icon: 'checklist',
                intent: 'navigation',
                onPress: () => {},
              }),
              content.props.children,
            ],
          });
          pressedLabel = [list, value].join(', ');
          const held = renderSheet({ purpose: 'form', children: listGroup });
          const listTile = held.find((node) => node.props.accessibilityLabel === pressedLabel);
          const idleStyle = listTile.props.style({ pressed: false });
          assert.deepEqual(
            { ...listTile.props.style({ pressed: true }) },
            {
              ...idleStyle,
              backgroundColor: surface.tonalPressed,
            },
          );
          assert.equal(styleOfText(held, value).color, surface.tonalPressedInk.muted);
          assert.equal(styleOfText(held, 'App preferences').color, surface.muted);
          pressedLabel = undefined;
          const released = renderSheet({ purpose: 'form', children: listGroup });
          assert.equal(styleOfText(released, value).color, surface.muted);
          const page = collect(
            render(
              jsx(theme.FoundationStyleProvider, {
                foundation: { colors: palette, tokens: generated.presentation },
                children: jsx(components.ControlSurface.Provider, {
                  value: 'page',
                  children: listGroup,
                }),
              }),
            ),
          );
          const pageList = page.find(
            (node) => node.props.accessibilityLabel === [list, value].join(', '),
          );
          assert.equal(
            pageList.props.style({ pressed: true }).backgroundColor,
            surface.tonalPressed,
          );
          const expandable = renderSheet({
            purpose: 'form',
            children: jsx(components.Disclosure, { title: 'Options', expanded: false }),
          }).find((node) => node.props['aria-expanded'] === false);
          assert.equal(
            expandable.props.style({ pressed: false }).backgroundColor,
            surface.sheetRow,
          );
          assert.equal(
            expandable.props.style({ pressed: true }).backgroundColor,
            surface.tonalPressed,
          );
          const saves = form.filter((node) => node.props.accessibilityState?.busy === false);
          assert.deepEqual(
            saves.map(({ props }) => props.disabled),
            [false, true],
          );
          assert.equal(saves[1].props.accessibilityState.disabled, true);
          assert.deepEqual(buttonStyle(saves[0], false), buttonStyle(saves[1], false));

          controlFocused = true;
          const sounds = renderSheet({
            purpose: 'picker',
            children: jsx(components.ConnectedGroup, {
              children: jsx(components.Choice, {
                label: 'Remilo',
                selected: true,
                onPress: () => {},
                trailingAction: jsx('PreviewButton', {}),
              }),
            }),
          });
          const radio = sounds.find((node) => node.props.accessibilityRole === 'radio');
          const preview = sounds.find((node) => node.type === 'PreviewButton');
          const outline = sounds.find(
            ({ props }) =>
              props.pointerEvents === 'none' &&
              props.style?.at?.(-1)?.borderColor === surface.accent,
          );
          const tile = sounds.find(
            (node) => node.type === 'View' && node.props.children?.includes?.(radio),
          );
          assert.ok(collect(tile).includes(preview), 'Play belongs to the sound tile.');
          assert.ok(!collect(radio).includes(preview), 'Play is independent of selection.');
          assert.ok(
            tile.props.children.includes(outline),
            'The focus edge covers the entire tile.',
          );
          assert.equal(tile.props.style.backgroundColor, surface.selectedSurface);
          assert.equal(tile.props.style.overflow, 'hidden');
          assert.equal(
            radio.props.style({ pressed: false }).backgroundColor,
            tile.props.style.backgroundColor,
          );
          assert.equal(
            collect(radio).filter(isGlyph).length,
            1,
            'A separate selection mark remains visible.',
          );
        }
  localizationFixture().confirmLanguage('en');
});

test('ordinary reminder rows expose leading completion independently from opening and use a neutral glyph', () => {
  const rowSource = ts.createSourceFile(
    'row.tsx',
    read('src/ui/reminder-row.tsx'),
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
  const component = rowSource.statements.find(
    (node) => ts.isFunctionDeclaration(node) && node.name?.text === 'ReminderRow',
  );
  assert.ok(component && ts.isFunctionDeclaration(component));
  const binding = component.parameters[0].name;
  const glyph = binding.elements.find((element) => element.name.getText(rowSource) === 'glyph');
  assert.equal(glyph?.initializer?.text, 'event');
  const openingKey = Object.entries(JSON.parse(read('localization/catalog.json')).messages).find(
    ([, value]) => value.en === 'Open reminder: ',
  )[0];
  const isPressable = (node) =>
    ts.isJsxOpeningElement(node) && node.tagName.getText(rowSource) === 'Pressable';
  const attribute = (node, name) =>
    node.attributes.properties.find(
      (property) => ts.isJsxAttribute(property) && property.name.getText(rowSource) === name,
    )?.initializer;
  const expression = (node, name) => {
    const initializer = attribute(node, name);
    return initializer && ts.isJsxExpression(initializer) ? initializer.expression : undefined;
  };
  const isPlus = (node) =>
    node && ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken;
  const completion = findSyntax(
    component,
    (node) => ts.isVariableDeclaration(node) && node.name.getText(rowSource) === 'doneControl',
  );
  assert.ok(completion?.initializer);
  const checkbox = findSyntax(completion.initializer, isPressable);
  assert.ok(checkbox);
  assert.equal(attribute(checkbox, 'accessibilityRole')?.text, 'checkbox');
  assert.equal(expression(checkbox, 'aria-checked')?.getText(rowSource), 'item.completed');
  const label = expression(checkbox, 'accessibilityLabel');
  assert.ok(ts.isCallExpression(label));
  assert.equal(label.expression.getText(rowSource), 't');
  assert.equal(label.arguments[0].text, 'agenda_complete_occurrence');
  assert.equal(label.arguments[1].getText(rowSource), '{ summary }');
  const message = JSON.parse(read('localization/catalog.json')).messages.agenda_complete_occurrence;
  assert.equal(message.en, 'Mark as done: {summary}');
  assert.equal(message['zh-Hans'], '标记为完成：{summary}');
  assert.equal(
    expression(checkbox, 'accessibilityHint').getText(rowSource),
    'completionHint(item)',
  );
  const state = expression(checkbox, 'accessibilityState');
  assert.ok(state && ts.isObjectLiteralExpression(state));
  assert.deepEqual(
    Object.fromEntries(
      state.properties.map((property) => {
        assert.ok(ts.isPropertyAssignment(property));
        return [property.name.getText(rowSource), property.initializer.getText(rowSource)];
      }),
    ),
    { checked: 'item.completed', disabled: 'busy' },
  );
  assert.equal(expression(checkbox, 'disabled')?.getText(rowSource), 'busy');
  assert.equal(expression(checkbox, 'onPress')?.getText(rowSource), 'act');
  const completionSlot = findSyntax(
    component,
    (node) => ts.isJsxExpression(node) && node.expression?.getText(rowSource) === 'doneControl',
  );
  const opening = findSyntax(component, (node) => {
    if (!isPressable(node)) return false;
    const conditional = expression(node, 'accessibilityLabel');
    if (!conditional || !ts.isConditionalExpression(conditional)) return false;
    assert.equal(conditional.condition.getText(rowSource), 'selection');
    assert.equal(conditional.whenTrue.getText(rowSource), 'summary');
    const label = conditional.whenFalse;
    return (
      isPlus(label) &&
      label.right.getText(rowSource) === 'summary' &&
      ts.isCallExpression(label.left) &&
      label.left.expression.getText(rowSource) === 't' &&
      label.left.arguments.length === 1 &&
      ts.isStringLiteral(label.left.arguments[0]) &&
      label.left.arguments[0].text === openingKey
    );
  });
  assert.ok(
    completionSlot && opening && completionSlot.getStart(rowSource) < opening.getStart(rowSource),
    'The independent completion control precedes opening the reminder.',
  );
  assert.equal(
    expression(opening, 'accessibilityRole').getText(rowSource),
    "selection ? 'checkbox' : 'button'",
  );
  const press = expression(opening, 'onPress');
  assert.ok(ts.isArrowFunction(press) && ts.isBlock(press.body));
  const branch = press.body.statements[0];
  assert.ok(ts.isIfStatement(branch));
  assert.equal(branch.expression.getText(rowSource), 'selection');
  assert.equal(branch.thenStatement.getText(rowSource), 'selection.onToggle();');
  assert.match(branch.elseStatement.getText(rowSource), /else onOpen\(\)/);
  const selectionMark = findSyntax(
    component,
    (node) => ts.isVariableDeclaration(node) && node.name.getText(rowSource) === 'selectionControl',
  );
  assert.ok(selectionMark?.initializer);
  assert.equal(
    findSyntax(selectionMark.initializer, isPressable),
    undefined,
    'Selection mark is not a second action target.',
  );
  for (const file of [
    'src/screens/agenda.tsx',
    'src/screens/records.tsx',
    'src/app/series/[id].tsx',
  ]) {
    const source = ts.createSourceFile(
      file,
      read(file),
      ts.ScriptTarget.Latest,
      true,
      ts.ScriptKind.TSX,
    );
    const attributes = [];
    const walk = (node) => {
      if (ts.isJsxSelfClosingElement(node) && node.tagName.getText(source) === 'ReminderRow') {
        attributes.push(
          ...node.attributes.properties
            .filter(ts.isJsxAttribute)
            .map((attribute) => attribute.name.getText(source)),
        );
      }
      ts.forEachChild(node, walk);
    };
    walk(source);
    assert.ok(!attributes.includes('category'), file);
    assert.ok(!attributes.includes('categoryIcon'), file);
  }
});

test('native atmosphere rendering leaves observation, guarded actions and confirmed dismissal in the activity', () => {
  const activity = readKotlin(
    'modules/remilo-alarm/android/src/main/java/com/remilo/alarm/system/AlarmActivity.kt',
  );
  const controls = readKotlin(
    'modules/remilo-alarm/android/src/main/java/com/remilo/alarm/system/AlarmControlsScreen.kt',
  );
  const sessionGuard = readKotlin(
    'modules/remilo-alarm/android/src/main/java/com/remilo/alarm/core/SessionPresentation.kt',
  );
  assert.match(activity, /AtmosphereTokens\.containedColors\(current\?\.atmosphere/);
  const refreshStart = activity.indexOf('private fun refresh()');
  const refreshEnd = activity.indexOf('private fun act(', refreshStart);
  assert.ok(
    refreshStart >= 0 && refreshEnd > refreshStart,
    'Inspect the native refresh owner separately from action handlers.',
  );
  const refresh = activity.slice(refreshStart, refreshEnd);
  assert.match(
    refresh,
    /if \(SessionRefreshGuard\.mayDismiss\(current\.state, pendingCommand != null, busy\.value, unconfirmed\.value \|\| navigatingRoutine\)\)\s*\{\s*discardPostpone\(\)\s*val incoming = deferredIntent\s*if \(incoming != null\)\s*\{\s*deferredIntent = null\s+select\(incoming\)\s*\}\s*else finish\(\)\s*\}/,
    'Only confirmed terminal state clears the draft, then selects a queued session or finishes when none exists.',
  );
  assert.equal(
    [...refresh.matchAll(/\bfinish\(\)/g)].length,
    1,
    'Refresh has no dismissal path outside the guarded terminal branch.',
  );
  assert.match(
    sessionGuard,
    /fun mayDismiss\([^)]*\)\s*=\s*ended\(state\) && !pending && !busy && !unconfirmed/,
    'Terminal dismissal remains blocked by a pending, busy or unconfirmed command.',
  );
  assert.match(
    activity,
    /if \(!guard\.select\(id, pendingCommand != null, busy\.value, unconfirmed\.value, choosing = postpone\.value != null\)\)/,
    'A chooser draft also owns its captured session while later intents wait.',
  );
  assert.match(
    sessionGuard,
    /sessionId\.isNotEmpty\(\) && \(pending \|\| busy \|\| unconfirmed \|\| choosing\)/,
  );
  assert.match(
    refresh,
    /draft != null && pendingCommand == null && !busy\.value && !unconfirmed\.value &&\s*!draft\.matches\([\s\S]*?postpone\.value = draft\.copy\(stale = true, picker = null\)\s*dismissPicker\(\)/,
    'Changed captured members invalidate only an unsubmitted draft and dismiss its provisional picker.',
  );

  assert.match(
    activity,
    /SessionRefreshGuard\.mayDismiss\(current\.state, pendingCommand != null, busy\.value, unconfirmed\.value \|\| navigatingRoutine\)\)\s*\{\s*discardPostpone\(\)/,
    'An acknowledged alarm dismissal retains the activity while routine unlock/navigation is pending.',
  );
  assert.match(
    activity,
    /if \(status\?\.get\("status"\) == "Applied" && command\["openRoutine"\] == true\)/,
    'Only an acknowledged Start routine action opens private routine content.',
  );
  assert.match(
    activity,
    /if \(keyguard\.isKeyguardLocked\) \{\s+navigatingRoutine = true\s+keyguard\.requestDismissKeyguard/,
    'Retain the activity before requesting unlock, so the ended session cannot discard its continuation.',
  );
  assert.match(
    activity,
    /override fun onDismissSucceeded\(\) \{ navigatingRoutine = false startActivity\(open\) refresh\(\) \}/,
    'Successful unlock opens the captured routine and then releases dismissal retention.',
  );
  for (const callback of ['onDismissCancelled', 'onDismissError']) {
    const body = activity.match(new RegExp(`override fun ${callback}\\(\\) \\{([^}]+)\\}`))?.[1];
    assert.ok(body, `${callback} must handle the pending routine continuation.`);
    assert.match(
      body,
      /navigatingRoutine = false refresh\(\)/,
      `${callback} releases retention and refreshes the ended session.`,
    );
    assert.doesNotMatch(
      body,
      /startActivity/,
      `${callback} must not open private content after an unsuccessful unlock.`,
    );
  }
  assert.match(
    activity,
    /deferredIntent = Intent\(intent\)/,
    'Later alarm intents are retained while the current action is unresolved.',
  );
  assert.match(
    activity,
    /pendingCommand\?\.get\("operationId"\) == command\["operationId"\]/,
    'Action responses acknowledge the frozen operation rather than a mutable snapshot.',
  );
  assert.match(
    activity,
    /if \(definitive && deferredIntent != null\)/,
    'Only a definitive action response selects the queued session.',
  );
  assert.match(
    activity,
    /outState\.putParcelable\("deferredIntent", it\)/,
    'The queued intent survives activity recreation.',
  );
  const restorePosition = activity.indexOf('savedInstanceState?.getBundle("pendingAction")');
  const draftRestorePosition = activity.indexOf('savedInstanceState?.getBundle("postponeDraft")');
  const initialRefreshPosition = activity.indexOf('select(initialIntent)');
  assert.ok(
    restorePosition >= 0 && initialRefreshPosition > restorePosition,
    'Restore the frozen action before selecting or refreshing its session.',
  );
  assert.ok(
    draftRestorePosition >= 0 && initialRefreshPosition > draftRestorePosition,
    'Restore an unsubmitted chooser capture before its first session refresh.',
  );
  assert.match(activity, /"expectedGeneration" to record\?\.generation/);
  assert.match(activity, /AlarmControlsScreen\(/);
  assert.ok(
    !controls.includes('engine.apply'),
    'Rendering delegates mutations to the native activity.',
  );
  assert.ok(!controls.includes('finish()'), 'Rendering does not infer a session has ended.');
  assert.ok(
    !read('modules/remilo-alarm/android/src/main/AndroidManifest.xml').includes(
      'AlarmDesignReviewActivity',
    ),
  );
});
