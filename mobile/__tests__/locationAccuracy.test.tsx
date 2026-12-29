import React from 'react';
import ReactTestRenderer, { act } from 'react-test-renderer';
import { Platform } from 'react-native';
import Geolocation, {
  type GeolocationError,
  type GeolocationResponse,
} from '@react-native-community/geolocation';
import {
  detectLocation,
  FIX_WINDOW_MS,
  REFINE_WINDOW_MS,
} from '../src/services/location';

jest.mock('../src/services/accuracyDisplay', () => {
  const actual = jest.requireActual('../src/services/accuracyDisplay');
  return {
    ...actual,
    getDeviceLocale: () => 'de-DE',
    formatAccuracyDistance: (meters: number, locale?: string) =>
      actual.formatAccuracyDistance(meters, locale ?? 'de-DE'),
    locationLockLabel: (
      meters: number | undefined,
      accurate: boolean,
      locale?: string,
    ) => actual.locationLockLabel(meters, accurate, locale ?? 'de-DE'),
    accuracyRequirementLabel: (meters: number, locale?: string) =>
      actual.accuracyRequirementLabel(meters, locale ?? 'de-DE'),
  };
});
import { LocationScreen } from '../src/screens/LocationScreen';
import type { LocationInfo } from '../src/types';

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
  reverseGeocode: jest.fn(async () => ({
    locality: 'Boise',
    administrativeArea: 'Idaho',
    country: 'US',
  })),
}));

jest.mock('react-native-safe-area-context', () => ({
  __esModule: true,
  SafeAreaView: ({ children }: { children: React.ReactNode }) => children,
}));

const watch = jest.mocked(Geolocation.watchPosition);
const clearWatch = jest.mocked(Geolocation.clearWatch);
const requestAuthorization = jest.mocked(Geolocation.requestAuthorization);
const originalOS = Object.getOwnPropertyDescriptor(Platform, 'OS');

let renderer: ReactTestRenderer.ReactTestRenderer | null = null;

function geoError(code: number): GeolocationError {
  return {
    code,
    message: 'native error',
    PERMISSION_DENIED: 1,
    POSITION_UNAVAILABLE: 2,
    TIMEOUT: 3,
  };
}

async function flush() {
  for (let i = 0; i < 10; i++) {
    await Promise.resolve();
  }
}

function latestWatch() {
  const call = watch.mock.calls[watch.mock.calls.length - 1];
  if (!call) {
    throw new Error('GPS watch has not started');
  }
  return call;
}

function emit(accuracy: number) {
  const position: GeolocationResponse = {
    coords: {
      latitude: 43.615,
      longitude: -116.202,
      altitude: null,
      accuracy,
      altitudeAccuracy: null,
      heading: null,
      speed: null,
    },
    timestamp: Date.now(),
  };
  latestWatch()[0](position);
}

async function start(signal?: AbortSignal) {
  const promise = detectLocation(signal);
  await flush();
  return { promise };
}

function locationInfo(accuracy?: number): LocationInfo {
  return {
    lat: 43.615,
    lng: -116.202,
    accuracy,
    name: '',
    address: '',
    locality: 'Boise',
    administrativeArea: 'Idaho',
    country: 'US',
  };
}

async function renderScreen(
  initial: LocationInfo | null,
  onContinue = jest.fn(),
) {
  await act(async () => {
    renderer = ReactTestRenderer.create(
      <LocationScreen
        initial={initial}
        onContinue={onContinue}
        onBack={jest.fn()}
      />,
    );
  });
  return current();
}

function current(): ReactTestRenderer.ReactTestRenderer {
  if (!renderer) {
    throw new Error('not rendered');
  }
  return renderer;
}

function continueButton() {
  const found = current().root.findAll(
    n =>
      n.props.accessibilityLabel === 'CONTINUE' &&
      typeof n.props.onPress === 'function',
  )[0];
  if (!found) {
    throw new Error('Continue button not found');
  }
  return found;
}

function renderedText(): string {
  return current()
    .root.findAll(n => (n.type as unknown) === 'Text')
    .map(n => {
      const children: unknown = n.props.children;
      return Array.isArray(children)
        ? children.join('')
        : String(children ?? '');
    })
    .join('\n');
}

async function unmount() {
  const active = renderer;
  renderer = null;
  if (active) {
    await act(async () => {
      active.unmount();
    });
  }
}

