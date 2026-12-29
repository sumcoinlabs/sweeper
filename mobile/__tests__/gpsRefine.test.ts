jest.mock('@react-native-community/geolocation', () => ({
  __esModule: true,
  default: {
    getCurrentPosition: jest.fn(),
    watchPosition: jest.fn(() => 1),
    clearWatch: jest.fn(),
    stopObserving: jest.fn(),
    requestAuthorization: jest.fn(),
    setRNConfiguration: jest.fn(),
  },
}));

jest.mock('@inoxialabs/react-native-nitro-location-geocoder', () => ({
  __esModule: true,
  reverseGeocode: jest.fn(async () => ({})),
}));

import {
  readingsHaveStabilized,
  shouldSettleRefinedFix,
  TARGET_SWEEP_ACCURACY_METERS,
  MAX_SWEEP_ACCURACY_METERS,
  REFINE_WINDOW_MS,
} from '../src/services/location';

describe('GPS refine settle rules', () => {
  it('settles immediately at the 5 m target', () => {
    expect(
      shouldSettleRefinedFix({
        bestAccuracy: TARGET_SWEEP_ACCURACY_METERS,
        recentAccuracies: [5],
        refineElapsedMs: 0,
      }),
    ).toBe(true);
  });

  it('does not settle on the first acceptable 15 m fix', () => {
    expect(
      shouldSettleRefinedFix({
        bestAccuracy: MAX_SWEEP_ACCURACY_METERS,
        recentAccuracies: [15],
        refineElapsedMs: 0,
      }),
    ).toBe(false);
  });

  it('settles after the refine window even if the target is not reached', () => {
    expect(
      shouldSettleRefinedFix({
        bestAccuracy: 9,
        recentAccuracies: [12, 9],
        refineElapsedMs: REFINE_WINDOW_MS,
      }),
    ).toBe(true);
  });

  it('settles when acceptable readings stabilize', () => {
    expect(readingsHaveStabilized([8.2, 8.0, 8.4])).toBe(true);
    expect(
      shouldSettleRefinedFix({
        bestAccuracy: 8,
        recentAccuracies: [8.2, 8.0, 8.4],
        refineElapsedMs: 1200,
      }),
    ).toBe(true);
  });

  it('keeps waiting while coarse readings are still improving', () => {
    expect(readingsHaveStabilized([40, 22, 16])).toBe(false);
    expect(
      shouldSettleRefinedFix({
        bestAccuracy: 16,
        recentAccuracies: [40, 22, 16],
        refineElapsedMs: null,
      }),
    ).toBe(false);
  });
});
