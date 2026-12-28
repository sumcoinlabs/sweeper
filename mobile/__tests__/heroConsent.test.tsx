import React from 'react';
import ReactTestRenderer, { act } from 'react-test-renderer';
import { StyleSheet, Text } from 'react-native';

jest.mock('react-native-file-access', () => ({
  __esModule: true,
  Dirs: { DocumentDir: '/mock/DocumentDir' },
  FileSystem: {
    exists: jest.fn(async () => false),
    readFile: jest.fn(async () => ''),
    writeFile: jest.fn(async () => undefined),
  },
}));

import { PrimaryButton } from '../src/components/ui';
import { ConsentGate, loadConsent } from '../src/components/ConsentGate';

let renderer: ReactTestRenderer.ReactTestRenderer | null = null;

function createRenderer(node: React.ReactElement) {
  let result: ReactTestRenderer.ReactTestRenderer | null = null;
  act(() => {
    result = ReactTestRenderer.create(node);
  });
  return result!;
}

function primary(): ReactTestRenderer.ReactTestInstance {
  if (!renderer) throw new Error('not rendered');
  const found = renderer.root.findAll(
    n => n.props.accessibilityRole === 'button' && typeof n.props.style === 'function' && typeof n.props.onPress === 'function',
  )[0];
  if (!found) throw new Error('Primary button not found');
  return found;
}

afterEach(() => {
  const current = renderer;
  renderer = null;
  if (current) {
    act(() => current.unmount());
  }
});

describe('PrimaryButton', () => {
  it('hero PrimaryButton has minHeight 64 and fontSize 19', () => {
    renderer = createRenderer(
      <PrimaryButton title="Hero" hero onPress={() => {}} />
    );
    const button = primary();
    expect(StyleSheet.flatten(button.props.style({ pressed: false })).minHeight).toBe(64);
    expect(StyleSheet.flatten(renderer.root.findByType(Text).props.style).fontSize).toBe(19);
  });

  it('normal PrimaryButton has minHeight 56 and fontSize 16', () => {
    renderer = createRenderer(
      <PrimaryButton title="Normal" onPress={() => {}} />
    );
    const button = primary();
    expect(StyleSheet.flatten(button.props.style({ pressed: false })).minHeight).toBe(56);
    expect(StyleSheet.flatten(renderer.root.findByType(Text).props.style).fontSize).toBe(16);
  });

  it('has accessibilityRole button and accessibilityLabel equal to title', () => {
    renderer = createRenderer(
      <PrimaryButton title="My Button" onPress={() => {}} />
    );
    const button = primary();
    expect(button.props.accessibilityRole).toBe('button');
    expect(button.props.accessibilityLabel).toBe('My Button');
  });

  it('pressing calls onPress once', () => {
    const onPress = jest.fn();
    renderer = createRenderer(
      <PrimaryButton title="Press" onPress={onPress} />
    );
    const button = primary();
    act(() => {
      button.props.onPress();
    });
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('disabled sets accessibilityState.disabled and disables the button', () => {
    renderer = createRenderer(
      <PrimaryButton title="Disabled" onPress={() => {}} disabled />
    );
    const button = primary();
    expect(button.props.disabled).toBe(true);
    expect(button.props.accessibilityState?.disabled).toBe(true);
  });

  it('loading sets busy true and disables the button', () => {
    renderer = createRenderer(
      <PrimaryButton title="Loading" onPress={() => {}} loading />
    );
    const button = primary();
    expect(button.props.disabled).toBe(true);
    expect(button.props.accessibilityState?.busy).toBe(true);
  });
});

describe('ConsentGate', () => {
  it('checked state shows checkbox and helper text', () => {
    const onChange = jest.fn();
    renderer = createRenderer(
      <ConsentGate confirmed16Plus onChange={onChange} />
    );
    const cb = renderer.root.findAll(n => n.props.testID === 'consent-checkbox' && typeof n.props.onPress === 'function');
    const hostCheckboxes = renderer.root.findAll(n => (n.type as unknown) === 'View' && n.props.accessibilityRole === 'checkbox');
    expect(hostCheckboxes).toHaveLength(1);
    expect(cb[0].props.accessibilityLabel).toBe('I am 16 or older');
    expect(cb[0].props.accessibilityState?.checked).toBe(true);
    const helper = renderer.root.findByProps({ testID: 'consent-helper' });
    expect(helper.props.children).toBe('Required to submit reports. You can still scan.');
    act(() => {
      cb[0].props.onPress();
    });
    expect(onChange).toHaveBeenCalledWith(false);
  });

  it('unchecked state shows blocked and helper, pressing calls onChange(true)', () => {
    const onChange = jest.fn();
    renderer = createRenderer(
      <ConsentGate confirmed16Plus={false} onChange={onChange} />
    );
    expect(renderer.root.findByProps({ testID: 'consent-blocked' })).toBeDefined();
    expect(renderer.root.findByProps({ testID: 'consent-helper' })).toBeDefined();
    const cb = renderer.root.findAll(n => n.props.testID === 'consent-checkbox' && typeof n.props.onPress === 'function');
    act(() => {
      cb[0].props.onPress();
    });
    expect(onChange).toHaveBeenCalledWith(true);
  });
});

describe('loadConsent', () => {
  it('returns true when file does not exist', async () => {
    expect(await loadConsent()).toBe(true);
  });

  it('returns false when file exists with confirmed16Plus false', async () => {
    const fa = require('react-native-file-access');
    fa.FileSystem.exists.mockImplementationOnce(async () => true);
    fa.FileSystem.readFile.mockImplementationOnce(async () => JSON.stringify({ confirmed16Plus: false }));
    expect(await loadConsent()).toBe(false);
  });
});
