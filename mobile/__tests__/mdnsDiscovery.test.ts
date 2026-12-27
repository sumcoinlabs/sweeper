// Copyright (c) 2026 Sumtoshi. All rights reserved. This code is not to be distributed.
import {
  buildMdnsQuery,
  collectServiceInstances,
  parseDnsMessage,
  parseTxtStrings,
} from '../src/services/mdnsRecords';
import {
  classifyMdnsDevice,
  classifyMdnsService,
  homeKitInfo,
} from '../src/services/mdnsClassification';
import {
  getLastMdnsMulticastReport,
  scanMdnsMulticast,
} from '../src/services/mdnsMulticastScanner';
import { classifyNetworkConfidence } from '../src/services/cameraClassification';
import type { NetworkDevice } from '../src/types';

// ---------------------------------------------------------------- wire helpers

function name(n: string): number[] {
  const out: number[] = [];
  for (const label of n.replace(/\.$/, '').split('.')) {
    out.push(label.length, ...Array.from(label).map(c => c.charCodeAt(0)));
  }
  out.push(0);
  return out;
}

function u16(v: number): number[] {
  return [(v >> 8) & 0xff, v & 0xff];
}

function u32(v: number): number[] {
  return [(v >>> 24) & 0xff, (v >> 16) & 0xff, (v >> 8) & 0xff, v & 0xff];
}

type Rec = {
  owner: number[] | string;
  type: number;
  rdata: number[];
  flush?: boolean;
};

function ptr(owner: string, target: string): Rec {
  return { owner, type: 12, rdata: name(target) };
}
function srv(
  owner: string | number[],
  port: number,
  target: number[] | string,
): Rec {
  return {
    owner,
    type: 33,
    rdata: [
      ...u16(0),
      ...u16(0),
      ...u16(port),
      ...(typeof target === 'string' ? name(target) : target),
    ],
    flush: true,
  };
}
function txt(owner: string, strings: string[]): Rec {
  const rdata: number[] = [];
  for (const s of strings)
    rdata.push(s.length, ...Array.from(s).map(c => c.charCodeAt(0)));
  return { owner, type: 16, rdata, flush: true };
}
function a(owner: string, ip: string): Rec {
  return { owner, type: 1, rdata: ip.split('.').map(Number), flush: true };
}

function message(
  records: Rec[],
  opts: { response?: boolean; additional?: Rec[] } = {},
): Uint8Array {
  const additional = opts.additional || [];
  const header = [
    0,
    0,
    ...u16(opts.response === false ? 0 : 0x8400),
    0,
    0,
    ...u16(records.length),
    0,
    0,
    ...u16(additional.length),
  ];
  const body: number[] = [];
  for (const r of [...records, ...additional]) {
    body.push(...(typeof r.owner === 'string' ? name(r.owner) : r.owner));
    body.push(...u16(r.type), ...u16(r.flush ? 0x8001 : 0x0001), ...u32(120));
    body.push(...u16(r.rdata.length), ...r.rdata);
  }
  return Uint8Array.from([...header, ...body]);
}

/** Compression pointer to absolute offset. */
function pointer(offset: number): number[] {
  return [0xc0 | (offset >> 8), offset & 0xff];
}

function hapAnnouncement(
  instance: string,
  txtStrings: string[],
  ip = '192.168.1.77',
  host = 'cam-host.local',
): Uint8Array {
  const full = `${instance}._hap._tcp.local`;
  return message([ptr('_hap._tcp.local', full)], {
    additional: [srv(full, 80, host), txt(full, txtStrings), a(host, ip)],
  });
}

function device(partial: Partial<NetworkDevice>): NetworkDevice {
  return {
    ip: '192.168.1.77',
    openPorts: [],
    suspicionScore: 0,
    reasons: [],
    ...partial,
  };
}

// ---------------------------------------------------------------- parser

