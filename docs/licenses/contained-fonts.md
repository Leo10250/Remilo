# Contained presentation fonts

Android loads these packaged static TrueType faces through React Native's
asset font path. The fixture preview loads the same files locally. The native
alarm (including before unlock), Postpone and widget configuration load these
same APK assets in Compose, with a system fallback if unavailable. Launcher
widget content and Android system templates use host fonts.

| Asset         | Source and instance                           | Use                                                                 |
| ------------- | --------------------------------------------- | ------------------------------------------------------------------- |
| RemiloDisplay | Outfit Latin, weight 675                      | Agenda heading                                                      |
| RemiloTitle   | DM Sans Latin, weight 650                     | Titles, section headings, Next, dock labels and English day periods |
| RemiloClock   | DM Sans Latin, weight 625                     | Proportional clock digits                                           |
| RemiloText    | DM Sans Latin, weight 545                     | Body text, fields, labels, dates, metadata and date-range controls                             |
| RemiloSymbols | Material Symbols 400 Regular + Remilo sunset  | Fixed-size controls and decorative marks                            |

The text faces were instantiated and renamed with fontTools 4.55.3 using the
selected reference's Latin Fontsource inputs, Outfit 5.3.1 and DM Sans 5.3.1.
Both inputs expose the weight axis. The DM Sans input already fixes the
optical size. The text faces use the system fallback for Han and other glyphs
outside their Latin coverage. The installed font data takes about 140 KiB
before ZIP compression. No startup task loads fonts over the network.

The 68 Material Symbols include the [control glyphs](../../src/ui/contained-style.tsx)
and `wb_twilight`, `wb_sunny` and `moon_stars`.
Remilo’s own sunset occupies private-use U+EE00. The
[presentation configuration](../../assets/atmospheres/presentation.json) records
the font hash and the Agenda code points and 960-unit outlines exported with
fontTools `SVGPathPen` (empty contours omitted). For new controls, use the
code points from `expo-symbols/src/android/symbols.json` and copy the matching
outlines and metrics from the installed 400 Regular face. Preserve the custom
sunset and refresh the font’s `OS/2` character bounds from the Unicode mapping before
recording its hash. Run `node scripts/presentation.mjs` to generate the Agenda
mapping and the transparent Android ringing vectors for each palette.

- [Outfit project](https://github.com/Outfitio/Outfit-Fonts) · [SIL Open Font License](../../android/app/src/main/assets/fonts/outfit-OFL.txt)
- [DM Sans project](https://github.com/googlefonts/dm-fonts) · [SIL Open Font License](../../android/app/src/main/assets/fonts/dm-sans-OFL.txt)
- [Material Symbols](https://github.com/google/material-design-icons) · [Apache 2.0 license](../../android/app/src/main/assets/fonts/material-symbols-license.txt). The subset derives from `@expo-google-fonts/material-symbols` 0.4.48.
