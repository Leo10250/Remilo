# Remilo product contract

Remilo is an Android-first, offline reminder app. Local reminders, recurring work,
routines and alarm actions need no account, network, server, Metro or running
JavaScript. React Native presents the main interface; the native implementation
owns durable state and delivery. Current human instructions take precedence.

This document owns intended behavior. [Architecture](architecture.md) explains
ownership and recovery. [Visual direction](visual-direction.md) describes the current presentation; and
[localization](../localization/README.md) owns English and Simplified Chinese.
[Backlog](backlog.md) contains open work, not a history of completed changes.

## Scope

Remilo supports Android 14+. Assistant actions, category suggestions, cloud
coordination and dynamic launcher icons are future work until separately
implemented. iOS comes last, after the Android extensions and optional cloud phase;
do not add unused platform or integration scaffolding.

The app has one static Clear Ring identity with an open ring, check and sun.
Appearance is global:
By time of day, Sunrise, Sky, Sunset, Moonlit or Plain, independently of Color mode
(Match device, Light or Dark). Plain is opt-in. It uses neutral surfaces without
landscapes or decorative scene symbols across the app and new ringing sessions.
Widgets use the same color roles. By time of day remains the default and uses
only the four landscapes on the device-local clock.

| Atmosphere | Start inclusive, end exclusive |
| ---------- | ------------------------------ |
| Sunrise    | 06:00–10:00                    |
| Sky        | 10:00–17:00                    |
| Sunset     | 17:00–21:00                    |
| Moonlit    | 21:00–06:00                    |

Missing/invalid atmosphere preferences resolve to Automatic without rewriting an
unknown stored value; existing brightness is preserved. Manual selections persist.
These are clock periods, not weather, location or astronomical observations.
Every app-owned page and new native full-screen alarm uses the shared atmosphere
and brightness roles. Android owns notification, permission, picker, sharing,
authorization and launcher presentation. Per-reminder themes, task-specific alarm
scenes and automatic launcher switching are outside current behavior.

## Reminder timing and delivery

A reminder has one chosen schedule and delivery method. Optional event start,
end, deadline and notes are independent information. Neither changing nor clearing
them changes delivery, postponement, recurrence identity or lateness. Only two
supplied endpoints establish a duration. Show older unclassified timing separately
as Saved schedule, including coincident values. All-day silent work uses the next
local midnight and the default all-day alert clock is 09:00. Choosing a language does
not change zones, clock preferences, calendar system or scheduling.

Modes are Alarm, Notification and No alert. New ordinary reminders default to Alarm;
direct routine creation defaults to Notification. These creation defaults never
replace an existing or explicitly selected mode when routes or presets change.
Never silently substitute another mode when access or registration fails.
Notification may use approximate delivery when
exact delivery is unavailable; this is disclosed and does not turn Alarm into
Notification. No alert retains a scheduled When and creates no delivery.

Ordinary unfinished work is Overdue strictly after its current Alert for
Alarm/Notification, its When for timed No alert, or the next local midnight after
its date for all-day No alert. Postpone and Snooze move the boundary for the selected
occurrence even when delivery is blocked. Independent Due and delivery outcomes
have no effect on this boundary. Missed, Timed out, Interrupted and historical
Stopped outcomes leave work unfinished.

Each occurrence is independently registered. An eligible callback no more than five
minutes late may deliver. A later ordinary callback becomes Missed. Opening or
refreshing the app keeps an already scheduled callback eligible within this window.
Recovery after reboot, upgrade, restore, process interruption or clock travel never
replays elapsed alerts or interrupted sound. Permission/capability displays and a scheduled result
are not proof of audibility.

Settings, reminders and routines share an alarm sound picker. Remilo includes
Remilo, Daybreak, Bamboo, Crystal and Beacon. Shuffle uses each of these tones
once in random order before repeating, with no immediate repeat across cycles.
New Shuffle alarms share one rotation on this device. Snooze and Postpone keep
the occurrence’s chosen tone. Previewing Shuffle samples a bundled tone without
changing the selection or advancing the rotation.

