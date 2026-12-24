# Open work

This is the live task source. Actionable work uses **Ready**, **In progress** or
**Blocked**. Completed work leaves this list; Git and normal change descriptions
retain history. Missing historical test paperwork is not an open defect.

## Actionable

Track [public launch](#public-launch), the [release candidate](#release-candidate),
[remaining reliability verification](#reliability-and-recovery-verification),
[everyday use on Android](#everyday-use-on-android) and
[remaining release work](#phase-1-implementation-plan).

## Google Play launch sequence

The phases describe proposed scope. They do not reserve version codes, authorize
distribution or change the [current product](product.md). The existing P5 and P6
items below are separate long-term projects.

| Phase | Outcome | Work |
|---|---|---|
| 1 · Release foundations | A locally verified Android App Bundle (AAB) and a decision on whether to proceed to internal testing | Confirm release inputs and verify the signed candidate. See [remaining release work](#phase-1-implementation-plan). |
| 2 · Reliability and recovery | A first-time user can set an alarm, understand blocked delivery and recover their data | Exercise alarm setup, lock-screen privacy and backup recovery on Android. Measure dense browsing and verify Play upgrades and offline languages. See [remaining verification](#reliability-and-recovery-verification). |
| 3 · Everyday use | A simpler appearance and faster reminder capture | Verify Plain and guarded quick-add on an authorized Android launcher. Check both languages and large text. See [everyday use on Android](#everyday-use-on-android). |
| 4 · Release candidate | Evidence for a production decision | Keep scope frozen. Recheck the signed bundle, public policy, store assets and declarations. Complete applicable closed testing, device checks and feedback review. See [release candidate](#release-candidate). |
| 5 · Public launch | An authorized production release with support and incident response | Confirm production access, approve the exact candidate and countries, publish only with authorization, and monitor crashes, ANRs, missed alerts and upgrade reports. Prepare a higher-code compatible fix for serious incidents. See [public launch](#public-launch). |
| After launch | Priorities informed by real use | Evaluate share-to-draft, an advance notification paired with one main alarm, completion-based repeats, ordinary checklists and stars. Revisit calendar views and bounded follow-ups only if user feedback warrants them. |

## Public launch

**Hold upload, submission and publication.** Production access, countries,
signing and the exact production candidate remain unconfirmed. Follow the
[launch and incident guide](play-launch.md). Local preparation cannot close
the independent [candidate](#release-candidate), [reliability](#reliability-and-recovery-verification)
or [everyday use](#everyday-use-on-android) checks.

| ID | State | Owner and remaining decision |
|---|---|---|
| LAUNCH-ACCESS | Blocked | Release owner · confirm account and package registration, production access, applicable testing and operator permissions. Resolve PLAY-02 and RC-TEST. |
| LAUNCH-SCOPE | Blocked | Release owner · after RC-DECISION, bind the approved signed AAB digest, package, version, delivery identity, effective countries and regions, track, timing and intended action to a dated decision. No markets are assumed. |
| LAUNCH-SUPPORT | Blocked | Release owner · confirm PLAY-05 and PLAY-06, name the support and Android responders, verify the contact route, agree coverage and rehearse escalation before launch. |
| LAUNCH-RELEASE | Blocked | Authorized operator · reconcile the pending Console changes and obtain explicit authorization for each external action. Record actual availability, audience and delivered version separately from review approval. |
| LAUNCH-WATCH | Blocked | Support and engineering · after authorized availability, review vitals, missed or incorrect alerts, upgrade reports and privacy issues. For serious failures assess containment and verify a compatible higher-code update under a fresh decision. |

## Release candidate

**Hold production submission.** Keep the existing Android features through
Phase 3, offline English and Simplified Chinese, Remilo name and installed
identity. Limit changes to reproduced regressions, release requirements and
verification. Rebuild and retest affected paths after a fix. Keep optional
features in Later. No version code, signing identity or distribution is approved
by this scope freeze.

| ID | State | Remaining evidence and dependency |
|---|---|---|
| RC-BUNDLE | Blocked | Complete PLAY-02 through PLAY-04 and PLAY-07 with the approved inputs. Tie the final build, inspection and hosted checks to the same source and version. Unsigned packaging cannot establish signer continuity. |
| RC-STORE | Blocked | Reconcile PLAY-05 and PLAY-06 with the signed build and actual support channel. Verify the public URL and both in-app languages. Approve listing copy, icon, feature graphic and localized Android captures using the [store review](play-declarations.md#store-and-policy-review). |
| RC-DEVICE | Blocked | On authorized installations run the [candidate checks](verification.md#release-candidate-review) in both languages. Retain independent results for QA-ANDROID-SMOKE, QA-BROWSE-FRAMES, RELIABILITY-04 and QA-EVERYDAY below. |
| RC-TEST | Blocked | Confirm account eligibility and production access with PLAY-02. The owner is currently the sole beta tester. Determine whether closed testing applies, collect real feedback and review fixes and retests before a production decision. |
| RC-DECISION | Blocked | Review the exact signed candidate, remaining risks, unresolved regressions and tester feedback with the owner after PLAY-08 and the checks above. Hold on data loss, unintended disclosure, incorrect alarm actions, missed delivery defects, or update and offline-language failures. Publication needs separate authorization. |

## Reliability and recovery verification

| ID | State | Work and dependency |
|---|---|---|
| QA-ANDROID-SMOKE | Blocked | Run the [offline persistence and recovery smoke](verification.md#offline-persistence-and-recovery-smoke) on an authorized clean API 34 emulator with bundled JS. Repeat alarm delivery, lock-screen privacy, reboot, provider save/restore and accessibility on an authorized physical target. No test transport is currently connected. |
| QA-BROWSE-FRAMES | Blocked | Collect matched Android [dense browsing](verification.md#dense-agenda-and-history-timing) samples on a suitable authorized target. Measure first readable rows and frame deadlines separately, then tune a demonstrated bottleneck and repeat. |
| RELIABILITY-04 | Blocked | Verify actual Play delivery and offline languages after an authorized signed internal release and representative beta installation. Requires the outstanding Play owner inputs below. |

For RELIABILITY-04, record version, future registrations, lists, history, settings,
routine photos and widget configuration from synthetic data on the beta. Update
in place through Play and [inspect the installed splits and signer](verification.md#google-play-preflight).
Check retained data and permissions. On an English-only install, switch English
→ 简体中文 → English offline. Exercise Settings, alarms, notification actions,
widget setup, restart and generic pre-unlock text. Include ARM64 on a 16 KB target
where available. Stop on a signer or schema mismatch and retain the installation
for diagnosis.

## Everyday use on Android

| ID | State | Work and dependency |
|---|---|---|
| QA-EVERYDAY | Blocked | Run the [appearance and launcher smoke](verification.md#appearance-and-launcher-smoke) with an authorized Android installation and a shortcut-capable launcher. Keep Phase 2 recovery, performance and Play delivery checks independent. |

## Phase 1 implementation plan

These dependencies remain open during candidate preparation. Use the
[Play preflight instructions](verification.md#google-play-preflight) for
packaging, signing and inspection. Keep the current Remilo display name.

| ID | State | Owner and deliverable | Dependency |
|---|---|---|---|
| PLAY-02 | Blocked | Release owner · confirm markets, publisher, Play package registration, account eligibility, exercise classification, beta delivery continuity and version history | Owner and Play Console evidence |
| PLAY-03 | Blocked | Android and tooling · build the final signed candidate with offline resources | Owner-approved upload signing inputs and candidate version from PLAY-02 |
| PLAY-04 | Blocked | Tooling · verify the final signed bundle and generated APK sets | Signed PLAY-03 artifact and selected inspection cert |
| PLAY-05 | In progress | Engineering and release owner · finalize the [declaration worksheet](play-declarations.md) | Authorized release traffic and device observations. Reconcile with the final PLAY-04 artifacts |
| PLAY-06 | Blocked | Product and localization · bilingual privacy and support entry | Confirmed publisher, support email and public HTTPS policy URL, plus verified data handling from PLAY-05 |
| PLAY-07 | In progress | Tooling · verify the new CI job and signed local workflow | Hosted CI run and the approved inputs for PLAY-03/04 |
| PLAY-08 | Blocked | Release owner and QA · review the final candidate and outstanding decisions | Final signed candidate, declarations, owner review and separately authorized runtime checks |

### PLAY-02 · Resolve decisions before the first upload

| Decision | Evidence to obtain | If unresolved |
|---|---|---|
| Public identity | Confirm launch markets and choose a support address and policy domain under the publisher's control. Check [developer verification and package registration](https://support.google.com/googleplay/android-developer/answer/16984799?hl=en) for `com.remilo.app`. | Keep registration pending until ownership is verified. |
| Account and testing | Check account type, production access and [testing eligibility](https://support.google.com/googleplay/android-developer/answer/14151465?hl=en). Compare exercise plans and dated progress with the [Health apps declaration](https://support.google.com/googleplay/android-developer/answer/14738291?hl=en) and [account rules](https://support.google.com/googleplay/android-developer/answer/10788890?hl=en). | Seek Play clarification if classification is unclear. Budget for the applicable closed test before promising a date. |
| Update continuity | Verify the signing certificate and highest version code of distributed betas against any Play records. Decide how [Play App Signing](https://support.google.com/googleplay/android-developer/answer/9842756?hl=en) will preserve the installed identity. Identify the expected upload certificate separately from the device delivery certificate. | Hold enrollment and upload on any mismatch. Keep existing keys and data. Never solve a mismatch by uninstalling or silently changing package. |

**Accept when** the owner has confirmed the decisions. Track any unresolved
item as blocked with its specific consequence. Before uploading a candidate,
choose a code above all circulated and previously uploaded codes. Update the native and JavaScript
versions together through the existing [identity checks](../scripts/lib/android-tools.mjs).
Keep private account and signing records outside Git.

### PLAY-03 and PLAY-04 · Signed bundle and inspection

Use the approved inputs and confirmed version history for
[`$remilo-play-preflight`](../.agents/skills/remilo-play-preflight/SKILL.md).
Check the final bundle, upload certificate, both generated APK sets and their
inspection certificate. Review merged permissions, bilingual base resources and
16 KB alignment. Keep signing records private.

### PLAY-05 · Verify data handling and alarm declarations

Complete the [declaration worksheet](play-declarations.md) against the signed
artifact. Reconcile SDKs, permissions, observed traffic and retention behavior.
Use synthetic data for authorized alarm demonstrations. Include both full-screen
permission states, relock privacy and the new document-saving flow when available.

### PLAY-06 · Make privacy and support accessible

Add a Privacy and support entry near Diagnostics in
[Settings](../src/app/settings.tsx). Provide an offline-readable policy, app
version, confirmed contact and a link to the publisher's public
[privacy policy](https://support.google.com/googleplay/android-developer/answer/10144311?hl=en).
Explain local storage, temporary files, unencrypted exports, sharing and deletion
limits. Keep the public text and in-app content consistent. Use
[`$remilo-localize`](../.agents/skills/remilo-localize/SKILL.md) and the
[catalog](../localization/README.md) for English and Simplified Chinese.

**Accept when** both languages work offline, links fail gracefully, Back returns
to Settings, and large text, screen-reader labels and focus are checked. Require
real contact details before shipping. Hosting and publication are separate owner
actions. Finalize public wording after any Phase 2 privacy or backup changes.

### PLAY-07 · Verify automation

Confirm the hosted [CI job](../.github/workflows/verify.yml) and signed local
workflow. Review actual artifacts, failed and unchecked steps and redaction.

### PLAY-08 · Decide whether to start internal testing

1. Run `npm run verify:expo` and `npm run play:prepare -- --json`
   from a clean locked install. Have preparation run shared and native checks
   once, then validate the final signed bundle and generated sets. Rerun
   affected checks after any source, signing or version change.
2. With separately authorized test installation, switch English → 简体中文 →
   English offline on a generated APK set. Inspect settings, native alarm,
   notification actions and widget setup. Test restart and generic pre-unlock
   content. Exercise ARM64 on a 16 KB environment. Keep unperformed runtime
   checks explicit in the handoff.
3. **Local build ready** requires all mandatory signed artifact checks to pass.
   **Ready to request internal distribution** also requires the owner's identity,
   signing and account decisions, a review of applicable Play requirements and
   a disposition for runtime findings. Hold distribution on unresolved signing,
   data-loss, privacy or offline language failures. Independent Phase 2 work can
   continue while external decisions are pending.

The first authorized Play internal release must still prove an in-place update
over a representative beta with local data, future alarms and widgets intact.
Only a Play-delivered build can establish that update path. Internal testing,
closed testing and production publication are separate decisions.

## Later

These capabilities need bounded implementation decisions. Listing them does not
authorize scaffolding or change current behavior.

| ID | Capability | Dependencies and boundary |
|---|---|---|
| AI-01 | Android assistant/intent research | Establish current official support and limitations for intents, Gemini/AppFunctions and Samsung/Bixby before choosing integrations. |
| AI-02 | External create-reminder/alarm actions | After AI-01: supported entry points create a draft, obtain explicit confirmation and save once through the native engine. |
| AI-03 | Assistant-specific discovery/registration | After AI-01/02, where supported; test relevant providers and handle unsupported assistants honestly. |
| AI-04 | Optional local natural-language drafting | After AI-02. Offline deterministic parsing remains usable; AI is opt-in, capability-gated and cannot bypass confirmation. |
| FUT-ICON | Optional dynamic launcher icons | Clear Ring stays fixed across atmospheres. Android already handles themed tinting. |
| FUT-TASK-ICON | Optional local task categories/icons | Low priority after Android daily-workflow/assistant foundations. Suggestions allow preset correction, preserve explicit choices and retain a neutral fallback. Independent of save/scheduling/delivery; no per-reminder themes or alarm scenes. |
| P5 | Optional Android cloud/primary-device coordination | After local Android foundations. Define foreground/manual sync and honest device handoff; preserve offline authority. |
| P6 | Optional iOS feasibility/port | Final phase after Android expansion and cloud/coordination decisions. Establish real iPhone capabilities before implementation. |

Category icons should match the shared family and remain distinct from selection,
overdue, failure and successful scheduling. Meaning cannot depend on color alone.
Choose the category catalog/classifier during that feature's work; the current
neutral glyph remains until then. Optional enhancements introduce no release gate
for existing behavior.
