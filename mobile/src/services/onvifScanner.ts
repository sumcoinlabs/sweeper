// Copyright (c) 2026 Sumtoshi. All rights reserved. This code is not to be distributed.
// SWEEPER_ONVIF_WSD_V1
// Lean ONVIF WS-Discovery (SOAP-over-UDP, OASIS WS-Discovery 1.1 / ONVIF Core
// specification): one multicast Probe to 239.255.255.250:3702 asking for
// NetworkVideoTransmitter devices, at most 2 sends, ~3 s listen, then the
// socket is closed. No unicast sweeps, no repeated traffic, local subnet only.
//
// Platform notes:
// - iOS: sending/receiving multicast needs Apple's
//   com.apple.developer.networking.multicast entitlement, which Apple grants on
//   request. Without it iOS may deliver no multicast replies; discovery then
//   simply returns [] and the rest of the sweep is unaffected.
// - Android: react-native-udp acquires a Wi-Fi multicast lock for multicast
//   sockets; its own manifest declares CHANGE_WIFI_MULTICAST_STATE.
//
// ACCURACY NOTE: an ONVIF reply shows an ONVIF video device on the local
// network. It is corroborating evidence, not proof of a hidden camera.

export type OnvifDiscovery = {
  ip: string;
  xaddrs: string[];
  scopes: string[];
  types: string[];
  /** True when Types lists an ONVIF NetworkVideoTransmitter / Device. */
  videoDevice: boolean;
  /** Best-effort readable name from onvif://www.onvif.org/name/... scopes. */
  name?: string;
  hardware?: string;
  /** Parsed identity and endpoint for the result card. */
  details?: OnvifDetails;
};

export const ONVIF_CONFIG = {
  multicastAddress: '239.255.255.250',
  port: 3702,
  listenMs: 3000,
  secondSendDelayMs: 700,
  maxSends: 2,
  maxResponses: 64,
  maxMessageBytes: 16000,
  maxListItems: 32,
  maxItemChars: 300,
};

export type OnvifOptions = {
  listenMs?: number;
  /** Restrict replies to this local IPv4 subnet (the phone's /24 or larger). */
  localIPv4?: string;
  isCancelled?: () => boolean;
  /** Injected for tests; defaults to loading react-native-udp lazily. */
  loadUdp?: () => unknown;
};

// Minimal structural types so the module is optional at runtime.
type UdpSocketLike = {
  on(event: string, listener: (...args: any[]) => void): unknown;
  bind(port: number, address?: string, callback?: () => void): unknown;
  send(msg: string, offset: number, length: number, port: number, address: string, callback?: (err?: unknown) => void): unknown;
  close(callback?: () => void): unknown;
  addMembership?(address: string): unknown;
};
type UdpModuleLike = {createSocket(options: {type: 'udp4'; reusePort?: boolean}): UdpSocketLike};

function defaultLoadUdp(): unknown {
  // Lazy require: a missing/unlinked native module must not break the bundle load.
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const mod = require('react-native-udp');
  return mod?.default ?? mod;
}

function randomHex(length: number): string {
  let out = '';
  for (let i = 0; i < length; i += 1) out += Math.floor(Math.random() * 16).toString(16);
  return out;
}

export function newMessageId(): string {
  return `uuid:${randomHex(8)}-${randomHex(4)}-4${randomHex(3)}-${(8 + Math.floor(Math.random() * 4)).toString(16)}${randomHex(3)}-${randomHex(12)}`;
}

export function buildProbe(messageId = newMessageId()): string {
  return (
    '<?xml version="1.0" encoding="UTF-8"?>' +
    '<s:Envelope xmlns:s="http://www.w3.org/2003/05/soap-envelope"' +
    ' xmlns:a="http://schemas.xmlsoap.org/ws/2004/08/addressing"' +
    ' xmlns:d="http://schemas.xmlsoap.org/ws/2005/04/discovery"' +
    ' xmlns:dn="http://www.onvif.org/ver10/network/wsdl">' +
    '<s:Header>' +
    `<a:MessageID>${messageId}</a:MessageID>` +
    '<a:To>urn:schemas-xmlsoap-org:ws:2005:04:discovery</a:To>' +
    '<a:Action>http://schemas.xmlsoap.org/ws/2005/04/discovery/Probe</a:Action>' +
    '</s:Header>' +
    '<s:Body><d:Probe><d:Types>dn:NetworkVideoTransmitter</d:Types></d:Probe></s:Body>' +
    '</s:Envelope>'
  );
}

