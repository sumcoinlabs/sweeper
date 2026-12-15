// Copyright (c) 2026 Sumtoshi. All rights reserved. This code is not to be distributed.
import {
  BLE_MAX_SCAN_RESTARTS,
  bleRestartBackoff,
  classifyBleScanError,
} from '../src/services/bleRecovery';

const err = (errorCode: number, message = 'x') =>
  Object.assign(new Error(message), {errorCode});

describe.each(['ios', 'android'])('BLE recovery on %s', platform => {
  it('treats permission and support errors as fatal', () => {
    expect(classifyBleScanError(err(101), platform)).toBe('fatal');
    expect(classifyBleScanError(err(100), platform)).toBe('fatal');
    expect(classifyBleScanError(err(1), platform)).toBe('fatal');
  });

  it('waits for the adapter when it is off or resetting', () => {
    expect(classifyBleScanError(err(102), platform)).toBe('wait_for_power');
    expect(classifyBleScanError(err(104), platform)).toBe('wait_for_power');
  });

  it('retries scan start failures and unknown errors', () => {
    expect(classifyBleScanError(err(600), platform)).toBe('retry');
    expect(classifyBleScanError(new Error('weird'), platform)).toBe('retry');
    expect(classifyBleScanError(undefined, platform)).toBe('retry');
  });

  it('uses bounded restart backoff', () => {
    const backoff = bleRestartBackoff(platform);
    expect(backoff.maxMs).toBeLessThanOrEqual(8000);
    expect(BLE_MAX_SCAN_RESTARTS).toBeGreaterThan(0);
    expect(BLE_MAX_SCAN_RESTARTS).toBeLessThanOrEqual(5);
  });
});

it('spaces Android restarts further apart because of scan throttling', () => {
  expect(bleRestartBackoff('android').baseMs!).toBeGreaterThan(
    bleRestartBackoff('ios').baseMs!,
  );
});

it('treats location-services errors as fatal on Android', () => {
  expect(
    classifyBleScanError(new Error('Location services are disabled'), 'android'),
  ).toBe('fatal');
});
