// Copyright (c) 2026 Sumtoshi. All rights reserved. This code is not to be distributed.
// Plain-English confidence tiers for Wi-Fi / LAN findings.
//
// Honesty rules:
// - "Confirmed Camera Service" requires a real protocol answer (RTSP status
//   line), an ONVIF video-device reply, or a camera-specific Bonjour service.
// - A vendor name or an open port alone is never "confirmed".
// - Ordinary hosts are never called suspicious just because they are unknown.
// - iOS does not expose other devices' MAC addresses to apps, so hardware
//   (OUI) matching is not claimed. Vendor hints come only from names,
//   banners and service advertisements the device actually sent.

import {Platform} from 'react-native';
import type {NetworkDevice} from '../types';

export type NetworkConfidenceTier =
  | 'confirmed_camera_service'
  | 'suspicious_iot'
  | 'normal_device'
  | 'unknown_host';

export type NetworkConfidence = {
  tier: NetworkConfidenceTier;
  label: string;
  why: string[];
  nextSteps: string[];
  vendor?: string;
  limitations: string[];
};

type VendorSignature = {
  vendor: string;
  tokens: string[];
  /** True when the vendor mostly makes cameras; false when it also makes many non-camera gadgets. */
  cameraFocused: boolean;
};

export const CAMERA_VENDOR_SIGNATURES: VendorSignature[] = [
  {vendor: 'Hikvision', tokens: ['hikvision', 'hik-connect', 'dvrdvs'], cameraFocused: true},
  {vendor: 'Dahua', tokens: ['dahua'], cameraFocused: true},
  {vendor: 'Reolink', tokens: ['reolink'], cameraFocused: true},
  {vendor: 'Amcrest', tokens: ['amcrest'], cameraFocused: true},
  {vendor: 'Foscam', tokens: ['foscam'], cameraFocused: true},
  {vendor: 'Axis', tokens: ['axis communications', 'vapix'], cameraFocused: true},
  {vendor: 'Wyze', tokens: ['wyze'], cameraFocused: true},
  {vendor: 'Blink', tokens: ['blink'], cameraFocused: true},
  {vendor: 'Eufy', tokens: ['eufy'], cameraFocused: true},
  {vendor: 'Arlo', tokens: ['arlo'], cameraFocused: true},
  {vendor: 'Ring', tokens: ['ring'], cameraFocused: false},
  {vendor: 'Nest', tokens: ['nest cam', 'nestcam', 'google nest'], cameraFocused: false},
  {vendor: 'TP-Link Tapo/Kasa', tokens: ['tapo', 'kasa'], cameraFocused: false},
  {vendor: 'Ubiquiti', tokens: ['ubiquiti', 'unifi'], cameraFocused: false},
  {vendor: 'Espressif / ESP32-CAM', tokens: ['espressif', 'esp32-cam', 'esp32cam', 'esp-cam'], cameraFocused: false},
];

const CAMERA_WORDS = [
  'ip camera',
  'ipcam',
  'network camera',
  'camera',
  'onvif',
  'nvr',
  'dvr',
];

const NORMAL_HINTS: Array<{label: string; tokens: string[]}> = [
  {label: 'printer', tokens: ['printer', '_ipp._tcp', '_printer._tcp', 'epson', 'brother']},
  {label: 'media or casting device', tokens: ['_airplay._tcp', '_googlecast._tcp', '_raop._tcp', 'chromecast', 'apple tv']},
  {label: 'router or network gear', tokens: ['router', 'gateway', 'openwrt']},
  {label: 'computer or phone', tokens: ['_companion-link._tcp', '_smb._tcp', 'macbook', 'iphone']},
];

const DIRECT_CAMERA_SERVICES = new Set([
  '_rtsp._tcp',
  '_onvif._tcp',
  '_camera._tcp',
  '_axis-video._tcp',
  '_axis-nvr._tcp',
  '_vapix-http._tcp',
  '_vapix-https._tcp',
]);

const RTSP_PORTS = [554, 8554, 10554];
const DVR_PORTS = [37777, 34567];

