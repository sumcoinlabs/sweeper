// Copyright (c) 2026 Sumtoshi. All rights reserved. This code is not to be distributed.
// Strict classification of DNS-SD / mDNS service announcements into Sweeper's
// existing Wi-Fi confidence tiers (Confirmed Camera Service, Suspicious IoT,
// Normal Device, Unknown Host).
//
// False-positive discipline (same as the PR #3 tiers):
// - Only camera-specific evidence confirms a camera: a camera DNS-SD service
//   (_rtsp, _onvif, _camera, _axis-video, Axis NVR/VAPIX) or a HomeKit
//   accessory whose TXT category is ci=17 (IP Camera) or ci=18 (Video Doorbell).
// - HomeKit accessories with any other category (lights, plugs, bridges,
//   Apple TV ci=31, ...), AirPlay / RAOP / Google Cast media devices and plain
//   HTTP services are never confirmed as cameras from the advertisement alone.
// - A camera word in an HTTP service name is at most a clue (Suspicious IoT).

import type { NetworkConfidenceTier } from './cameraClassification';
import { normalizeServiceType } from './mdnsRecords';

export const MDNS_SERVICE_TYPES = [
  '_hap._tcp',
  '_airplay._tcp',
  '_raop._tcp',
  '_rtsp._tcp',
  '_onvif._tcp',
  '_http._tcp',
  '_https._tcp',
  '_camera._tcp',
  '_axis-video._tcp',
] as const;

/** HomeKit Accessory Category Identifier (TXT key "ci"). */
export const HOMEKIT_CAMERA_CATEGORIES = new Set([17, 18]);

export const HOMEKIT_CATEGORIES: Record<number, string> = {
  1: 'other accessory',
  2: 'bridge',
  3: 'fan',
  4: 'garage door opener',
  5: 'lightbulb',
  6: 'door lock',
  7: 'outlet',
  8: 'switch',
  9: 'thermostat',
  10: 'sensor',
  11: 'security system',
  12: 'door',
  13: 'window',
  14: 'window covering',
  15: 'programmable switch',
  16: 'range extender',
  17: 'IP camera',
  18: 'video doorbell',
  19: 'air purifier',
  20: 'heater',
  21: 'air conditioner',
  22: 'humidifier',
  23: 'dehumidifier',
  28: 'sprinkler',
  29: 'faucet',
  30: 'shower system',
  31: 'television or streaming device',
  32: 'remote control',
};

export const DIRECT_CAMERA_MDNS_SERVICES = new Set([
  '_rtsp._tcp',
  '_onvif._tcp',
  '_camera._tcp',
  '_axis-video._tcp',
  '_axis-nvr._tcp',
  '_vapix-http._tcp',
  '_vapix-https._tcp',
]);

const MEDIA_SERVICES = new Set([
  '_airplay._tcp',
  '_raop._tcp',
  '_googlecast._tcp',
]);
const HTTP_SERVICES = new Set(['_http._tcp', '_https._tcp']);

const CAMERA_WORD =
  /(^|[^a-z0-9])(camera|cameras|ipcam|ip cam|onvif|nvr|dvr)([^a-z0-9]|$)/i;

export type MdnsServiceInput = {
  type: string;
  name?: string;
  txt?: Record<string, string>;
};

export type HomeKitInfo = {
  categoryId?: number;
  categoryLabel?: string;
  model?: string;
  statusFlags?: number;
  /** sf bit 0 set means the accessory is not yet paired. */
  paired?: boolean;
};

export type MdnsClassification = {
  tier: NetworkConfidenceTier;
  kind: 'camera' | 'media' | 'homekit_accessory' | 'generic' | 'unknown';
  cameraEvidence: boolean;
  label: string;
  reason: string;
  homekit?: HomeKitInfo;
};

function parseIntSafe(value: string | undefined): number | undefined {
  if (value === undefined) return undefined;
  const trimmed = value.trim();
  if (!/^\d{1,4}$/.test(trimmed)) return undefined;
  return Number.parseInt(trimmed, 10);
}

