// Copyright (c) 2026 Sumtoshi. All rights reserved. This code is not to be distributed.
// Open-standard mDNS / DNS-SD wire format (RFC 6762 Multicast DNS, RFC 6763
// DNS-Based Service Discovery). Pure TypeScript: parses DNS messages received
// on 224.0.0.251:5353 and builds the PTR queries Sweeper sends to ask devices
// which services they announce. No React Native imports, so it is unit-testable.

export const MDNS_MULTICAST_ADDRESS = '224.0.0.251';
export const MDNS_PORT = 5353;

export const DNS_TYPE_A = 1;
export const DNS_TYPE_PTR = 12;
export const DNS_TYPE_TXT = 16;
export const DNS_TYPE_AAAA = 28;
export const DNS_TYPE_SRV = 33;

export type MdnsQuestion = { name: string; type: number; klass: number };

export type MdnsRecord = {
  name: string;
  type: number;
  /** Class with the mDNS cache-flush bit removed. */
  klass: number;
  cacheFlush: boolean;
  ttl: number;
  /** PTR target or SRV target hostname (lower-cased). */
  target?: string;
  srv?: { priority: number; weight: number; port: number; target: string };
  /** Raw TXT strings, in order. */
  txtStrings?: string[];
  /** Dotted IPv4 (A) or IPv6 (AAAA). */
  address?: string;
  rdlength: number;
};

export type MdnsMessage = {
  id: number;
  flags: number;
  isResponse: boolean;
  questions: MdnsQuestion[];
  answers: MdnsRecord[];
  authorities: MdnsRecord[];
  additionals: MdnsRecord[];
};

export type MdnsServiceInstance = {
  /** Normalized service type, e.g. "_hap._tcp". */
  serviceType: string;
  protocol: 'tcp' | 'udp' | '';
  domain: string;
  /** Full instance name, e.g. "Front Door._hap._tcp.local". */
  instanceName: string;
  /** Instance label only, e.g. "Front Door". */
  name: string;
  hostname?: string;
  port?: number;
  /** TXT key/value pairs, keys lower-cased; a key without '=' maps to ''. */
  txt: Record<string, string>;
  addresses: string[];
};

const MAX_NAME_JUMPS = 32;
const MAX_RECORDS = 512;

type NameRead = { name: string; next: number };

function readName(buf: Uint8Array, start: number): NameRead | null {
  const labels: string[] = [];
  let offset = start;
  let next = -1;
  let jumps = 0;
  const visited = new Set<number>();
  let totalLength = 0;

  while (true) {
    if (offset >= buf.length) return null;
    const len = buf[offset];

    if ((len & 0xc0) === 0xc0) {
      if (offset + 1 >= buf.length) return null;
      const pointer = ((len & 0x3f) << 8) | buf[offset + 1];
      if (next < 0) next = offset + 2;
      jumps += 1;
      if (
        jumps > MAX_NAME_JUMPS ||
        visited.has(pointer) ||
        pointer >= buf.length
      ) {
        return null;
      }
      visited.add(pointer);
      offset = pointer;
      continue;
    }
    if ((len & 0xc0) !== 0) return null; // reserved label type

    if (len === 0) {
      if (next < 0) next = offset + 1;
      break;
    }
    if (offset + 1 + len > buf.length) return null;
    totalLength += len + 1;
    if (totalLength > 255) return null;
    let label = '';
    for (let i = 0; i < len; i += 1) {
      label += String.fromCharCode(buf[offset + 1 + i]);
    }
    labels.push(label);
    offset += 1 + len;
  }

  return { name: labels.join('.'), next };
}

function u16(buf: Uint8Array, offset: number): number {
  return (buf[offset] << 8) | buf[offset + 1];
}

function u32(buf: Uint8Array, offset: number): number {
  return (
    buf[offset] * 0x1000000 +
    ((buf[offset + 1] << 16) | (buf[offset + 2] << 8) | buf[offset + 3])
  );
}

function formatIpv6(bytes: Uint8Array): string {
  const groups: string[] = [];
  for (let i = 0; i < 16; i += 2) {
    groups.push(((bytes[i] << 8) | bytes[i + 1]).toString(16));
  }
  return groups.join(':');
}

