import {PermissionsAndroid, Platform} from 'react-native';
import Geolocation from '@react-native-community/geolocation';
import {reverseGeocode} from '@inoxialabs/react-native-nitro-location-geocoder';
import type {LocationInfo} from '../types';

export const MAX_SWEEP_ACCURACY_METERS = 15;
export const COARSE_FALLBACK_ACCURACY_METERS = 50;
export const FIX_WINDOW_MS = 18000;

Geolocation.setRNConfiguration({
  // Request permission explicitly so the location timeout does not run while
  // the user is still reading the iOS permission sheet.
  skipPermissionRequests: true,
  authorizationLevel: 'whenInUse',
  enableBackgroundLocationUpdates: false,
  locationProvider: 'auto',
});

type NativeGeoError = {
  code?: number;
  message?: string;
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

function getPosition(): Promise<{
  lat: number;
  lng: number;
  accuracy: number;
}> {
  return new Promise((resolve, reject) => {
    Geolocation.getCurrentPosition(
      position =>
        resolve({
          lat: position.coords.latitude,
          lng: position.coords.longitude,
          accuracy: position.coords.accuracy,
        }),
      reject,
      {
        enableHighAccuracy: true,
        timeout: 30000,
        maximumAge: 0,
      },
    );
  });
}

function wait(ms: number) {
  return new Promise<void>(resolve => setTimeout(() => resolve(), ms));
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

async function getAccuratePosition(): Promise<{
  lat: number;
  lng: number;
  accuracy: number;
}> {
  return new Promise((resolve, reject) => {
    let bestFix: {
      lat: number;
      lng: number;
      accuracy: number;
    } | null = null;
    let lastError: unknown = null;
    let resolved = false;

    const watchId = Geolocation.watchPosition(
      position => {
        const accuracy = position.coords.accuracy;
        if (!Number.isFinite(accuracy)) {
          return;
        }
        if (!bestFix || accuracy < bestFix.accuracy) {
          bestFix = {
            lat: position.coords.latitude,
            lng: position.coords.longitude,
            accuracy,
          };
        }
        if (accuracy <= MAX_SWEEP_ACCURACY_METERS) {
          resolved = true;
          Geolocation.clearWatch(watchId);
          clearTimeout(timerId);
          resolve(bestFix);
        }
      },
      error => {
        lastError = error;
      },
      {
        enableHighAccuracy: true,
        maximumAge: 0,
        distanceFilter: 0,
        timeout: FIX_WINDOW_MS,
      },
    );

    const timerId = setTimeout(() => {
      if (resolved) return;
      resolved = true;
      Geolocation.clearWatch(watchId);
      if (bestFix && Number.isFinite(bestFix.accuracy) && bestFix.accuracy <= COARSE_FALLBACK_ACCURACY_METERS) {
        resolve(bestFix);
      } else if (lastError) {
        reject(friendlyLocationError(lastError));
      } else if (bestFix) {
        reject(
          new Error(
            `GPS accuracy is about ${Math.round(
              bestFix.accuracy,
            )} m. Safeteed requires ${MAX_SWEEP_ACCURACY_METERS} m accuracy or better before continuing.`,
          ),
        );
      } else {
        reject(friendlyLocationError(lastError));
      }
    }, FIX_WINDOW_MS);
  });
}

export async function detectLocation(): Promise<LocationInfo> {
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

  const position = await getAccuratePosition();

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
