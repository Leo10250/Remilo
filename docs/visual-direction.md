# Visual direction

Remilo combines calm illustrated landscapes with clear, opaque reading surfaces.
Atmosphere gives the app character; reminder content, local alert timing and useful
actions remain dominant. Use the current production assets and shared components
as the implementation baseline. An incidental bug is not a new design rule.

## Sources of truth

- [Presentation configuration](../assets/atmospheres/presentation.json) owns exact
  semantic roles, typography, spacing, geometry and screen focal positions.
- [App bars and tabs](../src/ui/app-bar.tsx) own page layout. [Browse controls](../src/ui/browse-search.tsx)
  own Search, Settings and query focus. [Shared controls](../src/ui/components.tsx),
  [icons](../src/ui/icons.tsx), [navigation](../src/ui/navigation.tsx) and
  [confirmations](../src/ui/confirmation-dialog.tsx) own the other common interactions.
- Current manifests beside [atmospheres](../assets/atmospheres/manifest.json),
  [Clear Ring branding](../assets/brand/classic/manifest.json) and
  [exercise illustrations](../assets/exercises/manifest.json) own technical source/export facts.
- `npm run preview:ui` displays production components with isolated fixture state.
  Inspect relevant states on demand instead of maintaining another screenshot catalog.

[Product](product.md) owns interactions, [architecture](architecture.md) owns native
state/recovery, and [localization](../localization/README.md) owns language semantics.

## Atmosphere and identity

One global selection offers By time of day, Sunrise, Sky, Sunset, Moonlit and
Plain. Color mode is independently Match device, Light or Dark. All five
manual choices share the same components in both brightness modes.

| Atmosphere | Visual character                                                             |
| ---------- | ---------------------------------------------------------------------------- |
| Sunrise    | Warm dawn, lake and sun; warm neutral surfaces and orange/apricot actions    |
| Sky        | Open daytime mountains/clouds; cool surfaces and blue actions                |
| Sunset     | Rose/plum sunset; related warm surfaces and plum/rose actions                |
| Moonlit    | Moon/stars and cool landscape; lavender or deep indigo surfaces and violet actions |
| Plain      | Neutral gray canvas, white or charcoal cards, Teal actions and no scenery |

Use the configured role pairs rather than sampling pixels or inventing per-page
colors. Preserve recognizable scene details through the current focal settings.
In light mode use a quiet canvas behind white reading surfaces, cards and headers.
In dark mode lift the opaque surface above the darker canvas. Keep Plain neutral
in both modes. Separate selection and interaction colors from the reading plane. Keep essential outlines and marks legible
against both resting and pressed surfaces.
Automatic selection follows local clock periods, not weather or location.
Only manual selection enables Plain. In Plain, keep the header neutral and release
the space occupied by landscapes, the Appearance preview and the decorative
Agenda mark. Single alarms use the full reading area and ringing notifications
omit the optional large symbol. Preserve functional icons, Clear Ring, status
colors, authored photos and widget progress marks.

The decorative mark beside the Agenda title follows the resolved atmosphere.
Sunrise has rays above a horizon, Sky a full sun, Sunset a solid low sun with
a reflection, and Moonlit a crescent with stars. Use the scene’s primary color
for the current brightness. Browsing dates leaves the mark alone. Keep it
silent and noninteractive, and release its space for large text.

Clear Ring is the fixed launcher, splash, configuration and favicon identity.
Keep the open blue-to-violet ring, dark check and orange sun with two separate
rays on a solid pale field. Android controls launcher masks and themed tinting.
The splash isolates the mark and uses lighter ink in dark mode. Its geometry
stays fixed. Neither treatment follows the Agenda atmosphere.

The small app icon on the ringing banner and other notifications uses the white
Clear Ring silhouette. Android supplies the tint. The alarm header and widgets
use that same vector. Keep the optional large ringing symbol separate from the
app icon. There are no per-reminder themes or task-specific alarm scenes.
See [brand maintenance](../assets/brand/README.md) for faithful exports.

## Reading hierarchy and shared controls

