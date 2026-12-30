import {
  buildReportPayload,
  buildReportNotes,
  chooseReportCategory,
  submitSweep,
  toReporterToken,
} from '../src/services/api';
import {API_BASE_URL, REPORTS_URL, SAFETEED_API_BASE_URL} from '../src/config';
import type {BleDeviceFinding, NetworkDevice, SweepSession} from '../src/types';

function baseSession(overrides: Partial<SweepSession> = {}): SweepSession {
  return {
    anonymousId: 'anon_lz3k9abc_ab12cd34ef',
    location: {
      lat: 43.615,
      lng: -116.2023,
      accuracy: 8,
      name: 'Hotel',
      address: '123 Example St',
      locality: 'Boise',
      administrativeArea: 'ID',
      country: 'United States',
    },
    networkDevices: [],
    bleDevices: [],
    checklist: [
      {id: 'smoke', title: 'Smoke detector', guidance: [], status: 'clear'},
      {id: 'clock', title: 'Clock', guidance: [], status: 'clear'},
    ],
    photos: [],
    notes: '',
    ...overrides,
  };
}

const cameraHost: NetworkDevice = {
  ip: '192.168.1.44',
  hostname: 'cam-lobby',
  openPorts: [554, 80],
  suspicionScore: 40,
  reasons: ['RTSP port open'],
};

const bleCamera = {
  id: 'AA:BB:CC:DD:EE:FF',
  name: 'cam',
  rssi: -50,
  averageRssi: -50,
  strongestRssi: -48,
  sightings: 3,
  proximity: 'nearby',
  serviceUUIDs: [],
  serviceDataUUIDs: [],
  assessment: {
    category: 'camera_security',
    evidenceLevel: 'strong',
    userTitle: 'Camera',
    userSummary: '',
    backendReview: true,
    bluetoothOnlyThreatEligible: true,
    evidenceCodes: [],
  },
  suspicionScore: 20,
  reasons: [],
} as unknown as BleDeviceFinding;

function jsonResponse(
  status: number,
  body: unknown,
  headers: Record<string, string> = {},
) {
  return {
    status,
    ok: status >= 200 && status < 300,
    headers: {get: (k: string) => headers[k] ?? null},
    text: async () => (body === undefined ? '' : JSON.stringify(body)),
  } as unknown as Response;
}

const successBody = {
  report_id: '11111111-2222-4333-8444-555555555555',
  duplicate_reporter: false,
  property: {
    id: 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee',
    lat: 43.615,
    lng: -116.2023,
    status: 'community_noted',
    distinct_reporter_count: 1,
    report_count: 1,
    evidence_count: 0,
  },
  corroboration_threshold: 3,
  disclaimer: 'Community reports are unverified observations.',
};

describe('Safeteed report endpoint configuration', () => {
  it('points at the live Safeteed Layer 2 reports endpoint', () => {
    expect(SAFETEED_API_BASE_URL).toBe('https://safeteed.com/sweeper-api');
    expect(API_BASE_URL).toBe('https://safeteed.com/sweeper-api');
    expect(REPORTS_URL).toBe('https://safeteed.com/sweeper-api/api/v1/reports');
  });
});

describe('reporter token', () => {
  const TOKEN_RE = /^[A-Za-z0-9_-]{16,128}$/;
  it('keeps a normal anonymousId acceptable', () => {
    const token = toReporterToken('anon_lz3k9abc_ab12cd34ef');
    expect(token).toMatch(TOKEN_RE);
    expect(token).toContain('anon_lz3k9abc_ab12cd34ef');
  });
  it('pads short ids and replaces disallowed characters', () => {
    expect(toReporterToken('a b')).toMatch(TOKEN_RE);
    expect(toReporterToken('')).toMatch(TOKEN_RE);
    expect(toReporterToken('id:with:colons/and.dots')).toMatch(TOKEN_RE);
    expect(toReporterToken('id:with:colons')).not.toContain(':');
  });
  it('caps very long ids at 128 characters', () => {
    expect(toReporterToken('x'.repeat(400))).toHaveLength(128);
  });
  it('is stable for the same anonymousId', () => {
    expect(toReporterToken('anon_1_2')).toBe(toReporterToken('anon_1_2'));
  });
});

