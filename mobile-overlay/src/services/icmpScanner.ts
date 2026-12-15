// Copyright (c) 2026 Sumtoshi. All rights reserved. This code is not to be distributed.
import {NativeModules} from 'react-native';
import {withTimeout} from './reliability';

const IPV4_PATTERN = /^(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/;

export type IcmpDiscovery = {
  ip: string;
  rttMs?: number;
};

type NativeNetworkDiscovery = {
  scanIcmp(localIPv4: string, timeoutMs: number): Promise<unknown>;
};

const nativeNetworkDiscovery = NativeModules.SweeperSSDP as
  | NativeNetworkDiscovery
  | undefined;

export async function scanIcmpSubnet(
  localIPv4: string,
  timeoutMs = 1800,
): Promise<IcmpDiscovery[]> {
  if (!nativeNetworkDiscovery?.scanIcmp) {
    throw new Error(
      'Native ICMP discovery is not available in this build.',
    );
  }

  const address = String(localIPv4 || '').trim();
  if (!IPV4_PATTERN.test(address)) {
    throw new Error(`ICMP discovery needs a valid IPv4 address (got "${address}").`);
  }

  const boundedTimeout = Math.max(200, Math.min(15000, Number(timeoutMs) || 1800));

  // The native sweep should finish near timeoutMs; never let a stuck native
  // call hang the whole network scan.
  const raw = await withTimeout(
    nativeNetworkDiscovery.scanIcmp(address, boundedTimeout),
    boundedTimeout + 5000,
    'Native ICMP discovery',
  );

  if (!Array.isArray(raw)) return [];

  const seen = new Set<string>();
  const results: IcmpDiscovery[] = [];

  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;

    const row = item as Record<string, unknown>;
    const ip = typeof row.ip === 'string' ? row.ip.trim() : '';
    if (!ip || seen.has(ip)) continue;
    seen.add(ip);

    results.push({
      ip,
      rttMs:
        typeof row.rttMs === 'number' &&
        Number.isFinite(row.rttMs)
          ? row.rttMs
          : undefined,
    });
  }

  return results.sort((a, b) => {
    const ao = Number(a.ip.split('.').pop() || 0);
    const bo = Number(b.ip.split('.').pop() || 0);
    return ao - bo;
  });
}
