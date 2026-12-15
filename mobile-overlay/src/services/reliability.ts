// Copyright (c) 2026 Sumtoshi. All rights reserved. This code is not to be distributed.
// SWEEPER_RELIABILITY_V1
// Small, dependency-free helpers for bounded retries, backoff and timeouts.
// Platform-agnostic: uses only timers, Promise and (optionally) fetch /
// AbortController, which exist on both iOS (JSC/Hermes) and Android.

export class TimeoutError extends Error {
  constructor(label: string, ms: number) {
    super(`${label} timed out after ${ms} ms`);
    this.name = 'TimeoutError';
  }
}

export class HttpError extends Error {
  status: number;
  retryAfterMs: number | null;

  constructor(message: string, status: number, retryAfterMs: number | null = null) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    this.retryAfterMs = retryAfterMs;
  }
}

export function errorMessage(error: unknown, fallback = 'Unknown error'): string {
  if (error instanceof Error) return error.message || error.name || fallback;
  if (typeof error === 'string') return error || fallback;
  if (error && typeof error === 'object' && 'message' in error) {
    const message = (error as {message?: unknown}).message;
    if (typeof message === 'string' && message) return message;
  }
  return fallback;
}

export function sleep(ms: number): Promise<void> {
  return new Promise(resolve =>
    setTimeout(resolve, Math.max(0, Number.isFinite(ms) ? ms : 0)),
  );
}

/**
 * Rejects with TimeoutError if `work` has not settled within `ms`.
 * The underlying work is not cancelled; callers should clean up native
 * resources themselves when a timeout fires.
 */
export function withTimeout<T>(
  work: Promise<T>,
  ms: number,
  label = 'Operation',
): Promise<T> {
  if (!Number.isFinite(ms) || ms <= 0) return work;

  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new TimeoutError(label, ms)), ms);
    work.then(
      value => {
        clearTimeout(timer);
        resolve(value);
      },
      error => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

export type BackoffOptions = {
  baseMs?: number;
  maxMs?: number;
  factor?: number;
  /** 0..1 fraction of the delay used as +/- jitter. */
  jitter?: number;
  random?: () => number;
};

/** Exponential backoff delay for a zero-based attempt, always within [0, maxMs]. */
export function backoffDelay(attempt: number, options: BackoffOptions = {}): number {
  const base = Math.max(0, options.baseMs ?? 500);
  const max = Math.max(0, options.maxMs ?? 8000);
  const factor = Math.max(1, options.factor ?? 2);
  const jitter = Math.min(1, Math.max(0, options.jitter ?? 0.2));
  const n = Math.max(0, Math.min(30, Math.floor(Number.isFinite(attempt) ? attempt : 0)));
  const raw = Math.min(max, base * Math.pow(factor, n));
  const random = Math.min(1, Math.max(0, (options.random ?? Math.random)()));
  const delta = raw * jitter * (random * 2 - 1);
  return Math.max(0, Math.min(max, Math.round(raw + delta)));
}

export type RetryOptions = BackoffOptions & {
  /** Total attempts including the first one. Clamped to 1..10. */
  attempts?: number;
  shouldRetry?: (error: unknown, attempt: number) => boolean;
  onRetry?: (error: unknown, nextAttempt: number, delayMs: number) => void;
  isCancelled?: () => boolean;
  sleep?: (ms: number) => Promise<void>;
};

export async function retryWithBackoff<T>(
  work: (attempt: number) => Promise<T>,
  options: RetryOptions = {},
): Promise<T> {
  const attempts = Math.max(1, Math.min(10, Math.floor(options.attempts ?? 3)));
  const wait = options.sleep ?? sleep;
  let lastError: unknown;

  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      return await work(attempt);
    } catch (error) {
      lastError = error;

      if (
        attempt === attempts - 1 ||
        options.isCancelled?.() ||
        (options.shouldRetry && !options.shouldRetry(error, attempt))
      ) {
        throw error;
      }

      const hinted =
        error instanceof HttpError && error.retryAfterMs != null
          ? Math.min(error.retryAfterMs, options.maxMs ?? 8000)
          : null;
      const delay = hinted ?? backoffDelay(attempt, options);
      options.onRetry?.(error, attempt + 1, delay);
      await wait(delay);

      if (options.isCancelled?.()) throw error;
    }
  }

  throw lastError;
}

/** Parses an HTTP Retry-After header (seconds or HTTP date), capped at 60 s. */
export function parseRetryAfter(
  value: string | null | undefined,
  nowMs = Date.now(),
): number | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (!trimmed) return null;

  if (/^\d+(\.\d+)?$/.test(trimmed)) {
    return Math.min(Math.round(Number(trimmed) * 1000), 60000);
  }

  const at = Date.parse(trimmed);
  if (!Number.isFinite(at)) return null;
  return Math.max(0, Math.min(at - nowMs, 60000));
}

export function isRetryableStatus(status: number): boolean {
  return status === 408 || status === 429 || status === 502 || status === 503 || status === 504;
}

/** True for failures where the request most likely never reached the server. */
export function isNetworkFailure(error: unknown): boolean {
  if (error instanceof TimeoutError || error instanceof HttpError) return false;
  // RN's fetch rejects with TypeError('Network request failed') on both platforms.
  return error instanceof TypeError || /network request failed/i.test(errorMessage(error, ''));
}

/** Removes query strings and credentials so URLs are safe to log. */
export function redactUrl(url: string): string {
  return String(url)
    .replace(/\/\/[^/@]*@/, '//')
    .replace(/[?#].*$/, '');
}

export async function fetchWithTimeout(
  url: string,
  init: RequestInit = {},
  timeoutMs = 15000,
): Promise<Response> {
  const controller =
    typeof AbortController !== 'undefined' ? new AbortController() : null;

  try {
    return await withTimeout(
      fetch(url, controller ? {...init, signal: controller.signal} : init),
      timeoutMs,
      `Request to ${redactUrl(url)}`,
    );
  } catch (error) {
    if (error instanceof TimeoutError) controller?.abort();
    throw error;
  }
}

/** Collapses repeated log lines: returns true at most once per `intervalMs` per key. */
export function createThrottle(intervalMs: number, now: () => number = Date.now) {
  const last = new Map<string, number>();
  return (key: string): boolean => {
    const t = now();
    const previous = last.get(key);
    if (previous != null && t - previous < intervalMs) return false;
    last.set(key, t);
    if (last.size > 200) last.delete(last.keys().next().value as string);
    return true;
  };
}
