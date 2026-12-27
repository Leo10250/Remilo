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

Doctor compares all direct installed versions with the lockfile and checks the
local Expo command under `node_modules/.bin`. If a shim is missing or a direct
package differs from its locked version, run `npm ci` with the pinned Node.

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
Use `reviewPermissions=blocked` to review the Agenda warning and editor recovery.
On Settings, `reviewSaveCopy=cancel`, `failed` or `interrupted` exercise synthetic
backup feedback. The default synthetic save succeeds. `reviewDenseBrowse=1` adds
150 Agenda and 150 Completed reminders to the retained-shell fixture.
Scroll past the first batch. Check that the tabs stay visible and the same row
returns after switching ranges, opening and closing search, or visiting a peer.
Switch ranges quickly. Check that the fill changes under a single stationary
label, including on the first switch between Completed and Trash. Compare
the date range in search, reminder and routine alert types, and the widget
setup preview selector on Android. Check for stray text and duplicate marks.
In a native Android build, press an initially unselected option, switch back,
and check both ends of the highlight on every selection. Record the first
Completed to Trash switch after launch and after opening History from a list.
Step through the frames. Check that the header and dock stay fixed, icons appear
with labels, and quick reads never flash a spinner or a blank list. Repeat on the
first Today and Upcoming selections. Cancel a press by sliding
away and verify the selection stays put. Back from scoped History returns to
the list regardless of how many times the collection changed.
Repeat with `reviewMotion=reduced` and at 200% text. Check that floating controls
keep their edge and readable labels against light and dark content. Halfway
through a card, look for the continuation under both the fixed tabs and the dock.
Move the lettering past a corner. It should disappear by the midpoint,
leaving the top of the tabs and bottom of the dock clear.
Check the top clears at the start and the bottom clears at the end. Switching
views must leave no old rows behind the controls. The fixture simulates the
fade and cannot establish device rendering performance or TalkBack traversal.
Check Search and Settings in the top group and Filters alone beside the tabs.
Only individual lists add More at the end of the top group. Open that menu
during search and check the list name. Check the caret, selection contrast
and that a long query leaves Clear and Settings reachable. In Lists, search
for a name, open the list, return and verify the query and focus. On return
from a list’s History, check that More regains focus.
In History, try Select next to the count and a long press on a card. Select all,
verify that the count includes unloaded pages, then exclude one record. Check
the scope, reversible move and permanent deletion confirmations. Cancel twice
and check that focus returns to the footer and then the initiating control.
Open Add from each root. On Android check title focus and Save during keyboard
entry and dismissal, with motion enabled and reduced. Check that typing the
first letter leaves the date and time fields in place. With the keyboard open,
try Date, Time, All day, an alert mode and a disclosure. Each should respond
to one tap and dismiss the keyboard. Switch inputs, scroll the form and use
keyboard Done separately. Verify that only Save submits the draft.
Open Custom repeat, then Frequency. Close one level at a time, then apply a
custom interval and check the reminder draft. For Postpone, choose a preset,
open Custom and return. Check that the selected time and scroll position
survive, and that submitting a custom time changes the next alert once.
With a reminder title entered, open Make a routine, then Add exercise and the
image picker. Each child should leave its parent visible and dimmed. Dismiss
one level at a time and check focus, draft values and scroll position. Change
both units inline with the keyboard open. Check that the field and choices
stay above Done when space allows. Finish the exercise and reopen it to
verify both targets.
At 200% text on a short display, check that the examples in Additional
target and Description wrap fully and typing the first letter keeps the
field steady. Also check the first keyboard opening with a font-size notice.
Type and backspace without tapping the field again. Drag to scroll and verify
that the keyboard hides and Save returns to the bottom of the editor.
Use `reviewScene=plain` with `reviewBrightness=light`, `dark` or `system`.
`reviewQuickAdd=1` simulates an incoming shortcut during startup. In a
controlled preview, call the event detail's `quickAdd()` to simulate another
request while using the app. These checks cover the editor and navigation only.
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

### Appearance and launcher smoke

On a shortcut-capable Android launcher, check English and Simplified Chinese,
including larger text and TalkBack. Use synthetic reminders.

1. Confirm By time of day on a fresh install and preservation of a manual
   choice on upgrade. Select Plain in Appearance. Exercise Light, Dark and
   Match device, change device brightness mode and restart. Check Agenda,
   scoped pages, widget setup and live widgets. Verify that changing appearance
   leaves future targets and dated progress intact.
2. In Plain, set an ordinary reminder to Alarm. When it rings, check the
   full-screen controls, both notification privacy variants and Postpone.
   Switch to a landscape while ringing. Verify the artwork and symbol on
   Agenda and check that only a new ringing session picks up the change.
   Read the troubleshooting help offline and confirm that expanding help
   starts no test or permission request.