describe('mDNS / DNS-SD message parsing', () => {
  it('decodes PTR, SRV, TXT and A records and joins them into a service instance', () => {
    const packet = hapAnnouncement('Front Door', [
      'c#=2',
      'ci=18',
      'md=Doorbell X',
      'sf=0',
      'ff',
    ]);
    const parsed = parseDnsMessage(packet);
    expect(parsed).not.toBeNull();
    expect(parsed!.isResponse).toBe(true);
    expect(parsed!.answers).toHaveLength(1);
    expect(parsed!.answers[0].type).toBe(12);
    expect(parsed!.answers[0].target).toBe('Front Door._hap._tcp.local');
    const srvRecord = parsed!.additionals.find(r => r.type === 33)!;
    expect(srvRecord.srv).toEqual({
      priority: 0,
      weight: 0,
      port: 80,
      target: 'cam-host.local',
    });
    expect(srvRecord.cacheFlush).toBe(true);

    const instances = collectServiceInstances([parsed]);
    expect(instances).toHaveLength(1);
    expect(instances[0]).toMatchObject({
      serviceType: '_hap._tcp',
      protocol: 'tcp',
      name: 'Front Door',
      hostname: 'cam-host.local',
      port: 80,
      addresses: ['192.168.1.77'],
    });
    expect(instances[0].txt).toEqual({
      'c#': '2',
      ci: '18',
      md: 'Doorbell X',
      sf: '0',
      ff: '',
    });
  });

  it('follows DNS compression pointers', () => {
    // Answer owner "_hap._tcp.local" starts at offset 12.
    const owner = '_rtsp._tcp.local';
    const instance = 'Lobby Cam._rtsp._tcp.local';
    const packet = message([ptr(owner, instance)], {
      additional: [
        // SRV owner = "Lobby Cam" + pointer to "_rtsp._tcp.local" inside the PTR rdata.
        srv(
          [
            ...name('Lobby Cam').slice(0, -1),
            ...pointer(
              12 + name(owner).length + 10 + name('Lobby Cam').length - 1,
            ),
          ],
          554,
          'lobby.local',
        ),
      ],
    });
    const parsed = parseDnsMessage(packet);
    expect(parsed).not.toBeNull();
    const srvRecord = parsed!.additionals[0];
    expect(srvRecord.name).toBe('Lobby Cam._rtsp._tcp.local');
    const instances = collectServiceInstances([parsed]);
    expect(instances[0]).toMatchObject({
      serviceType: '_rtsp._tcp',
      port: 554,
      hostname: 'lobby.local',
    });
  });

  it('parses TXT keys case-insensitively and keeps the first duplicate', () => {
    expect(parseTxtStrings(['CI=17', 'ci=5', 'Flag', ''])).toEqual({
      ci: '17',
      flag: '',
    });
  });

  it('returns null for truncated, empty or looping packets without throwing', () => {
    const good = hapAnnouncement('Front Door', ['ci=17']);
    expect(parseDnsMessage(new Uint8Array())).toBeNull();
    expect(parseDnsMessage(null)).toBeNull();
    expect(parseDnsMessage(good.subarray(0, 8))).toBeNull();
    expect(parseDnsMessage(good.subarray(0, good.length - 5))).toBeNull();
    // Pointer to itself at offset 12.
    const loop = Uint8Array.from([
      0, 0, 0x84, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0xc0, 12, 0, 12, 0, 1, 0, 0, 0,
      120, 0, 0,
    ]);
    expect(parseDnsMessage(loop)).toBeNull();
    // Header claims more answers than present.
    const lying = Uint8Array.from([0, 0, 0x84, 0, 0, 0, 0, 3, 0, 0, 0, 0]);
    expect(parseDnsMessage(lying)).toBeNull();
  });

  it('ignores the DNS-SD meta-query PTR as a service instance', () => {
    const parsed = parseDnsMessage(
      message([ptr('_services._dns-sd._udp.local', '_hap._tcp.local')]),
    );
    expect(collectServiceInstances([parsed])).toEqual([]);
  });

  it('builds a parseable PTR query for each requested service type', () => {
    const query = buildMdnsQuery([
      '_hap._tcp',
      '_airplay._tcp.local.',
      '_hap._tcp',
    ]);
    const parsed = parseDnsMessage(query);
    expect(parsed).not.toBeNull();
    expect(parsed!.isResponse).toBe(false);
    expect(parsed!.questions.map(q => [q.name, q.type])).toEqual([
      ['_hap._tcp.local', 12],
      ['_airplay._tcp.local', 12],
    ]);
  });
});

// ---------------------------------------------------------------- classification

