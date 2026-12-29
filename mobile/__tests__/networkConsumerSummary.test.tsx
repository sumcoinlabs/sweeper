// Copyright (c) 2026 Sumtoshi. All rights reserved. This code is not to be distributed.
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

import React from 'react';
import ReactTestRenderer, {act} from 'react-test-renderer';
import {SafeAreaProvider} from 'react-native-safe-area-context';
import {Text} from 'react-native';
import {NetworkScreen} from '../src/screens/NetworkScreen';
import type {NetworkDevice} from '../src/types';

jest.mock('../src/services/mdnsMulticastScanner', () => ({
  getLastMdnsMulticastReport: () => ({status: 'ok', note: 'Found services'}),
}));

jest.mock('react-native-network-info', () => ({
  NetworkInfo: {
    getIPV4Address: () => Promise.resolve('192.168.1.1'),
  },
}));

const mockDevices: NetworkDevice[] = [
  {
    ip: '192.168.1.10',
    hostname: 'camera-local',
    assessment: {
      category: 'network_video',
      evidenceLevel: 'strong',
      userTitle: 'Possible IP camera or video recorder',
      userSummary: 'This device responded to a standard network video-streaming protocol.',
      backendReview: true,
      networkOnlyThreatEligible: false,
      evidenceCodes: ['RTSP_CONFIRMED'],
    },
    fingerprints: [{protocol: 'rtsp', port: 554, confirmed: true, summary: 'RTSP stream confirmed'}],
    openPorts: [],
    suspicionScore: 0,
    reasons: [],
  },
];

describe('NetworkScreen consumer summary', () => {
  function flatten(value: unknown): string {
    if (typeof value === 'string' || typeof value === 'number') {
      return String(value);
    }
    if (Array.isArray(value)) {
      return value.map(flatten).join('');
    }
    return '';
  }

  function getAllText(tree: ReactTestRenderer.ReactTestRenderer): string {
    return tree.root
      .findAllByType(Text)
      .map(node => flatten(node.props.children))
      .join('\n');
  }

  it('shows plain-language summary and hides technical cards by default', async () => {
    let tree: ReactTestRenderer.ReactTestRenderer;
    act(() => {
      tree = ReactTestRenderer.create(
        <SafeAreaProvider initialMetrics={{frame: {x: 0, y: 0, width: 390, height: 844}, insets: {top: 47, left: 0, right: 0, bottom: 34}}}>
          <NetworkScreen initial={mockDevices} onContinue={() => {}} onBack={() => {}} />
        </SafeAreaProvider>,
      );
    });

    const text = getAllText(tree!);
    expect(text).toContain('worth a closer look');
    expect(text).not.toContain('NETWORK VIDEO FINDING');
    expect(text).not.toContain('Multicast DNS-SD');
    expect(text).not.toContain('EXPORT FINDINGS');
    expect(text).not.toContain('Export findings');
    expect(text).not.toContain('Step 1: Scan this room');
    await act(async () => {
      tree!.unmount();
    });
  });

  it('toggles Technical details and reveals technical content', async () => {
    let tree: ReactTestRenderer.ReactTestRenderer;
    act(() => {
      tree = ReactTestRenderer.create(
        <SafeAreaProvider initialMetrics={{frame: {x: 0, y: 0, width: 390, height: 844}, insets: {top: 47, left: 0, right: 0, bottom: 34}}}>
          <NetworkScreen initial={mockDevices} onContinue={() => {}} onBack={() => {}} />
        </SafeAreaProvider>,
      );
    });

    const textBefore = getAllText(tree!);
    expect(textBefore).not.toContain('NETWORK VIDEO FINDING');

    const toggleNode = tree!.root
      .findAll(
        node =>
          node.props.accessibilityRole === 'button' &&
          typeof node.props.onPress === 'function' &&
          node.findAllByType(Text).some(t => flatten(t.props.children).includes('Technical details')),
      )
      .pop();

    expect(toggleNode).toBeTruthy();
    act(() => {
      (toggleNode as any).props.onPress();
    });

    const textAfter = getAllText(tree!);
    expect(textAfter).toContain('NETWORK VIDEO FINDING');
    // Multicast card only appears after a live scan, so it is not asserted here.
    await act(async () => {
      tree!.unmount();
    });
  });
});