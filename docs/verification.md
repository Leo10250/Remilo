# Verification and development workflows

Choose checks according to changed behavior and risk. Report actual commands and
observations, with important failures/limitations in the handoff. Routine work
needs no new evidence document, permanent physical acceptance row or reconstruction
of earlier testing. Known failures and important deliberately skipped checks belong
in the relevant task or [backlog](backlog.md).

## Host checks

| Command | Coverage |
|---|---|
| `npm run verify` | Prettier, localization, local docs links, current assets/presentation, TypeScript, ESLint, shared tests and Node tooling fixtures |
| `npm run verify:expo` | Installed dependency versions against the current Expo SDK's compatibility recommendations |
| `npm run verify:docs` | Maintained Markdown links/images/local anchors; no network |
| `npm run verify:assets` | Current manifests, file facts, copies and generated presentation; `verify:design` is an alias |
| `npm run verify:localization` | Bilingual messages, argument/plural shape, escaping and generated-output determinism |
| `npm run test:tooling` | Controlled host/process/build/device fixtures without real installation |
| `npm run verify:android` | Spotless, native unit tests, module/app lint and bundled release assembly |
| `npm run verify:all` | Shared plus Android checks and assembly, with a private summary |
| `npm run release:prepare` | Combined checks and existing-key signed assembly; no installation/publication |

Run focused tests during changes and the appropriate integrated check afterwards.
Repeat broader suites only for changed inputs, failures or unresolved concerns.
Preserve behavioral assertions when retiring historical documentation/audit tests.

Native tests cover policy, Room migration/recovery, command identities and lifecycle
simulations. Robolectric's pinned API 34 SDK/resource dependencies are staged through
Gradle; resolution failure is not a skipped/passing behavioral check. Host tests do
not establish physical audio, OEM presentation, real idle timing or accessibility.

Asset checks establish current file integrity and selection consistency. Encoded
header checks do not establish decoded pixels or visual quality; deterministic
export/audit fixtures use Pillow for those claims. Authorized asset edits update
the current manifest, without historical commits, approval files or deletion lists.

## Expo dependency compatibility

Run `npm ci`, then `npm run verify:expo` from the repository root. This runs
`expo install --check --json` with the installed CLI and reports mismatches without
editing the manifest or lockfile. The shared CI job runs this check on dependency
pull requests. Local `npm run verify` and release preparation keep their existing
checks.

If Expo reports a mismatch, use `npx expo install <package>` for the affected
packages, review the manifest and lockfile changes, then run `npm ci` and
`npm run verify:expo` again. Keep fixes within the current SDK. If the CLI falls
back to the bundled version map because Expo is unreachable, rerun with network
access to confirm the current recommendation.

## Source formatting

From the repository root, run `npm run format` to format JavaScript and TypeScript
or `npm run format:check` to check without writing. VS Code recommends the Prettier
extension and uses it for those languages. Enable format on save in your editor
settings if you want it.

For Kotlin, run the Gradle wrapper from `android/`. Use `spotlessApply` to format
app and alarm module source and tests, or `spotlessCheck` to check without writing.

```powershell
.\gradlew.bat :app:spotlessApply :remilo-alarm:spotlessApply
.\gradlew.bat :app:spotlessCheck :remilo-alarm:spotlessCheck
```

```sh
./gradlew :app:spotlessApply :remilo-alarm:spotlessApply
./gradlew :app:spotlessCheck :remilo-alarm:spotlessCheck
```

Both formatters skip generated source. The localization and asset checks verify
that those files still match their generators.

CI runs shared and Android verification separately and cancels older runs for the
same PR or branch and event type. The Android job reuses Gradle downloads. If
Android verification fails after producing lint or unit test reports, find them
in the failed run's `android-verification-reports` artifact for seven days.

## Match validation to the change

- Documentation: local links/anchors, current intent and useful ownership.
- UI: production-component preview, meaningful interactions, English/Chinese and
  affected narrow/large-text layouts; native behavior needs native/device checks.
- Localization: [language guidance](../localization/README.md) and `$remilo-localize`;
  catalog parity and linguistic quality are separate checks.
- Engine/storage/actions: relevant cases for stale input, exact retry, interrupted
  writes, privacy, compatibility and recovery.
- Asset tooling: geometry, alpha/color, decoded pixels, copies, safe paths,
  complete prevalidation, stale/concurrent publication and interrupted recovery.
- Build/deploy scripts: controlled argument, cancellation, signing/data and
  reporting fixtures before an authorized device operation.

## UI preview

`npm run preview:ui -- --port 8092` runs memory-only fixtures through production
components. Preview variables remain child-only and are stripped from release
builds. Fixtures cannot initialize real scheduling, persistence or Android actions.

Add `--static` for repeatable browser captures. It exports one fixture bundle
to ignored local storage and serves it on loopback. Re-run the export after
source changes. Check `/status` and the document/bundle response to diagnose the
server, then check a visible route landmark to diagnose rendering. Retained
screens can contain the same text as the selected screen. Scope automation to
the active route or a visible locator. `reviewWidth` and `reviewScale` accept
intermediate viewport and type settings for the browser fixture.

