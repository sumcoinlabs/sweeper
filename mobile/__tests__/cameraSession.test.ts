import {
  FRAME_ANALYSIS_RESOLUTION,
  opticalHudChanged,
  steadyTorchMode,
} from '../src/services/cameraSession';
import {includesCameraHint} from '../src/services/cameraHints';

describe('steady torch', () => {
  it('turns the back torch steadily on or off and never returns a strobe mode', () => {
    expect(
      steadyTorchMode({hasTorch: true, position: 'back', torchOn: true}),
    ).toBe('on');
    expect(
      steadyTorchMode({hasTorch: true, position: 'back', torchOn: false}),
    ).toBe('off');
    expect(
      steadyTorchMode({hasTorch: true, position: 'front', torchOn: true}),
    ).toBe('off');
    expect(
      steadyTorchMode({hasTorch: false, position: 'back', torchOn: true}),
    ).toBeUndefined();
  });
});

describe('camera session stability', () => {
  it('keeps one frame-analysis resolution object for the capture session', () => {
    expect(FRAME_ANALYSIS_RESOLUTION).toEqual({width: 360, height: 480});
  });

  it('does not treat tiny per-frame jitter as a HUD change', () => {
    const base = {
      visible: true,
      strong: false,
      held: false,
      averageScore: 0.4,
      ambient: 40,
      candidate: {x: 0.5, y: 0.5},
    };
    expect(
      opticalHudChanged(base, {
        ...base,
        candidate: {x: 0.501, y: 0.501},
        averageScore: 0.41,
      }),
    ).toBe(false);
    expect(
      opticalHudChanged(base, {
        ...base,
        strong: true,
      }),
    ).toBe(true);
  });
});

describe('Wi-Fi camera hints', () => {
  it('does not flag ordinary words that merely contain ring', () => {
    expect(includesCameraHint('during setup')).toBe(false);
    expect(includesCameraHint('offering')).toBe(false);
    expect(includesCameraHint('string')).toBe(false);
  });

  it('still flags a real camera vendor or camera word', () => {
    expect(includesCameraHint('Ring doorbell')).toBe(true);
    expect(includesCameraHint('Hikvision NVR')).toBe(true);
    expect(includesCameraHint('Living room camera')).toBe(true);
  });
});