beforeAll(() => {
  Object.defineProperty(Platform, 'OS', { configurable: true, value: 'ios' });
});

afterAll(() => {
  if (originalOS) {
    Object.defineProperty(Platform, 'OS', originalOS);
  }
});

beforeEach(() => {
  jest.clearAllMocks();
  jest.useFakeTimers();
  watch.mockImplementation(() => 1);
  requestAuthorization.mockImplementation(success => {
    success?.();
  });
});

afterEach(async () => {
  await unmount();
  jest.useRealTimers();
});

describe('detectLocation accuracy', () => {
  it.each([0, 5])(
    'accepts a %s m target fix immediately and stops the watch',
    async accuracy => {
      const { promise } = await start();
      emit(accuracy);
      await expect(promise).resolves.toMatchObject({ accuracy });
      expect(clearWatch).toHaveBeenCalledWith(1);
      expect(jest.getTimerCount()).toBe(0);
    },
  );

  it.each([8, 15])(
    'keeps refining after the first acceptable %s m fix',
    async accuracy => {
      const { promise } = await start();
      let settled = false;
      void promise.then(() => {
        settled = true;
      });
      emit(accuracy);
      await flush();
      expect(settled).toBe(false);
      jest.advanceTimersByTime(REFINE_WINDOW_MS);
      await expect(promise).resolves.toMatchObject({ accuracy });
      expect(clearWatch).toHaveBeenCalledWith(1);
    },
  );

  it('takes a tighter fix that arrives during the refine window', async () => {
    const { promise } = await start();
    emit(12);
    emit(4);
    await expect(promise).resolves.toMatchObject({ accuracy: 4 });
    expect(clearWatch).toHaveBeenCalledWith(1);
  });

  it.each([15.1, 30, 50, 80])(
    'waits the full window before returning a coarse %s m fix',
    async accuracy => {
      const { promise } = await start();
      let settled = false;
      void promise.then(() => {
        settled = true;
      });
      emit(accuracy);
      jest.advanceTimersByTime(FIX_WINDOW_MS - 1);
      await flush();
      expect(settled).toBe(false);
      jest.advanceTimersByTime(1);
      await expect(promise).resolves.toMatchObject({ accuracy });
      expect(clearWatch).toHaveBeenCalledWith(1);
      expect(jest.getTimerCount()).toBe(0);
    },
  );

  it('returns the best coarse fix when the window ends', async () => {
    const { promise } = await start();
    emit(80);
    emit(25);
    emit(35);
    jest.advanceTimersByTime(FIX_WINDOW_MS);
    await expect(promise).resolves.toMatchObject({ accuracy: 25 });
  });

  it('ignores invalid readings and rejects when no valid fix arrives', async () => {
    const { promise } = await start();
    const rejected = expect(promise).rejects.toThrow('Could not get a GPS fix');
    emit(Number.NaN);
    emit(-5);
    emit(Number.POSITIVE_INFINITY);
    jest.advanceTimersByTime(FIX_WINDOW_MS);
    await rejected;
    expect(clearWatch).toHaveBeenCalledWith(1);
  });

  it('rejects immediately when permission is revoked during the watch', async () => {
    const { promise } = await start();
    latestWatch()[1]?.(geoError(1));
    await expect(promise).rejects.toThrow('Location access is not available');
    expect(clearWatch).toHaveBeenCalledWith(1);
    expect(jest.getTimerCount()).toBe(0);
  });

  it('does not start a watch when permission is denied', async () => {
    requestAuthorization.mockImplementation((_success, failure) => {
      failure?.(geoError(1));
    });
    await expect(detectLocation()).rejects.toThrow(
      'Location access is not available',
    );
    expect(watch).not.toHaveBeenCalled();
  });

  it('does not pass the ignored timeout option to watchPosition', async () => {
    const { promise } = await start();
    expect(latestWatch()[2]).not.toHaveProperty('timeout');
    emit(5);
    await promise;
  });

  it('stops the watch and timer when aborted', async () => {
    const controller = new AbortController();
    const { promise } = await start(controller.signal);
    controller.abort();
    await expect(promise).rejects.toThrow('cancelled');
    expect(clearWatch).toHaveBeenCalledWith(1);
    expect(jest.getTimerCount()).toBe(0);
  });

  it('does not start a watch for an already aborted request', async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(detectLocation(controller.signal)).rejects.toThrow(
      'cancelled',
    );
    expect(watch).not.toHaveBeenCalled();
  });
});

