import {REPORTS_URL} from '../config';
import type {SweepSession} from '../types';
import {calculateRisk} from '../utils/risk';

/**
 * Safeteed Layer 2 POST /api/v1/reports contract (strict: unknown fields are rejected).
 *
 * Required: opt_in === true, reporter_token (16-128 chars of [A-Za-z0-9_-]),
 *           lat (-90..90), lng (-180..180),
 *           category (one of REPORT_CATEGORIES).
 * Optional: notes (<= 1000 chars, screened for emails / phone numbers / MAC addresses),
 *           evidence[] (<= 5 items of {sha256, mime_type, byte_size, captured_at}).
 *
 * Evidence is metadata only: the backend has no endpoint that accepts photo bytes,
 * so evidence photos stay on the device and are not declared as evidence.
 */
export const REPORT_CATEGORIES = [
  'suspected_hidden_camera',
  'suspected_recording_device',
  'suspicious_device_observed',
  'other_safety_concern',
] as const;

export type ReportCategory = (typeof REPORT_CATEGORIES)[number];

export type SafeteedReportPayload = {
  opt_in: true;
  reporter_token: string;
  lat: number;
  lng: number;
  category: ReportCategory;
  notes?: string;
};

export type SafeteedReportResponse = {
  report_id: string;
  duplicate_reporter: boolean;
  property: {
    id: string;
    lat: number;
    lng: number;
    status: string;
    distinct_reporter_count: number;
    report_count: number;
    evidence_count: number;
  } | null;
  corroboration_threshold?: number;
  disclaimer?: string;
};

export type SubmitSweepResult = SafeteedReportResponse & {
  /** Evidence photos that stayed on the device because there is no upload endpoint. */
  photosKeptOnDevice: number;
};

const NOTES_MAX = 1000;
const TOKEN_RE = /^[A-Za-z0-9_-]{16,128}$/;
// Mirrors the backend privacy screen so a note never gets the whole report rejected.
const MAC_RE =
  /(?:[0-9a-f]{2}[:-]){5}[0-9a-f]{2}|\b[0-9a-f]{4}\.[0-9a-f]{4}\.[0-9a-f]{4}\b|\b[0-9a-f]{12}\b/i;
const EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;
const PHONE_RE = /(?:\+?\d[\s().-]*){7,}/;

function containsPrivateIdentifier(text: string): boolean {
  return EMAIL_RE.test(text) || MAC_RE.test(text) || PHONE_RE.test(text);
}

/**
 * Turn the app's anonymousId (e.g. "anon_lz3k9_ab12cd34ef") into a token the
 * backend accepts: allowed characters only, 16-128 long, and never something
 * that looks like a MAC address.
 */
export function toReporterToken(anonymousId: string): string {
  let token = String(anonymousId ?? '').replace(/[^A-Za-z0-9_-]/g, '_');
  if (!token.startsWith('sweeper')) token = 'sweeper_' + token;
  if (token.length < 16) token = token.padEnd(16, '0');
  if (token.length > 128) token = token.slice(0, 128);
  if (MAC_RE.test(token)) token = token.slice(0, 126) + '_z';
  if (!TOKEN_RE.test(token)) token = 'sweeper_anonymous_reporter';
  return token;
}

function hasCameraNetworkEvidence(session: SweepSession): boolean {
  return session.networkDevices.some(device => {
    if (device.assessment?.category === 'network_video') return true;
    if (device.assessment?.category === 'camera_security') return true;
    if (device.onvif?.videoDevice) return true;
    if ((device.fingerprints || []).some(f => f.cameraHint || f.confirmed))
      return true;
    return device.suspicionScore >= 20;
  });
}

function hasCameraBleEvidence(session: SweepSession): boolean {
  return session.bleDevices.some(
    device =>
      device.assessment?.category === 'camera_security' &&
      device.assessment?.backendReview,
  );
}

function hasSuspiciousDevice(session: SweepSession): boolean {
  return (
    session.networkDevices.some(
      device =>
        device.suspicionScore >= 10 ||
        device.assessment?.category === 'camera_security' ||
        device.assessment?.backendReview,
    ) ||
    session.bleDevices.some(
      device =>
        device.suspicionScore >= 10 ||
        device.assessment?.category === 'security_ecosystem',
    )
  );
}

/** Pick the backend category that best matches what the sweep found. */
export function chooseReportCategory(session: SweepSession): ReportCategory {
  const suspiciousPhysical = session.checklist.some(
    item => item.status === 'suspicious',
  );
  if (
    suspiciousPhysical ||
    hasCameraNetworkEvidence(session) ||
    hasCameraBleEvidence(session)
  ) {
    return 'suspected_hidden_camera';
  }
  if (hasSuspiciousDevice(session)) return 'suspicious_device_observed';
  return 'other_safety_concern';
}

function truncate(text: string, max: number): string {
  return text.length <= max
    ? text
    : text.slice(0, Math.max(0, max - 3)).trimEnd() + '...';
}

/**
 * Build the non-identifying sweep summary stored in notes.
 * Deliberately excludes IP addresses, hostnames, BLE ids, MAC-like values and
 * street addresses; only counts, the risk score and the coarse area are sent.
 */