function decodeEntities(value: string): string {
  return value
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

/** Reads the text of every element with the given local name (any namespace prefix). */
function elementTexts(xml: string, localName: string): string[] {
  const pattern = new RegExp(
    `<(?:[A-Za-z0-9_.-]+:)?${localName}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:[A-Za-z0-9_.-]+:)?${localName}\\s*>`,
    'g',
  );
  const out: string[] = [];
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(xml)) && out.length < ONVIF_CONFIG.maxListItems) {
    out.push(decodeEntities(match[1]).trim().slice(0, ONVIF_CONFIG.maxItemChars * 4));
  }
  return out;
}

function splitList(values: string[]): string[] {
  return values
    .flatMap(value => value.split(/\s+/))
    .map(value => value.slice(0, ONVIF_CONFIG.maxItemChars))
    .filter(Boolean)
    .slice(0, ONVIF_CONFIG.maxListItems);
}

function scopeValue(
  scopes: string[],
  key: 'name' | 'hardware' | 'location' | 'type',
): string | undefined {
  const prefix = `onvif://www.onvif.org/${key}/`;
  const hit = scopes.find(scope => scope.toLowerCase().startsWith(prefix));
  if (!hit) return undefined;
  const raw = hit.slice(prefix.length);
  try {
    return decodeURIComponent(raw).slice(0, 120) || undefined;
  } catch {
    return raw.slice(0, 120) || undefined;
  }
}