function readRecord(
  buf: Uint8Array,
  offset: number,
): { record: MdnsRecord; next: number } | null {
  const nameRead = readName(buf, offset);
  if (!nameRead) return null;
  let pos = nameRead.next;
  if (pos + 10 > buf.length) return null;
  const type = u16(buf, pos);
  const rawClass = u16(buf, pos + 2);
  const ttl = u32(buf, pos + 4);
  const rdlength = u16(buf, pos + 8);
  pos += 10;
  if (pos + rdlength > buf.length) return null;
  const rdataStart = pos;
  const end = pos + rdlength;

  const record: MdnsRecord = {
    name: nameRead.name,
    type,
    klass: rawClass & 0x7fff,
    cacheFlush: (rawClass & 0x8000) !== 0,
    ttl,
    rdlength,
  };

  if (type === DNS_TYPE_PTR) {
    const target = readName(buf, rdataStart);
    if (target) record.target = target.name;
  } else if (type === DNS_TYPE_SRV) {
    if (rdlength >= 7) {
      const target = readName(buf, rdataStart + 6);
      if (target) {
        record.srv = {
          priority: u16(buf, rdataStart),
          weight: u16(buf, rdataStart + 2),
          port: u16(buf, rdataStart + 4),
          target: target.name,
        };
        record.target = target.name;
      }
    }
  } else if (type === DNS_TYPE_TXT) {
    const strings: string[] = [];
    let p = rdataStart;
    while (p < end) {
      const len = buf[p];
      if (p + 1 + len > end) break;
      let s = '';
      for (let i = 0; i < len; i += 1) s += String.fromCharCode(buf[p + 1 + i]);
      strings.push(s);
      p += 1 + len;
    }
    record.txtStrings = strings;
  } else if (type === DNS_TYPE_A && rdlength === 4) {
    record.address = Array.from(buf.subarray(rdataStart, end)).join('.');
  } else if (type === DNS_TYPE_AAAA && rdlength === 16) {
    record.address = formatIpv6(buf.subarray(rdataStart, end));
  }

  return { record, next: end };
}

/** Parses one DNS/mDNS message. Never throws; returns null when malformed. */
export function parseDnsMessage(
  input: Uint8Array | ArrayLike<number> | null | undefined,
): MdnsMessage | null {
  try {
    if (!input) return null;
    const buf =
      input instanceof Uint8Array ? input : Uint8Array.from(Array.from(input));
    if (buf.length < 12) return null;

    const id = u16(buf, 0);
    const flags = u16(buf, 2);
    const qd = u16(buf, 4);
    const an = u16(buf, 6);
    const ns = u16(buf, 8);
    const ar = u16(buf, 10);
    if (qd + an + ns + ar > MAX_RECORDS) return null;

    let offset = 12;
    const questions: MdnsQuestion[] = [];
    for (let i = 0; i < qd; i += 1) {
      const nameRead = readName(buf, offset);
      if (!nameRead || nameRead.next + 4 > buf.length) return null;
      questions.push({
        name: nameRead.name,
        type: u16(buf, nameRead.next),
        klass: u16(buf, nameRead.next + 2) & 0x7fff,
      });
      offset = nameRead.next + 4;
    }

    const sections: MdnsRecord[][] = [[], [], []];
    const counts = [an, ns, ar];
    for (let s = 0; s < 3; s += 1) {
      for (let i = 0; i < counts[s]; i += 1) {
        const read = readRecord(buf, offset);
        if (!read) return null;
        sections[s].push(read.record);
        offset = read.next;
      }
    }

    return {
      id,
      flags,
      isResponse: (flags & 0x8000) !== 0,
      questions,
      answers: sections[0],
      authorities: sections[1],
      additionals: sections[2],
    };
  } catch {
    return null;
  }
}

/** DNS-SD TXT strings -> map. Keys are case-insensitive (lower-cased). */
export function parseTxtStrings(
  strings: readonly string[] | undefined,
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const raw of strings || []) {
    if (!raw) continue;
    const eq = raw.indexOf('=');
    const key = (eq < 0 ? raw : raw.slice(0, eq)).trim().toLowerCase();
    if (!key || key in out) continue; // RFC 6763: first occurrence wins
    out[key] = eq < 0 ? '' : raw.slice(eq + 1);
  }
  return out;
}

function stripDot(name: string): string {
  return name.replace(/\.+$/, '');
}

/** "_hap._tcp.local." -> "_hap._tcp" */
export function normalizeServiceType(name: string): string {
  let value = stripDot((name || '').trim().toLowerCase());
  value = value.replace(/\.local$/, '');
  return value;
}