describe('payload mapping', () => {
  it('maps GPS and opt-in to the exact backend fields and sends no unknown fields', () => {
    const payload = buildReportPayload(baseSession());
    expect(payload.opt_in).toBe(true);
    expect(payload.lat).toBe(43.615);
    expect(payload.lng).toBe(-116.2023);
    expect(payload.reporter_token).toMatch(/^[A-Za-z0-9_-]{16,128}$/);
    expect(Object.keys(payload).sort()).toEqual(
      ['category', 'lat', 'lng', 'notes', 'opt_in', 'reporter_token'].sort(),
    );
  });

  it('requires a GPS location', () => {
    expect(() => buildReportPayload(baseSession({location: null}))).toThrow(
      'Location is required.',
    );
  });

  it('rejects out-of-range coordinates', () => {
    const s = baseSession();
    s.location = {...s.location!, lat: 123};
    expect(() => buildReportPayload(s)).toThrow('latitude');
  });

  it('uses other_safety_concern when nothing suspicious was found', () => {
    expect(chooseReportCategory(baseSession())).toBe('other_safety_concern');
  });

  it('uses suspected_hidden_camera for a suspicious physical check', () => {
    const s = baseSession({
      checklist: [
        {id: 'clock', title: 'Clock', guidance: [], status: 'suspicious'},
      ],
    });
    expect(chooseReportCategory(s)).toBe('suspected_hidden_camera');
  });

  it('uses suspected_hidden_camera for camera-like network or Bluetooth evidence', () => {
    expect(
      chooseReportCategory(baseSession({networkDevices: [cameraHost]})),
    ).toBe('suspected_hidden_camera');
    expect(chooseReportCategory(baseSession({bleDevices: [bleCamera]}))).toBe(
      'suspected_hidden_camera',
    );
  });

  it('uses suspicious_device_observed for mildly suspicious devices', () => {
    const mild: NetworkDevice = {
      ...cameraHost,
      openPorts: [8080],
      suspicionScore: 12,
    };
    expect(chooseReportCategory(baseSession({networkDevices: [mild]}))).toBe(
      'suspicious_device_observed',
    );
  });

  it('summarizes counts, risk and coarse area in notes without IPs, BLE ids or street address', () => {
    const notes = buildReportNotes(
      baseSession({
        networkDevices: [cameraHost],
        bleDevices: [bleCamera],
        notes: 'Clock looked odd',
      }),
    )!;
    expect(notes).toContain('Safeteed app sweep.');
    expect(notes).toContain('LAN hosts 1, Bluetooth devices 1');
    expect(notes).toContain('Area: Boise, ID, United States.');
    expect(notes).toContain('Notes: Clock looked odd');
    expect(notes).not.toContain('192.168.1.44');
    expect(notes).not.toContain('AA:BB:CC');
    expect(notes).not.toContain('Example St');
  });

  it('records the evidence photo count in notes and does not declare evidence metadata', () => {
    const s = baseSession({
      photos: [
        {path: '/tmp/a.jpg', createdAt: '2026-12-27T00:00:00Z'},
        {path: '/tmp/b.jpg', createdAt: '2026-12-27T00:00:01Z'},
      ],
    });
    const payload = buildReportPayload(s);
    expect(payload.notes).toContain(
      'Evidence photos captured: 2 (kept on device, not uploaded).',
    );
    expect((payload as Record<string, unknown>).evidence).toBeUndefined();
  });

  it('drops user notes containing emails, phone numbers or MAC addresses', () => {
    for (const bad of [
      'call me at 208-555-0142',
      'mail me@example.com',
      'device aa:bb:cc:dd:ee:ff',
    ]) {
      const notes = buildReportNotes(baseSession({notes: bad}))!;
      expect(notes).not.toContain('Notes:');
      expect(notes).not.toContain(bad);
    }
  });

  it('keeps notes within the backend 1000 character limit', () => {
    const notes = buildReportNotes(
      baseSession({notes: 'long note '.repeat(300)}),
    )!;
    expect(notes.length).toBeLessThanOrEqual(1000);
    expect(notes).toContain('Notes:');
  });
});