The System tab lists System default and the individual
built-in alarm sounds Android makes available. System default follows changes to
Android’s default alarm sound. A specific choice stays fixed. Different tones with
the same system title get a number so they can be distinguished. If a system tone is
unavailable, including after restoring to another device, playback falls back to
Remilo without replacing the saved choice.

A ringing session plays one sound for at most five minutes from its original start.
Later arrivals retain that deadline and first-member sound/vibration. Members remain
independently actionable; one member's action must not silently resolve another.
Timeout, interruption, system Back and dismissing a notification leave unfinished
work unfinished. Sound-preview Stop ends preview only.

Before first unlock, native controls use generic content, operational time and
allowlisted non-private preferences. Titles, notes, list names, images and
credentials remain private. After the first unlock following a restart, full-screen
alarms show reminder titles by default. Hide alarm titles when locked keeps
them private when the device locks again. Public notifications stay generic.
Android may restrict full-screen, exact alarm, notification and audio behavior.
Remilo uses no overlay permission or forced takeover. Power off, force-stop,
locked Private Space, revoked access and OEM restrictions can prevent delivery.

## Completion and postponement

Every ordinary work-completion action is labeled **Mark as done**; group completion
is **Mark all as done (N)**. Completion silences/cancels that occurrence and records
it completed. Native legacy Stop commands retain compatible completion semantics;
old Stopped history is not rewritten. Done selecting and keyboard Done retain their
own interaction meaning.

Ordinary ringing controls and Reminder Details offer Mark as done and Postpone.
The ringing clock and individual notification timestamp use the captured target.
Custom Postpone opens at the chosen time even after scrolling through shortcuts.
Ordinary Alarm and Notification notifications expose those actions from their first
post; unresolved notifications retain eligible Postpone. Group actions apply only
to an ordinary-only captured group. Capture displayed occurrence IDs/generations,
session and count; later arrivals are excluded. Mixed ordinary/routine groups keep
per-member actions rather than ambiguous bulk completion or Postpone.
On main Agenda, Ringing now shows the current group's members and actions above
the reminder results, including during search and filtering. Search results have
their own heading and empty state. Bulk actions require all members to match the
displayed session. List-scoped pages retain per-member actions.

Postpone changes only the captured occurrences' next delivery and leaves them
unfinished. The selected time sets its new overdue boundary and date group.
Event, Due, activity history and future recurring slots are preserved.
Native alarms and app presentation use one eight-choice chooser: 15, 30 and 60
minutes; 1 day; three saved Tomorrow clocks; and Custom. The default selected target
is now plus 15 minutes. The default Tomorrow clocks are 10:00, 14:00 and 17:00.
Legacy Snooze intents and the global quick-Snooze preference remain compatible;
quick Snooze defaults to ten minutes and uses the current native-mirrored setting.

Relative choices use elapsed time, including exactly 24 hours for 1 day. Tomorrow
uses the next local date and saved clock in the chooser's captured device zone.
Custom civil time uses the shared native gap-forward/earlier-fold policy. Capture
the shortcut values and zone when opening. A selected target is a fixed instant:
waiting, recreation, settings changes and retries never rebase it. Show its exact
future date/time; an expired target requires another selection.

Custom opens Date and Time fields. Confirming an Android picker edits only that
field. **Postpone** or **Postpone all (N)** on this step submits the displayed
target directly. Back to choices discards provisional edits. Back closes a picker, then the
custom step, then the chooser. Opening, choosing and cancelling never mutate work
or stop playback; the original sound deadline continues. The native chooser stays
inside the lock-capable alarm Activity; private Home remains behind keyguard.

Notification Postpone and Agenda More > Postpone open the same chooser over Home
after any required unlock. Postpone from a list-scoped Agenda opens that chooser
over the invoking list. Repeated/cold/warm requests preserve captured scope;
a second request waits while a draft or uncertain command owns the chooser.
Loading or opening a request performs no mutation. Stale members reject an
uncommitted action. An unknown submitted result freezes the exact operation,
membership and target for retry. Registration can report partial, Blocked or Pending
outcomes without claiming every alert is scheduled. Missing protected Tomorrow
preferences disable those choices with an unlock explanation; do not guess them.

## Browsing, editing and management

