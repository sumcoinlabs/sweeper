# Sweeper mDNS / DNS-SD multicast discovery

Open-standard discovery (RFC 6762 Multicast DNS, RFC 6763 DNS-SD) for devices
that announce themselves on 224.0.0.251:5353, including Apple HomeKit and
AirPlay devices. No Apple developer account or credentials are required for the
protocol work itself.

## What it does

- `src/services/mdnsRecords.ts` parses DNS/mDNS wire messages (questions, PTR,
  SRV, TXT, A, AAAA, compression pointers, bounds and loop protection) and
  joins records into service instances with hostname, port, TXT map and
  addresses. It also builds the PTR queries Sweeper sends.
- `src/services/mdnsClassification.ts` maps each announced service into the
  existing Wi-Fi confidence tiers with strict false-positive discipline:
  - Confirmed Camera Service: `_rtsp._tcp`, `_onvif._tcp`, `_camera._tcp`,
    `_axis-video._tcp`, Axis NVR/VAPIX services, and HomeKit `_hap._tcp`
    only when TXT `ci=17` (IP Camera) or `ci=18` (Video Doorbell).
  - Normal Device: HomeKit accessories with any other `ci` (lights, plugs,
    bridges, sensors, TVs) or no `ci`; `_airplay._tcp`, `_raop._tcp`,
    `_googlecast._tcp` media devices.
  - Unknown Host / Suspicious IoT: generic `_http._tcp` / `_https._tcp`;
    a camera word in an HTTP name is at most Suspicious IoT, never confirmed.
  - HomeKit TXT `md=` (model) and `sf=` (status flags; bit 0 = unpaired) are
    read for display context only.
- `src/services/mdnsMulticastScanner.ts` sends at most two DNS-SD PTR queries
  for `_hap._tcp`, `_airplay._tcp`, `_raop._tcp`, `_rtsp._tcp`,
  `_onvif._tcp`, `_http._tcp`, `_https._tcp`, `_camera._tcp` and
  `_axis-video._tcp`, listens about 3.5 s, and always closes the socket. It
  never throws. Status is `received`, `no_responses`, or `unavailable`.
- `networkScanner.ts` runs the multicast pass alongside Bonjour browsing and
  merges results (including TXT) into the matching device by IPv4 address, or
  by hostname when no address was announced. The Wi-Fi results screen shows a
  short "Multicast DNS-SD" note with the status, so a missing multicast result
  is never presented as an all-clear.

## iOS readiness

- `Info.plist` `NSLocalNetworkUsageDescription` is present, and
  `NSBonjourServices` lists `_hap._tcp`, `_airplay._tcp`, `_raop._tcp`,
  `_rtsp._tcp`, `_onvif._tcp`, `_http._tcp`, `_https._tcp`,
  `_camera._tcp`, `_axis-video._tcp` (plus the existing Axis/VAPIX, Cast and
  legacy entries).
- Receiving multicast on iOS requires the
  `com.apple.developer.networking.multicast` entitlement, which Apple grants
  per App ID on request. `SweeperMobile.entitlements` originally contained this
  single key (added in commit 06e4974).
- **TODO(APPLE-MULTICAST-ENTITLEMENT): temporarily disabled on Dec 28, 2026.**
  The multicast key was removed from `SweeperMobile.entitlements` so physical
  iPhone builds can be signed before Apple approves the entitlement for Team
  E997XZYPNS. Restore it once Apple approves; exact steps are in
  `APPLE_MULTICAST_ENTITLEMENT_TODO.md`.
- Until Apple approves the entitlement for Team E997XZYPNS and the provisioning
  profile includes it, signing a build that carries the entitlement can fail,
  and without the entitlement iOS may not deliver multicast packets. In that
  case the multicast pass reports `unavailable` or `no_responses`, the app
  does not crash, and Bonjour browsing (NSNetServiceBrowser, which does not
  need the multicast entitlement) still discovers the same service types,
  though without TXT records. HomeKit `ci=` confirmation therefore depends on
  multicast TXT records being received.

## Android

`react-native-udp` acquires a Wi-Fi multicast lock; the manifest already
declares `CHANGE_WIFI_MULTICAST_STATE`.
