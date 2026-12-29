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

const mockFiles = new Map<string, string>();

jest.mock('react-native-file-access', () => ({
  __esModule: true,
  Dirs: {DocumentDir: '/tmp/docs', CacheDir: '/tmp/cache'},
  FileSystem: {
    exists: jest.fn(async (path: string) => mockFiles.has(path)),
    readFile: jest.fn(async (path: string) => {
      const value = mockFiles.get(path);
      if (value === undefined) {
        throw new Error('missing');
      }
      return value;
    }),
    writeFile: jest.fn(async (path: string, content: string) => {
      mockFiles.set(path, content);
    }),
    stat: jest.fn(async () => ({size: 0})),
    unlink: jest.fn(async (path: string) => {
      mockFiles.delete(path);
    }),
  },
}));

import React from 'react';
import ReactTestRenderer, {act} from 'react-test-renderer';
import {SafeAreaProvider} from 'react-native-safe-area-context';
import App from '../App';
import {OnboardingScreen} from '../src/screens/OnboardingScreen';
import {CONSENT_FILE} from '../src/components/ConsentGate';

const metrics = {
  frame: {x: 0, y: 0, width: 390, height: 844},
  insets: {top: 47, left: 0, right: 0, bottom: 34},
};

let renderer: ReactTestRenderer.ReactTestRenderer | null = null;

async function flush() {
  for (let i = 0; i < 12; i++) {
    await Promise.resolve();
  }
}

async function render(node: React.ReactElement) {
  await act(async () => {
    renderer = ReactTestRenderer.create(
      <SafeAreaProvider initialMetrics={metrics}>{node}</SafeAreaProvider>,
    );
    await flush();
  });
  return renderer!;
}

function textOf(tree: ReactTestRenderer.ReactTestRenderer): string {
  return tree.root
    .findAll(n => (n.type as unknown) === 'Text')
    .map(n => {
      const children: unknown = n.props.children;
      return Array.isArray(children) ? children.join('') : String(children ?? '');
    })
    .join('\n');
}

function buttonByTitle(tree: ReactTestRenderer.ReactTestRenderer, title: string) {
  const found = tree.root.findAll(
    n =>
      n.props.accessibilityRole === 'button' &&
      n.props.accessibilityLabel === title &&
      typeof n.props.onPress === 'function',
  )[0];
  if (!found) {
    throw new Error(`Button not found: ${title}`);
  }
  return found;
}

afterEach(() => {
  const current = renderer;
  renderer = null;
  mockFiles.clear();
  if (current) {
    act(() => current.unmount());
  }
});

describe('first-launch onboarding age gate', () => {
  it('shows onboarding on first launch before home or scan UI', async () => {
    const tree = await render(<App />);
    const text = textOf(tree);
    expect(tree.root.findByProps({testID: 'onboarding-screen'})).toBeDefined();
    expect(text).toContain('Check a room with more confidence');
    expect(text).not.toContain('Start Sweep');
    expect(text).not.toContain('Confirm your location');
  });

  it('keeps scan screens unreachable before age confirmation', async () => {
    const tree = await render(<App />);
    expect(textOf(tree)).not.toContain('Confirm your location');
    expect(textOf(tree)).not.toContain('Start Sweep');
    const skip = tree.root.findByProps({testID: 'onboarding-skip'});
    await act(async () => {
      skip.props.onPress();
    });
    expect(textOf(tree)).toContain('One quick confirmation');
    expect(textOf(tree)).not.toContain('Confirm your location');
    expect(textOf(tree)).not.toContain('Start Sweep');
  });

  it('disables Get started when the 16+ checkbox is unchecked', async () => {
    const tree = await render(
      <OnboardingScreen startAtAge onComplete={() => undefined} />,
    );
    const checkbox = tree.root.findAll(
      n => n.props.testID === 'consent-checkbox' && typeof n.props.onPress === 'function',
    )[0];
    expect(checkbox.props.accessibilityState?.checked).toBe(true);
    const start = buttonByTitle(tree, 'Get started');
    expect(start.props.disabled).toBe(false);
    await act(async () => {
      checkbox.props.onPress();
    });
    expect(buttonByTitle(tree, 'Get started').props.disabled).toBe(true);
    expect(tree.root.findByProps({testID: 'consent-blocked'})).toBeDefined();
  });

  it('skips onboarding when completion is persisted', async () => {
    mockFiles.set(
      CONSENT_FILE,
      JSON.stringify({confirmed16Plus: true, onboardingComplete: true}),
    );
    const tree = await render(<App />);
    const text = textOf(tree);
    expect(text).toContain('Start Sweep');
    expect(text).not.toContain('Check a room with more confidence');
    expect(tree.root.findAll(n => n.props.testID === 'onboarding-screen')).toHaveLength(0);
  });

  it('reopens the age gate when storage says not confirmed', async () => {
    mockFiles.set(
      CONSENT_FILE,
      JSON.stringify({confirmed16Plus: false, onboardingComplete: false}),
    );
    const tree = await render(<App />);
    expect(textOf(tree)).toContain('One quick confirmation');
    expect(textOf(tree)).not.toContain('Start Sweep');
  });
});