Agenda, Lists and History are the three labeled destinations. History opens
Completed first, remembers its last visited Completed or Trash collection, and
honors explicit links to either collection. They keep independent browse state.
In ordinary browsing, Agenda, Lists, History and individual lists put Search
and Settings together in that order. Individual lists add More at the right
end of that group. All, Today and Upcoming stay above the
scrolling Agenda and individual list results. History and Repeats also keep
their collection tabs in view. Date groups scroll with their reminders.

Lists shows named lists and No list with their overdue counts. New list
sits by the heading. Search matches list names and the localized No list label,
ignoring case and surrounding query spaces. Manage opens list management, Repeats,
Routines or the routine composer. In an individual list, More opens its Completed
or Trash records and offers Rename and Remove for a named list.

Details, editors, Settings, Activity and list-scoped pages return to their
invoking origin. Each destination retains its own query, filters and scroll.
A fresh search starts at the top. Returning to an active search restores its
query and position. Back closes the keyboard and transient
controls first, then handles selection or draft guards before navigating.
Back from another root returns to Agenda.

Agenda combines one-off and recurring occurrences. Next/intended delivery anchors
date membership; No alert uses When. Groups are Overdue, Earlier, Today, Tomorrow
and explicit future dates. Native filtering, ordering and full-query counts precede
pagination. Overdue sorts by its current boundary then ID. Search and list, overdue
and Alert problems filters are local dataset controls. Alert problems includes
Missed, Timed out, Interrupted, Blocked and Failed, excluding No alert, Stopped,
Notification sent and Updating. Draft filters require Apply; Cancel preserves the
applied query. Active Agenda search uses a compact Back, query, Clear and Filters
toolbar with the applied list/range and confirmed full-query match count below.
Date range moves into the filter draft while searching. Reset clears all exposed
draft filters, including the search range, and preserves the query, fixed list
and normal Agenda tab. Only Apply changes results. The dock is absent while
the search keyboard is open. Opening search focuses the field. Clear empties the
field and keeps it editable. The toolbar Back arrow closes search and dismisses
the keyboard in one action. Android system Back dismisses the keyboard first.
Results scroll independently while the fixed search field has focus, including
with a docked keyboard and enlarged text.
A quiet automatic refresh is distinct from deliberate pull-to-refresh.

Next marks every visible reminder tied at the earliest confirmed future alert
across dates and lists. Search, filters, collapsed sections, and pagination can
hide those reminders without promoting later alerts. Postponement and snooze use
the new scheduled instant once registration is confirmed.

Cards lead with local alert time or No alert, then meaningful timing/repeat context.
The Agenda card's completion circle opens a review of that occurrence, its schedule
and any alert cancellation. Cancel or Back leaves it unchanged. Mark as done commits
the captured revision. After acknowledgement, show the reminder title, completion
feedback and Undo for an eligible revision. Explicit completion commands in Details,
the card menu and ringing controls keep their direct behavior.
Do not add ordinary completion controls to routine or terminal collection rows.
Routine progress and Activity glyphs are informational. Structural reminder/list
icons use the shared neutral event/checklist roles; categories remain deferred.
Agenda keeps the same Add button beside the dock even when there are no reminders.
Add opens an ordinary draft directly, and scoped Agenda creation retains its
fixed list. Keyboard dismissal leaves the applied query editable. Exit clears the
query and restores the browsing position for the selected range and filters. A
search with no matches uses the same field and scope controls. Add retains the list and
never copies the query into a draft. In collection selection mode, the entire row
toggles its checkbox instead of opening details.
Retained query errors keep known content and contextual recovery.

On supported Android launchers, long-press Remilo and choose New reminder
(Quick add when space is limited). A cold launch opens a blank ordinary draft
over Agenda. With the app already running, the shortcut uses Add on the current
Agenda, Lists or History root. Closing returns to that origin. The shortcut
accepts no reminder content. Only explicit Save submits the draft.
An editor, child page, selection, open sheet, confirmation, pending action or
ringing session keeps priority. A blocked shortcut leaves that work in place
and never opens a second draft later.