const IPV4 = /^(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/;

function ipv4ToInt(ip: string): number | null {
  if (!IPV4.test(ip)) return null;
  return ip.split('.').reduce((acc, part) => acc * 256 + Number(part), 0);
}

function sameSubnet24(a: string, b: string): boolean {
  const x = ipv4ToInt(a);
  const y = ipv4ToInt(b);
  if (x == null || y == null) return false;
  return Math.floor(x / 256) === Math.floor(y / 256);
}

/**
 * Parses one WS-Discovery ProbeMatches datagram. Returns one entry per
 * ProbeMatch (bounded). Non-XML, non-ProbeMatch or oversized input yields [].
 */
export function parseProbeMatches(message: string, senderIp: string): OnvifDiscovery[] {
  if (typeof message !== 'string' || !message) return [];
  if (message.length > ONVIF_CONFIG.maxMessageBytes) {
    message = message.slice(0, ONVIF_CONFIG.maxMessageBytes);
  }
  if (!/ProbeMatch/i.test(message)) return [];
  if (/<!DOCTYPE|<!ENTITY/i.test(message)) return [];

  const blocks = elementTexts(message, 'ProbeMatch');
  const results: OnvifDiscovery[] = [];

  for (const block of blocks) {
    const xaddrs = splitList(elementTexts(block, 'XAddrs'));
    const scopes = splitList(elementTexts(block, 'Scopes'));
    const types = splitList(elementTexts(block, 'Types'));

    // Prefer the IPv4 host in XAddrs; fall back to the UDP sender.
    let ip = '';
    for (const addr of xaddrs) {
      const m = addr.match(/^https?:\/\/(\d{1,3}(?:\.\d{1,3}){3})(?::\d+)?(?:\/|$)/i);
      if (m && IPV4.test(m[1])) {
        ip = m[1];
        break;
      }
    }
    if (!ip && IPV4.test(senderIp)) ip = senderIp;
    if (!ip) continue;

    const typeText = types.join(' ').toLowerCase();
    results.push({
      ip,
      xaddrs,
      scopes,
      types,
      videoDevice: /networkvideotransmitter|networkvideodisplay|:device\b|^device$/.test(typeText) || typeText.includes('onvif'),
      name: scopeValue(scopes, 'name'),
      hardware: scopeValue(scopes, 'hardware'),
      details: deriveOnvifDetails(xaddrs, scopes),
    });
  }

  return results;
}

function toText(msg: unknown): string {
  if (typeof msg === 'string') return msg;
  if (msg && typeof (msg as {toString?: unknown}).toString === 'function') {
    try {
      return (msg as {toString(enc?: string): string}).toString('utf8');
    } catch {
      return '';
    }
  }
  return '';
}

/**
 * Sends the WS-Discovery Probe (max 2 sends) and collects ProbeMatches for
 * about listenMs. Always resolves; any failure (module missing, socket error,
 * timeout) resolves to whatever was collected, usually [].
 */
export function discoverOnvif(options: OnvifOptions = {}): Promise<OnvifDiscovery[]> {
  const listenMs = Math.max(500, Math.min(10000, options.listenMs ?? ONVIF_CONFIG.listenMs));

  return new Promise(resolve => {
    let socket: UdpSocketLike | null = null;
    let finished = false;
    let received = 0;
    const found = new Map<string, OnvifDiscovery>();
    const timers: Array<ReturnType<typeof setTimeout>> = [];

    const finish = () => {
      if (finished) return;
      finished = true;
      timers.forEach(t => clearTimeout(t));
      try {
        socket?.close();
      } catch {}
      resolve([...found.values()]);
    };

    try {
      if (options.isCancelled?.()) return finish();

      const udp = (options.loadUdp ?? defaultLoadUdp)() as UdpModuleLike | undefined;
      if (!udp || typeof udp.createSocket !== 'function') {
        console.warn('[SWEEPER][WIFI][ONVIF] UDP module unavailable; skipping ONVIF discovery');
        return finish();
      }

      socket = udp.createSocket({type: 'udp4', reusePort: false});
      const sock = socket;

      sock.on('error', (error: unknown) => {
        console.warn(`[SWEEPER][WIFI][ONVIF] socket error: ${error instanceof Error ? error.message : String(error)}`);
        finish();
      });

      sock.on('message', (msg: unknown, rinfo: {address?: string} | undefined) => {
        if (finished || received >= ONVIF_CONFIG.maxResponses) return;
        received += 1;
        const sender = typeof rinfo?.address === 'string' ? rinfo.address.replace(/^::ffff:/, '') : '';
        for (const item of parseProbeMatches(toText(msg), sender)) {
          if (options.localIPv4 && !sameSubnet24(item.ip, options.localIPv4)) continue;
          const existing = found.get(item.ip);
          if (!existing || (!existing.videoDevice && item.videoDevice)) found.set(item.ip, item);
        }
      });

      sock.bind(0, undefined, () => {
        if (finished) return;
        try {
          sock.addMembership?.(ONVIF_CONFIG.multicastAddress);
        } catch {}

        const probe = buildProbe();
        let sends = 0;
        const send = () => {
          if (finished || sends >= ONVIF_CONFIG.maxSends || options.isCancelled?.()) return;
          sends += 1;
          try {
            sock.send(probe, 0, probe.length, ONVIF_CONFIG.port, ONVIF_CONFIG.multicastAddress, err => {
              if (err) {
                console.warn(`[SWEEPER][WIFI][ONVIF] probe send failed: ${String((err as Error)?.message ?? err)}`);
              }
            });
          } catch (error) {
            console.warn(`[SWEEPER][WIFI][ONVIF] probe send failed: ${error instanceof Error ? error.message : String(error)}`);
          }
        };

        send();
        if (ONVIF_CONFIG.maxSends > 1) {
          timers.push(setTimeout(send, Math.min(ONVIF_CONFIG.secondSendDelayMs, listenMs / 2)));
        }
      });

      timers.push(setTimeout(finish, listenMs));
      // Hard stop in case 'listening' never fires.
      timers.push(setTimeout(finish, listenMs + 2000));
    } catch (error) {
      console.warn(`[SWEEPER][WIFI][ONVIF] unavailable: ${error instanceof Error ? error.message : String(error)}`);
      finish();
    }
  });
}

// ------------------------------------------------- Identity and result card

export type OnvifDetails = {
  /** Name scope (URL-decoded), if advertised. */
  name?: string;
  /** Hardware/model scope (URL-decoded), if advertised. */
  model?: string;
  manufacturer?: string;
  location?: string;
  /** Device-service port from XAddrs (80 for http, 443 for https when absent). */
  port?: number;
  /** true = https device service. */
  https?: boolean;
  /** Readable device kinds from /type/ scopes, e.g. "video encoder". */
  kinds: string[];
};

// Camera/NVR brands commonly seen in ONVIF name scopes. Matching is only used
// to fill the "Manufacturer" line; it never changes scoring.
const ONVIF_MANUFACTURERS: Array<[RegExp, string]> = [
  [/hikvision|hik\b/i, 'Hikvision'],
  [/dahua/i, 'Dahua'],
  [/reolink/i, 'Reolink'],
  [/amcrest/i, 'Amcrest'],
  [/axis/i, 'Axis'],
  [/foscam/i, 'Foscam'],
  [/ezviz/i, 'EZVIZ'],
  [/uniview|unv\b/i, 'Uniview'],
  [/hanwha|samsung/i, 'Hanwha/Samsung'],
  [/vivotek/i, 'Vivotek'],
  [/tp-?link|tapo/i, 'TP-Link'],
  [/wyze/i, 'Wyze'],
  [/eufy|anker/i, 'Eufy'],
  [/imou/i, 'Imou'],
  [/lorex/i, 'Lorex'],
  [/annke/i, 'Annke'],
  [/tiandy/i, 'Tiandy'],
  [/xmeye|xiongmai/i, 'Xiongmai'],
];

function cleanText(value: string | undefined): string | undefined {
  if (!value) return undefined;
  // Drop control characters and collapse whitespace; cap length.
  const cleaned = Array.from(value)
    .map(ch => {
      const code = ch.charCodeAt(0);
      return code < 32 || code === 127 ? ' ' : ch;
    })
    .join('')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned ? cleaned.slice(0, 120) : undefined;
}

/** Extracts IP, port and scheme from one XAddrs URL (IPv4 hosts only). */
export function parseXAddr(addr: string): {ip: string; port: number; https: boolean} | null {
  const m = String(addr || '').match(/^(https?):\/\/(\d{1,3}(?:\.\d{1,3}){3})(?::(\d{1,5}))?(?:[/?#]|$)/i);
  if (!m || !IPV4.test(m[2])) return null;
  const https = m[1].toLowerCase() === 'https';
  const port = m[3] ? Number(m[3]) : https ? 443 : 80;
  if (!Number.isInteger(port) || port < 1 || port > 65535) return null;
  return {ip: m[2], port, https};
}

export function deriveOnvifDetails(xaddrs: string[], scopes: string[]): OnvifDetails {
  const name = cleanText(scopeValue(scopes, 'name'));
  const model = cleanText(scopeValue(scopes, 'hardware'));
  const location = cleanText(scopeValue(scopes, 'location'));
  const kinds = scopes
    .filter(s => s.toLowerCase().startsWith('onvif://www.onvif.org/type/'))
    .map(s => cleanText(scopeValue([s], 'type'))?.replace(/_/g, ' '))
    .filter((s): s is string => Boolean(s))
    .slice(0, 8);

  let manufacturer: string | undefined;
  for (const text of [name, model]) {
    if (!text) continue;
    const hit = ONVIF_MANUFACTURERS.find(([pattern]) => pattern.test(text));
    if (hit) {
      manufacturer = hit[1];
      break;
    }
  }
  // Hikvision hardware codes such as DS-2CD... identify the maker even when
  // the name scope does not.
  if (!manufacturer && model && /^DS-\d/i.test(model)) manufacturer = 'Hikvision';

  let endpoint: ReturnType<typeof parseXAddr> = null;
  for (const addr of xaddrs) {
    endpoint = parseXAddr(addr);
    if (endpoint) break;
  }

  return {
    name,
    model,
    manufacturer,
    location,
    port: endpoint?.port,
    https: endpoint?.https,
    kinds,
  };
}

export function isPrivateLanIpv4(ip: string): boolean {
  if (!IPV4.test(ip)) return false;
  const [a, b] = ip.split('.').map(Number);
  return a === 10 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31);
}

export function sameLanSubnet24(a: string, b: string): boolean {
  return sameSubnet24(a, b);
}

export type OnvifCardInput = {
  ip: string;
  videoDevice: boolean;
  details?: OnvifDetails;
  /** The phone's own LAN IPv4; the browser action needs the same /24. */
  localIPv4?: string | null;
  /** A confirmed RTSP stream answer (e.g. port 554) from the Wi-Fi fingerprint. */
  rtsp?: {port: number} | null;
  /** A port that answered HTTP, used for the browser action when ONVIF gave none. */
  httpPort?: number | null;
  /** Unicast ONVIF GetDeviceInformation answer, if the device gave one. */
  deviceInfo?: OnvifDeviceInfo | null;
};

export type OnvifCard = {
  /** Small caps label above the title, e.g. "NETWORK CAMERA". */
  label: string;
  title: string;
  nameModel: string;
  manufacturer: string;
  firmware: string;
  ip: string;
  port: string;
  /** RTSP stream port when known, otherwise "Unknown". */
  streamPort: string;
  location: string;
  summary: string;
  /** http(s)://ip[:port] when safe to open, otherwise null (button hidden). */
  browserUrl: string | null;
};

function validPort(port: number | null | undefined): number | null {
  return typeof port === 'number' && Number.isInteger(port) && port > 0 && port < 65536
    ? port
    : null;
}

/**
 * Builds the plain-language network camera card for ONVIF and/or RTSP-confirmed
 * devices. Missing fields read "Unknown".
 */
export function buildOnvifCard(input: OnvifCardInput): OnvifCard {
  const d = input.details ?? {kinds: []};
  const info = input.deviceInfo ?? null;
  const rtspPort = validPort(input.rtsp?.port);
  const ip = IPV4.test(input.ip) ? input.ip : 'Unknown';
  const camera = input.videoDevice || rtspPort != null;
  const onvifPort = validPort(d.port);
  const webPort = onvifPort ?? validPort(input.httpPort) ?? validPort(info?.port);
  const scheme = onvifPort && d.https ? 'https' : 'http';
  const host = webPort && !((scheme === 'http' && webPort === 80) || (scheme === 'https' && webPort === 443))
    ? `${ip}:${webPort}`
    : ip;

  const model = d.model ?? info?.model;
  const nameModel =
    [d.name, model && model !== d.name ? model : undefined].filter(Boolean).join(' · ') || 'Unknown';

  const kind = input.videoDevice
    ? d.kinds.some(k => /recorder|nvr|dvr/i.test(k)) && !d.kinds.some(k => /encoder/i.test(k))
      ? 'a network video recorder (ONVIF)'
      : 'a network camera or video device (ONVIF)'
    : 'an ONVIF network device';

  const canOpen =
    webPort != null &&
    ip !== 'Unknown' &&
    isPrivateLanIpv4(ip) &&
    Boolean(input.localIPv4) &&
    isPrivateLanIpv4(String(input.localIPv4)) &&
    sameSubnet24(ip, String(input.localIPv4));

  const browserUrl = canOpen ? `${scheme}://${host}` : null;

  let summary: string;
  if (!input.details && !input.videoDevice && rtspPort != null) {
    const where = ip === 'Unknown' ? '' : ` at ${ip}`;
    const stream = ip === 'Unknown' ? '' : ` at rtsp://${ip}:${rtspPort}`;
    summary =
      `This device answered as a live video stream (RTSP)${where} on port ${rtspPort}, which is what network cameras do.` +
      (browserUrl
        ? ` You can open its web page at ${browserUrl}, or view the stream in VLC${stream} if you have the login.`
        : ` You can view the stream in VLC${stream} if you have the login.`) +
      ' This is not proof of a hidden camera.';
  } else {
    const where = ip === 'Unknown' ? '' : ` at ${ip}${onvifPort && onvifPort !== 80 && onvifPort !== 443 ? ` (device-service port ${onvifPort})` : ''}`;
    summary =
      `This looks like ${kind}${where}.` +
      (browserUrl
        ? ` You can open its web page at ${browserUrl}, or view its stream in VLC over RTSP if you have the login credentials.`
        : ' Its web page can only be opened from the same local network.') +
      ' This is not proof of a hidden camera.';
  }

  const shownPort = onvifPort ?? rtspPort;
  return {
    label: camera ? 'NETWORK CAMERA' : 'NETWORK DEVICE',
    title: camera ? 'Network camera' : 'Network device',
    nameModel,
    manufacturer: d.manufacturer ?? info?.manufacturer ?? 'Unknown',
    firmware: info?.firmware ?? 'Unknown',
    ip,
    port: shownPort ? String(shownPort) : 'Unknown',
    streamPort: rtspPort ? String(rtspPort) : 'Unknown',
    location: d.location ?? 'Unknown',
    summary,
    browserUrl,
  };
}

// ---------------------------------------------------------------------------
// Optional unicast ONVIF GetDeviceInformation (no credentials, short timeout).
// Many cameras require a login for this call; then the card keeps "Unknown".
// ---------------------------------------------------------------------------

export type OnvifDeviceInfo = {
  manufacturer?: string;
  model?: string;
  firmware?: string;
  /** HTTP port that answered. */
  port: number;
};

export const DEVICE_INFO_CONFIG = {
  // 554 is included because some cameras answer ONVIF device service on the
  // RTSP port when multicast WS-Discovery misses them (for example 192.168.1.226).
  ports: [80, 8000, 8080, 8899, 554],
  timeoutMs: 1500,
  /** At most this many ports are tried per device. */
  maxAttempts: 6,
  maxChars: 65536,
};

export function buildGetDeviceInformation(): string {
  return (
    '<?xml version="1.0" encoding="UTF-8"?>' +
    '<s:Envelope xmlns:s="http://www.w3.org/2003/05/soap-envelope" xmlns:tds="http://www.onvif.org/ver10/device/wsdl">' +
    '<s:Body><tds:GetDeviceInformation/></s:Body></s:Envelope>'
  );
}

function xmlField(xml: string, tag: string): string | undefined {
  const match = new RegExp(
    `<(?:[\\w-]+:)?${tag}>([^<]{1,120})</(?:[\\w-]+:)?${tag}>`,
  ).exec(xml);
  const value = match ? match[1].trim() : '';
  return value || undefined;
}

export function parseDeviceInformation(xml: string, port: number): OnvifDeviceInfo | null {
  if (!/GetDeviceInformationResponse/.test(xml)) return null;
  const manufacturer = xmlField(xml, 'Manufacturer');
  const model = xmlField(xml, 'Model');
  const firmware = xmlField(xml, 'FirmwareVersion');
  if (!manufacturer && !model && !firmware) return null;
  return {manufacturer, model, firmware, port};
}

export type FetchLike = (
  url: string,
  init: {
    method: string;
    headers: Record<string, string>;
    body: string;
    credentials?: 'omit';
    signal?: AbortSignal;
  },
) => Promise<{ok: boolean; status: number; text: () => Promise<string>}>;

/**
 * Asks one device for its manufacturer/model/firmware over plain HTTP SOAP.
 * Private LAN addresses only, no credentials, bounded ports and timeouts.
 */
export async function fetchOnvifDeviceInfo(
  ip: string,
  options: {ports?: number[]; timeoutMs?: number; fetchImpl?: FetchLike} = {},
): Promise<OnvifDeviceInfo | null> {
  if (!IPV4.test(ip) || !isPrivateLanIpv4(ip)) return null;
  const doFetch = options.fetchImpl ?? (fetch as unknown as FetchLike);
  const timeoutMs = options.timeoutMs ?? DEVICE_INFO_CONFIG.timeoutMs;
  const ports = Array.from(new Set(options.ports ?? DEVICE_INFO_CONFIG.ports))
    .filter(port => validPort(port) != null)
    .slice(0, DEVICE_INFO_CONFIG.maxAttempts);

  for (const port of ports) {
    const controller =
      typeof AbortController !== 'undefined' ? new AbortController() : null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          controller?.abort();
          reject(new Error('timeout'));
        }, timeoutMs);
      });
      const response = await Promise.race([
        doFetch(`http://${ip}${port === 80 ? '' : `:${port}`}/onvif/device_service`, {
          method: 'POST',
          headers: {'Content-Type': 'application/soap+xml; charset=utf-8'},
          body: buildGetDeviceInformation(),
          credentials: 'omit',
          signal: controller?.signal,
        }),
        timeout,
      ]);
      if (!response.ok) continue;
      const text = (await Promise.race([response.text(), timeout])).slice(
        0,
        DEVICE_INFO_CONFIG.maxChars,
      );
      const info = parseDeviceInformation(text, port);
      if (info) return info;
    } catch {
      // Closed port, login required or timeout: try the next port.
    } finally {
      if (timer) clearTimeout(timer);
    }
  }
  return null;
}