describe('DNS-SD service classification (strict tiers)', () => {
  it.each([
    ['17', 'IP camera'],
    ['18', 'video doorbell'],
  ])('HomeKit ci=%s (%s) is a confirmed camera service', ci => {
    const result = classifyMdnsService({
      type: '_hap._tcp',
      name: 'Porch',
      txt: { ci, md: 'Cam1', sf: '0' },
    });
    expect(result.tier).toBe('confirmed_camera_service');
    expect(result.cameraEvidence).toBe(true);
    expect(result.homekit?.categoryId).toBe(Number(ci));
    expect(result.homekit?.model).toBe('Cam1');
    expect(result.homekit?.paired).toBe(true);
  });

  it.each(['2', '5', '7', '8', '10', '31', '99'])(
    'HomeKit non-camera ci=%s is a normal device, never a camera',
    ci => {
      const result = classifyMdnsService({
        type: '_hap._tcp',
        name: 'Camera Room Light',
        txt: { ci },
      });
      expect(result.tier).toBe('normal_device');
      expect(result.kind).toBe('homekit_accessory');
      expect(result.cameraEvidence).toBe(false);
    },
  );

  it('HomeKit without a category is not camera evidence', () => {
    const result = classifyMdnsService({
      type: '_hap._tcp',
      name: 'Accessory',
      txt: {},
    });
    expect(result.cameraEvidence).toBe(false);
    expect(result.tier).toBe('normal_device');
    expect(
      classifyMdnsService({ type: '_hap._tcp', txt: { ci: 'abc' } })
        .cameraEvidence,
    ).toBe(false);
  });

  it('reads HomeKit status flags (sf bit 0 = unpaired)', () => {
    expect(homeKitInfo({ sf: '1' })).toMatchObject({
      statusFlags: 1,
      paired: false,
    });
  });

  it.each(['_rtsp._tcp', '_onvif._tcp', '_camera._tcp', '_axis-video._tcp'])(
    '%s is a confirmed camera service',
    type => {
      expect(classifyMdnsService({ type }).tier).toBe(
        'confirmed_camera_service',
      );
    },
  );

  it('normalizes service type case and .local. suffix', () => {
    expect(classifyMdnsService({ type: '_RTSP._TCP.local.' }).tier).toBe(
      'confirmed_camera_service',
    );
    expect(
      classifyMdnsService({ type: '_HAP._tcp.local', txt: { ci: '17' } })
        .cameraEvidence,
    ).toBe(true);
  });

  it.each(['_airplay._tcp', '_raop._tcp', '_googlecast._tcp'])(
    '%s media advertisement is a normal device',
    type => {
      const result = classifyMdnsService({
        type,
        name: 'Camera Room Apple TV',
      });
      expect(result.tier).toBe('normal_device');
      expect(result.kind).toBe('media');
      expect(result.cameraEvidence).toBe(false);
    },
  );

  it('generic HTTP is unknown; HTTP naming a camera is at most suspicious', () => {
    expect(
      classifyMdnsService({ type: '_http._tcp', name: 'Office Printer' }).tier,
    ).toBe('unknown_host');
    const named = classifyMdnsService({
      type: '_http._tcp',
      name: 'IP Camera Web',
    });
    expect(named.tier).toBe('suspicious_iot');
    expect(named.cameraEvidence).toBe(false);
  });

  it('device level: AirPlay never upgrades to camera, HAP camera does', () => {
    expect(
      classifyMdnsDevice([
        { type: '_airplay._tcp', name: 'Living Room' },
        { type: '_hap._tcp', txt: { ci: '17' } },
      ]).tier,
    ).toBe('confirmed_camera_service');
    expect(
      classifyMdnsDevice([
        { type: '_airplay._tcp', name: 'Living Room' },
        { type: '_raop._tcp' },
        { type: '_hap._tcp', txt: { ci: '5' } },
      ]).tier,
    ).toBe('normal_device');
  });

  it('end to end: parsed HomeKit camera announcement classifies as confirmed', () => {
    const instances = collectServiceInstances([
      parseDnsMessage(hapAnnouncement('Nursery', ['ci=17', 'md=Cam'])),
    ]);
    expect(
      classifyMdnsService({
        type: instances[0].serviceType,
        txt: instances[0].txt,
      }).tier,
    ).toBe('confirmed_camera_service');
    const light = collectServiceInstances([
      parseDnsMessage(hapAnnouncement('Lamp', ['ci=5'])),
    ]);
    expect(
      classifyMdnsService({ type: light[0].serviceType, txt: light[0].txt })
        .tier,
    ).toBe('normal_device');
  });
});

// ---------------------------------------------------------------- tier integration

