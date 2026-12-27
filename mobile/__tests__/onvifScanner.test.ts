// Copyright (c) 2026 Sumtoshi. All rights reserved. This code is not to be distributed.
import {
  ONVIF_CONFIG,
  buildProbe,
  discoverOnvif,
  parseProbeMatches,
  buildOnvifCard,
  buildGetDeviceInformation,
  fetchOnvifDeviceInfo,
  parseDeviceInformation,
  deriveOnvifDetails,
  parseXAddr,
} from '../src/services/onvifScanner';

const reply = (ip: string) =>
  '<?xml version="1.0"?><SOAP-ENV:Envelope xmlns:SOAP-ENV="http://www.w3.org/2003/05/soap-envelope"' +
  ' xmlns:wsdd="http://schemas.xmlsoap.org/ws/2005/04/discovery" xmlns:dn="http://www.onvif.org/ver10/network/wsdl">' +
  '<SOAP-ENV:Body><wsdd:ProbeMatches><wsdd:ProbeMatch>' +
  '<wsdd:Types>dn:NetworkVideoTransmitter tds:Device</wsdd:Types>' +
  '<wsdd:Scopes>onvif://www.onvif.org/type/video_encoder onvif://www.onvif.org/name/Front%20Door onvif://www.onvif.org/hardware/IPC-123</wsdd:Scopes>' +
  `<wsdd:XAddrs>http://${ip}/onvif/device_service</wsdd:XAddrs>` +
  '</wsdd:ProbeMatch></wsdd:ProbeMatches></SOAP-ENV:Body></SOAP-ENV:Envelope>';

type Handler = (...args: any[]) => void;

function fakeUdp(opts: {failBind?: boolean; replyFrom?: string; replyXml?: string} = {}) {
  const sent: Array<{port: number; address: string; msg: string}> = [];
  let closed = 0;
  const handlers: Record<string, Handler[]> = {};
  const socket = {
    on(event: string, fn: Handler) {
      (handlers[event] ||= []).push(fn);
    },
    bind(_port: number, _addr: string | undefined, cb?: () => void) {
      setTimeout(() => {
        if (opts.failBind) (handlers.error || []).forEach(h => h(new Error('bind failed')));
        else cb?.();
      }, 0);
    },
    send(msg: string, _o: number, _l: number, port: number, address: string, cb?: (e?: unknown) => void) {
      sent.push({port, address, msg});
      cb?.();
      if (opts.replyFrom) {
        setTimeout(() => {
          (handlers.message || []).forEach(h =>
            h(opts.replyXml ?? reply(opts.replyFrom!), {address: opts.replyFrom}),
          );
        }, 5);
      }
    },
    addMembership() {},
    close() {
      closed += 1;
    },
  };
  return {
    sent,
    closedCount: () => closed,
    module: {createSocket: () => socket},
  };
}

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

describe('buildProbe', () => {
  it('is a WS-Discovery Probe for NetworkVideoTransmitter', () => {
    const probe = buildProbe('uuid:test');
    expect(probe).toContain('<a:Action>http://schemas.xmlsoap.org/ws/2005/04/discovery/Probe</a:Action>');
    expect(probe).toContain('<d:Types>dn:NetworkVideoTransmitter</d:Types>');
    expect(probe).toContain('<a:MessageID>uuid:test</a:MessageID>');
  });
});

describe('parseProbeMatches', () => {
  it('extracts XAddrs, Scopes, Types, name and hardware', () => {
    const [item] = parseProbeMatches(reply('192.168.1.50'), '192.168.1.50');
    expect(item.ip).toBe('192.168.1.50');
    expect(item.videoDevice).toBe(true);
    expect(item.name).toBe('Front Door');
    expect(item.hardware).toBe('IPC-123');
    expect(item.xaddrs).toEqual(['http://192.168.1.50/onvif/device_service']);
  });

  it('falls back to the sender address and ignores non-ProbeMatch or unsafe XML', () => {
    const xml = reply('x').replace('http://x/onvif/device_service', 'http://[fe80::1]/onvif/device_service');
    expect(parseProbeMatches(xml, '192.168.1.77')[0].ip).toBe('192.168.1.77');
    expect(parseProbeMatches('<hello/>', '192.168.1.1')).toEqual([]);
    expect(parseProbeMatches('<!DOCTYPE x><ProbeMatch/>', '192.168.1.1')).toEqual([]);
  });

  it('bounds oversized messages without throwing', () => {
    const big = reply('192.168.1.9') + 'x'.repeat(ONVIF_CONFIG.maxMessageBytes * 2);
    expect(parseProbeMatches(big, '192.168.1.9')).toHaveLength(1);
  });
});