Give the navigation controls a shared [floating surface](../src/ui/floating-surface.tsx)
with a light upper edge, subtle shadow and a tint from the current atmosphere.
Keep the reading surfaces opaque. Put the header and any browse tabs
above the results viewport in normal layout. The title, commands and tabs stay
reachable while scrolling. Give the header, body, dock and sheets the same
maximum reading width. Let the date and a long authored list name move into the
scrolling body when space is tight. Secondary pages use a leading Back control.
A long page title can take the full width below the buttons. Ignore a hidden
page's zero width so returning to the page keeps its focus targets intact.
Use the measured safe area from the first frame of each page. Render the
bundled icons together with their labels. Keep the header, filter button and
dock in place as results arrive, even on a first visit. Delay the progress
indicator so short reads finish without flashing a spinner.
A sheet uses Close at the end or Back at the start when nested. Keep Close
separate from the action group. Progress indicators have no button surface.

Anchor the browse action group to the right. Keep Search followed by Settings
on Agenda, Lists, individual lists and History. Individual lists add the vertical
More icon last in the group, following
[Android's app bar ordering](https://m2.material.io/design/components/app-bars-top.html/).
Name the menu after the list. Only Filters sits beside the tabs.
Share button geometry, glyphs, press feedback and focus indicators.
Use a compact text action aligned with the section heading for New list
and with the result count for Select in History.

Search replaces the title and tabs with a single floating field. Keep its
surface steady on focus, with a distinct caret and translucent text selection.
Group the remaining commands separately, with Filters before Settings and
More last where available. Allow space for Clear before typing begins.
When the text needs more room, put the commands above the field and give
the query the full width. Its scope, match count, removable filters
and empty state belong with the results.

Use the [shared segmented control](../src/ui/segment-picker.tsx) for browse tabs,
alert type and the search date range. Navigation uses tab semantics and a form
value uses radio semantics. Each choice draws one label on its own surface.
Use the filled pill and contrasting label as the selection indicator, including
Compact and Expanded in Android widget setup. Reserve a separate outline for
keyboard focus. Give each label the same padding and distribute remaining room
evenly. Keep labels still and both ends of the fill rounded through presses
and repeated selection. Wrap whole tabs and stack long form choices.

[Apple's material design guidance](https://developer.apple.com/videos/play/wwdc2025/219/)
informs the separation of floating navigation from stable content. Remilo uses
translucent fills on a softly shaded background and a stronger fill over the
continuation of a scrolling list. Keep icons, labels and focus rings legible
at both ends of that range. Use the atmosphere accent for selection and Add.

[Google Tasks](https://support.google.com/tasks/answer/7675771?co=GENIE.Platform%3DAndroid&hl=en-GB)
uses tabs to switch lists. [Todoist Upcoming](https://www.todoist.com/help/todoist/get-started/plan-your-week-with-the-upcoming-view-OKOg1mR8)
keeps a date picker at the top. In Remilo the three time ranges are the frequent
switch, and the dock changes destinations. Stable command positions draw on
[research on spatial memory for interface controls](https://samicit06.github.io/publication/chi21Sami/CHI2021_image_of_the_interface.pdf).
Check navigation, focus, saved position and visible content independently of
visual preference. A [smartphone app study](https://www.frontiersin.org/journals/psychology/articles/10.3389/fpsyg.2023.1113842/full)
found better perceived usability without a significant difference in completion time.

The contained roles are part of the canonical presentation configuration.
Sunrise keeps a cream reading plane by day and warm neutrals after dark.
Use its orange or apricot primary across commitments, selected controls and
focus. Structural glyphs use neutral ink. Tinted insets distinguish time groups
and icon surrounds. Paired actions stretch to the taller control and stack
at narrow widths. In paired confirmations, place outlined Cancel on the
left and the commit action on the right. When stacked, put the commit action
first. Transaction bars normally stay fixed on the owning surface. Short
Postpone, ringing and widget actions continue the parent background.
Sky keeps a blue cast distinct from Moonlit's violet in both modes. The atmosphere resolver,
independent brightness, native artwork, captured alert appearance and pre-unlock
presentation continue to use the existing native and shared configurations.

Group reminders by date and give each reminder its own rounded card with
visible space on all sides. Agenda and History share card geometry and spacing.
Use connected groups for related list destinations and settings. Cards emphasize
the title and actual alert or No alert information, followed by supporting
timing, recurrence and status. Center the clock and its caption on the left.
When History lacks room for both columns, put the checkbox beside the title
and let the schedule and status use the card width below them.
Keep the rail and dot inside each row. Reserve the halo for Next, alongside
the label and clock emphasis. The native query remains authoritative.
English 12-hour clocks pair the digits with a smaller semibold day period and
a tighter no-break space. Chinese clocks keep the localized prefix at full
size. Both 12-hour formats center the whole clock and its caption within the
compact column.
Rows with richer status or scheduling details use the existing detailed treatment.
Each contained card keeps a separate completion target and opens full details from
the body. A body press highlights the whole card, including the space behind the
circle. Pressing the circle highlights only that control. The completion review
shows the reminder and schedule together. A checked circle appears in the success
message with Undo, without motion when reduced motion is enabled. The menu also
remains available from the body's accessibility actions.

Measure the available area and intrinsic text widths with the same rendered faces
and system font scaling as the visible controls. Measure a shared sample of
localized clock forms and date labels once per environment. Bound the
proportional digits with the widest bundled digit (zero), preserving period
placement and punctuation. Use the original clock samples for alignment
eligibility and the measured 24-hour width as a reference for the compact
column. Give the widest clock or caption clearance on both sides so a centered
label clears the Next halo. The stacked fallback continues to use the available
width at constrained sizes. Use the observed device zone for the header,
schedule, speech and group dates.
Agenda date-group headings scroll with their rows inside the fixed browse area.
Let Today, Tomorrow or a calendar heading supply the date for matching cards.
Show the date on each Overdue card and whenever the card date differs from its
heading. If Next occupies the caption, put the date in the supporting text.
In Completed, show the scheduled date and the completion timestamp. Leave the
clock or All day free of a redundant caption. Retain the full date in speech.
Identify completion by title, schedule and assigned list in speech.
For repeated titles, include the item's displayed position in spoken actions.
When a pinned time falls on a different date from the device time beside it,
show its calendar date explicitly.
When the schedule column and a usable title column cannot both fit, move the
schedule above the title and omit the rail. Keep clock and day period together.
The dock sizes Agenda, Lists
and History to their labels and provides a labelled menu when the three
destinations do not fit. The separate Add slot keeps the dock targets in place
across root switches.
Preserve the full 48 dp targets and the reserved footer. Long content can grow
and scroll clear of the footer and the Android keyboard.

Individual lists use the same Agenda rows and date ranges. Keep the count row
aligned between Completed and Trash, including empty results. History shows the
scheduled time without a caption and gives the recorded action its own line.
Keep the schedule in the spoken label. In selection mode the whole card is one checkbox.
Selection and recovery actions stay in the measured bottom area. Lists and
management views use connected groups for related destinations and actions.
Paired History controls use matching pill corners through press and focus.
Fill, outline and label convey the action hierarchy, including permanent deletion.

The dock shares the navigation surface and uses a tonal capsule for the
active destination. Keep Plain rails and count backgrounds neutral. Give
the dock and Add shallow shadows, using elevation on older Android versions.
The [shared continuation](../src/ui/scroll-continuation.tsx) lets a card pass
behind the fixed range tabs or search field and behind the dock and Add.
Use the same lower continuation for Add reminder inside a list.
Keep the continuation visible across the gap next to the list. Fade it to
the canvas over the inner half of the controls, upwards at the tabs and
downwards at the dock. From the midpoint outwards, keep the background
solid so text cannot show around the rounded corners. Use a stronger fill
behind the labels so scrolling text stays faint beneath them.

Only draw content adjacent to the aligned, active viewport. At the start keep
the top clear, and at the end keep the bottom clear. Omit the lower continuation
when Add is absent. Scroll, focus and touch end at the actual viewport. The
Android renderer draws the clipped strip directly. The isolated web fixture
uses inert copies of the crossing rows to show the same effect. Matched
device performance measurements and integrated verification remain pending.

Keep structural glyphs bare. Give icon buttons at least 48 dp targets. Show feedback
on press and a visible edge on focus. Keep Add, meaningful controls, completion
rings and progress indicators distinct. The atmosphere primary role is
for meaningful actions, focus and selection. Done/Save use the filled primary pair;
Postpone is secondary outlined; permanent deletion uses semantic error treatment.
Overdue, failure and scheduling status use text/icon as well as semantic color.
Allow notice actions to wrap below a readable message. Each confirmed result
has one feedback surface. Keep unresolved retry actions available until resolved.
A sound preview that cannot fit a fixed status shows feedback in the active
row and brings it into view.
A confirmed scheduled result does not promise audibility.

Pressing a plain card or row adds the atmosphere tint. Pressing an already
tinted row or control strengthens that tint, lighter in dark mode and deeper
in light mode. Keep the target distinct from its surrounding sheet and neighboring
rows, with readable supporting text throughout. Preserve focus outlines and
selection marks during the press. Separate targets respond independently.

Settings rows opening a page or picker use a forward chevron and place the
current value below the label. Reserve up and down cues for inline expansion.
Switches, checkboxes and leading radio indicators communicate state. Commands
stay arrowless. Reuse the neutral reminder/list glyphs and
the numbered-list glyph for routines. In split destinations, a separate overflow
target has an item-specific accessible label and its own visible boundary.

Agenda, Lists and History share destination controls. Constrained widths
or large text may use the existing compact destination menu; preserve labels,
selected state and origin navigation. Creation, completion, selection and destructive
actions have distinct roles rather than interchangeable floating controls.

Settings, its child screens and Activity use the shared toolbar with floating
Back, an opaque reading plane and connected sections. Appearance shows the
current landscape when present, with brightness and atmosphere choices. Locale, sound and
Snooze choices use the shared sheet. Show quick preference changes in
the control itself. Use a fixed toolbar indicator for slower saves and keep
errors and Retry by the affected setting. Activity groups recorded actions
by local date and shows the action time separately from a recorded alert target.
Native alarm controls, Postpone and widgets use the shared role pairs.
Custom Postpone uses the same labeled Date and Time fields in the app and on
the ringing screen. Stack them when space is tight. Each opens the corresponding
Android calendar or clock picker with the app's system picker theme.
Widget configuration uses single radio targets and an inert sample preview.
Put the compact preview and size selector first when space allows. Prioritize
choices at short heights and large font scales. Host-brightness Sky fallback
colors cover the static picker, loading and locked widget and initial native windows.
The launcher still determines the space available to the live widget.

## Ringing alarms

On the full-screen alarm, a single reminder leads with its title followed by
the scheduled target and a quiet alarm-clock glyph. Fade the captured landscape
into the opaque reading surface. Short titles are centered. After four measured
lines, use a smaller, start-aligned title and align the clock with it. Reduce
the scene first and omit it when the focal detail or text would be crowded.
Let a long title scroll independently of the clock and bottom actions when they
fit. At extreme sizes let the controls scroll into reach. Groups prioritize the
count and each member’s title, target and actions. When lock-screen privacy hides
titles, use the same text roles for a generic single label or numbered group labels
and keep each target and the accessible action scope visible. The Postpone chooser
uses the same current label. Recovery feedback and actions
take priority over scenery.

Keep Android’s standard ringing notification template, background, button
colors and small-icon tint. The optional large icon uses the Agenda symbol
from the ringing session’s captured atmosphere and brightness. Keep that pair
across arrivals and refreshes, including grouped and public versions. Edge the
symbol for contrast when Android uses the opposite brightness. Omit the symbol
at the same large-text threshold as Agenda. Keep timing, titles and actions
independent of the icon so Android can also omit it. The single-alarm
subtitle shows the scheduled target in the device clock format. Grouped alarms
have no common clock. In the system action row for a single ringing routine,
use compact verbs and include the captured Snooze duration and unit. Keep the
full labels in the alarm window. Keep the public version generic and independent
of any private content. Other notification channels retain their own presentation.

## Language, accessibility and platform boundaries

Use the packaged Outfit and DM Sans faces wherever Remilo controls text,
including body copy, inputs, ringing alarms, Postpone and widget setup.
React Native and Compose use the same configured roles and measure with
the rendered faces. Keep system scaling, Chinese metrics and platform fallback
for Han and other uncovered glyphs. Launcher-hosted widgets use the available
host faces with matching text hierarchy. Preserve complete labels, quantity units,
localized date and clock formatting, and accessible names and control states.
Use the shared target sizes and contrast roles.

[Bundled typefaces and licenses](licenses/contained-fonts.md)

Child pages and sheets share a title role above section headings. Align row
labels across switches and destinations. Values and statuses use supporting
metrics. Use Settings as the reference for equivalent rows and cards, and
a compact timing and status block on the title surface for Reminder and Repeat details. At large text sizes,
release decorative icon space and stack values or controls as needed.
Use distinct localized short day names with full spoken names. Center four
days above three when a full week cannot fit comfortably in one row.

Brief confirmations use the opaque dialog. Commands, pickers, filter forms and
rich reviews share a content-sized sheet with one grip, header, dimming layer and
active focus scope. Give top-level sheets Close and nested pages leading Back.
Keep the parent visible and dimmed, with its draft and scroll position intact.
Only the top sheet receives touches and accessibility focus. Shade each covered
panel once. Leave room for the parent heading above a tall child, reducing the
gap on short screens and at large text sizes. If the child would cover a short
parent, lift that panel just enough to show its top edge.
On every bottom sheet, the fixed header shares the grip's drag area. A downward
pull in the body moves the same surface when it starts at the top of the content
and outside a text field. Preserve scrolling, text selection and ordinary taps.
Move a bottom sheet as one surface, including its header and footer. Reveal the
stationary screen underneath by fading the dimming layer in proportion to the
pull. On an accepted dismissal, carry the release position and speed through
the remaining distance until the top edge clears the screen. Close, Back and
outside taps use the same exit from rest. Slide in and settle when opening.
Return short, interrupted or blocked pulls to rest. Keep the underlying draft
in place during discard confirmation. Brief centered dialogs fade. With reduced
motion, keep the gestures and omit the travel.
Group related commands, radio choices and checkboxes in connected rows on a
contrasting tonal surface. Align leading glyphs and indicators and share the
same minimum height, padding and label weight across choices. Allow rows to
grow for descriptions and larger text. Keep context and shared explanations
outside the group. Make the whole row tappable.
Disabled commands keep the row surface with muted text and icons. Use neutral actions for
moves to Trash. Reserve red actions for permanent deletion or irreversible loss.
Name the deletion action in the heading. Show the target or count and scope
before the warning. Keep Cancel and the action together in the footer only
when the whole explanation fits. Otherwise place them after the warning.
Forward chevrons lead to a new screen or picker. Immediate commands such as
Snooze and Skip omit the chevron. Up and down chevrons show expansion in place.
Use a radio or a reserved check slot for single choice and checkboxes for
independent choices. Tint the entire selected tile through both ends, including
split actions. Reserve its outline for focus. Sound previews place the check at
the start and a separate Play or Stop target after a quiet divider at the end.
Postpone grid choices use a filled primary and a contrasting check.
When a choice needs confirmation, keep that action in the footer, as with Edit
for a repeating reminder. Use a tonal pill with a reset arrow for Reset filters
in both the sheet body and the active filter row. Keep Apply and Cancel in the
footer. Use tonal pills for supporting actions such as Copy and Undo removal
so they are visible before a press. Long titles can share the scrolling body.
Cancellation preserves the draft and captured choice.
Focus returns only to a valid initiating control. Paired actions share stable
pill corners and equal height side by side, stacking when constrained. Fill,
outline and wording communicate priority. Forced-open sections present a static heading. Native alarms use captured appearance
and language with privacy-safe pre-unlock content.

Reminder and routine editors use an addressable sheet with a rounded surface,
Close or Back, one scrollable form and a persistent Save above the keyboard.
Anchor the heading and title field at the top of the editor. Let the keyboard
reduce the scrollable area while the footer follows its edge. When there is
too little room for even one input row, let Save scroll with the form.
Keep the keyboard open when moving between text inputs. Dismiss it on a
background tap, deliberate form scroll or non-text action. Run the action
on that same tap. Keyboard Done on the title ends typing without saving.
Keep time and weight units inline with their exercise fields using the shared
segmented radio control. Keep the field and its choices visible together above
the keyboard when they fit. Prioritize the cursor when space is tight. Stack
the choices when their labels need more space.
Use the same contrasting connected rows inside editors for related destinations,
switches and editable exercises. Keep text inputs and static explanations outside
these groups. Outline editable date and time fields and leave fixed dates as text.
Outline weekday tabs, fill the active day and mark days with steps with a dot.
The ordinary composer gives the title a clear underline. Group All day with
Date and Time and keep the three alert modes visible. For all-day reminders, show
the alert clock alone when the dates match in the reminder's time zone. Include
the alert date when it differs and both years when they differ. Keep the form
and footer steady during local draft conversions. Repeat, list and timing
options stay inside the draft.
Large text can stack controls and place routine
creation in the scrollable body to preserve space for Save. Details groups timing
in a tonal card and exposes the eligible primary actions in the footer.

Android owns permission/authentication, keyboard, system picker, notification,
share and launcher surfaces. Web fixtures cannot establish their behavior. Use
[change-based verification](verification.md) for affected layouts and native/device
observations; do not create a permanent acceptance matrix.

## Maintaining artwork

Use `$prepare-visual-assets` with the actual project profile. Preserve current
editable masters and necessary export settings; keep experimental candidates,
prompts and usage previews in ignored working storage. Review the proposed result
in its real placement before an authorized integration. Commit current assets,
technical metadata, required attribution and reusable direction. Git retains prior
versions; no approval dossier or generation-history tree is required.