Pull down on a sheet's grip or header at any time, or on its body when the
content is at the top. A swipe that scrolls back to the top stays a scroll.
Start a new pull to dismiss. Touches starting in a text field stay with the
field for editing and selection. Pulling down or tapping the dimmed area
outside closes only the top sheet, with the same safeguards as Close for
unsaved edits and pending actions. On cancelable confirmations, pulling down
on the title or tapping outside cancels the dialog.

Dismissing a menu, picker or review returns focus to the initiating control
on the active screen. Card More and the card body are distinct triggers.
A following review or Postpone keeps focus until that flow ends. If the
record disappears, prefer the next surviving row, then a preceding row,
then a screen control. System links have no local return target.

Add reminder opens a sheet with Title, Date, Time and visible Alarm,
Notification and No alert choices. An entry from a list inherits that list.
Type a title and tap Save to accept the default time and mode. Date and Time
open independent Android pickers. Cancelling either preserves the draft.
All day sits with Date and Time and can be changed independently of alert type.
It shows Event date and, when an alert is enabled, Alert time. A same-day
alert opens the clock directly. Change date in the clock opens the calendar,
then the clock. An alert on another day shows its date and time and opens the
calendar first. Cancel at either step preserves the original alert. Resolving a
local time change guards against submitting stale values and leaves the Save
label stable.
Constrained layouts stack controls without shrinking targets.
Repeat, list and optional scheduling controls expand within the same draft.
Additional details contains optional information in both edit and read views.
The read-only entry appears once when populated, including notes alone. Its Done
action in the editor returns to the draft. Save submits the parent draft.
Preserve untouched instants and existing independent timing on duplication.
An All day round trip preserves exact timed instants on the same date and in the
same zone, including the later occurrence of a repeated hour. No alert hides inapplicable
clock controls without destroying the draft time. Preview describes schedule only.

Creation focuses the empty title. Keyboard Done ends title entry without saving.
Switching inputs keeps the keyboard open. Tapping empty space, choosing a
non-text control or dragging the form dismisses it. The first tap on an
active control also performs its action. One persistent Save stays above the real IME,
with focused fields, caret and validation reachable. Nested forms merge only their
owned draft fields; cancellation leaves the parent intact. Save confirmation follows
native acknowledgement. Opening an editor again starts from the current saved
values, including a just-saved change to Additional details. Leaving a dirty editor offers Keep editing or Discard.
Editing a repeating reminder starts with This occurrence selected. When available,
This and following starts at the original scheduled occurrence, and Entire series
edits the repeating schedule. Selecting a row only changes the scope. Closing the
sheet discards the selection. Edit opens the chosen scope, which stays visible
through Save. Details exposes Edit and Move to Trash
in the header, followed by More and Close. Activity, Duplicate and eligible
secondary actions live in More. Postpone and completion share the bottom bar.
Stale content retains the draft for explicit review/reload; a pending or uncertain
Save holds its exact request and blocks replacement submission and departure until
definitively confirmed or rejected. A newer
route cannot inherit an old confirmation. App-owned confirmations use the common
theme and captured choice; Android-owned surfaces keep platform behavior.

Lists own durable identities, names and revisions. Optional single membership
defaults to No list; empty lists persist. New names are trimmed and case-insensitively
unique, while distinct legacy names remain intact. Rename changes metadata only.
Remove moves all retained content/templates to No list without changing alert targets;
stale references are rejected. Overdue counts count occurrences, not infinite futures.

Moving unfinished ordinary work to Trash requires confirmation explaining that its
alert will be cancelled; completed/skipped work moves directly. Completion/Trash
Undo revalidates the captured resulting revision and eligible state, preserving
unrelated or newer changes. When a reminder returns to Agenda after reopening,
retire its earlier completion message and Undo action.

Completed and Trash load on demand and sort by relevant completion/skip/deletion
history, with search/list filters and optional Show skipped. Rows show the original
schedule separately from a recorded action. Trash also shows the prior state.
A missing action record leaves the action time blank. Reopen clears completion
and skip without replaying elapsed alerts. Restore retains those states. Single-item
Reopen/Restore lives in row menus; terminal Details retains its primary action.
Settings stays available during search, as does More in an individual list.
In History, Select beside the result count starts selection with zero items
checked. About Trash is available from the information button in Trash.
Touch and hold a card or invoke its Select this item accessibility action to start
with that card checked. The card's own More opens its individual actions.
Select all captures every current match, including unloaded pages. Later matches
stay unchecked. Opening another page shows the captured checks and lets the user
exclude individual items. Move to Trash and Delete permanently act on this
selection. Confirm the captured count and scope before moving or deleting
the entire result set. Query and scope changes wait until selection ends.
Exit returns to the same browsing or search position and restores focus to
the originating card or Select. If a selected record disappears or changes
revision, review and select the intended records again. Each page checks the
captured identities and revisions. An unseen match is valid only while more
pages remain. The count alone never justifies an action on all matches.