describe('discoverOnvif', () => {
  it('sends at most 2 multicast probes to 239.255.255.250:3702 and closes the socket', async () => {
    const udp = fakeUdp();
    const p = discoverOnvif({loadUdp: () => udp.module});
    await jest.advanceTimersByTimeAsync(6000);
    await expect(p).resolves.toEqual([]);
    expect(udp.sent.length).toBe(ONVIF_CONFIG.maxSends);
    expect(udp.sent.length).toBeLessThanOrEqual(2);
    for (const s of udp.sent) {
      expect(s.address).toBe('239.255.255.250');
      expect(s.port).toBe(3702);
    }
    expect(udp.closedCount()).toBe(1);
  });

  it('collects replies on the local subnet and drops others', async () => {
    const udp = fakeUdp({replyFrom: '192.168.1.50'});
    const p = discoverOnvif({loadUdp: () => udp.module, localIPv4: '192.168.1.10'});
    await jest.advanceTimersByTimeAsync(6000);
    const found = await p;
    expect(found.map(f => f.ip)).toEqual(['192.168.1.50']);

    const other = fakeUdp({replyFrom: '10.9.9.9'});
    const p2 = discoverOnvif({loadUdp: () => other.module, localIPv4: '192.168.1.10'});
    await jest.advanceTimersByTimeAsync(6000);
    await expect(p2).resolves.toEqual([]);
  });

  it('returns [] when the UDP module is missing', async () => {
    const p = discoverOnvif({
      loadUdp: () => {
        throw new Error("Cannot find module 'react-native-udp'");
      },
    });
    await jest.advanceTimersByTimeAsync(100);
    await expect(p).resolves.toEqual([]);
  });

  it('returns [] and closes when the socket errors', async () => {
    const udp = fakeUdp({failBind: true});
    const p = discoverOnvif({loadUdp: () => udp.module});
    await jest.advanceTimersByTimeAsync(6000);
    await expect(p).resolves.toEqual([]);
    expect(udp.sent).toHaveLength(0);
    expect(udp.closedCount()).toBe(1);
  });

  it('does nothing when the scan is cancelled', async () => {
    const udp = fakeUdp();
    const p = discoverOnvif({loadUdp: () => udp.module, isCancelled: () => true});
    await jest.advanceTimersByTimeAsync(6000);
    await expect(p).resolves.toEqual([]);
    expect(udp.sent).toHaveLength(0);
  });
});

describe('XAddrs and scope parsing', () => {
  it('extracts IP, port and scheme from XAddrs', () => {
    expect(parseXAddr('http://192.168.1.23/onvif/device_service')).toEqual({ip: '192.168.1.23', port: 80, https: false});
    expect(parseXAddr('http://192.168.1.23:8080/onvif/device_service')).toEqual({ip: '192.168.1.23', port: 8080, https: false});
    expect(parseXAddr('https://192.168.1.23/onvif/device_service')).toEqual({ip: '192.168.1.23', port: 443, https: true});
    expect(parseXAddr('http://camera.local/onvif/device_service')).toBeNull();
    expect(parseXAddr('http://192.168.1.23:99999/x')).toBeNull();
  });

  it('URL-decodes name, hardware and location scopes', () => {
    const d = deriveOnvifDetails(
      ['http://192.168.1.23:8000/onvif/device_service'],
      [
        'onvif://www.onvif.org/name/HIKVISION%20Front%20Door',
        'onvif://www.onvif.org/hardware/DS-2CD2042WD-I',
        'onvif://www.onvif.org/location/Living%20Room',
        'onvif://www.onvif.org/type/video_encoder',
      ],
    );
    expect(d.name).toBe('HIKVISION Front Door');
    expect(d.model).toBe('DS-2CD2042WD-I');
    expect(d.manufacturer).toBe('Hikvision');
    expect(d.location).toBe('Living Room');
    expect(d.kinds).toEqual(['video encoder']);
    expect(d.port).toBe(8000);
  });

  it('leaves missing fields undefined and survives bad percent-encoding', () => {
    const d = deriveOnvifDetails([], ['onvif://www.onvif.org/name/Bad%E0%A4%A']);
    expect(d.model).toBeUndefined();
    expect(d.manufacturer).toBeUndefined();
    expect(d.port).toBeUndefined();
    expect(d.name).toBe('Bad%E0%A4%A');
    expect(deriveOnvifDetails([], []).name).toBeUndefined();
  });

  it('attaches details to parsed ProbeMatches and tolerates malformed XML', () => {
    const xml = reply('192.168.1.50').replace(
      'http://192.168.1.50/onvif/device_service',
      'http://192.168.1.50:8080/onvif/device_service',
    );
    const [item] = parseProbeMatches(xml, '192.168.1.50');
    expect(item.details?.port).toBe(8080);
    expect(item.details?.name).toBe('Front Door');
    expect(parseProbeMatches('<ProbeMatch><wsdd:XAddrs>http://1.2.3', '192.168.1.5')).toEqual([]);
    expect(parseProbeMatches('<<<>>> not xml ProbeMatch', '192.168.1.5')).toEqual([]);
  });
});

