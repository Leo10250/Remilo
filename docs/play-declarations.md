# Google Play declaration worksheet

Use this to review the release manifest, app behavior and evidence before entering
declarations. The publisher's final answers depend on the signed build and
authorized runtime observations.

## Data and retention

| Data or operation | Source and local behavior | Disclosure to verify |
|---|---|---|
| Reminders, notes, lists, history, exercise plans and dated progress | Credential-protected Room. Recoverable deletions use Trash or the selected retention settings. Purge removes private content and retains minimal receipt or anti-resurrection identities where necessary. | No account or sync flow. Logical deletion does not guarantee physical erasure or delete user-saved copies. |
| Exercise photos | The Android picker grants access to a selected image. Remilo normalizes it into a private image file and uses a content identity. Referenced or leased images remain available, and unused files are eligible for native cleanup. | No broad media permission on supported Android versions. Include exercise/fitness and photos in the data inventory even when they stay on device. |
| Alarm state and widgets | Device-protected Room carries operational identifiers, times, generations, and allowlisted presentation preferences. Widgets use private records after unlock. Before first unlock, alarm and widget presentation is generic. After first unlock, titles can appear in Remilo’s ringing window over keyguard unless Hide alarm titles when locked is enabled. The opt-in preference is held in credential-protected settings. Android and the selected launcher also control what is visible. | Observe first unlock/relock with both preference values, full-screen allowed/denied, notification visibility, and widget redaction on a real build. |
| Restore staging | The Android document picker can create an app-cache copy. Remilo validates a bounded private staging directory. A preview or pending retry retains its handle. Ordinary release discards staging. Unlocked maintenance can discard aged staging from an interrupted process, in bounded batches. Durable restore receipts live in Room and survive removal of staging. | Android manages cache eviction. The selected source remains with its provider. Check interrupted import and receipt replay independently of saved copies. |
| Backup export | Unencrypted archive in app cache. The user can save a copy to a destination selected with Android’s document picker, or open Android sharing. The app retains no persistent destination URI. The archive can contain authored content, dated exercise progress and referenced images. System cloud backup and device transfer exclude the app's data. | Android can reclaim the cached file. A receiving app, location or provider controls the saved copy and retention. Observe local and remote provider handoffs independently of app network traffic. Full archive contents and exclusions are in the [product contract](product.md#settings-language-and-portable-data). |
| Diagnostics | The shareable snapshot contains observation time, delivery and unlock flags, database versions, counts by state and pending operation count. Sharing opens the Android share sheet after a user action. | Check with a ringing group present. Exclude session and occurrence identifiers, action payloads, authored content and raw logs. A support recipient and the selected app may retain a copy. |
| Launcher quick-add | A private shortcut signals a blank draft in the app process. It receives no reminder content and creates no record until Save. | Review the delivered shortcut target and localized label. Confirm that invoking it during another activity preserves the current work. |