export const TIER_LABELS: Record<NetworkConfidenceTier, string> = {
  confirmed_camera_service: 'Confirmed Camera Service',
  suspicious_iot: 'Suspicious IoT / Unknown Host',
  normal_device: 'Normal Device',
  unknown_host: 'Unknown Host',
};

function corpus(device: NetworkDevice): string {
  const parts: string[] = [device.hostname || ''];
  for (const service of device.bonjourServices || []) {
    parts.push(service.type || '', service.name || '', service.hostname || '');
  }
  for (const service of device.ssdpServices || []) {
    parts.push(service.st || '', service.usn || '', service.server || '', service.location || '');
  }
  for (const fingerprint of device.fingerprints || []) {
    parts.push(fingerprint.summary || '');
  }
  if (device.onvif?.details) {
    try {
      parts.push(JSON.stringify(device.onvif.details));
    } catch {
      // Details are optional display data.
    }
  }
  return parts.join(' ').toLowerCase();
}

function hasToken(text: string, token: string): boolean {
  if (token.startsWith('_')) return text.includes(token);
  // Word-ish match so "ring" does not match "string" or "offering".
  const escaped = token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(^|[^a-z0-9])${escaped}([^a-z0-9]|$)`).test(text);
}

export function matchCameraVendor(text: string): VendorSignature | null {
  const lower = text.toLowerCase();
  for (const signature of CAMERA_VENDOR_SIGNATURES) {
    if (signature.tokens.some(token => hasToken(lower, token))) {
      return signature;
    }
  }
  return null;
}

const LIMITATIONS = [
  'Wi-Fi only sees devices on the same local network. A camera on a guest network, a hidden SSID, cellular, or recording only to an SD card will not appear here.',
  Platform.OS === 'ios'
    ? 'iPhone apps cannot read other devices\' hardware addresses, so Safeteed identifies vendors only from names and banners a device sends.'
    : 'Apps on this phone cannot reliably read other devices\' hardware addresses, so Safeteed identifies vendors only from names and banners a device sends.',
];

/**
 * HomeKit (_hap._tcp) is camera evidence only when its DNS-SD TXT category is
 * ci=17 (IP Camera) or ci=18 (Video Doorbell). Lights, plugs, bridges, TVs and
 * HomeKit advertisements without TXT are never treated as cameras.
 */
function isHomeKitCameraService(service: {type: string; txt?: Record<string, string>}): boolean {
  if ((service.type || '').toLowerCase() !== '_hap._tcp' || !service.txt) return false;
  const ci = Object.entries(service.txt).find(([key]) => key.toLowerCase() === 'ci')?.[1];
  const id = Number.parseInt(String(ci ?? '').trim(), 10);
  return id === 17 || id === 18;
}

export function classifyNetworkConfidence(device: NetworkDevice): NetworkConfidence {
  const text = corpus(device);
  const vendor = matchCameraVendor(text);
  const why: string[] = [];

  const confirmedRtsp = (device.fingerprints || []).filter(
    item => item.protocol === 'rtsp' && item.confirmed,
  );
  const cameraServices = (device.bonjourServices || []).filter(
    service =>
      DIRECT_CAMERA_SERVICES.has(service.type) || isHomeKitCameraService(service),
  );
  const onvifVideo = device.onvif?.videoDevice === true;
  const openRtsp = device.openPorts.filter(port => RTSP_PORTS.includes(port));
  const openDvr = device.openPorts.filter(port => DVR_PORTS.includes(port));
  const cameraWord = CAMERA_WORDS.some(word => hasToken(text, word));
  const httpCameraHint = (device.fingerprints || []).some(
    item => item.protocol === 'http' && item.cameraHint,
  );

  if (confirmedRtsp.length > 0) {
    why.push(
      `Answered the RTSP video-stream protocol on port ${confirmedRtsp
        .map(item => item.port)
        .join(', ')}.`,
    );
  }
  if (onvifVideo) {
    why.push('Answered ONVIF discovery as a network video device.');
  }
  if (cameraServices.length > 0) {
    why.push(
      `Advertises a camera video service (${[
        ...new Set(cameraServices.map(service => service.type)),
      ].join(', ')}).`,
    );
  }

  if (why.length > 0) {
    if (vendor) why.push(`Name or banner matches ${vendor.vendor}.`);
    return {
      tier: 'confirmed_camera_service',
      label: TIER_LABELS.confirmed_camera_service,
      why,
      vendor: vendor?.vendor,
      nextSteps: [
        'Find the physical device at this address if you can, and check whether it points at a private area.',
        'A camera service can be a legitimate doorbell, baby monitor or security camera. Confirm what it is before treating it as hidden.',
        'Follow up with the Lens Glint and lights-off IR checks on likely hiding spots.',
      ],
      limitations: LIMITATIONS,
    };
  }

  if (openRtsp.length > 0) {
    why.push(
      `Port ${openRtsp.join(', ')} is open, which cameras often use for RTSP video, but the device did not answer as RTSP.`,
    );
  }
  if (openDvr.length > 0) {
    why.push(`Port ${openDvr.join(', ')} is open, a port used by some DVRs and IP cameras.`);
  }
  if (httpCameraHint || cameraWord) {
    why.push('Its web page, name or advertisement mentions a camera or recorder.');
  }
  if (vendor) {
    why.push(
      vendor.cameraFocused
        ? `Name or banner matches ${vendor.vendor}, a camera maker.`
        : `Name or banner matches ${vendor.vendor}, which makes cameras and other smart devices.`,
    );
  }

  if (why.length > 0) {
    return {
      tier: 'suspicious_iot',
      label: TIER_LABELS.suspicious_iot,
      why,
      vendor: vendor?.vendor,
      nextSteps: [
        'Look around the room for a device from this maker, such as a clock, charger, doorbell or small camera.',
        'Use Lens Glint about 1–2 ft from suspicious objects, then repeat with IR Check in a dark room.',
        'This is worth a closer look, but it is not proof of a hidden camera.',
      ],
      limitations: LIMITATIONS,
    };
  }

  const normal = NORMAL_HINTS.find(hint => hint.tokens.some(token => hasToken(text, token)));
  if (normal) {
    return {
      tier: 'normal_device',
      label: TIER_LABELS.normal_device,
      why: [`Looks like a ${normal.label}. No camera service answered.`],
      nextSteps: ['No network action needed. Still check it physically if it faces a private area.'],
      limitations: LIMITATIONS,
    };
  }

  return {
    tier: 'unknown_host',
    label: TIER_LABELS.unknown_host,
    why: ['Found on this network, but it did not show a camera service, camera name or camera vendor.'],
    nextSteps: [
      'Unknown does not mean suspicious. Most homes have phones, TVs and smart devices that do not identify themselves.',
    ],
    limitations: LIMITATIONS,
  };
}

export function explainNetworkScanFailure(message: string): string {
  const lower = (message || '').toLowerCase();
  if (lower.includes('local network')) {
    if (Platform.OS !== 'ios') {
      return 'Safeteed could not use the local network. Check that Wi-Fi is on and that Safeteed has permission to find nearby devices, then try again. A blank result is not an all-clear.';
    }
    return 'Safeteed could not use the local network. On iPhone, open Settings > Privacy & Security > Local Network and turn on Safeteed, then try again. Without that permission, Wi-Fi discovery cannot see other devices, and a blank result is not an all-clear.';
  }
  if (lower.includes('private lan') || lower.includes('ipv4')) {
    return 'Safeteed is not on a normal home Wi-Fi network right now. Connect to the room\'s Wi-Fi and try again. Cameras on a separate guest network or hidden network will not show up.';
  }
  return message;
}

export function summarizeNetworkTiers(devices: NetworkDevice[]): Record<NetworkConfidenceTier, number> {
  const counts: Record<NetworkConfidenceTier, number> = {
    confirmed_camera_service: 0,
    suspicious_iot: 0,
    normal_device: 0,
    unknown_host: 0,
  };
  for (const device of devices) {
    counts[classifyNetworkConfidence(device).tier] += 1;
  }
  return counts;
}