export function homeKitInfo(
  txt: Record<string, string> | undefined,
): HomeKitInfo {
  const lower: Record<string, string> = {};
  for (const [key, value] of Object.entries(txt || {}))
    lower[key.toLowerCase()] = value;
  const info: HomeKitInfo = {};
  const ci = parseIntSafe(lower.ci);
  if (ci !== undefined) {
    info.categoryId = ci;
    info.categoryLabel = HOMEKIT_CATEGORIES[ci] || `category ${ci}`;
  }
  if (lower.md) info.model = lower.md.slice(0, 80);
  const sf = parseIntSafe(lower.sf);
  if (sf !== undefined) {
    info.statusFlags = sf;
    info.paired = (sf & 0x01) === 0;
  }
  return info;
}

function cameraWordIn(input: MdnsServiceInput): boolean {
  const parts = [input.name || '', ...Object.values(input.txt || {})];
  return CAMERA_WORD.test(parts.join(' '));
}

export function classifyMdnsService(
  input: MdnsServiceInput,
): MdnsClassification {
  const type = normalizeServiceType(input.type || '');

  if (DIRECT_CAMERA_MDNS_SERVICES.has(type)) {
    return {
      tier: 'confirmed_camera_service',
      kind: 'camera',
      cameraEvidence: true,
      label: 'Confirmed Camera Service',
      reason: `Advertises the camera-specific DNS-SD service ${type}.`,
    };
  }

  if (type === '_hap._tcp') {
    const homekit = homeKitInfo(input.txt);
    const model = homekit.model ? ` (model ${homekit.model})` : '';
    if (
      homekit.categoryId !== undefined &&
      HOMEKIT_CAMERA_CATEGORIES.has(homekit.categoryId)
    ) {
      return {
        tier: 'confirmed_camera_service',
        kind: 'camera',
        cameraEvidence: true,
        label: 'Confirmed Camera Service',
        reason: `HomeKit accessory identifies itself as a ${homekit.categoryLabel} (ci=${homekit.categoryId})${model}.`,
        homekit,
      };
    }
    const what =
      homekit.categoryId !== undefined
        ? `a HomeKit ${homekit.categoryLabel} (ci=${homekit.categoryId})`
        : 'a HomeKit accessory that did not state its category';
    return {
      tier: 'normal_device',
      kind: 'homekit_accessory',
      cameraEvidence: false,
      label: 'Normal Device',
      reason: `Announces ${what}${model}. HomeKit alone is not camera evidence.`,
      homekit,
    };
  }

  if (MEDIA_SERVICES.has(type)) {
    return {
      tier: 'normal_device',
      kind: 'media',
      cameraEvidence: false,
      label: 'Normal Device',
      reason: `Advertises ${type}, a media, casting or speaker service. Not camera evidence by itself.`,
    };
  }

  if (HTTP_SERVICES.has(type)) {
    if (cameraWordIn(input)) {
      return {
        tier: 'suspicious_iot',
        kind: 'generic',
        cameraEvidence: false,
        label: 'Suspicious IoT / Unknown Host',
        reason: `Web service ${type} whose name or TXT mentions a camera or recorder. A clue to inspect, not a confirmed camera service.`,
      };
    }
    return {
      tier: 'unknown_host',
      kind: 'generic',
      cameraEvidence: false,
      label: 'Unknown Host',
      reason: `Advertises a general web service (${type}). Not camera evidence.`,
    };
  }

  return {
    tier: 'unknown_host',
    kind: 'unknown',
    cameraEvidence: false,
    label: 'Unknown Host',
    reason: type
      ? `Advertises ${type}, which is not a camera-specific service.`
      : 'No DNS-SD service type was announced.',
  };
}

/** Classifies all DNS-SD services announced by one device. */
export function classifyMdnsDevice(
  services: readonly MdnsServiceInput[],
): MdnsClassification {
  const results = services.map(classifyMdnsService);
  const camera = results.find(result => result.cameraEvidence);
  if (camera) return camera;
  const suspicious = results.find(result => result.tier === 'suspicious_iot');
  if (suspicious) return suspicious;
  const media = results.find(result => result.kind === 'media');
  if (media) return media;
  const homekit = results.find(result => result.kind === 'homekit_accessory');
  if (homekit) return homekit;
  const generic = results.find(result => result.kind === 'generic');
  if (generic) return generic;
  return (
    results[0] || {
      tier: 'unknown_host',
      kind: 'unknown',
      cameraEvidence: false,
      label: 'Unknown Host',
      reason: 'No DNS-SD services were announced.',
    }
  );
}

/** True when a Bonjour/DNS-SD finding is camera-specific evidence. */
export function isCameraMdnsService(input: MdnsServiceInput): boolean {
  return classifyMdnsService(input).cameraEvidence;
}
