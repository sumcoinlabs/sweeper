import {
  isRtspResponse,
  probeRtspWithDescribeFallback,
  rtspDescribeRequest,
  rtspOptionsRequest,
} from '../src/services/rtspProbe';

describe('retried RTSP OPTIONS with DESCRIBE fallback', () => {
  it('returns the first valid OPTIONS response without retrying', async () => {
    const calls: string[] = [];
    const result = await probeRtspWithDescribeFallback(async payload => {
      calls.push(payload);
      return 'RTSP/1.0 200 OK\r\nCSeq: 1\r\nPublic: OPTIONS, DESCRIBE\r\n\r\n';
    }, '192.168.1.226', 554);

    expect(result.method).toBe('OPTIONS');
    expect(result.attempts).toBe(1);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toContain('OPTIONS rtsp://192.168.1.226:554/');
  });

  it('retries OPTIONS once before falling back', async () => {
    const calls: string[] = [];
    const result = await probeRtspWithDescribeFallback(async payload => {
      calls.push(payload);
      if (payload.startsWith('OPTIONS') && calls.length === 1) return '';
      if (payload.startsWith('OPTIONS')) {
        return 'RTSP/1.0 401 Unauthorized\r\nCSeq: 2\r\n\r\n';
      }
      throw new Error('DESCRIBE should not run');
    }, '192.168.1.10', 554);

    expect(result.method).toBe('OPTIONS');
    expect(result.attempts).toBe(2);
    expect(calls).toHaveLength(2);
  });

  it('falls back to DESCRIBE when OPTIONS fails or times out', async () => {
    const calls: string[] = [];
    const result = await probeRtspWithDescribeFallback(async payload => {
      calls.push(payload);
      if (payload.startsWith('OPTIONS')) throw new Error('timeout');
      return 'RTSP/1.0 200 OK\r\nCSeq: 3\r\nContent-Type: application/sdp\r\n\r\n';
    }, '192.168.1.226', 554);

    expect(result.method).toBe('DESCRIBE');
    expect(result.attempts).toBe(3);
    expect(calls[0].startsWith('OPTIONS')).toBe(true);
    expect(calls[1].startsWith('OPTIONS')).toBe(true);
    expect(calls[2].startsWith('DESCRIBE')).toBe(true);
    expect(calls[2]).toContain('Accept: application/sdp');
    expect(isRtspResponse(result.response)).toBe(true);
  });

  it('reports no RTSP method when OPTIONS and DESCRIBE both fail', async () => {
    const result = await probeRtspWithDescribeFallback(async () => 'HTTP/1.1 404 Not Found\r\n\r\n', '192.168.1.5', 8554);
    expect(result.method).toBeNull();
    expect(result.attempts).toBe(3);
  });

  it('builds OPTIONS and DESCRIBE requests', () => {
    expect(rtspOptionsRequest('10.0.0.8', 554)).toMatch(/^OPTIONS /);
    expect(rtspDescribeRequest('10.0.0.8', 554)).toMatch(/^DESCRIBE /);
  });
});
