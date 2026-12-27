// Safeteed Layer 2 backend, served by Bonnie Blue behind the safeteed.com TLS proxy.
export const SAFETEED_API_BASE_URL = 'https://safeteed.com/sweeper-api';

// Optional development override. Leave empty so debug builds on a physical
// phone submit to the live Safeteed backend. Set to e.g. 'http://127.0.0.1:8090'
// only when running a local Layer 2 backend during development.
export const DEV_API_BASE_URL_OVERRIDE = '';

export const API_BASE_URL =
  __DEV__ && DEV_API_BASE_URL_OVERRIDE
    ? DEV_API_BASE_URL_OVERRIDE
    : SAFETEED_API_BASE_URL;

export const REPORTS_PATH = '/api/v1/reports';
export const REPORTS_URL = `${API_BASE_URL}${REPORTS_PATH}`;

export const NETWORK_SCAN_PORTS = [
  80, 443, 554, 8000, 8080, 8554, 8899, 37777, 34567,
] as const;
export const NETWORK_SCAN_CONCURRENCY = 48;
export const NETWORK_PROBE_TIMEOUT_MS = 320;
export const BLE_SCAN_DURATION_MS = 8000;