3. Long-press Remilo and choose New reminder or Quick add. From a cold start,
   close the blank editor to Agenda. Repeat from Lists and History and verify
   the original root and focus on return. Repeat while editing, selecting,
   reviewing a confirmation, choosing a backup destination and resolving a save.
   Check that the original work survives and no deferred editor appears.
   Test repeated taps and Recents. Check that only explicit Save creates a
   reminder and that Back with changes prompts for discard. Check the shortcut
   label after a language change and record any launcher caching.

### Offline persistence and recovery smoke

Start on an authorized clean API 34 emulator with bundled JavaScript. Use local
storage and synthetic data. Record Android version, app version and whether the
build was installed standalone or delivered by Play. Repeat on the current
supported Android release and an authorized physical target for delivery evidence.

1. Turn off Wi-Fi and mobile data. Create a uniquely named future **No alert**
   reminder with a known date, time and list. Stop the Remilo process, reopen from
   the launcher and verify title, date, time, list and mode. Keep the same app data.
2. Populate a repeating Alarm draft with notes, a list and a time zone. Open Alarm
   check from the draft with exact access denied. Recover access in Android, return
   through Alarm check and verify the draft and mode. Save once. Repeat with
   notification denial, a disabled reminder channel and full-screen denial alone.
   Try the 15-second test and record the accepted time and whether it was heard.
3. Enable title hiding and use synthetic simultaneous alarms to inspect the lock
   screen and TalkBack. Open Postpone, relock or rotate, and complete or postpone
   the intended member after unlocking. Check a later arrival, an ordinary/routine
   group, the original timeout and generic pre-unlock text after reboot. Repeat
   with the option off to verify the default behavior. Exercise notification-based
   controls when full-screen access is denied.
4. Save a copy to a local folder, cancel a second save, and verify that Share can
   still open the prepared backup. On a separate test installation, restore the
   saved file offline and compare lists, recurrence exceptions, routine progress,
   photos and history. Exercise both conflict choices and compare future and
   elapsed alerts. Where the provider can fail or run out of space, verify the
   incomplete-copy feedback and check that Remilo has left the selected file in place.

### Dense Agenda and History timing

Create a synthetic archive on both baseline and candidate from the same fixture
file. Pass the test date in UTC and use a test profile with the same zone. Import
with Restore on authorized test installations. The fixture adds 150 No alert
Agenda entries and 150 Completed entries with two lists and completion history.

```sh
node scripts/dense-browse-fixture.mjs YYYY-MM-DD > verification/local/dense-browse.json
```

Keep build type, Android version, device, text scale, display refresh rate, peer
motion, app filters, dataset and navigation sequence fixed. Record the first Agenda
visit from launcher and first Completed visit from Agenda after each process restart.
Measure repeated Agenda → History → Agenda peer switches separately after each
destination has rendered. Capture the tap and the first frame with readable fixture
rows. Report the sample count, median and p95 separately for each direction and
cold/warm sequence. Repeat with pagination, preserved scroll, search, list and date
filters, and check Next and alarm responsiveness on the same build.

