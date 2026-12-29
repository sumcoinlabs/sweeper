import {NativeModules, PermissionsAndroid, Platform} from 'react-native';
import Geolocation from '@react-native-community/geolocation';
import {reverseGeocode} from '@inoxialabs/react-native-nitro-location-geocoder';
import type {LocationInfo} from '../types';

/** Continue is allowed at this accuracy or better. Stored values stay in meters. */
export const MAX_SWEEP_ACCURACY_METERS = 15;
/** Preferred lock. Settle early once a fix is this precise. */
export const TARGET_SWEEP_ACCURACY_METERS = 5;
/** Hard cap for the whole watch, including the refine window. */
export const FIX_WINDOW_MS = 12000;
/** Extra watch time after the first fix that meets MAX_SWEEP_ACCURACY_METERS. */
export const REFINE_WINDOW_MS = 6000;
const STABLE_SAMPLE_COUNT = 3;
const STABLE_ACCURACY_DELTA_METERS = 1.5;

Geolocation.setRNConfiguration({
  // Request permission explicitly so the location timeout does not run while
  // the user is still reading the iOS permission sheet.
  skipPermissionRequests: true,
  authorizationLevel: 'whenInUse',
  enableBackgroundLocationUpdates: false,
  // README: "auto" defaults to Android's LocationManager. Play Services uses
  // the fused provider and PRIORITY_HIGH_ACCURACY when enableHighAccuracy is on.
  locationProvider: 'playServices',
});

type NativeGeoError = {
  code?: number;
  message?: string;
};

export type GpsFix = {
  lat: number;
  lng: number;
  accuracy: number;
};

export type LocationProgress = GpsFix & {
  refining: boolean;
  sampleCount: number;
};

type PreciseLocationNative = {
  requestFullAccuracy?: () => Promise<boolean>;
};

async function requestLocationPermission(): Promise<boolean> {
  if (Platform.OS === 'ios') {
    return new Promise((resolve, reject) => {
      Geolocation.requestAuthorization(
        () => resolve(true),
        error => reject(error),
      );
    });
  }

  const result = await PermissionsAndroid.request(
    PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION,
    {
      title: 'Safeteed location access',
      message:
        'Safeteed needs precise location while you perform a sweep so the report can be tied to the correct property.',
      buttonPositive: 'Allow',
      buttonNegative: 'Not now',
    },
  );

  return result === PermissionsAndroid.RESULTS.GRANTED;
}

/**
 * The geolocation library maps enableHighAccuracy to kCLLocationAccuracyBest,
 * but it does not expose iOS temporary full accuracy. The Info.plist purpose
 * key SweepPreciseLocation is requested through a small native module.
 */
async function requestIosFullAccuracy(): Promise<void> {
  if (Platform.OS !== 'ios') {
    return;
  }
  const native = NativeModules.SafeteedPreciseLocation as
    | PreciseLocationNative
    | undefined;
  if (!native?.requestFullAccuracy) {
    return;
  }
  try {
    await native.requestFullAccuracy();
  } catch {
    // Reduced accuracy still produces a fix; the sweep gate handles coarse results.
  }
}

function friendlyLocationError(error: unknown): Error {
  const source = error as NativeGeoError;

  if (source?.code === 1) {
    return new Error(
      'Location access is not available to Safeteed. Enable Location Services and allow location access, then try again.',
    );
  }

  if (source?.code === 2) {
    return new Error(
      'Safeteed could not obtain a usable GPS fix. Move near a window or outdoors briefly and try again.',
    );
  }

  if (source?.code === 3) {
    return new Error(
      'Safeteed could not obtain a precise GPS fix in time. Try again with a clearer view of the sky.',
    );
  }

  return new Error(source?.message || 'Unable to get your current location.');
}

export function readingsHaveStabilized(accuracies: number[]): boolean {
  if (accuracies.length < STABLE_SAMPLE_COUNT) {
    return false;
  }
  const recent = accuracies.slice(-STABLE_SAMPLE_COUNT);
  const min = Math.min(...recent);
  const max = Math.max(...recent);
  return max - min <= STABLE_ACCURACY_DELTA_METERS;
}

export function shouldSettleRefinedFix(options: {
  bestAccuracy: number;
  recentAccuracies: number[];
  refineElapsedMs: number | null;
}): boolean {
  if (options.bestAccuracy <= TARGET_SWEEP_ACCURACY_METERS) {
    return true;
  }
  if (options.bestAccuracy > MAX_SWEEP_ACCURACY_METERS) {
    return false;
  }
  if (
    options.refineElapsedMs != null &&
    options.refineElapsedMs >= REFINE_WINDOW_MS
  ) {
    return true;
  }
  return readingsHaveStabilized(options.recentAccuracies);
}

