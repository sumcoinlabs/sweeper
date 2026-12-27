import {
  DEVICE_INFO_CONFIG,
  fetchOnvifDeviceInfo,
} from '../src/services/onvifScanner';

const response =
  '<?xml version="1.0"?><s:Envelope><s:Body><tds:GetDeviceInformationResponse>' +
  '<tds:Manufacturer>ExampleCam</tds:Manufacturer><tds:Model>IPC</tds:Model>' +
  '<tds:FirmwareVersion>1.0</tds:FirmwareVersion>' +
  '</tds:GetDeviceInformationResponse></s:Body></s:Envelope>';

describe('unicast ONVIF port 554', () => {
  it('includes port 554 and 8899 alongside the standard ONVIF HTTP ports', () => {
    expect(DEVICE_INFO_CONFIG.ports).toEqual([80, 8000, 8080, 8899, 554]);
    expect(DEVICE_INFO_CONFIG.maxAttempts).toBeGreaterThanOrEqual(5);
  });

  it('probes port 554 when the standard ONVIF ports do not answer', async () => {
    const calls: string[] = [];
    const fetchImpl = async (url: string) => {
      calls.push(url);
      if (url.includes(':554/')) {
        return {ok: true, status: 200, text: async () => response};
      }
      return {ok: false, status: 404, text: async () => ''};
    };

    const info = await fetchOnvifDeviceInfo('192.168.1.226', {
      fetchImpl,
      timeoutMs: 200,
    });

    expect(info?.port).toBe(554);
    expect(info?.manufacturer).toBe('ExampleCam');
    expect(calls).toEqual([
      'http://192.168.1.226/onvif/device_service',
      'http://192.168.1.226:8000/onvif/device_service',
      'http://192.168.1.226:8080/onvif/device_service',
      'http://192.168.1.226:8899/onvif/device_service',
      'http://192.168.1.226:554/onvif/device_service',
    ]);
  });
});