describe('submitSweep', () => {
  const originalFetch = globalThis.fetch;
  afterEach(() => {
    globalThis.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  it('POSTs the mapped JSON to https://safeteed.com/sweeper-api/api/v1/reports and returns the report', async () => {
    const fetchMock = jest.fn(async () => jsonResponse(201, successBody));
    globalThis.fetch = fetchMock as unknown as typeof fetch;
    const result = await submitSweep(
      baseSession({photos: [{path: '/tmp/a.jpg', createdAt: 'x'}]}),
    );
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [
      string,
      RequestInit,
    ];
    expect(url).toBe('https://safeteed.com/sweeper-api/api/v1/reports');
    expect(init.method).toBe('POST');
    expect((init.headers as Record<string, string>)['Content-Type']).toBe(
      'application/json',
    );
    const sent = JSON.parse(String(init.body));
    expect(sent).toEqual(
      buildReportPayload(
        baseSession({photos: [{path: '/tmp/a.jpg', createdAt: 'x'}]}),
      ),
    );
    expect(result.report_id).toBe(successBody.report_id);
    expect(result.duplicate_reporter).toBe(false);
    expect(result.property?.status).toBe('community_noted');
    expect(result.photosKeptOnDevice).toBe(1);

    const [photoUrl, photoInit] = fetchMock.mock.calls[1] as unknown as [
      string,
      RequestInit,
    ];
    expect(photoUrl).toBe(
      'https://safeteed.com/sweeper-api/api/v1/reports/' + successBody.report_id + '/photos',
    );
    expect(photoInit.method).toBe('POST');
  });

  it('treats 200 duplicate_reporter responses as success', async () => {
    globalThis.fetch = jest.fn(async () =>
      jsonResponse(200, {...successBody, duplicate_reporter: true}),
    ) as unknown as typeof fetch;
    const result = await submitSweep(baseSession());
    expect(result.duplicate_reporter).toBe(true);
  });

  it('surfaces backend validation details on 400', async () => {
    globalThis.fetch = jest.fn(async () =>
      jsonResponse(400, {
        error: 'validation_failed',
        details: ['lat: must be a number between -90 and 90'],
      }),
    ) as unknown as typeof fetch;
    await expect(submitSweep(baseSession())).rejects.toThrow(
      'lat: must be a number between -90 and 90',
    );
  });

  it('explains rate limiting on 429', async () => {
    globalThis.fetch = jest.fn(async () =>
      jsonResponse(
        429,
        {error: 'rate_limited', retry_after_sec: 300},
        {'Retry-After': '300'},
      ),
    ) as unknown as typeof fetch;
    await expect(submitSweep(baseSession())).rejects.toThrow(
      'Too many reports',
    );
  });

  it('fails clearly on server errors and unexpected bodies', async () => {
    globalThis.fetch = jest.fn(async () =>
      jsonResponse(500, {error: 'internal_error'}),
    ) as unknown as typeof fetch;
    await expect(submitSweep(baseSession())).rejects.toThrow(
      'Safeteed rejected the report (500) internal_error',
    );
    globalThis.fetch = jest.fn(async () =>
      jsonResponse(201, {ok: true}),
    ) as unknown as typeof fetch;
    await expect(submitSweep(baseSession())).rejects.toThrow(
      'unexpected response',
    );
  });

  it('reports network failures without losing the sweep', async () => {
    globalThis.fetch = jest.fn(async () => {
      throw new Error('Network request failed');
    }) as unknown as typeof fetch;
    await expect(submitSweep(baseSession())).rejects.toThrow(
      'Could not reach Safeteed: Network request failed',
    );
  });

  it('never calls the network when the location is missing', async () => {
    const fetchMock = jest.fn();
    globalThis.fetch = fetchMock as unknown as typeof fetch;
    await expect(submitSweep(baseSession({location: null}))).rejects.toThrow(
      'Location is required.',
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('keeps the photo on the device after a successful upload attempt', async () => {
    globalThis.fetch = jest.fn(async (url: string) => {
      if (url.includes('/photos')) {
        return jsonResponse(200, {ok: true});
      }
      return jsonResponse(201, successBody);
    }) as unknown as typeof fetch;
    const result = await submitSweep(
      baseSession({photos: [{path: '/tmp/evidence.jpg', createdAt: 'x'}]}),
    );
    expect(result.report_id).toBe(successBody.report_id);
    expect(result.photosKeptOnDevice).toBe(1);
  });

  it('keeps the photo on the device when upload fails', async () => {
    globalThis.fetch = jest.fn(async (url: string) => {
      if (url.includes('/photos')) {
        return jsonResponse(500, {error: 'upload_failed'});
      }
      return jsonResponse(201, successBody);
    }) as unknown as typeof fetch;
    const result = await submitSweep(
      baseSession({photos: [{path: '/tmp/evidence.jpg', createdAt: 'x'}]}),
    );
    expect(result.report_id).toBe(successBody.report_id);
    expect(result.photosKeptOnDevice).toBe(1);
  });
});
