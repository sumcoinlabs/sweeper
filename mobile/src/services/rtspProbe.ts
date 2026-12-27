// Copyright (c) 2026 Sumtoshi. All rights reserved. This code is not to be distributed.
// Retried RTSP OPTIONS with a DESCRIBE fallback. A valid RTSP status line is a
// primary IP-camera indicator. Pure request sequencing; the TCP exchange is injected.

export const RTSP_PROBE_TIMEOUT_MS = 1200;
export const RTSP_OPTIONS_ATTEMPTS = 2;

export type RtspExchange = (
  payload: string,
  timeoutMs: number,
) => Promise<string>;

export type RtspProbeResult = {
  response: string;
  method: 'OPTIONS' | 'DESCRIBE' | null;
  attempts: number;
};

export function rtspOptionsRequest(
  ip: string,
  port: number,
  cseq = 1,
): string {
  return `OPTIONS rtsp://${ip}:${port}/ RTSP/1.0\r\nCSeq: ${cseq}\r\nUser-Agent: Sweeper/0.1\r\n\r\n`;
}

export function rtspDescribeRequest(
  ip: string,
  port: number,
  cseq = 1,
): string {
  return `DESCRIBE rtsp://${ip}:${port}/ RTSP/1.0\r\nCSeq: ${cseq}\r\nAccept: application/sdp\r\nUser-Agent: Sweeper/0.1\r\n\r\n`;
}

/** Any RTSP status line, including 401, means the port speaks RTSP. */
export function isRtspResponse(response: string): boolean {
  return /^RTSP\/\d(?:\.\d)?\s+\d{3}/im.test(response || '');
}

async function tryExchange(
  exchange: RtspExchange,
  payload: string,
  timeoutMs: number,
): Promise<string> {
  try {
    const response = await exchange(payload, timeoutMs);
    return typeof response === 'string' ? response : '';
  } catch {
    return '';
  }
}

/**
 * Sends RTSP OPTIONS up to twice. If neither attempt returns an RTSP status
 * line, falls back to DESCRIBE. The first valid RTSP response wins.
 */
export async function probeRtspWithDescribeFallback(
  exchange: RtspExchange,
  ip: string,
  port: number,
  timeoutMs = RTSP_PROBE_TIMEOUT_MS,
): Promise<RtspProbeResult> {
  let attempts = 0;
  let last = '';

  for (let i = 0; i < RTSP_OPTIONS_ATTEMPTS; i += 1) {
    attempts += 1;
    const response = await tryExchange(
      exchange,
      rtspOptionsRequest(ip, port, attempts),
      timeoutMs,
    );
    last = response || last;
    if (isRtspResponse(response)) {
      return {response, method: 'OPTIONS', attempts};
    }
  }

  attempts += 1;
  const described = await tryExchange(
    exchange,
    rtspDescribeRequest(ip, port, attempts),
    timeoutMs,
  );
  if (isRtspResponse(described)) {
    return {response: described, method: 'DESCRIBE', attempts};
  }

  return {response: described || last, method: null, attempts};
}
