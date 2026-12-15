// Copyright (c) 2026 Sumtoshi. All rights reserved. This code is not to be distributed.
import {
  HttpError,
  TimeoutError,
  backoffDelay,
  createThrottle,
  isNetworkFailure,
  isRetryableStatus,
  parseRetryAfter,
  redactUrl,
  retryWithBackoff,
  withTimeout,
} from '../src/services/reliability';

const noSleep = () => Promise.resolve();

describe('backoffDelay', () => {
  it('grows exponentially and stays within maxMs', () => {
    const opts = {baseMs: 100, maxMs: 1000, jitter: 0, random: () => 0.5};
    expect(backoffDelay(0, opts)).toBe(100);
    expect(backoffDelay(1, opts)).toBe(200);
    expect(backoffDelay(3, opts)).toBe(800);
    expect(backoffDelay(10, opts)).toBe(1000);
  });

  it('applies bounded jitter and handles bad input', () => {
    const low = backoffDelay(2, {baseMs: 100, maxMs: 10000, jitter: 0.5, random: () => 0});
    const high = backoffDelay(2, {baseMs: 100, maxMs: 10000, jitter: 0.5, random: () => 1});
    expect(low).toBe(200);
    expect(high).toBe(600);
    expect(backoffDelay(Number.NaN, {baseMs: 100, jitter: 0})).toBe(100);
    expect(backoffDelay(-5, {baseMs: 100, jitter: 0})).toBe(100);
  });
});

describe('retryWithBackoff', () => {
  it('retries until success', async () => {
    let calls = 0;
    const result = await retryWithBackoff(
      async () => {
        calls += 1;
        if (calls < 3) throw new Error('flaky');
        return 'ok';
      },
      {attempts: 3, sleep: noSleep},
    );
    expect(result).toBe('ok');
    expect(calls).toBe(3);
  });

  it('gives up after the attempt limit', async () => {
    let calls = 0;
    await expect(
      retryWithBackoff(
        async () => {
          calls += 1;
          throw new Error('down');
        },
        {attempts: 2, sleep: noSleep},
      ),
    ).rejects.toThrow('down');
    expect(calls).toBe(2);
  });

  it('stops immediately when shouldRetry says no', async () => {
    let calls = 0;
    await expect(
      retryWithBackoff(
        async () => {
          calls += 1;
          throw new HttpError('bad request', 400);
        },
        {attempts: 5, sleep: noSleep, shouldRetry: () => false},
      ),
    ).rejects.toThrow('bad request');
    expect(calls).toBe(1);
  });

  it('honors Retry-After hints capped by maxMs', async () => {
    const delays: number[] = [];
    let calls = 0;
    await retryWithBackoff(
      async () => {
        calls += 1;
        if (calls === 1) throw new HttpError('slow down', 429, 30000);
        return true;
      },
      {attempts: 2, maxMs: 5000, sleep: noSleep, onRetry: (_e, _n, d) => delays.push(d)},
    );
    expect(delays).toEqual([5000]);
  });

  it('clamps attempts to at least one', async () => {
    let calls = 0;
    await expect(
      retryWithBackoff(async () => {
        calls += 1;
        throw new Error('x');
      }, {attempts: 0, sleep: noSleep}),
    ).rejects.toThrow('x');
    expect(calls).toBe(1);
  });
});

describe('withTimeout', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('rejects with TimeoutError when work hangs', async () => {
    const pending = withTimeout(new Promise(() => {}), 1000, 'Thing');
    jest.advanceTimersByTime(1001);
    await expect(pending).rejects.toBeInstanceOf(TimeoutError);
  });

  it('passes through results that arrive in time', async () => {
    await expect(withTimeout(Promise.resolve(7), 1000)).resolves.toBe(7);
  });
});

describe('HTTP helpers', () => {
  it('parses Retry-After seconds and dates', () => {
    expect(parseRetryAfter('3')).toBe(3000);
    expect(parseRetryAfter('999')).toBe(60000);
    expect(parseRetryAfter(null)).toBeNull();
    expect(parseRetryAfter('garbage')).toBeNull();
    const now = Date.parse('2026-01-01T00:00:00Z');
    expect(parseRetryAfter('Thu, 01 Jan 2026 00:00:10 GMT', now)).toBe(10000);
  });

  it('classifies retryable statuses and network failures', () => {
    expect(isRetryableStatus(503)).toBe(true);
    expect(isRetryableStatus(429)).toBe(true);
    expect(isRetryableStatus(400)).toBe(false);
    expect(isRetryableStatus(500)).toBe(false);
    expect(isNetworkFailure(new TypeError('Network request failed'))).toBe(true);
    expect(isNetworkFailure(new TimeoutError('x', 1))).toBe(false);
  });

  it('redacts credentials and query strings from URLs', () => {
    expect(redactUrl('https://user:pw@host/a?token=1')).toBe('https://host/a');
  });
});

describe('createThrottle', () => {
  it('allows one event per interval per key', () => {
    let t = 0;
    const allow = createThrottle(1000, () => t);
    expect(allow('a')).toBe(true);
    expect(allow('a')).toBe(false);
    expect(allow('b')).toBe(true);
    t = 1500;
    expect(allow('a')).toBe(true);
  });
});
