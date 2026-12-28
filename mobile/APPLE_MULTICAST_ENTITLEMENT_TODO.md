# TODO(APPLE-MULTICAST-ENTITLEMENT): iOS Multicast Networking entitlement is TEMPORARILY DISABLED

> **Status: DISABLED (temporary).** Disabled on **Dec 28, 2026** on branch
> `chore/temp-disable-ios-multicast-entitlement`.
> **This must be re-enabled once Apple approves the Multicast Networking
> entitlement (`com.apple.developer.networking.multicast`) for Apple Developer
> Team `E997XZYPNS`.** Do not treat the disabled state as permanent.

## Why it was disabled

Apple grants the Multicast Networking entitlement per App ID, on request. Until
Apple approves it for Team `E997XZYPNS` and the provisioning profile includes
it, signing a **physical-device** iOS build that carries the entitlement fails.
Ty asked (Dec 28, 2026) for it to be turned off temporarily on its own feature
branch, merged, and documented in depth so it is restored later, so Safeteed can
be installed and tested on his iPhone 12 Pro Max now.

iOS Simulator builds do not need provisioning or this entitlement, so simulator
testing is unaffected either way.

## Exactly what changed

| File | Change |
| --- | --- |
| `mobile/ios/SweeperMobile/SweeperMobile.entitlements` | Removed the two lines `<key>com.apple.developer.networking.multicast</key>` and `<true/>` (previously lines 5 and 6). The file is now an empty `<dict>` plus an XML comment block marked `TODO(APPLE-MULTICAST-ENTITLEMENT)` that records why and how to restore it. |
| `mobile/APPLE_MULTICAST_ENTITLEMENT_TODO.md` | This file (new). |
| `mobile/MDNS_MULTICAST.md` | "iOS readiness" section updated to say the entitlement is temporarily disabled and to point here. |

Not changed, on purpose:

- `CODE_SIGN_ENTITLEMENTS = SweeperMobile/SweeperMobile.entitlements;` in
  `mobile/ios/SweeperMobile.xcodeproj/project.pbxproj` (Debug and Release) still
  points at the entitlements file, so restoring is a two-line edit in one file.
- `DEVELOPMENT_TEAM = E997XZYPNS;` is unchanged.
- `Info.plist` `NSLocalNetworkUsageDescription` and `NSBonjourServices` are unchanged.
- No runtime code changed. The mDNS multicast scanner
  (`mobile/src/services/mdnsMulticastScanner.ts`) and SSDP already handle
  multicast being unavailable: they report `unavailable` or `no_responses`,
  the app does not crash, and Bonjour browsing (NSNetServiceBrowser, which does
  not need the multicast entitlement) still discovers the same service types,
  though without TXT records. HomeKit `ci=` confirmation depends on multicast
  TXT records and may be unavailable while this is disabled.
- Android is unaffected (`CHANGE_WIFI_MULTICAST_STATE` stays in the manifest).

The entitlement was originally added in commit `06e4974`.

## How to re-enable (after Apple approves the entitlement for Team E997XZYPNS)

1. Confirm in the Apple Developer portal that the App ID
   `com.sumcoinlabs.sweeper.dev` has **Multicast Networking** enabled, and
   regenerate the development/distribution provisioning profiles so they include
   `com.apple.developer.networking.multicast`.
2. Create a branch from `origin/main`, e.g.
   `chore/reenable-ios-multicast-entitlement`.
3. Edit `mobile/ios/SweeperMobile/SweeperMobile.entitlements`: delete the
   `TODO(APPLE-MULTICAST-ENTITLEMENT)` comment block and restore exactly:

   ```xml
   <dict>
   	<key>com.apple.developer.networking.multicast</key>
   	<true/>
   </dict>
   ```

   The restored file should match `git show 06e4974:mobile/ios/SweeperMobile/SweeperMobile.entitlements`.
4. In `mobile/`, run `npx tsc --noEmit` and `npm test`; both must pass.
5. Build and sign for a physical iPhone (Team `E997XZYPNS`) and confirm signing
   succeeds with the entitlement present. On the device, confirm the mDNS
   multicast pass reports responses (not `unavailable`).
6. Update this file's status to **RESTORED** (with date, PR and commit), and
   update the "iOS readiness" section of `mobile/MDNS_MULTICAST.md`.
7. Push the branch, open a PR, and merge once CI (`Mobile TypeScript and Jest`) is green.
8. Search the repo for `TODO(APPLE-MULTICAST-ENTITLEMENT)` and clear any remaining notes.

## Tracking

- Disabled: Dec 28, 2026
- Branch: `chore/temp-disable-ios-multicast-entitlement`
- PR: see the pull request that introduced this file (recorded in Bonnie Blue's
  `/home/electrumbtc1/sweeper-planning/MASTER_QUEUE.md`)
- Also tracked in `/home/electrumbtc1/sweeper-planning/MASTER_QUEUE.md` on Bonnie Blue.