The [storage contract](architecture.md#storage-privacy-and-compatibility) owns
native and cache retention details.

## Data safety draft

- The authored data and photos above are processed on the device. A **No data
  collected** answer is provisional until network observations and the final
  bundled SDK review support it.
- A **No data shared** answer for the app itself is provisional. Review whether
  the backup and diagnostics handoffs qualify for Google's user-initiated
  transfer exclusion. Document any independent collection through the selected
  support channel in the public policy.
- Remilo has no app accounts. Describe Trash, purge, retention settings and
  management of saved copies in the policy. Avoid describing unencrypted
  portable files as encrypted in transit or at rest.
- The form is required for closed, open and production tracks. An
  internal-only app is exempt from the Data safety form. Review the policy
  requirement separately. [Data safety instructions](https://support.google.com/googleplay/android-developer/answer/10787469?hl=en)
  [User Data policy](https://support.google.com/googleplay/android-developer/answer/10144311?hl=en)

The release retains `INTERNET`. It is explicitly declared by the app, which also
bundles React Native networking and Expo development-client modules. Expo Updates
is disabled in the application manifest. WorkManager contributes
`ACCESS_NETWORK_STATE` for local work infrastructure. Those facts establish
capability and configuration. Observe app UID traffic on an authorized release
test installation during first start, idle, alarm delivery, photo selection,
backup/restore and diagnostics sharing. Use synthetic data and distinguish app
traffic from Play services, Android and the user-selected recipient. Keep raw
observations private. Reconcile the runtime SDK list with the merged manifest
and final bundle before signing off.

Exercise routines and dated progress fit the wording of **Activity and Fitness**
in the Health apps form. The product uses authored exercise plans and checklist
progress, without Health Connect or medical features. Confirm the declaration
and account eligibility with Play if the account rules are unclear.
[Health apps declaration](https://support.google.com/googleplay/android-developer/answer/14738291?hl=en)
[Account rules](https://support.google.com/googleplay/android-developer/answer/10788890?hl=en)

## Store and policy review

Use the [current Play app content forms](https://support.google.com/googleplay/android-developer/answer/9859455?hl=en)
for the actual package and countries. Reconcile answers with the approved
artifact and the [candidate review](verification.md#release-candidate-review).

| Item | Review before submission |
|---|---|
| Identity and access | Confirm the publisher, contact, package registration, markets and [target API](https://support.google.com/googleplay/android-developer/answer/11926878?hl=en). Check that reviewers can start offline without credentials. Point them to Settings → Permissions & alarm check → Test alarm in 15 seconds and explain that this schedules a real reminder. |
| Privacy and support | Open the owner-controlled HTTPS policy signed out and from the app. Check public access without geographic restrictions, a non-editable web page, explicit privacy policy title, developer identity, privacy contact, handling and protection of each data type, recipients, retention and deletion. Check both offline copies and the working support address against that page. Include support intake and retention outside the app. |
| Declarations | Review Data safety, Health apps, ads, app access, content rating, audience, alarm permissions and foreground services. Confirm the actual SDK and traffic evidence. Do not infer an audience or age rating from the store category. Keep unresolved answers open. |
| Listing | Check the name and both localized descriptions against the shipped features. Avoid guarantees about ringing, delivery, encryption or recovery. Recheck the [listing requirements](https://support.google.com/googleplay/android-developer/answer/9859152?hl=en) and [preview assets](https://support.google.com/googleplay/android-developer/answer/9866151?hl=en) at submission. |
| Artwork | Use the [Clear Ring master](../assets/brand/README.md) for a square, unmasked [512 × 512 icon](https://developer.android.com/distribute/google-play/resources/icon-design-specifications) in 32-bit PNG, at most 1 MB. Check a 1024 × 500 feature graphic in JPEG or opaque 24-bit PNG, including narrow crops. Review artwork rights and readability at listing size. |
| Screenshots | Prepare at least two qualifying screenshots for the listing. Capture localized sets from the actual Android candidate using synthetic reminders. Show Agenda, draft creation, alarm actions, a widget or backup review. Verify the language, selected build, safe content and visible UI in every frame. Exclude web fixtures, debug overlays, real notifications, serials and personal data. |

## Alarm permissions and demonstration

| Release permission | Rationale |
|---|---|
| `SCHEDULE_EXACT_ALARM` | User-enabled Android exact access for alarms requested at a precise time. Sound alarms use the alarm clock path. Notification delivery can fall back to approximate timing where supported. |
| `POST_NOTIFICATIONS` | Alert notifications, active ringing controls, routine reminders and attention states. App and channel access are checked independently. |
| `USE_FULL_SCREEN_INTENT` | Present native ringing controls for a user-scheduled alarm. The notification attaches a full-screen intent only when Android allows it. Notification-based controls are the fallback when full-screen access is disabled and notification access remains available. |
| `FOREGROUND_SERVICE`, `FOREGROUND_SERVICE_SYSTEM_EXEMPTED` | The native ringing service plays and controls a user-requested exact alarm while the app is closed or the screen is locked. It is user-visible and ends with Done, interruption, timeout, or the selected Postpone. Confirm the declaration for the applicable alarm permission and service type. |
| `RECEIVE_BOOT_COMPLETED`, `WAKE_LOCK`, `VIBRATE` | Recover eligible future alarms after boot, support delivery and local work across sleep, and perform selected vibration. |
| `INTERNET`, `ACCESS_NETWORK_STATE` | App networking capability and WorkManager manifest contribution. Runtime observation is pending. |
| `READ_EXTERNAL_STORAGE`, `WRITE_EXTERNAL_STORAGE` | Expo FileSystem legacy entries capped at API 32. Remilo's minimum API is 34. |
| `com.remilo.app.DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION` | AndroidX app-scoped permission for non-exported dynamic receivers. |

Record a synthetic reminder in Settings or create a short future Alarm with
an invented title. Show the time, exact access and notification/channel state.
Lock the phone, let the alarm ring with full-screen access enabled, and show
Done or Postpone. Repeat with full-screen access disabled and show notification
controls. Include sound ending and the resulting occurrence state. Capture
notification denial separately and avoid real reminders or account details.
Confirm what Android actually displays and whether each action took effect.
[Foreground service and full-screen intent declarations](https://support.google.com/googleplay/android-developer/answer/13392821?hl=en)
[Android foreground service types](https://developer.android.com/develop/background-work/services/fgs/service-types#system-exempted)
