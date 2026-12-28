// Copyright (c) 2026 Sumtoshi. All rights reserved. This code is not to be distributed.
// Apple / open-standard mDNS multicast discovery pillar.
// Sends one DNS-SD PTR query per known service type to 224.0.0.251:5353
// (RFC 6762 / RFC 6763), listens ~3.5 s for responses and unsolicited
// announcements, parses them with mdnsRecords and classifies them with
// mdnsClassification. Local subnet only, at most 2 query sends, socket always
// closed afterwards.
//
// Platform notes:
// - iOS: receiving multicast traffic needs Apple's
//   com.apple.developer.networking.multicast entitlement. Without it (or when
//   the Local Network permission is off) the socket may fail or simply receive
//   nothing. Every failure is caught: the scan returns status "unavailable"
//   or "no_responses", never throws, and the rest of the sweep is unaffected.
//   The existing Bonjour (NSNetServiceBrowser) pass keeps working regardless.
// - Android: react-native-udp holds a Wi-Fi multicast lock for multicast sockets.

import {Platform} from 'react-native';
import {
  MDNS_MULTICAST_ADDRESS,
  MDNS_PORT,
  buildMdnsQuery,
  collectServiceInstances,
  parseDnsMessage,
  type MdnsMessage,
  type MdnsServiceInstance,
} from './mdnsRecords';
import {
  MDNS_SERVICE_TYPES,
  classifyMdnsService,
  type MdnsClassification,
} from './mdnsClassification';

export type MdnsMulticastStatus =
  /** Listener ran and received at least one mDNS response. */
  | 'received'
  /** Listener ran, but no mDNS responses arrived (can mean multicast is blocked). */
  | 'no_responses'
  /** Socket / multicast could not be used on this device or build. */
  | 'unavailable'
  /** Not run yet in this app session. */
  | 'not_run';

export type MdnsMulticastReport = {
  status: MdnsMulticastStatus;
  /** Plain-English note for the results screen. */
  note: string;
  services: MdnsDiscoveredService[];
  responses: number;
};

export type MdnsDiscoveredService = MdnsServiceInstance & {
  classification: MdnsClassification;
};

export type MdnsMulticastOptions = {
  listenMs?: number;
  serviceTypes?: readonly string[];
  isCancelled?: () => boolean;
  /** Injected for tests; defaults to loading react-native-udp lazily. */
  loadUdp?: () => unknown;
};

type UdpSocketLike = {
  on(event: string, listener: (...args: any[]) => void): unknown;
  bind(port: number, address?: string, callback?: () => void): unknown;
  send(
    msg: Uint8Array,
    offset: number,
    length: number,
    port: number,
    address: string,
    callback?: (err?: unknown) => void,
  ): unknown;
  close(callback?: () => void): unknown;
  addMembership?(address: string): unknown;
  setMulticastLoopback?(flag: boolean): unknown;
};
type UdpModuleLike = {
  createSocket(options: { type: 'udp4'; reusePort?: boolean }): UdpSocketLike;
};

export const MDNS_MULTICAST_CONFIG = {
  listenMs: 3500,
  secondSendDelayMs: 1000,
  maxResponses: 256,
  maxMessageBytes: 9000,
};

const NOTES: Record<MdnsMulticastStatus, string> = {
  received: 'Multicast DNS-SD discovery ran and received device announcements.',
  no_responses:
    Platform.OS === 'ios'
      ? 'Multicast DNS-SD discovery ran but heard no announcements. On iPhone this can happen when multicast is unavailable; Bonjour browsing results are still shown. No response is not an all-clear.'
      : 'Multicast DNS-SD discovery ran but heard no announcements. On this phone this can happen when multicast traffic is filtered by the network or device; Bonjour browsing results are still shown. No response is not an all-clear.',
  unavailable:
    'Multicast DNS-SD listening was unavailable on this device or build (for example without the iOS multicast entitlement or Local Network permission). Bonjour browsing results are still shown.',
  not_run: 'Multicast DNS-SD discovery has not run yet.',
};

let lastReport: MdnsMulticastReport = {
  status: 'not_run',
  note: NOTES.not_run,
  services: [],
  responses: 0,
};

export function getLastMdnsMulticastReport(): MdnsMulticastReport {
  return lastReport;
}

export function mdnsMulticastNote(status: MdnsMulticastStatus): string {
  return NOTES[status];
}

function defaultLoadUdp(): unknown {
  // Lazy require: a missing/unlinked native module must not break bundle load.
  const mod = require('react-native-udp');
  return mod?.default ?? mod;
}

function toBytes(msg: unknown): Uint8Array | null {
  if (!msg) return null;
  if (msg instanceof Uint8Array) return msg;
  if (ArrayBuffer.isView(msg)) {
    const view = msg as ArrayBufferView;
    return new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
  }
  if (msg instanceof ArrayBuffer) return new Uint8Array(msg);
  if (Array.isArray(msg)) return Uint8Array.from(msg as number[]);
  if (typeof msg === 'string') {
    const out = new Uint8Array(msg.length);
    for (let i = 0; i < msg.length; i += 1) out[i] = msg.charCodeAt(i) & 0xff;
    return out;
  }
  const maybe = msg as { data?: unknown; length?: number };
  if (Array.isArray(maybe.data)) return Uint8Array.from(maybe.data as number[]);
  return null;
}

