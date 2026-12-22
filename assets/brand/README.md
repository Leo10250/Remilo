# Clear Ring identity assets

The [editable SVG](classic/masters/clear-ring.svg) defines the launcher geometry
and colors. The [current manifest](classic/manifest.json) records its hash under
the adaptive master, the raster inputs, output recipes and configuration and
Android copies. Keep the existing `classic` directory, asset IDs and resource
names stable. Git retains retired artwork.

## Prepare the masters

Use `$prepare-visual-assets` in ignored working storage. Render the SVG directly
at the raster master sizes in the manifest with an sRGB profile. The current
renders use Sharp 0.35.5 and librsvg 2.63.2 with PNG compression level 9.

- Adaptive uses two adjacent 108-unit squares. Place the isolated foreground on
  the left and the opaque field on the right. Keep masks and shadows out of both.
  Render monochrome from the same foreground with solid white strokes and fills.
- Legacy and favicon share the opaque center crop with viewBox `18 18 72 72`.
  Only the legacy round WebP takes a circular mask.
- Both 288 dp splashes omit the field and use viewBox `3.6 3.6 100.8 100.8`.
  In the night master the two ring stops are `#88BFFF` and `#AB98FF`, the check is
  `#E0E7FF`, and the sun and rays are `#FFAF60`. Keep matching alpha across
  `drawable-<density>` and `drawable-night-<density>`. The Expo configuration
  references the night mdpi export directly.
- The [24 dp notification vector](classic/notification/ic_remilo_notification_v2.xml)
  fits the same foreground paths to its own viewport. Use white alpha only.
  It supplies the small app icon, including public and grouped ringing banners,
  the alarm header and widget branding. The large ringing symbol follows Agenda.

## Check and copy

Use `python scripts/export-brand.py prepare --help` for per-family staging and
`check-staged` for decoded comparisons. Review the rays at small sizes, the
Android masks and tints, and both splash windows before integration.
Run `node scripts/brand.mjs --check` to check inputs, active copies and adaptive
selectors, then `npm run verify:assets` for the complete asset checks.
Without `--check` the copier validates the sources and writes their exact exported
bytes. Maintain the Android resources directly without Prebuild.