describe('Wi-Fi tier integration for DNS-SD TXT records', () => {
  it('confirms a HomeKit IP camera / video doorbell from ci=17 / ci=18', () => {
    for (const ci of ['17', '18']) {
      const result = classifyNetworkConfidence(
        device({
          bonjourServices: [{ type: '_hap._tcp', name: 'Porch', txt: { ci } }],
        }),
      );
      expect(result.tier).toBe('confirmed_camera_service');
    }
  });

  it('does not confirm HomeKit lights, plugs, or HAP without TXT', () => {
    for (const hapTxt of [{ ci: '5' }, { ci: '7' }, undefined]) {
      const result = classifyNetworkConfidence(
        device({
          bonjourServices: [{ type: '_hap._tcp', name: 'Plug', txt: hapTxt }],
        }),
      );
      expect(result.tier).not.toBe('confirmed_camera_service');
    }
  });

  it('confirms _onvif._tcp and _camera._tcp advertisements', () => {
    for (const type of ['_onvif._tcp', '_camera._tcp']) {
      expect(
        classifyNetworkConfidence(
          device({ bonjourServices: [{ type, name: 'Device' }] }),
        ).tier,
      ).toBe('confirmed_camera_service');
    }
  });

  it('keeps AirPlay and generic HTTP out of the confirmed tier', () => {
    expect(
      classifyNetworkConfidence(
        device({
          bonjourServices: [{ type: '_airplay._tcp', name: 'Apple TV' }],
        }),
      ).tier,
    ).toBe('normal_device');
    expect(
      classifyNetworkConfidence(
        device({ bonjourServices: [{ type: '_http._tcp', name: 'NAS' }] }),
      ).tier,
    ).not.toBe('confirmed_camera_service');
  });
});

// ---------------------------------------------------------------- listener fallback

type Handler = (...args: any[]) => void;

function fakeUdp(behavior: {
  bindThrows?: boolean;
  emitError?: boolean;
  packets?: Uint8Array[];
  missing?: boolean;
}) {
  if (behavior.missing) return () => undefined;
  const handlers: Record<string, Handler[]> = {};
  let closed = false;
  const socket = {
    on(event: string, fn: Handler) {
      (handlers[event] ||= []).push(fn);
    },
    bind(_port: number, _addr?: string, cb?: () => void) {
      if (behavior.bindThrows) throw new Error('EACCES');
      setTimeout(() => {
        cb?.();
        if (behavior.emitError)
          (handlers.error || []).forEach(fn =>
            fn(new Error('multicast denied')),
          );
        for (const p of behavior.packets || [])
          (handlers.message || []).forEach(fn =>
            fn(p, { address: '192.168.1.77' }),
          );
      }, 0);
    },
    send(
      _m: unknown,
      _o: number,
      _l: number,
      _p: number,
      _a: string,
      cb?: (e?: unknown) => void,
    ) {
      cb?.();
    },
    addMembership() {},
    close() {
      closed = true;
    },
    get closed() {
      return closed;
    },
  };
  return { load: () => ({ createSocket: () => socket }), socket };
}

describe('multicast listener graceful fallback', () => {
  it('reports unavailable when the UDP module is missing, without throwing', async () => {
    const report = await scanMdnsMulticast({
      listenMs: 500,
      loadUdp: () => undefined,
    });
    expect(report.status).toBe('unavailable');
    expect(report.services).toEqual([]);
    expect(report.note).toMatch(/unavailable/i);
    expect(getLastMdnsMulticastReport().status).toBe('unavailable');
  });

  it('reports unavailable when loading the UDP module throws', async () => {
    const report = await scanMdnsMulticast({
      listenMs: 500,
      loadUdp: () => {
        throw new Error("Cannot find module 'react-native-udp'");
      },
    });
    expect(report.status).toBe('unavailable');
  });

  it('reports unavailable when the socket errors (e.g. multicast not permitted)', async () => {
    const fake = fakeUdp({ emitError: true }) as { load: () => unknown };
    const report = await scanMdnsMulticast({
      listenMs: 500,
      loadUdp: fake.load,
    });
    expect(report.status).toBe('unavailable');
  });

  it('reports no_responses when listening works but nothing answers', async () => {
    const fake = fakeUdp({}) as { load: () => unknown };
    const report = await scanMdnsMulticast({
      listenMs: 500,
      loadUdp: fake.load,
    });
    expect(report.status).toBe('no_responses');
    expect(report.note).toMatch(/not an all-clear/);
  });

  it('parses and classifies received announcements', async () => {
    const fake = fakeUdp({
      packets: [
        hapAnnouncement('Nursery Cam', ['ci=17', 'md=HKCam']),
        hapAnnouncement(
          'Desk Lamp',
          ['ci=5'],
          '192.168.1.78',
          'lamp-host.local',
        ),
        buildMdnsQuery(['_hap._tcp']), // a query, must be ignored
      ],
    }) as { load: () => unknown };
    const report = await scanMdnsMulticast({
      listenMs: 500,
      loadUdp: fake.load,
    });
    expect(report.status).toBe('received');
    expect(report.responses).toBe(2);
    const byName = Object.fromEntries(report.services.map(s => [s.name, s]));
    expect(byName['Nursery Cam'].classification.tier).toBe(
      'confirmed_camera_service',
    );
    expect(byName['Desk Lamp'].classification.tier).toBe('normal_device');
    expect(byName['Nursery Cam'].addresses).toEqual(['192.168.1.77']);
  });
});
