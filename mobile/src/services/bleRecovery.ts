// Copyright (c) 2026 Sumtoshi. All rights reserved. This code is not to be distributed.
// SWEEPER_BLE_RECOVERY_V1
// Pure helpers that decide how a BLE scan error should be handled.
// Kept free of native imports so they can be unit tested on both platforms.
import type {BackoffOptions} from './reliability';

export type BleRecoveryAction = 'fatal' | 'wait_for_power' | 'retry';

/** Upper bound on automatic scan restarts within one scan window. */
export const BLE_MAX_SCAN_RESTARTS = 3;

// Numeric values of BleErrorCode in react-native-ble-plx.
const FATAL_CODES = new Set([
  1, // BluetoothManagerDestroyed
  100, // BluetoothUnsupported
  101, // BluetoothUnauthorized
  601, // LocationServicesDisabled (Android, API < 31)
]);
const POWER_CODES = new Set([
  102, // BluetoothPoweredOff
  103, // BluetoothInUnknownState
  104, // BluetoothResetting
]);

export function bleErrorCode(error: unknown): number | null {
  if (!error || typeof error !== 'object') return null;
  const code = (error as {errorCode?: unknown}).errorCode;
  return typeof code === 'number' && Number.isFinite(code) ? code : null;
}

export function classifyBleScanError(
  error: unknown,
  platformOS: string,
): BleRecoveryAction {
  const code = bleErrorCode(error);
  if (code != null && FATAL_CODES.has(code)) return 'fatal';
  if (code != null && POWER_CODES.has(code)) return 'wait_for_power';

  const message =
    error instanceof Error
      ? error.message
      : typeof error === 'string'
      ? error
      : '';

  if (/unauthori[sz]ed|permission|not authorized/i.test(message)) return 'fatal';
  if (/unsupported/i.test(message)) return 'fatal';
  if (/powered off|resetting/i.test(message)) return 'wait_for_power';

  // Android: location services off silently blocks scans before API 31.
  if (platformOS === 'android' && /location services/i.test(message)) {
    return 'fatal';
  }

  return 'retry';
}

/**
 * Restart backoff. Android throttles apps that start more than five scans in
 * 30 seconds, so restarts there are spaced further apart than on iOS.
 */
export function bleRestartBackoff(platformOS: string): BackoffOptions {
  return platformOS === 'android'
    ? {baseMs: 2000, maxMs: 8000, jitter: 0.2}
    : {baseMs: 500, maxMs: 4000, jitter: 0.2};
}
