# Google Play launch and incident response

For the person responsible for production, support and engineering. One person
can cover more than one role. The [backlog](backlog.md#public-launch) holds the
current decision. This guide does not authorize a Console change or a message.

## Decide what can ship

Keep the decision record private. Start with **Hold**. Record who checked each
item, the evidence reference and the time in UTC. If a value is missing,
contradictory or has changed, leave the affected decision open.

| Decision | Evidence to compare |
|---|---|
| Access | Correct publisher account, registered package `com.remilo.app`, production access in Play Console, operator permissions, applicable closed test and feedback review. An individual beta installation cannot establish these. |
| Candidate | Frozen source revision and any uncommitted changes, hosted verification, version name and code, signed AAB SHA-256, preflight report, upload certificate and expected Play delivery certificate. Keep the local inspection signer distinct. |
| Release quality | Resolve the [candidate dependencies](backlog.md#release-candidate), including the separate Phase 2 and 3 checks. Tie device results, beta upgrade, restore, offline languages and regression retests to the build they exercised. Record residual risks and the owner's disposition. |
| Store | Check [declarations and store content](play-declarations.md#store-and-policy-review), the live policy, both in-app languages, the working support route and localized release notes. Identify who reads the inbox, reviews Play feedback and handles an urgent fix. |
| Scope | Record Production, first launch or update, explicit included countries and regions, timing and time zone, and update percentage if applicable. Compare the full effective selection, including any existing or future-market options. Record additions and omissions. Never infer markets from supported languages. |
| Permission to act | Record the owner's dated instruction for the exact package, build digest, version, countries and allowed action. Separate upload, submission for review, publication and later expansion. Get a new decision if the artifact, audience, pending changes or intended action changes. |

### Match the exact bytes

Use the retained [signed preflight](verification.md#google-play-preflight)
report. Check `mode = signed-preparation`, `ok = true`, `localBuildReady = true`,
all required checks passed, both APK sets present and the expected certificate
fingerprints. Reject failures, unchecked signing, packaging-only runs, beta
APKs and unsigned bundles. Review the report's external checks separately.

From the repository root, compare the selected file to the report **and** the
independently retained owner decision. This PowerShell example only reads a
local AAB. It does not inspect signing or confer approval.

```powershell
$bundle = Read-Host 'Path to retained AAB'
(Get-FileHash -LiteralPath $bundle -Algorithm SHA256).Hash.ToLowerInvariant()
```

If the build is already on a test track, trace its package and version code
back to the original upload and digest. Reuse that verified artifact for any
approved promotion. A rebuild is a new candidate. Verify Play-installed splits
and the delivery signer using the [device procedure](verification.md#google-play-preflight).
The delivered APKs have different bytes from the AAB.

### Confirm who will receive it

Review Production availability separately from test tracks. [Country targeting](https://support.google.com/googleplay/android-developer/answer/7550024?hl=en)
uses the user's Play account country. Inspect all changes awaiting review or
publication, including listing, policy and country edits. Stop if any change is
outside the owner's scope.

- **First publication.** Plan for availability across the selected markets
  after approval. [Percentage rollout](https://support.google.com/googleplay/android-developer/answer/6346149?hl=en)
  is for updates. [Managed publishing](https://support.google.com/googleplay/android-developer/answer/9859654?hl=en)
  is unavailable when first publishing an app. Resolve the timing and approval
  before submitting anything that can go live automatically.
- **Update.** Confirm the intended track, included artifacts, superseded
  versions, active test audiences and actual publication mode. For an eligible
  staged update, agree on the initial reach, observation window and criteria
  for expanding or halting. A scheduled check is never automatic permission
  to expand.

After an authorized release, distinguish review, approval, publication and
confirmed availability. Record the observed status, time, exact delivered build
and actual audience. Verify the listing, support route and in-place behavior
on an authorized target. A Console status alone cannot demonstrate alarm delivery.
See [release preparation](https://support.google.com/googleplay/android-developer/answer/9859348?hl=en)
and [publication status](https://support.google.com/googleplay/android-developer/answer/9859751?hl=en).

## Watch a live release

Name the release owner, Android responder and support contact before launch.
Agree when each will check in and who covers gaps. A starting cadence is at
first availability, after the first few hours, the next day, and daily through
the first week. Repeat after a fix or expansion. Escalate serious reports as
they arrive. Adjust this suggested cadence to the actual reach and risk.

| Signal | What to record and investigate |
|---|---|
| Crashes and app not responding (ANR) | Use [Android vitals](https://support.google.com/googleplay/android-developer/answer/9844486?hl=en) and the [release dashboard](https://support.google.com/googleplay/android-developer/answer/7383463?hl=en). Group by version, affected users, cluster, Android version and device model. Compare user-perceived rates over comparable windows. Preserve matching mapping and symbol files privately when available. |
| Missed, late or silent alerts | Review support and Play feedback. Separate scheduled time, actual notification, sound and full-screen behavior. Distinguish Alarm, Notification and No alert. Check exact access, master and channel settings, alarm volume, Do Not Disturb, lock state, restart and zone change. Reproduce with synthetic data. |
| Wrong action or duplicate | Check the affected occurrence, group membership and time of the action on a synthetic device. Done completes the selected occurrence. Postpone leaves it unfinished. Timeout and interruption do not complete it. Escalate changes to a different member or repeated effects. |
| Update, startup or restore | Separate installation rejection, first-open failure, missing records, missing future alarms and stale widgets. Compare prior and new version, distribution path, delivery signer and supported storage migrations. Preserve the installation. Check the same operation after an uncertain restore. |
| Privacy and language | Check relock title hiding, public notifications, pre-unlock content and shared diagnostic fields. Confirm offline switching across app, alarm and widgets. Escalate private content exposure immediately. |

For each check record observation time, version and market, signal source,
reporting window, affected count and denominator if available, comparison,
impact, owner, decision and next check. Label delayed or sparse data **unknown**.
For a first release, establish a baseline as evidence arrives. Quiet vitals
cannot rule out a missed reminder. Remilo has no remote alarm-delivery feed.

### Support intake

Ask for the minimum needed to reproduce the symptom. Use an approximate time
and zone, app and Android versions, device family, alert mode, what was expected,
what appeared or sounded and recent changes. Ask whether the app was updated
in place. Use fictional examples. Never request a backup, reminder text, photos,
serials, keys, screenshots of private content or raw logs in a public thread.

Move sensitive reports to a verified private support channel. Keep diagnostics
optional. Check the affected version's contents before inviting someone to
share a summary. A prior build can expose internal identifiers. Use the
[privacy inventory](play-declarations.md#data-and-retention) and the approved
support retention policy. Keep local evidence under ignored `verification/local/`.
Acknowledge only confirmed impact, a safe workaround if known and the next
update. Drafting a reply does not send it.

## Contain an incident

1. **Protect users first.** Treat credible data loss, private disclosure,
   unusable startup, blocked upgrades, wrong completions or a pattern of missed
   alarms as urgent. Stop planned expansion. Preserve the affected build,
   version, time window, scope and sanitized reproduction. Assign a responder
   and time for the next decision. A single severe report merits investigation.
2. **Choose the appropriate containment.** Before publication, keep the
   release on hold. After publication, get authorization for the specific
   Console action. Record the actual outcome and affected population.
3. **Communicate carefully.** Support should advise an independent alarm for
   time-sensitive reminders if delivery is in doubt. For suspected data loss
   preserve the installation and any existing backup. Never suggest clearing
   data, reinstalling, replacing keys, forcing a downgrade or repeatedly
   importing a backup.
4. **Verify recovery.** Reproduce, fix and retest the original failure. Confirm
   delivery of the replacement and watch the same cohorts and signals. Record
   the outcome, open affected cases, remaining risk and owner decision before
   resuming expansion or closing the incident.

| Live state | Option for the owner to evaluate |
|---|---|
| First release on a track | There is no previous release to serve. A [full-release halt](https://support.google.com/googleplay/android-developer/answer/16285429?hl=en) is unavailable. For serious harm, check whether [unpublishing](https://support.google.com/googleplay/android-developer/answer/9859350?hl=en) is eligible and appropriate to limit new installs. Existing users can still use the app and receive updates. |
| Staged update | A [staged halt](https://support.google.com/googleplay/android-developer/answer/6346149?hl=en) stops further rollout. Users who received the affected version keep it. |
| Fully rolled-out update | Check eligibility and the previous compliant release before considering a full-release halt. It affects future delivery. Plan a compatible fix for devices that already updated. |

## Prepare a compatible fix

- Start from the affected source and exact dependencies. Capture a failing
  regression test or controlled reproduction. Keep the fix focused on the
  incident. Retain the package and established delivery identity.
- Confirm the affected code, the highest circulated beta code and every Play
  track's highest uploaded code, including drafts and halted versions. Select a
  fresh [version code](https://developer.android.com/studio/publish/versioning)
  above all of them, up to Play's limit of 2,100,000,000. Leave the code
  undecided if history is unknown or no higher code is available. Keep native, Expo and
  package versions consistent using the [identity checks](../scripts/lib/android-tools.mjs).
  Do not reserve a code during rehearsal.
- Preserve [storage compatibility](architecture.md#storage-privacy-and-compatibility)
  for both credential-protected and device-protected data. Exercise the affected
  release and earlier supported upgrade paths with synthetic records. Verify
  receipt replay, future registrations, no replay of elapsed alerts, active
  actions, restore, widget configuration and offline languages. Never ship an
  older schema against newer stored data.
- Repeat [signed preflight](verification.md#google-play-preflight)
  and [candidate review](verification.md#release-candidate-review)
  on the fix. Reconcile any changed disclosures. Verify an authorized Play
  in-place update, including users who received the bad release. Bind the new
  digest, countries and proposed reach to a fresh owner decision.