In the web preview, `reviewPicker=13:30,2026-12-19,14:00,cancel` supplies
successive civil time, date, time and dismissal responses. The draft and
validation still run in the app. An empty queue dismisses the picker.
Use `reviewSaving=1` to hold a command pending briefly, `reviewTrashCount=52`
to cross a page boundary and `reviewBackup=replacement` to choose a valid file,
a rejected replacement and a different valid file in sequence.
Combine with `reviewBackupPages=1` to exceed one page of conflicts.
For deterministic read races, register a `remilo-preview` event listener before
the fixture loads and use `reviewControlled=1`. Its detail exposes the memory
adapter (`preview`) and invalidation signal (`changed`). Hold or fail individual
promises there. Check the active result, IDs, cursor and retries after releasing
each response.
`reviewStartup=retry` fails the initial language read. On the alarm check page,
`reviewPermissions=retry` fails the initial query and its automatic retry.
Both let the user retry successfully.
For time and naming checks, use `reviewTimeEdges=1` on Agenda, optionally with
`reviewTie=1` for repeated titles. Use `reviewText=unbroken` for wrapping and
`reviewReminderState=zone` or `deadline` on `/reminder/review` for date boundaries.

Inspect affected empty/loading/error/recovery states. Cover atmosphere/brightness
variants for shared theme changes and larger text/narrow widths for layout/copy.
Keep temporary captures ignored. Screenshots do not establish focus, Back, keyboard,
TalkBack, native pickers or alarm behavior.

## Physical testing

Physical checking is part of normal development. Use the installed signed bundled
build for actual delivery observations; browser/Metro results are insufficient.
There is no permanent per-feature pass/pending ledger.

Select relevant scenarios from this reusable release smoke menu:

- Delivery with app closed, another app foregrounded, screen locked, offline and
  under Android idle/battery restrictions.
- Done/Postpone and group-member scope, stale actions, original audio cutoff,
  time selection/cancellation and required unlock handoff.
- Reboot/process recovery without elapsed-alert replay; independent future
  registrations and Direct Boot privacy.
- Data-preserving in-place upgrade/restore when storage/export changes.
- Changed UI/native/widget behavior, English/Chinese, text scaling/accessibility.

This is a menu, not a full matrix required for every feature. A reported failure
remains actionable; absence of old paperwork alone is not a failure. Describe the
scope of new reliability claims without inferring coverage from generic success.

## Build and device workflows

Run one release-producing command per checkout at a time. Build/deploy use Gradle
and ADB without receipts or Git prerequisites. Android verification can assemble
unsigned CI releases; beta/preparation commands require existing private signing.
Summaries report actual checks/artifacts without assigning physical-acceptance status.

Requested deployment uses `npm run deploy`, without compulsory doctor/full-check/
preparation chains. It builds current source, installs an update and leaves UI
closed. `--device SERIAL` selects the target; `--launch` opens it when requested.
Otherwise selection uses `ANDROID_SERIAL` or the sole listed authorized transport.
Multiple transports, including unauthorized companions, need explicit selection.

On Windows, run Android commands in a normal user shell or approve them outside
a restricted agent sandbox. Gradle needs write access to the user's Gradle home,
Robolectric needs a writable temp directory with room for long database paths,
and ADB clients need loopback access to the host server on port 5037.
Use Android Studio's SDK for `android emulator list` and
`android emulator start AVD_NAME --cold --headless` for a stopped AVD with
Quick Boot issues. Check `adb -s SERIAL emu avd name` and
`adb -s SERIAL shell getprop sys.boot_completed` (expect `1`) before deployment.
Use the repository toolchain in a separate build shell if its SDK differs.

Compare actual storage compatibility when switching branches. Equal APK versions
do not prove compatible schemas. Unsupported newer/unknown storage retains its
bytes and fails closed. Keep signing/data; never bypass failure with uninstall,
data clear, permission grants, downgrade flags, replacement keys or restarting ADB.
Cancelled installation is uncertain; inspect before retrying. Installation and
optional launch have separate outcomes.

`verify:device -- --device SERIAL --json` compares optional local/installed APK
hashes. Missing/different artifacts are diagnostic; inspection errors fail. A
match establishes bytes, not source attribution or physical alarm behavior.

## Private diagnostics and handoff

Doctor/devices provide read-only diagnosis/discovery. `device:logs` captures
bounded Remilo logs; `--follow` streams a requested session, while `--crashes`
selects exact-package AndroidRuntime blocks. `device:capture` captures the current
screen without unlocking/navigation. Never clear logs or upload raw captures.
Keep serials, credentials, keys, captures and summaries in ignored local storage.

Report checks, actual artifact/device observations and concrete remaining issues
in chat or the PR description. Preserve distinctions between build, installation,
launch, hash comparison, preview and physical behavior. Installation, remote
publication and distribution require applicable user scope; preparation does not
perform them.