Submitting exits selection immediately. History keeps its list, navigation and
compact progress available during processing. A successful summary clears after
four seconds. Mixed results remain available for review and dismissal. An unknown
reply offers retry from the first unacknowledged item using the same commands.
Rejected items require a new deliberate selection.
Manual permanent deletion from Trash requires confirmation for one or more items.
Purge removes private logical records and keeps minimal anti-resurrection
identities. Confirmation distinguishes a dated routine record from a whole
routine plan and its retained days. Purge does not promise secure SQLite erasure
or delete external backups.
Activity presents recorded history without inventing lifecycle events or changes.

Settings → Automatic cleanup has three independent choices. Each applies to
existing items as well as new ones. Saving a shorter period or enabling cleanup
can affect older items immediately. Android may run cleanup later.

| Collection | Default | Choices | When eligible |
|---|---|---|---|
| Trash | 30 days | 7, 30, 90 days or Never | Permanently delete individual reminders and past routine days after their time in Trash. Whole routine plans and grouped repeating reminders require manual deletion. |
| Completed reminders | Never | 30, 90, 180, 365 days or Never | Move to Trash after the latest recorded completion. Leave skipped reminders and missing completion times alone. |
| Routine history | Never | 30, 90, 180, 365 days or Never | Move ended days to Trash by local calendar date, including partial and skipped days. Preserve plans, today and future days. |

Each move to Trash starts a full recovery period. Existing Trash gets a fresh
period on upgrade, as do deleted occurrences imported from a backup. Restoring
an individual item restarts its time outside Trash. Children of a trashed plan
remain protected together while the plan is in Trash.

## Recurrence

Support daily, selected weekday/weekly, every N days/weeks/months, numbered monthly
day, ordinal weekday, last weekday and annual patterns, with date/count endings.
Preview at least three occurrences. Skip/edit one, this and following, whole family,
pause/resume and retained earlier unfinished/postponed occurrences have explicit scope.

Moving a repeating reminder to Trash defaults to this occurrence. This and following
uses the original slot, including later completed dates. Entire series includes all
segments and their retained history. Both broader scopes create one recoverable
Trash entry. Restore resumes eligible future dates without replaying elapsed alerts.
Resolve a partial group in Trash before changing the remaining schedule. Series
details also offers End repeat to stop future dates while keeping past and completed
items. Editing the schedule can start it again. Routine plans have separate controls.

Occurrence identity derives from the original nominal slot, never the postponed
instant. Floating schedules follow the device zone. Pinned schedules keep their
selected zone. DST gaps shift by gap size and folds choose the earlier offset.
Untouched stored instants remain unchanged. Invalid monthly days, fifth weekdays
and February 29 are skipped without consuming COUNT. Count includes valid nominal
slots even when their occurrences are individually skipped/completed.

For a new all-day repeat with No alert, preview and save include today when
the rule covers today and its next local midnight has not arrived. It consumes
one ordinary occurrence. Editing, resuming or restoring a series does not
backfill elapsed dates. Show the date and All day in place of midnight for
these occurrences in repeat previews, lists and details.

Following edits retain prior segments and their exceptions. Editing only series
metadata preserves occurrence identities and scheduling decisions. Pause applies
to ordinary future dates across the active family. Dates elapsed during a pause
do not appear as overdue or user-skipped work. Resume recalculates future floating
dates in the current device zone. Independent postponed dates and work already
unfinished when the series was paused keep their own schedule. Reopening or
restoring a reminder cannot replay an elapsed alert. Validation bounds are application limits, not claims about Android alarm capacity.

## Routines and widgets