describe('buildOnvifCard', () => {
  const details = {
    name: 'HIKVISION',
    model: 'DS-2CD2042WD-I',
    manufacturer: 'Hikvision',
    port: 80,
    kinds: ['video encoder'],
  };

  it('builds a plain-language summary and browser URL on the same /24', () => {
    const card = buildOnvifCard({ip: '192.168.1.23', videoDevice: true, details, localIPv4: '192.168.1.10'});
    expect(card.nameModel).toBe('HIKVISION · DS-2CD2042WD-I');
    expect(card.manufacturer).toBe('Hikvision');
    expect(card.port).toBe('80');
    expect(card.browserUrl).toBe('http://192.168.1.23');
    expect(card.summary).toBe(
      'This looks like a network camera or video device (ONVIF) at 192.168.1.23. You can open its web page at http://192.168.1.23, or view its stream in VLC over RTSP if you have the login credentials. This is not proof of a hidden camera.',
    );
  });

  it('includes a non-default port in the URL', () => {
    const card = buildOnvifCard({
      ip: '192.168.1.23',
      videoDevice: true,
      details: {...details, port: 8080},
      localIPv4: '192.168.1.10',
    });
    expect(card.browserUrl).toBe('http://192.168.1.23:8080');
  });

  it('hides the browser action off-subnet, on public IPs, or when the phone IP is unknown', () => {
    expect(buildOnvifCard({ip: '192.168.2.23', videoDevice: true, details, localIPv4: '192.168.1.10'}).browserUrl).toBeNull();
    expect(buildOnvifCard({ip: '8.8.8.8', videoDevice: true, details, localIPv4: '8.8.8.1'}).browserUrl).toBeNull();
    expect(buildOnvifCard({ip: '192.168.1.23', videoDevice: true, details, localIPv4: null}).browserUrl).toBeNull();
  });

  it('shows Unknown for missing fields', () => {
    const card = buildOnvifCard({ip: '192.168.1.23', videoDevice: true, localIPv4: '192.168.1.10'});
    expect(card.nameModel).toBe('Unknown');
    expect(card.manufacturer).toBe('Unknown');
    expect(card.port).toBe('Unknown');
    expect(card.location).toBe('Unknown');
  });
});

