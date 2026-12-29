/**
 * @format
 */

// Native geolocation is not linked in the Jest environment; mock it so App renders.
jest.mock('@react-native-community/geolocation', () => ({
  __esModule: true,
  default: {
    getCurrentPosition: jest.fn(),
    watchPosition: jest.fn(() => 0),
    clearWatch: jest.fn(),
    stopObserving: jest.fn(),
    requestAuthorization: jest.fn(),
    setRNConfiguration: jest.fn(),
  },
}));

jest.mock('@inoxialabs/react-native-nitro-location-geocoder', () => ({
  __esModule: true,
  reverseGeocode: jest.fn(async () => []),
}));

// Nitro native modules are unavailable under Jest.
jest.mock('react-native-nitro-modules', () => ({
  __esModule: true,
  NitroModules: {
    createHybridObject: jest.fn(() => ({})),
    box: jest.fn(() => ({})),
  },
  getHostComponent: jest.fn(() => 'NitroHostComponent'),
  callback: jest.fn((fn: unknown) => fn),
}));

jest.mock('react-native-tcp-socket', () => ({
  __esModule: true,
  default: {createConnection: jest.fn(), createServer: jest.fn()},
}));

jest.mock('@sfourdrinier/react-native-ble-plx', () => ({
  __esModule: true,
  BleManager: jest.fn(() => ({
    state: jest.fn(async () => 'PoweredOn'),
    onStateChange: jest.fn(() => ({remove: jest.fn()})),
    startDeviceScan: jest.fn(),
    stopDeviceScan: jest.fn(),
    destroy: jest.fn(),
  })),
  State: {PoweredOn: 'PoweredOn'},
}));

jest.mock('react-native-sound', () => {
  const Sound = jest.fn(() => ({
    play: jest.fn(),
    stop: jest.fn(),
    release: jest.fn(),
  }));
  (Sound as unknown as {setCategory: jest.Mock}).setCategory = jest.fn();
  return {__esModule: true, default: Sound};
});

jest.mock('react-native-vision-camera', () => ({
  __esModule: true,
  Camera: 'Camera',
  useCameraDevice: jest.fn(() => undefined),
  useCameraPermission: jest.fn(() => ({
    hasPermission: false,
    requestPermission: jest.fn(async () => false),
  })),
  usePhotoOutput: jest.fn(() => ({})),
}));

jest.mock('react-native-vision-camera-resizer', () => ({__esModule: true}));
jest.mock('react-native-vision-camera-worklets', () => ({__esModule: true}));
jest.mock('react-native-worklets', () => ({
  __esModule: true,
  scheduleOnRN: jest.fn(
    (fn: (...a: unknown[]) => unknown, ...args: unknown[]) => fn(...args),
  ),
  scheduleOnUI: jest.fn(),
  runOnJS: jest.fn((fn: unknown) => fn),
  runOnUI: jest.fn((fn: unknown) => fn),
}));

jest.mock('react-native-file-access', () => ({
  __esModule: true,
  Dirs: {DocumentDir: '/tmp/docs', CacheDir: '/tmp/cache'},
  FileSystem: {
    exists: jest.fn(async () => false),
    readFile: jest.fn(async () => ''),
    writeFile: jest.fn(async () => undefined),
    stat: jest.fn(async () => ({size: 0})),
    unlink: jest.fn(async () => undefined),
  },
}));

import React from 'react';
import ReactTestRenderer from 'react-test-renderer';
import App from '../App';

test('renders correctly', async () => {
  await ReactTestRenderer.act(async () => {
    ReactTestRenderer.create(<App />);
    await Promise.resolve();
    await Promise.resolve();
  });
});
