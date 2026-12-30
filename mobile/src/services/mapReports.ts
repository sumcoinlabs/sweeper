export type ConfidenceLevel = 'high' | 'medium' | 'low';

export interface MapReport {
  id: string;
  deviceId: string;
  deviceName: string;
  confidence: ConfidenceLevel;
  photos: number;
  checklistItems: string[];
}

function isValidMapReport(obj: unknown): obj is MapReport {
  if (typeof obj !== 'object' || obj === null) return false;
  const r = obj as Record<string, unknown>;
  return (
    typeof r.id === 'string' &&
    typeof r.deviceId === 'string' &&
    typeof r.deviceName === 'string' &&
    (r.confidence === 'high' || r.confidence === 'medium' || r.confidence === 'low') &&
    typeof r.photos === 'number' &&
    Array.isArray(r.checklistItems)
  );
}

export async function fetchMapReports(url: string): Promise<MapReport[]> {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Failed to fetch map reports: ${response.status} ${response.statusText}`);
  }
  const data = await response.json();
  if (!Array.isArray(data)) {
    throw new Error('Expected an array of map reports');
  }
  return data.filter(isValidMapReport);
}

export async function fetchMapReportsByRegion(
  url: string,
  region: { minLatitude: number; maxLatitude: number; minLongitude: number; maxLongitude: number }
): Promise<MapReport[]> {
  const separator = url.includes('?') ? '&' : '?';
  const regionUrl = `${url}${separator}minLatitude=${region.minLatitude}&maxLatitude=${region.maxLatitude}&minLongitude=${region.minLongitude}&maxLongitude=${region.maxLongitude}`;
  return fetchMapReports(regionUrl);
}