function warn(message: string): void {
  console.warn(`[SWEEPER][WIFI][MDNS-MCAST] ${message}`);
}

/** Never rejects. */
export function scanMdnsMulticast(
  options: MdnsMulticastOptions = {},
): Promise<MdnsMulticastReport> {
  const listenMs = Math.max(
    500,
    Math.min(10000, options.listenMs ?? MDNS_MULTICAST_CONFIG.listenMs),
  );
  const serviceTypes = options.serviceTypes ?? MDNS_SERVICE_TYPES;

  return new Promise(resolve => {
    const messages: MdnsMessage[] = [];
    let responses = 0;
    let finished = false;
    let unavailable = false;
    let socket: UdpSocketLike | undefined;
    const timers: Array<ReturnType<typeof setTimeout>> = [];

    const finish = () => {
      if (finished) return;
      finished = true;
      for (const timer of timers) clearTimeout(timer);
      try {
        socket?.close();
      } catch {
        // Best-effort cleanup.
      }
      let services: MdnsDiscoveredService[] = [];
      try {
        services = collectServiceInstances(messages).map(instance => ({
          ...instance,
          classification: classifyMdnsService({
            type: instance.serviceType,
            name: instance.name,
            txt: instance.txt,
          }),
        }));
      } catch (error) {
        warn(
          `classification failed: ${
            error instanceof Error ? error.message : String(error)
          }`,
        );
      }
      const status: MdnsMulticastStatus = unavailable
        ? 'unavailable'
        : responses > 0
        ? 'received'
        : 'no_responses';
      lastReport = { status, note: NOTES[status], services, responses };
      console.log(
        `[SWEEPER][WIFI][MDNS-MCAST] complete status=${status} responses=${responses} services=${services.length}`,
      );
      resolve(lastReport);
    };

    try {
      if (options.isCancelled?.()) {
        finish();
        return;
      }
      const udp = (options.loadUdp ?? defaultLoadUdp)() as
        | UdpModuleLike
        | undefined;
      if (!udp || typeof udp.createSocket !== 'function') {
        warn('UDP module unavailable; skipping multicast DNS-SD');
        unavailable = true;
        finish();
        return;
      }

      try {
        socket = udp.createSocket({ type: 'udp4', reusePort: true });
      } catch {
        socket = udp.createSocket({ type: 'udp4' });
      }
      const sock = socket;

      sock.on('error', (error: unknown) => {
        warn(
          `socket error: ${
            error instanceof Error ? error.message : String(error)
          }`,
        );
        if (responses === 0) unavailable = true;
        finish();
      });

      sock.on('message', (msg: unknown) => {
        if (finished || responses >= MDNS_MULTICAST_CONFIG.maxResponses) return;
        const bytes = toBytes(msg);
        if (!bytes || bytes.length > MDNS_MULTICAST_CONFIG.maxMessageBytes)
          return;
        const parsed = parseDnsMessage(bytes);
        if (!parsed) return;
        // Ignore our own queries (and other queries); only responses carry records.
        if (!parsed.isResponse) return;
        responses += 1;
        messages.push(parsed);
      });

      const query = buildMdnsQuery(serviceTypes);
      let sends = 0;
      const send = () => {
        if (finished || sends >= 2 || options.isCancelled?.()) return;
        sends += 1;
        try {
          sock.send(
            query,
            0,
            query.length,
            MDNS_PORT,
            MDNS_MULTICAST_ADDRESS,
            err => {
              if (err)
                warn(
                  `query send failed: ${String(
                    (err as Error)?.message ?? err,
                  )}`,
                );
            },
          );
        } catch (error) {
          warn(
            `query send failed: ${
              error instanceof Error ? error.message : String(error)
            }`,
          );
        }
      };

      const onBound = () => {
        if (finished) return;
        try {
          sock.addMembership?.(MDNS_MULTICAST_ADDRESS);
        } catch (error) {
          warn(
            `multicast join failed: ${
              error instanceof Error ? error.message : String(error)
            }`,
          );
        }
        try {
          sock.setMulticastLoopback?.(false);
        } catch {
          // Optional.
        }
        send();
        timers.push(
          setTimeout(
            send,
            Math.min(MDNS_MULTICAST_CONFIG.secondSendDelayMs, listenMs / 2),
          ),
        );
      };

      try {
        sock.bind(MDNS_PORT, undefined, onBound);
      } catch (error) {
        // Port 5353 busy or not permitted: fall back to an ephemeral port.
        warn(
          `bind to 5353 failed, using ephemeral port: ${
            error instanceof Error ? error.message : String(error)
          }`,
        );
        sock.bind(0, undefined, onBound);
      }

      timers.push(setTimeout(finish, listenMs));
      timers.push(setTimeout(finish, listenMs + 2000));
    } catch (error) {
      warn(
        `unavailable: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      unavailable = true;
      finish();
    }
  });
}