Record Android frame deadlines with
[FrameTimingMetric](https://developer.android.com/topic/performance/benchmarking/macrobenchmark-metrics)
or a FrameTimeline trace over the same interval. Attribute delays to foreground
recovery, the native query and JS projection/rendering separately. Browser fixture
timings are only host observations. Tune one demonstrated bottleneck and repeat
the matched run before closing the performance item.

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
hashes for Android user 0 and one standalone base APK. Split-installed builds
such as Play delivery use `--splits` to inspect the installed APKs, version and
signing certificate. Split inspection does not compare against a standalone APK.
Missing/different artifacts are diagnostic. A hash match establishes bytes.

## Google Play preflight

Install the locked dependencies with the pinned Node and use the README-listed
JDK and Android tools. Download the official
[bundletool 1.18.3 JAR](https://github.com/google/bundletool/releases/tag/1.18.3)
to `verification/local/bundletool-all-1.18.3.jar`. To keep it elsewhere, set
`REMILO_BUNDLETOOL_JAR` to its path. The command checks SHA-256
`a099cfa1543f55593bc2ed16a70a7c67fe54b1747bb7301f37fdfd6d91028e29`
before executing it.

```sh
npm ci
npm run verify:expo
npm run --silent play:prepare -- --unsigned --json
```

Preflight runs shared checks, native Spotless, unit tests, lint, Compose classpath
alignment and release bundling. Unsigned packaging needs no signing configuration.
CI runs `--unsigned --packaging-only` after shared and Android verification to
avoid repeating those suites. The Android job runs APK verification and bundle
production sequentially in the same checkout.

The bundle is validated as a JAR and a Play App Bundle. Preflight generates
English-only API 34 x86-64 and API 36 ARM64 APK sets, checks each base APK for
identity, permissions, bundled bilingual JavaScript and representative English
and Simplified Chinese native resources, and verifies ZIP and ELF 16 KB alignment.
Density and ABI splits are retained. Language resources stay in the base APK for
offline switching. Each generated base APK is checked for the declared languages,
backup and transfer exclusions, disabled Expo Updates, Direct Boot components,
ringing service type and private launcher shortcut with bilingual labels. The
report distinguishes completed shared and native checks from a later inspection
failure. Each run keeps its AAB, synthetic specs, APK sets and JSON
report in its own ignored directory under `verification/local/play/`.

For signed preparation, omit `--unsigned` after the release owner approves
signing and confirms continuity:

- `android/play-upload.properties` points to an existing approved upload key.
  Use Java properties with `storeFile`, `storePassword`, `keyAlias` and
  `keyPassword`. Relative paths resolve from `android/app`.
- `android/play-inspection.properties` uses those same fields for an explicitly
  selected existing key to sign locally generated APKs. Relative paths resolve
  from `android`.
- `verification/local/play-signing.json` holds the approved lowercase,
  unseparated SHA-256 fingerprints in `uploadCertificateSha256`,
  `inspectionCertificateSha256`, `betaCertificateSha256` and
  `playDeliveryCertificateSha256`. Enter confirmed version histories in
  `highestCirculatedBetaCode` and `highestUploadedPlayCode`. Use zero only for
  a confirmed empty history. The native and JavaScript versions must agree and
  the candidate code must exceed both histories.

Signed preflight authenticates all payload entries against the upload certificate
and generated APKs against the inspection certificate. The inspection certificate
does not establish Play delivery identity. Only a Play-delivered upgrade can
confirm continuity with a circulated beta on an existing installation. Keep
private properties and keys local. Preparation does not generate or change keys,
install, use a connected device, upload or publish.

For distribution decisions use the [declaration worksheet](play-declarations.md)
and [candidate dependencies](backlog.md#release-candidate). Runtime language
switching, notification and alarm behavior, 16 KB operation on an ARM64 device
and traffic observations require separately authorized testing.

## Release candidate review

Keep a private record of the exact source including uncommitted changes, locked
dependencies, package/version, bundle digest, relevant signer fingerprints and
preflight report. Compare the signed artifact with the [declarations](play-declarations.md)
and the build actually used for testing. Keep each result tied to its original
build and repeat affected checks after changes. Keep private diagnostics out
of public issues.

Use synthetic data on authorized installations. Run the following in English
and Simplified Chinese. Record build, Android version, form factor, language,
font size, permission states, actual outcome and the smallest reproducible failure.

| Area | What to verify |
|---|---|
| Alarms and reboot | Follow the [recovery smoke](#offline-persistence-and-recovery-smoke). Include grouped alarms, user-denied access, relock privacy, restart before first unlock and future delivery after unlock. Check actual sound, vibration, actions and timestamps. |
| Backup and diagnostics | Save a copy, cancel, restore from a provider, handle a conflict and retry an interrupted response. Check counts, photos and future alerts. While two synthetic alarms are active, inspect the diagnostics preview in a controlled local target. It must contain only the documented fields. Cancel without sending. |
| TalkBack and larger text | With TalkBack on, use 100% and 200% text. Navigate the dock, quick-add, editor, date/time picker, permission recovery, ringing controls, widget setup, backup review and confirmations. Listen for action, target, state and error. Verify traversal, dismissal and focus return. Check that long content scrolls and controls remain reachable with the keyboard up. |
| Tablets and resizable windows | Exercise portrait, landscape and narrow split-screen windows where Android permits them. Resize while editing and reviewing a restore. Check reading order, insets, keyboard, scroll position, retained choices and a single submission. Follow the [appearance and launcher smoke](#appearance-and-launcher-smoke) on the device. |
| Play delivery and performance | Use the [Play upgrade procedure](backlog.md#reliability-and-recovery-verification) and separate [frame measurements](#dense-agenda-and-history-timing). Preserve their own outcomes. |

Check the account's [closed testing requirements](https://support.google.com/googleplay/android-developer/answer/14151465?hl=en)
in Play Console. For affected personal accounts created after 13 November 2023,
at least 12 testers must stay opted into a closed test continuously for 14 days
before applying for production access. Recheck the applicable rule at submission.
An installed beta or an internal track does not establish closed-test participation.

For an authorized test, record the tested version, period, participation and
feedback channel privately. Ask what the tester attempted, what happened and
what they expected. Review recurring themes and blockers. For each issue record
impact, reproduction, decision, fix or reason for deferral, and the result on
the replacement build. Summarize engagement, changes and residual risks for the
release owner. Missing feedback leaves the assessment open.

Before any production action, use the [launch and incident guide](play-launch.md)
to compare the retained artifact with the exact owner decision, confirm markets
and prepare monitoring and a compatible fix. Keep earlier device and Play
results tied to their original builds.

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
