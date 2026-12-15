// Copyright (c) 2026 Sumtoshi. All rights reserved. This code is not to be distributed.
import {API_BASE_URL} from '../config';
import type {EvidencePhoto, SweepSession} from '../types';
import {
  HttpError,
  errorMessage,
  fetchWithTimeout,
  isNetworkFailure,
  isRetryableStatus,
  parseRetryAfter,
  retryWithBackoff,
} from './reliability';

const SUBMIT_TIMEOUT_MS = 20000;
const UPLOAD_TIMEOUT_MS = 60000;
const MAX_ERROR_BODY_CHARS = 300;

// POSTs are not idempotent, so only retry when the server clearly did not
// process the request: connection failures before any response, or explicit
// 408/429/502/503/504 answers. Timeouts are NOT retried to avoid duplicates.
function shouldRetrySubmit(error: unknown): boolean {
  if (error instanceof HttpError) return isRetryableStatus(error.status);
  return isNetworkFailure(error);
}

async function readErrorBody(response: Response): Promise<string> {
  try {
    const text = await response.text();
    return text.length > MAX_ERROR_BODY_CHARS
      ? `${text.slice(0, MAX_ERROR_BODY_CHARS)}…`
      : text;
  } catch {
    return '';
  }
}

async function parseJson(response: Response, what: string) {
  try {
    return await response.json();
  } catch (error) {
    throw new Error(`${what} returned an unreadable response: ${errorMessage(error)}`);
  }
}

function logRetry(label: string) {
  return (error: unknown, nextAttempt: number, delayMs: number) => {
    console.warn(
      `[SWEEPER][API] ${label} retry #${nextAttempt} in ${delayMs} ms: ${errorMessage(error)}`,
    );
  };
}

export async function submitSweep(session: SweepSession) {
  if (!session.location) throw new Error('Location is required.');
  if (
    !Number.isFinite(session.location.lat) ||
    !Number.isFinite(session.location.lng)
  ) {
    throw new Error('Location coordinates are invalid.');
  }

  const body = JSON.stringify({
    anonymousId: session.anonymousId,
    location: session.location,
    networkDevices: session.networkDevices,
    bleDevices: session.bleDevices,
    checklist: session.checklist,
    evidencePhotoCount: session.photos.length,
    sweepCompleted: session.checklist.every(item => item.status !== 'pending'),
    notes: session.notes,
  });

  return retryWithBackoff(
    async () => {
      const response = await fetchWithTimeout(
        `${API_BASE_URL}/api/scans`,
        {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          body,
        },
        SUBMIT_TIMEOUT_MS,
      );

      if (!response.ok) {
        const text = await readErrorBody(response);
        throw new HttpError(
          `Backend rejected scan (${response.status}): ${text}`,
          response.status,
          parseRetryAfter(response.headers?.get?.('Retry-After')),
        );
      }

      return parseJson(response, 'Backend');
    },
    {
      attempts: 3,
      baseMs: 1000,
      maxMs: 8000,
      shouldRetry: shouldRetrySubmit,
      onRetry: logRetry('submitSweep'),
    },
  );
}

export async function uploadEvidencePhoto(scanId: string, photo: EvidencePhoto) {
  if (!scanId || typeof scanId !== 'string') {
    throw new Error('A scan id is required to upload a photo.');
  }
  if (!photo?.path) {
    throw new Error('Photo path is missing.');
  }

  return retryWithBackoff(
    async () => {
      // FormData bodies cannot be reused safely across attempts.
      const body = new FormData();
      body.append('photo', {
        uri: photo.path.startsWith('file://') ? photo.path : `file://${photo.path}`,
        name: `sweeper-${Date.now()}.jpg`,
        type: 'image/jpeg',
      } as never);

      const response = await fetchWithTimeout(
        `${API_BASE_URL}/api/scans/${encodeURIComponent(scanId)}/photos`,
        {
          method: 'POST',
          body,
        },
        UPLOAD_TIMEOUT_MS,
      );

      if (!response.ok) {
        throw new HttpError(
          `Photo upload failed (${response.status})`,
          response.status,
          parseRetryAfter(response.headers?.get?.('Retry-After')),
        );
      }

      return parseJson(response, 'Photo upload');
    },
    {
      attempts: 3,
      baseMs: 1500,
      maxMs: 8000,
      shouldRetry: shouldRetrySubmit,
      onRetry: logRetry('uploadEvidencePhoto'),
    },
  );
}
