import {
  classifyNetworkConfidence,
  explainNetworkScanFailure,
  matchCameraVendor,
  summarizeNetworkTiers,
} from '../src/services/cameraClassification';
import type {NetworkDevice} from '../src/types';
import {
  isWideFlatGlare,
  nextSensitivity,
  opticalSignalQuality,
  passesOpticalFilter,
} from '../src/services/opticalQuality';
import type {OpticalCandidate} from '../src/services/lensCv';
import {
  GUIDED_SWEEP_STEPS,
  HIGH_RISK_SPOTS,
  guidedStepForScreen,
} from '../src/services/guidedSweep';

function device(partial: Partial<NetworkDevice>): NetworkDevice {
  return {
    ip: '192.168.1.20',
    openPorts: [],
    suspicionScore: 0,
    reasons: [],
    ...partial,
  };
}

function candidate(partial: Partial<OpticalCandidate>): OpticalCandidate {
  return {
    x: 0.5,
    y: 0.5,
    score: 0.8,
    area: 20,
    circularity: 0.7,
    fill: 0.7,
    aspect: 1,
    peak: 240,
    colorScore: 0.8,
    ...partial,
  };
}

describe('Wi-Fi camera confidence tiers', () => {
  it('confirms a device that answered RTSP', () => {
    const result = classifyNetworkConfidence(
      device({
        openPorts: [554],
        fingerprints: [
          {
            protocol: 'rtsp',
            port: 554,
            summary: 'RTSP/1.0 200 OK',
            confirmed: true,
          },
        ],
      }),
    );
    expect(result.tier).toBe('confirmed_camera_service');
    expect(result.label).toBe('Confirmed Camera Service');
    expect(result.why.join(' ')).toContain('port 554');
  });

  it('confirms an ONVIF video device', () => {
    const result = classifyNetworkConfidence(
      device({onvif: {videoDevice: true}}),
    );
    expect(result.tier).toBe('confirmed_camera_service');
  });

  it('treats an open RTSP port without a protocol answer as suspicious, not confirmed', () => {
    const result = classifyNetworkConfidence(device({openPorts: [554]}));
    expect(result.tier).toBe('suspicious_iot');
    expect(result.why.join(' ')).toContain('did not answer as RTSP');
  });

  it('flags a camera vendor banner as suspicious IoT', () => {
    const result = classifyNetworkConfidence(
      device({
        hostname: 'reolink-doorbell.local',
        openPorts: [80],
      }),
    );
    expect(result.tier).toBe('suspicious_iot');
    expect(result.vendor).toBe('Reolink');
  });

  it('recognizes Espressif without calling it confirmed', () => {
    expect(matchCameraVendor('espressif inc')?.vendor).toBe(
      'Espressif / ESP32-CAM',
    );
    const result = classifyNetworkConfidence(
      device({hostname: 'esp32-cam-1234'}),
    );
    expect(result.tier).toBe('suspicious_iot');
  });

  it('does not treat the word ring inside another word as Ring', () => {
    expect(matchCameraVendor('offering')).toBeNull();
    expect(matchCameraVendor('ring doorbell')?.vendor).toBe('Ring');
  });

  it('labels a casting device as normal', () => {
    const result = classifyNetworkConfidence(
      device({
        bonjourServices: [{type: '_googlecast._tcp', name: 'Living Room'}],
      }),
    );
    expect(result.tier).toBe('normal_device');
  });

  it('does not call an unknown host suspicious', () => {
    const result = classifyNetworkConfidence(device({openPorts: [80]}));
    expect(result.tier).toBe('unknown_host');
    expect(result.label).toBe('Unknown Host');
  });

  it('explains denied local network permission honestly', () => {
    const text = explainNetworkScanFailure(
      'Local Network access is required for Wi-Fi device discovery.',
    );
    expect(text).toContain('not an all-clear');
    expect(text).toContain('Local Network');
  });

  it('counts tiers', () => {
    const counts = summarizeNetworkTiers([
      device({
        fingerprints: [
          {protocol: 'rtsp', port: 554, summary: 'RTSP/1.0 401', confirmed: true},
        ],
      }),
      device({openPorts: [8554]}),
      device({}),
    ]);
    expect(counts.confirmed_camera_service).toBe(1);
    expect(counts.suspicious_iot).toBe(1);
    expect(counts.unknown_host).toBe(1);
  });
});

describe('Lens glint and IR false-positive filters', () => {
  it('keeps a compact circular glint', () => {
    expect(passesOpticalFilter(candidate({}), 'lens', 'normal')).toBe(true);
    expect(isWideFlatGlare(candidate({}))).toBe(false);
  });

  it('rejects wide flat glare such as a window or mirror', () => {
    const glare = candidate({aspect: 3.1, circularity: 0.18, fill: 0.2});
    expect(isWideFlatGlare(glare)).toBe(true);
    expect(passesOpticalFilter(glare, 'lens', 'normal')).toBe(false);
  });

  it('rejects a broad IR glow and keeps a compact purple hotspot', () => {
    expect(
      passesOpticalFilter(candidate({area: 160, colorScore: 0.8}), 'ir', 'normal'),
    ).toBe(false);
    expect(
      passesOpticalFilter(candidate({area: 18, colorScore: 0.7}), 'ir', 'normal'),
    ).toBe(true);
    expect(
      passesOpticalFilter(candidate({area: 18, colorScore: 0.1}), 'ir', 'normal'),
    ).toBe(false);
  });

  it('low sensitivity is stricter than high sensitivity', () => {
    const borderline = candidate({circularity: 0.25, aspect: 1.1});
    expect(passesOpticalFilter(borderline, 'lens', 'low')).toBe(false);
    expect(passesOpticalFilter(borderline, 'lens', 'high')).toBe(true);
    expect(nextSensitivity('normal')).toBe('high');
    expect(nextSensitivity('high')).toBe('low');
  });

  it('describes signal quality without claiming a camera', () => {
    expect(
      opticalSignalQuality({
        visible: false,
        strong: false,
        score: 0,
        circularity: 0,
      }).quality,
    ).toBe('none');
    expect(
      opticalSignalQuality({
        visible: true,
        strong: true,
        score: 0.9,
        circularity: 0.8,
      }).label,
    ).not.toMatch(/camera detected/i);
  });
});

describe('guided room sweep', () => {
  it('orders the four plain-language steps', () => {
    expect(GUIDED_SWEEP_STEPS.map(step => step.number)).toEqual([1, 2, 3, 4]);
    expect(guidedStepForScreen('network').id).toBe('wifi_bluetooth');
    expect(guidedStepForScreen('camera', 'lens').id).toBe('physical_glint');
    expect(guidedStepForScreen('camera', 'ir').id).toBe('ir_dark');
    expect(guidedStepForScreen('summary').id).toBe('review');
  });

  it('lists the common hiding spots', () => {
    expect(HIGH_RISK_SPOTS).toEqual([
      'Smoke detectors',
      'Alarm clocks',
      'USB chargers',
      'Vents',
      'Mirrors',
      'Plants',
      'Routers',
    ]);
  });
});