function splitInstance(
  instanceName: string,
): { label: string; serviceType: string } | null {
  const clean = stripDot(instanceName);
  const match = /^(.*?)\.(_[^.]{1,15}\._(?:tcp|udp))(?:\.(.*))?$/i.exec(clean);
  if (!match || !match[1]) return null;
  return {
    label: match[1].replace(/\\(.)/g, '$1'),
    serviceType: match[2].toLowerCase(),
  };
}

function isServiceTypeName(name: string): boolean {
  return /^_[^.]{1,15}\._(?:tcp|udp)(?:\.|$)/i.test(stripDot(name));
}

/** Joins PTR, SRV, TXT and A/AAAA records from one or more messages into services. */
export function collectServiceInstances(
  messages: readonly (MdnsMessage | null | undefined)[],
): MdnsServiceInstance[] {
  const instances = new Map<string, MdnsServiceInstance>();
  const srv = new Map<string, { port: number; target: string }>();
  const txt = new Map<string, Record<string, string>>();
  const addr = new Map<string, string[]>();

  const ensure = (instanceName: string): MdnsServiceInstance | null => {
    const parts = splitInstance(instanceName);
    if (!parts) return null;
    const key = `${parts.serviceType}|${stripDot(instanceName).toLowerCase()}`;
    let existing = instances.get(key);
    if (!existing) {
      const proto = parts.serviceType.endsWith('._udp') ? 'udp' : 'tcp';
      existing = {
        serviceType: parts.serviceType,
        protocol: proto,
        domain: 'local',
        instanceName: stripDot(instanceName),
        name: parts.label,
        txt: {},
        addresses: [],
      };
      instances.set(key, existing);
    }
    return existing;
  };

  const records: MdnsRecord[] = [];
  for (const message of messages) {
    if (!message) continue;
    records.push(
      ...message.answers,
      ...message.authorities,
      ...message.additionals,
    );
  }

  for (const record of records) {
    const owner = stripDot(record.name).toLowerCase();
    if (record.type === DNS_TYPE_PTR && record.target) {
      // Owner is the service type ("_hap._tcp.local"); target is the instance.
      // The meta-query "_services._dns-sd._udp.local" lists types, not instances.
      if (owner.startsWith('_services._dns-sd._udp')) continue;
      if (isServiceTypeName(record.name)) ensure(record.target);
    } else if (record.type === DNS_TYPE_SRV && record.srv) {
      srv.set(owner, {
        port: record.srv.port,
        target: stripDot(record.srv.target),
      });
      ensure(record.name);
    } else if (record.type === DNS_TYPE_TXT && record.txtStrings) {
      txt.set(owner, parseTxtStrings(record.txtStrings));
      ensure(record.name);
    } else if (
      (record.type === DNS_TYPE_A || record.type === DNS_TYPE_AAAA) &&
      record.address
    ) {
      const list = addr.get(owner) || [];
      if (!list.includes(record.address)) list.push(record.address);
      addr.set(owner, list);
    }
  }

  for (const instance of instances.values()) {
    const key = stripDot(instance.instanceName).toLowerCase();
    const s = srv.get(key);
    if (s) {
      instance.port = s.port;
      instance.hostname = s.target;
      instance.addresses = [...(addr.get(s.target.toLowerCase()) || [])];
    }
    const t = txt.get(key);
    if (t) instance.txt = t;
  }

  return [...instances.values()];
}

function encodeName(name: string): number[] {
  const out: number[] = [];
  for (const label of stripDot(name).split('.')) {
    if (!label) continue;
    const bytes = Array.from(label).map(ch => ch.charCodeAt(0) & 0xff);
    if (bytes.length > 63) throw new Error('DNS label too long');
    out.push(bytes.length, ...bytes);
  }
  out.push(0);
  return out;
}

/**
 * Builds one mDNS query with a PTR question for each service type
 * ("_hap._tcp" -> "_hap._tcp.local"). The QU bit is not set, so responders
 * answer to the multicast group (and may also answer unicast).
 */
export function buildMdnsQuery(
  serviceTypes: readonly string[],
  id = 0,
): Uint8Array {
  const types = [
    ...new Set(serviceTypes.map(normalizeServiceType).filter(Boolean)),
  ];
  const bytes: number[] = [
    (id >> 8) & 0xff,
    id & 0xff,
    0,
    0,
    (types.length >> 8) & 0xff,
    types.length & 0xff,
    0,
    0,
    0,
    0,
    0,
    0,
  ];
  for (const type of types) {
    bytes.push(...encodeName(`${type}.local`));
    bytes.push(0, DNS_TYPE_PTR, 0, 1);
  }
  return Uint8Array.from(bytes);
}
