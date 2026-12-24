---
name: remilo-play-preflight
description: Build and verify Remilo's local Google Play App Bundle and synthetic Android APK sets. Use for Play packaging or signed candidate preflight.
---

# Prepare a Remilo Play bundle

Follow [Play preflight](../../../docs/verification.md#google-play-preflight) for
the pinned toolchain, checksum, private configuration and version checks.
Run one release-producing command per checkout.

- Run `npm run --silent play:prepare -- --unsigned --json` for locally
  inspected unsigned packaging.
- Omit `--unsigned` for signed preparation once the owner has approved the
  upload key, separate inspection inputs, version history and delivery continuity.

Report the bundle digest, report path, passed, failed and unchecked checks,
and unresolved owner decisions. The generated sets are synthetic. They establish
local packaging, while Android runtime behavior and Play-delivered beta upgrades
require their own evidence.

This workflow does not create keys, install, change Play Console, upload or
publish. Use `$remilo-release` for the signed beta APK workflow.