The Routines library groups saved plans under Your routines and keeps New routine
in the bottom action bar. The routine row opens today's device-local view and
offers Edit and management in its overflow. On rest days, the view explains that
no steps or alert are scheduled and keeps History available.

Make a routine opens the routine editor from the reminder composer. An ordinary
draft with changes stays available on return. Routines also offers direct creation.
When native creation confirms, feedback shows the next eligible date and can open
that dated session, including for a routine with No alert.
New routines are empty General/ByWeekday plans; nonempty weekdays determine scheduling.
Exercise is an optional presentation preset, not another task type and not sample
content. Weekday tabs keep seven equal targets in one row or centered four/three
rows when needed. Copying creates independent day-specific steps after replacement
review; rename/reorder preserves IDs. Each day supports up to 100 steps; pending
removal retains room for Undo. One parent Save commits nested draft changes.

General steps support name, amount/duration, instructions and image. Exercise adds
optional sets/reps/range, duration, each side and weight with units. Choose seconds,
minutes or hours and kg or lb directly in the exercise form. Changing the unit
keeps the entered number and updates its meaning without converting it. Numeric entry
preserves partial draft strings, validates natively and never parses legacy free
text into structured targets. Switching presets must preserve authored data.
Existing Shared plans convert to independent weekdays only on Save, preserving
materialized IDs/checks and frozen history; opening/cancelling performs no conversion.

One owning recurring reminder supplies a shared clock and Alarm / Notification /
No alert. Dedicated Date and time/Alert sheets change only their own draft fields.
Routine Alarm offers Start routine, Snooze and Dismiss alarm. Start dismisses the
captured alert before opening its date; none of these checks a step. Routine
Notification uses a separate quiet-by-default, Android-controlled channel. No alert
retains dated availability without delivery. Agenda and Repeats show and announce
All day for these sessions. Their stored prompt clock remains available for a future alert.
Timed reminders with No alert keep their chosen time. Alarm never silently becomes Notification.

A scheduled routine is available throughout its device-local date, including before
its prompt time or after late creation. Progress binds stable step IDs to that dated
session. Completion advances only after native confirmation; viewing another step
changes selection only. Skip today and Undo Skip today have dated scope. At date
closure the session ends irreversibly; unfinished routines do not become ordinary
overdue reminders. History corrections never reopen that day or its delivery.

Saved edits apply immediately to today's open session while retaining its occurrence
and matching stable-ID checks. Added weekdays may become available today; unscheduling
today cancels delivery. Ended dates retain exact immutable snapshots. Elapsed or
already-posted prompts never replay. Direct today/future step editing uses the same
validated form and captured revision; ordinary reminder commands reject routine targets.

Routine Trash/Restore/Purge operates on the whole family, retaining prior child
completion, skip, deletion and ended state. Photos are full-frame authored content,
not decorative replacement artwork. History and Trash retain referenced images.

Native widgets support independent Routine Focus and Today configurations.
Compact and Expanded select setup previews. A constrained widget names its actual
destination, including setup if the configured routine is unavailable. Focus
shows the current unfinished step, intact target and count, direct Done, conditional
named Undo and next-step context. Undo may reverse that widget's still-valid
completions newest first within its current dated session, including after final
completion, without overwriting changes from other surfaces. Unknown results keep
exact Retry. Text opens the exact dated details. Today may pin Focus above today's
and overdue ordinary reminders from all lists. Rest/empty/error states explain their
state; constrained/large-text layouts use useful summaries rather than clipping.

Setup/picker previews use labeled inert examples in the real theme with visible
loading/errors. A new Focus draft may default to the first available routine; a saved
missing selection never silently retargets. Widgets require no React/network for
refresh, completion or recovery. OS refresh timing is approximate; stale action guards
remain authoritative even if launcher pixels lag. Widget configuration is not portable.

## Settings, language and portable data