async function getAccuratePosition(
  signal?: AbortSignal,
  onProgress?: (progress: LocationProgress) => void,
): Promise<GpsFix> {
  return new Promise((resolve, reject) => {
    let bestFix: GpsFix | null = null;
    let lastError: unknown = null;
    let settled = false;
    let timerId: ReturnType<typeof setTimeout>;
    let refineTimerId: ReturnType<typeof setTimeout> | null = null;
    let refineStartedAt: number | null = null;
    const recentAccuracies: number[] = [];
    let sampleCount = 0;

    function settle(value: GpsFix | Error) {
      if (settled) return;
      settled = true;
      Geolocation.clearWatch(watchId);
      clearTimeout(timerId);
      if (refineTimerId) {
        clearTimeout(refineTimerId);
      }
      if (signal) {
        signal.removeEventListener('abort', onAbort);
      }
      if (value instanceof Error) {
        reject(value);
      } else {
        resolve(value);
      }
    }

    function onAbort() {
      if (settled) return;
      settle(new Error('Location capture was cancelled.'));
    }

    function publishProgress() {
      if (!bestFix || !onProgress) {
        return;
      }
      onProgress({
        ...bestFix,
        refining: bestFix.accuracy > TARGET_SWEEP_ACCURACY_METERS,
        sampleCount,
      });
    }

    function maybeSettle() {
      if (!bestFix) {
        return;
      }
      const refineElapsedMs =
        refineStartedAt == null ? null : Date.now() - refineStartedAt;
      if (
        shouldSettleRefinedFix({
          bestAccuracy: bestFix.accuracy,
          recentAccuracies,
          refineElapsedMs,
        })
      ) {
        settle(bestFix);
      }
    }

    if (signal?.aborted) {
      reject(new Error('Location capture was cancelled.'));
      return;
    }

    if (signal) {
      signal.addEventListener('abort', onAbort, {once: true});
    }

    const watchId = Geolocation.watchPosition(
      position => {
        if (settled) return;
        const accuracy = position.coords.accuracy;
        if (!Number.isFinite(accuracy) || accuracy < 0) {
          return;
        }
        sampleCount += 1;
        recentAccuracies.push(accuracy);
        if (!bestFix || accuracy < bestFix.accuracy) {
          bestFix = {
            lat: position.coords.latitude,
            lng: position.coords.longitude,
            accuracy,
          };
        }
        publishProgress();

        if (
          bestFix.accuracy <= MAX_SWEEP_ACCURACY_METERS &&
          refineStartedAt == null
        ) {
          refineStartedAt = Date.now();
          refineTimerId = setTimeout(() => {
            if (settled || !bestFix) return;
            settle(bestFix);
          }, REFINE_WINDOW_MS);
        }

        maybeSettle();
      },
      error => {
        lastError = error;
        const err = error as NativeGeoError;
        if (err?.code === 1 && !settled) {
          settle(friendlyLocationError(error));
        }
      },
      {
        enableHighAccuracy: true,
        maximumAge: 0,
        distanceFilter: 0,
        interval: 1000,
        fastestInterval: 500,
      },
    );

    timerId = setTimeout(() => {
      if (settled) return;
      if (bestFix && Number.isFinite(bestFix.accuracy) && bestFix.accuracy >= 0) {
        settle(bestFix);
      } else if (lastError) {
        settle(friendlyLocationError(lastError));
      } else {
        settle(new Error('Could not get a GPS fix. Move near a window or outdoors and try again.'));
      }
    }, FIX_WINDOW_MS);
  });
}

export async function detectLocation(
  signal?: AbortSignal,
  onProgress?: (progress: LocationProgress) => void,
): Promise<LocationInfo> {
  let granted = false;

  try {
    granted = await requestLocationPermission();
  } catch (error) {
    throw friendlyLocationError(error);
  }

  if (!granted) {
    throw new Error(
      'Location permission was not granted. Safeteed cannot start a property sweep without GPS.',
    );
  }

  if (signal?.aborted) {
    throw new Error('Location capture was cancelled.');
  }

  await requestIosFullAccuracy();

  if (signal?.aborted) {
    throw new Error('Location capture was cancelled.');
  }

  const position = await getAccuratePosition(signal, onProgress);

  if (signal?.aborted) {
    throw new Error('Location capture was cancelled.');
  }

  let locality = '';
  let administrativeArea = '';
  let country = '';

  try {
    const geo = await reverseGeocode(position.lat, position.lng, '');
    locality = geo.locality || geo.subLocality || '';
    administrativeArea = geo.administrativeArea || '';
    country = geo.country || '';
  } catch {
    // Coordinates remain authoritative. Street-level native geocoding is a
    // later property-identification milestone.
  }

  return {
    ...position,
    name: '',
    address: '',
    locality,
    administrativeArea,
    country,
  };
}
