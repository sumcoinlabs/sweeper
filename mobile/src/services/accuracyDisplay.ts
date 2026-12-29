import {NativeModules, Platform} from 'react-native';

const METERS_TO_FEET = 3.280839895;
const FEET_PER_MILE = 5280;
const METERS_PER_KM = 1000;
/** Switch imperial GPS labels to miles once the rounded foot value reaches this. */
const IMPERIAL_MILES_FROM_FEET = 1000;

/** Regions that use feet/miles for everyday distance, including GPS readouts. */
const IMPERIAL_REGIONS = new Set([
  'US',
  'LR',
  'MM',
  'PR',
  'GU',
  'VI',
  'AS',
  'MP',
  'UM',
]);

type LocaleModules = {
  SettingsManager?: {
    settings?: {
      AppleLocale?: string;
      AppleLanguages?: string[];
    };
  };
  I18nManager?: {
    localeIdentifier?: string;
  };
};

function normalizeLocale(locale: string): string {
  return locale.trim().replace(/_/g, '-');
}

/**
 * Device language/region, not a GPS country lookup.
 * Prefers the OS locale identifier, then Intl.
 */
export function getDeviceLocale(): string {
  const modules = NativeModules as LocaleModules;
  try {
    if (Platform.OS === 'ios') {
      const apple =
        modules.SettingsManager?.settings?.AppleLocale ||
        modules.SettingsManager?.settings?.AppleLanguages?.[0];
      if (apple) {
        return normalizeLocale(apple);
      }
    }
    const android = modules.I18nManager?.localeIdentifier;
    if (android) {
      return normalizeLocale(android);
    }
  } catch {
    // Fall through to Intl.
  }
  try {
    const intl = Intl.DateTimeFormat().resolvedOptions().locale;
    if (intl) {
      return normalizeLocale(intl);
    }
  } catch {
    // Fall through to a metric default.
  }
  return 'en-GB';
}

function measurementOverride(locale: string): 'imperial' | 'metric' | null {
  const match = normalizeLocale(locale)
    .toLowerCase()
    .match(/(?:^|-)u(?:-[a-z0-9]+)*-ms-(ussystem|uksystem|metric)(?:-|$)/);
  if (!match) {
    return null;
  }
  return match[1] === 'metric' ? 'metric' : 'imperial';
}

function regionFromLocale(locale: string): string {
  const parts = normalizeLocale(locale).split('-');
  for (let i = 1; i < parts.length; i += 1) {
    const part = parts[i];
    if (part.toLowerCase() === 'u') {
      break;
    }
    if (/^[A-Za-z]{2}$/.test(part) || /^\d{3}$/.test(part)) {
      return part.toUpperCase();
    }
  }
  return '';
}

/** True when the device region/measurement setting uses feet and miles. */
export function usesImperialUnits(locale: string = getDeviceLocale()): boolean {
  const override = measurementOverride(locale);
  if (override) {
    return override === 'imperial';
  }
  return IMPERIAL_REGIONS.has(regionFromLocale(locale));
}

function formatMiles(feet: number): string {
  const miles = feet / FEET_PER_MILE;
  if (miles >= 10) {
    return `${Math.round(miles)} mi`;
  }
  const rounded = Math.round(miles * 10) / 10;
  return `${rounded} mi`;
}

function formatKilometers(meters: number): string {
  const km = meters / METERS_PER_KM;
  if (km >= 10) {
    return `${Math.round(km)} km`;
  }
  const rounded = Math.round(km * 10) / 10;
  return `${rounded} km`;
}

/**
 * Display-only conversion of a GPS accuracy radius stored in meters.
 * Does not change persisted evidence, GPS, or EXIF values.
 */
export function formatAccuracyDistance(
  meters: number,
  locale: string = getDeviceLocale(),
): string {
  if (!Number.isFinite(meters) || meters < 0) {
    return '';
  }
  if (usesImperialUnits(locale)) {
    const feet = Math.round(meters * METERS_TO_FEET);
    if (feet >= IMPERIAL_MILES_FROM_FEET) {
      return formatMiles(feet);
    }
    return `${feet} ft`;
  }
  if (meters >= METERS_PER_KM) {
    return formatKilometers(meters);
  }
  return `${Math.round(meters)} m`;
}

export function locationLockLabel(
  meters: number | undefined,
  accurate: boolean,
  locale: string = getDeviceLocale(),
): string {
  if (meters == null || !Number.isFinite(meters) || meters < 0) {
    return accurate ? 'Location locked' : 'Approximate location';
  }
  const distance = formatAccuracyDistance(meters, locale);
  if (!distance) {
    return accurate ? 'Location locked' : 'Approximate location';
  }
  return accurate
    ? `Location locked · ${distance}`
    : `Approximate location · ${distance}`;
}

export function accuracyRequirementLabel(
  meters: number,
  locale: string = getDeviceLocale(),
): string {
  const distance = formatAccuracyDistance(meters, locale);
  return distance ? `Needs ${distance} or better` : 'Needs a better GPS fix';
}