describe('network camera card for RTSP-confirmed devices', () => {
  it('shows IP, RTSP port, Unknown fields and a plain summary', () => {
    const card = buildOnvifCard({
      ip: '192.168.1.226',
      videoDevice: false,
      rtsp: {port: 554},
      localIPv4: '192.168.1.10',
    });
    expect(card.label).toBe('NETWORK CAMERA');
    expect(card.title).toBe('Network camera');
    expect(card.ip).toBe('192.168.1.226');
    expect(card.port).toBe('554');
    expect(card.streamPort).toBe('554');
    expect(card.nameModel).toBe('Unknown');
    expect(card.manufacturer).toBe('Unknown');
    expect(card.firmware).toBe('Unknown');
    expect(card.browserUrl).toBeNull();
    expect(card.summary).toBe(
      'This device answered as a live video stream (RTSP) at 192.168.1.226 on port 554, which is what network cameras do. You can view the stream in VLC at rtsp://192.168.1.226:554 if you have the login. This is not proof of a hidden camera.',
    );
  });

  it('offers the web page when an HTTP port answered on the same /24', () => {
    const card = buildOnvifCard({
      ip: '192.168.1.226',
      videoDevice: false,
      rtsp: {port: 554},
      httpPort: 8080,
      localIPv4: '192.168.1.10',
    });
    expect(card.browserUrl).toBe('http://192.168.1.226:8080');
    expect(card.summary).toContain('You can open its web page at http://192.168.1.226:8080');
  });

  it('fills manufacturer, model and firmware from GetDeviceInformation', () => {
    const card = buildOnvifCard({
      ip: '192.168.1.226',
      videoDevice: false,
      rtsp: {port: 554},
      deviceInfo: {manufacturer: 'Reolink', model: 'RLC-510A', firmware: 'v3.0.0', port: 80},
      localIPv4: '192.168.1.10',
    });
    expect(card.manufacturer).toBe('Reolink');
    expect(card.nameModel).toBe('RLC-510A');
    expect(card.firmware).toBe('v3.0.0');
    expect(card.browserUrl).toBe('http://192.168.1.226');
  });

  it('retitles ONVIF devices as a network camera', () => {
    const card = buildOnvifCard({ip: '192.168.1.23', videoDevice: true, localIPv4: '192.168.1.10'});
    expect(card.label).toBe('NETWORK CAMERA');
    expect(card.title).toBe('Network camera');
  });
});

describe('GetDeviceInformation', () => {
  const response =
    '<?xml version="1.0"?><env:Envelope xmlns:env="http://www.w3.org/2003/05/soap-envelope" xmlns:tds="http://www.onvif.org/ver10/device/wsdl"><env:Body><tds:GetDeviceInformationResponse><tds:Manufacturer>Hikvision</tds:Manufacturer><tds:Model>DS-2CD2042WD-I</tds:Model><tds:FirmwareVersion>V5.4.5</tds:FirmwareVersion><tds:SerialNumber>X</tds:SerialNumber></tds:GetDeviceInformationResponse></env:Body></env:Envelope>';

  it('builds a credential-free SOAP request and parses the answer', () => {
    expect(buildGetDeviceInformation()).toContain('<tds:GetDeviceInformation/>');
    expect(buildGetDeviceInformation()).not.toMatch(/Security|Password|Username/);
    expect(parseDeviceInformation(response, 80)).toEqual({
      manufacturer: 'Hikvision',
      model: 'DS-2CD2042WD-I',
      firmware: 'V5.4.5',
      port: 80,
    });
    expect(parseDeviceInformation('<html>401</html>', 80)).toBeNull();
  });

  it('tries a bounded list of ports, skips failures and never asks public IPs', async () => {
    const calls: string[] = [];
    const fetchImpl = async (url: string, init: {credentials?: string}) => {
      calls.push(url);
      expect(init.credentials).toBe('omit');
      if (url.includes(':8000')) return {ok: true, status: 200, text: async () => response};
      if (url.includes(':8080')) throw new Error('should stop before 8080');
      return {ok: false, status: 401, text: async () => 'Unauthorized'};
    };
    const info = await fetchOnvifDeviceInfo('192.168.1.226', {fetchImpl, timeoutMs: 200});
    expect(info?.port).toBe(8000);
    expect(calls).toEqual([
      'http://192.168.1.226/onvif/device_service',
      'http://192.168.1.226:8000/onvif/device_service',
    ]);
    expect(await fetchOnvifDeviceInfo('8.8.8.8', {fetchImpl})).toBeNull();
    expect(calls).toHaveLength(2);
  });

  it('times out slow devices', async () => {
    const fetchImpl = () => new Promise<never>(() => {});
    const pending = fetchOnvifDeviceInfo('192.168.1.226', {fetchImpl, timeoutMs: 20, ports: [80]});
    await jest.advanceTimersByTimeAsync(50);
    expect(await pending).toBeNull();
  });
});

