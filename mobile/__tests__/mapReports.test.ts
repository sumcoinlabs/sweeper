import { fetchMapReports, fetchMapReportsByRegion } from '../src/services/mapReports';

const VALID_REPORTS = [
  {
    id: '1',
    deviceId: 'dev-1',
    deviceName: 'Camera A',
    confidence: 'high' as const,
    photos: 3,
    checklistItems: ['item1', 'item2'],
  },
  {
    id: '2',
    deviceId: 'dev-2',
    deviceName: 'Camera B',
    confidence: 'medium' as const,
    photos: 1,
    checklistItems: ['item3'],
  },
];

describe('fetchMapReports', () => {
  let fetchSpy: jest.SpyInstance;

  beforeEach(() => {
    fetchSpy = jest.spyOn(globalThis, 'fetch');
  });

  afterEach(() => {
    fetchSpy.mockRestore();
  });

  it('returns filtered valid reports from a successful response', async () => {
    fetchSpy.mockResolvedValue({
      ok: true,
      json: async () => [
        VALID_REPORTS[0],
        { invalid: true },
        VALID_REPORTS[1],
        null,
      ],
    });

    const results = await fetchMapReports('https://example.com/reports.json');
    expect(results).toEqual(VALID_REPORTS);
    expect(fetchSpy).toHaveBeenCalledWith('https://example.com/reports.json');
  });

  it('throws on non-success HTTP response', async () => {
    fetchSpy.mockResolvedValue({
      ok: false,
      status: 404,
      statusText: 'Not Found',
    });

    await expect(fetchMapReports('https://example.com/reports.json')).rejects.toThrow(
      'Failed to fetch map reports: 404 Not Found'
    );
  });

  it('throws when response body is not an array', async () => {
    fetchSpy.mockResolvedValue({
      ok: true,
      json: async () => ({ not: 'an array' }),
    });

    await expect(fetchMapReports('https://example.com/reports.json')).rejects.toThrow(
      'Expected an array of map reports'
    );
  });
});

describe('fetchMapReportsByRegion', () => {
  let fetchSpy: jest.SpyInstance;

  beforeEach(() => {
    fetchSpy = jest.spyOn(globalThis, 'fetch');
  });

  afterEach(() => {
    fetchSpy.mockRestore();
  });

  it('appends region query parameters and returns filtered reports', async () => {
    fetchSpy.mockResolvedValue({
      ok: true,
      json: async () => [VALID_REPORTS[0]],
    });

    const region = {
      minLatitude: 40,
      maxLatitude: 41,
      minLongitude: -74,
      maxLongitude: -73,
    };
    const results = await fetchMapReportsByRegion('https://example.com/reports', region);
    expect(results).toEqual([VALID_REPORTS[0]]);
    expect(fetchSpy).toHaveBeenCalledWith(
      'https://example.com/reports?minLatitude=40&maxLatitude=41&minLongitude=-74&maxLongitude=-73'
    );
  });

  it('uses & separator when URL already contains query string', async () => {
    fetchSpy.mockResolvedValue({
      ok: true,
      json: async () => [VALID_REPORTS[0]],
    });

    const region = {
      minLatitude: 40,
      maxLatitude: 41,
      minLongitude: -74,
      maxLongitude: -73,
    };
    await fetchMapReportsByRegion('https://example.com/reports?token=abc', region);
    expect(fetchSpy).toHaveBeenCalledWith(
      'https://example.com/reports?token=abc&minLatitude=40&maxLatitude=41&minLongitude=-74&maxLongitude=-73'
    );
  });
});