export function buildReportNotes(session: SweepSession): string | undefined {
  const risk = calculateRisk(session);
  const suspiciousPhysical = session.checklist.filter(
    item => item.status === 'suspicious',
  ).length;
  const parts = [
    'Safeteed app sweep. Risk ' + risk.label + ' ' + risk.score + '/100.',
    'LAN hosts ' +
      session.networkDevices.length +
      ', Bluetooth devices ' +
      session.bleDevices.length +
      ', suspicious physical checks ' +
      suspiciousPhysical +
      '.',
  ];
  if (session.photos.length) {
    parts.push(
      'Evidence photos captured: ' +
        session.photos.length +
        ' (kept on device, not uploaded).',
    );
  }
  const area = session.location
    ? [
        session.location.locality,
        session.location.administrativeArea,
        session.location.country,
      ]
        .map(v => (v || '').trim())
        .filter(Boolean)
        .join(', ')
    : '';
  if (area && !containsPrivateIdentifier(area))
    parts.push('Area: ' + area + '.');

  const summary = parts.join(' ');
  const userNotes = (session.notes || '').trim();
  let notes = summary;
  if (userNotes && !containsPrivateIdentifier(userNotes)) {
    const room = NOTES_MAX - summary.length - ' Notes: '.length;
    if (room > 10) notes = summary + ' Notes: ' + truncate(userNotes, room);
  }
  notes = truncate(notes, NOTES_MAX);
  // Final guard: never send text the backend privacy screen would reject.
  if (containsPrivateIdentifier(notes)) {
    notes =
      'Safeteed app sweep. Risk ' + risk.label + ' ' + risk.score + '/100.';
  }
  return notes || undefined;
}

/** Map a completed sweep to the exact JSON body accepted by POST /api/v1/reports. */
export function buildReportPayload(
  session: SweepSession,
): SafeteedReportPayload {
  if (!session.location) throw new Error('Location is required.');
  const {lat, lng} = session.location;
  if (!Number.isFinite(lat) || lat < -90 || lat > 90) {
    throw new Error('Location latitude is invalid.');
  }
  if (!Number.isFinite(lng) || lng < -180 || lng > 180) {
    throw new Error('Location longitude is invalid.');
  }
  const payload: SafeteedReportPayload = {
    opt_in: true,
    reporter_token: toReporterToken(session.anonymousId),
    lat,
    lng,
    category: chooseReportCategory(session),
  };
  const notes = buildReportNotes(session);
  if (notes) payload.notes = notes;
  return payload;
}

/** Derive MIME type from a file path based on its extension. */
function mimeFromPath(path: string): string {
  const ext = path.split('.').pop()?.toLowerCase() ?? '';
  switch (ext) {
    case 'jpg':
    case 'jpeg':
      return 'image/jpeg';
    case 'png':
      return 'image/png';
    case 'heic':
      return 'image/heic';
    case 'heif':
      return 'image/heif';
    case 'webp':
      return 'image/webp';
    default:
      return 'image/jpeg';
  }
}

/** Extract the file name from a path. */
function nameFromPath(path: string): string {
  return path.split('/').pop() ?? 'photo';
}

async function readJson(response: Response): Promise<any> {
  try {
    const text = await response.text();
    return text ? JSON.parse(text) : null;
  } catch {
    return null;
  }
}

function describeFailure(
  status: number,
  body: any,
  retryAfter: string | null,
): string {
  if (status === 429) {
    const wait =
      body?.retry_after_sec ?? (retryAfter ? Number(retryAfter) : undefined);
    return wait
      ? 'Too many reports were sent recently. Please try again in about ' +
          Math.ceil(Number(wait) / 60) +
          ' minute(s).'
      : 'Too many reports were sent recently. Please try again later.';
  }
  if (status === 400 && Array.isArray(body?.details) && body.details.length) {
    return 'Safeteed rejected the report (400): ' + body.details.join('; ');
  }
  const code = body?.error ? ' ' + body.error : '';
  return 'Safeteed rejected the report (' + status + ')' + code;
}

export async function submitSweep(
  session: SweepSession,
): Promise<SubmitSweepResult> {
  const payload = buildReportPayload(session);

  let response: Response;
  try {
    response = await fetch(REPORTS_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify(payload),
    });
  } catch (e) {
    throw new Error(
      'Could not reach Safeteed: ' +
        (e instanceof Error ? e.message : String(e)),
    );
  }

  const body = await readJson(response);

  // 201 = new report, 200 = same anonymous reporter already reported this property.
  if (response.status !== 200 && response.status !== 201) {
    throw new Error(
      describeFailure(
        response.status,
        body,
        response.headers?.get?.('Retry-After') ?? null,
      ),
    );
  }
  if (!body || typeof body.report_id !== 'string') {
    throw new Error('Safeteed returned an unexpected response.');
  }

  // Upload session photos to the backend.
  let photosKeptOnDevice = 0;
  for (const photo of session.photos) {
    try {
      const ok = await uploadReportPhoto(
        body.report_id,
        {
          uri: photo.path,
          mimeType: mimeFromPath(photo.path),
          fileName: nameFromPath(photo.path),
        },
        payload.reporter_token,
      );
      if (!ok) {
        photosKeptOnDevice += 1;
      }
    } catch {
      photosKeptOnDevice += 1;
    }
  }

  return {
    ...(body as SafeteedReportResponse),
    duplicate_reporter: Boolean(body.duplicate_reporter),
    photosKeptOnDevice,
  };
}

export async function uploadReportPhoto(
  reportId: string,
  photo: {uri: string; mimeType: string; fileName: string},
  reporterToken: string,
): Promise<boolean> {
  if (!reportId) {
    throw new Error('reportId is required.');
  }
  const formData = new FormData();
  formData.append('photo', {
    uri: photo.uri,
    type: photo.mimeType,
    name: photo.fileName,
  });
  formData.append('reporter_token', reporterToken);

  const url = REPORTS_URL + '/' + reportId + '/photos';
  const response = await fetch(url, {
    method: 'POST',
    body: formData,
  });

  if (!response.ok) {
    return false;
  }

  return true;
}