describe('LocationScreen', () => {
  it('shows READY and allows continuing at 15 m', async () => {
    const onContinue = jest.fn();
    await renderScreen(locationInfo(15), onContinue);
    expect(renderedText()).toContain('READY');
    expect(renderedText()).toContain('Location locked · 15 m');
    expect(continueButton().props.disabled).toBe(false);
    await act(async () => {
      continueButton().props.onPress();
    });
    expect(onContinue).toHaveBeenCalledTimes(1);
  });

  it.each([15.1, 30, 80, -1, undefined])(
    'blocks continuing for coarse or invalid accuracy %s',
    async accuracy => {
      const onContinue = jest.fn();
      await renderScreen(locationInfo(accuracy), onContinue);
      const text = renderedText();
      expect(text).toContain('NEEDS BETTER FIX');
      expect(text).toContain('Approximate location');
      expect(continueButton().props.disabled).toBe(true);
      await act(async () => {
        continueButton().props.onPress();
      });
      expect(onContinue).not.toHaveBeenCalled();
    },
  );

  it('shows a coarse GPS result as needing a better fix without raw coordinates', async () => {
    await renderScreen(null);
    await act(async () => {
      await flush();
      emit(80);
      jest.advanceTimersByTime(FIX_WINDOW_MS);
      await flush();
    });
    const text = renderedText();
    expect(text).toContain('NEEDS BETTER FIX');
    expect(text).toContain('Approximate location · 80 m');
    expect(text).not.toContain('43.615');
    expect(text).not.toContain('-116.202');
    expect(continueButton().props.disabled).toBe(true);
  });

  it.each([
    [1, true],
    [3, false],
  ])(
    'shows Open Settings for GPS error %s only when useful',
    async (code, expected) => {
      await renderScreen(null);
      await act(async () => {
        await flush();
        latestWatch()[1]?.(geoError(code));
        jest.advanceTimersByTime(FIX_WINDOW_MS);
        await flush();
      });
      expect(renderedText()).toContain('GPS required');
      expect(renderedText().includes('Open Settings')).toBe(expected);
    },
  );

  it('stops GPS and does not update state after unmount', async () => {
    const consoleError = jest
      .spyOn(console, 'error')
      .mockImplementation(() => {});
    try {
      const timeoutSpy = jest.spyOn(globalThis, 'setTimeout');
      const clearSpy = jest.spyOn(globalThis, 'clearTimeout');
      await renderScreen(null);
      expect(watch).toHaveBeenCalledTimes(1);
      const index = timeoutSpy.mock.calls.findIndex(
        (call: Parameters<typeof setTimeout>) => call[1] === FIX_WINDOW_MS,
      );
      expect(index).toBeGreaterThanOrEqual(0);
      const gpsTimer: unknown = timeoutSpy.mock.results[index].value;
      const lateCallback = latestWatch()[0];
      await unmount();
      expect(clearWatch).toHaveBeenCalledWith(1);
      expect(clearSpy).toHaveBeenCalledWith(gpsTimer);
      timeoutSpy.mockRestore();
      clearSpy.mockRestore();
      await act(async () => {
        lateCallback({
          coords: {
            latitude: 43.615,
            longitude: -116.202,
            altitude: null,
            accuracy: 5,
            altitudeAccuracy: null,
            heading: null,
            speed: null,
          },
          timestamp: Date.now(),
        });
        await flush();
      });
      expect(consoleError).not.toHaveBeenCalled();
    } finally {
      consoleError.mockRestore();
    }
  });

  it('aborts the previous capture when the user refreshes', async () => {
    await renderScreen(null);
    const refresh = current().root.findAll(
      n =>
        typeof n.props.onPress === 'function' &&
        n.props.title === 'Try GPS again',
    )[0];
    expect(refresh).toBeDefined();
    await act(async () => {
      refresh.props.onPress();
      await flush();
    });
    expect(clearWatch).toHaveBeenCalledTimes(1);
    expect(watch).toHaveBeenCalledTimes(2);
    await act(async () => {
      emit(4);
      await flush();
    });
    expect(renderedText()).toContain('Location locked · 4 m');
    expect(renderedText()).not.toContain('cancelled');
  });
});