Preference changes save through one native-confirmed controller. Failed/uncertain
changes retain exact recovery without losing newer queued choices. Sound selection,
preview and saved preference are separate. Preview has its own native identity and
five-second cutoff; replacement, backgrounding and real alarm startup stop/release it.
If a system sound is unavailable, preview identifies the fallback being played
and leaves the selection alone. Name the actual sound in the Stop action. Reserve
the localized System default label when numbering duplicate system sound names.
The Tomorrow shortcuts page labels the three saved slots Morning, Afternoon and
Evening. The Android time picker changes only the selected slot on confirmation.
A preview error cannot block a real alarm. The Settings permissions tile and the
alarm check screen keep the last observed permission status visible during routine
checks and surface failed checks. The Agenda alert warning opens the alarm check.
The editor explains the access needed by the selected alert mode and opens the
check on request. Back returns to the same draft. Missing access never changes
the mode or prevents saving, and No alert needs no permission guidance.
An accepted Test request is not proof of sound. The 15-second test creates a real
reminder so the user can listen for it.
Notification details open when blocking is first observed or returns after access
was allowed. Tapping the row only expands or collapses it. A separate named
action requests permission when available or opens the appropriate settings.
Missing observations stay unknown. A master denial overrides remembered channel
settings. The test receipt shows the accepted clock time including seconds.
A lost reply retains the same request until its outcome is resolved.
Offline troubleshooting on the same page covers alarm volume and Do Not Disturb,
the selected alert mode, notification settings and lock-screen presentation.

Hide alarm titles when locked is off by default. After the first unlock following
a restart, the native full-screen alarm can show titles over keyguard. With the
preference enabled, it uses generic labels while locked and restores titles after
unlock. Hidden groups use member position and scheduled time, including for
simultaneous alarms. Done, Postpone and routine controls keep their captured scope.
The choice is local to the ringing window. Public notification text and all
pre-unlock alarm text remain generic.

English and Simplified Chinese are required for every new or changed app-owned feature,
including native/widget/notification/accessibility copy and error/recovery states.
System default, English and 简体中文 are persisted interface choices synchronized
with Android's per-app selector. Fresh installations follow supported system languages;
upgrades preserve English until changed. Authored/imported content is never translated.
Device 12/24-hour preference remains independent. See the [localization contract](../localization/README.md)
for contextual vocabulary and evidence-based Chinese review.

Export produces a private portable backup, including routine definitions, dated
progress, referenced custom images and retained recurrence exclusions. Ordinary
one-off Trash is excluded. Settings/appearance/language, credentials,
OS handles, operational generations, running alarm sessions and widget configuration
are excluded. Treat backup files as private; the product provides no encrypted-backup
or secure-erasure guarantee.

In Settings, Export backup asks before creating a temporary, unencrypted file.
Cancel and dismissal return focus to Export backup and keep any earlier file
available. Only successful preparation replaces that file. **Save a copy** opens
Android’s system file picker and streams that prepared backup to the chosen location.
**Share backup** opens Android sharing for the same file. Either action can use
the explicitly labelled previous backup after a replacement fails. Cancelling the
picker keeps the prepared archive. Create another backup if Android reclaims the
temporary file. Check the chosen location after a failed or interrupted save, as
the selected provider can leave an empty or incomplete document.

Restore applies the whole selected backup. New entries and lists are included automatically.
The action names the prepared file even if a replacement fails. The original
choices stay with that file until cancelled or replaced. Confirm the file before import.
Conflicts default to Keep existing; Add separate copy is explicit and applies to a
whole repeating/routine family, with retry-stable remapped identities. Preview
pagination does not restrict import, and lists-only backups are valid. Validate all
metadata/media before atomic content application. Never replay elapsed alerts or restore
a running alarm. Restore detects collisions using local record and family identities.

An applying/uncertain restore freezes its prepared input, copy choices and operation
ID until definitive acknowledgement/rejection. A receipt-only retry confirms the
previous restore without invented added/preserved/blocked totals. A content import
with delivery warnings is an acknowledged import, not an uncertain one.

Export/diagnostic sharing confirms preparation or opening the share sheet only,
never external saving, sending or receipt. Retain the captured prepared file/report
for its supported retry; route departure invalidates stale launches/feedback.
Diagnostics shows an observed snapshot of delivery and unlock flags, schema
versions and scoped state/pending counts. Sharing excludes live session and
occurrence identifiers, generations and action payloads. Zero counts do not
repair access or establish audibility.
Private authored content and credentials never belong in diagnostics or automatic uploads.
