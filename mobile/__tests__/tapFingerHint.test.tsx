import React from 'react';
import ReactTestRenderer, {act} from 'react-test-renderer';
import {TapFingerHint} from '../src/components/TapFingerHint';
import {FirstRunTutorial} from '../src/components/FirstRunTutorial';

jest.mock('react-native-safe-area-context', () => {
  const inset = {top: 0, right: 0, bottom: 0, left: 0};
  const frame = {x: 0, y: 0, width: 390, height: 844};
  return {
    __esModule: true,
    SafeAreaProvider: ({children}: {children: React.ReactNode}) => children,
    SafeAreaView: ({children}: {children: React.ReactNode}) => children,
    useSafeAreaInsets: () => inset,
    useSafeAreaFrame: () => frame,
    initialWindowMetrics: {insets: inset, frame},
  };
});

jest.mock('../src/components/BrandLogo', () => ({
  BrandLogo: () => null,
}));

jest.mock('react-native-file-access', () => ({
  __esModule: true,
  Dirs: {DocumentDir: '/mock/DocumentDir'},
  FileSystem: {
    exists: jest.fn(async () => false),
    readFile: jest.fn(async () => ''),
    writeFile: jest.fn(async () => undefined),
  },
}));

type Renderer = ReactTestRenderer.ReactTestRenderer;

async function renderTutorial(): Promise<Renderer> {
  let renderer!: Renderer;
  await act(async () => {
    renderer = ReactTestRenderer.create(<FirstRunTutorial />);
  });
  return renderer;
}

function hints(renderer: Renderer) {
  return renderer.root.findAll(
    node =>
      node.props.testID === 'tap-finger-hint' &&
      typeof node.type === 'string',
  );
}

function pressableWithText(renderer: Renderer, label: string) {
  return renderer.root.findAll(
    node =>
      typeof node.props.onPress === 'function' &&
      node.findAll(
        child => (child.type as unknown) === 'Text' && child.props.children === label,
      ).length > 0,
  )[0];
}

async function press(renderer: Renderer, label: string) {
  const button = pressableWithText(renderer, label);
  expect(button).toBeTruthy();
  await act(async () => {
    button.props.onPress();
  });
  // Let the step / dismiss animations finish.
  await act(async () => {
    jest.advanceTimersByTime(1000);
  });
}

function hasText(renderer: Renderer, label: string) {
  return (
    renderer.root.findAll(
      node => (node.type as unknown) === 'Text' && node.props.children === label,
    ).length > 0
  );
}

describe('TapFingerHint', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it('renders a pointer whose root ignores touches', async () => {
    let renderer!: Renderer;
    await act(async () => {
      renderer = ReactTestRenderer.create(<TapFingerHint />);
    });
    const roots = hints(renderer);
    expect(roots.length).toBe(1);
    expect(roots[0].props.pointerEvents).toBe('none');
    expect(
      renderer.root.findAll(n => n.props.testID === 'tap-finger-hint-ripple')
        .length,
    ).toBeGreaterThan(0);
    await act(async () => {
      renderer.unmount();
    });
  });

  it('renders nothing when inactive', async () => {
    let renderer!: Renderer;
    await act(async () => {
      renderer = ReactTestRenderer.create(<TapFingerHint active={false} />);
    });
    expect(renderer.toJSON()).toBeNull();
    await act(async () => {
      renderer.unmount();
    });
  });

  it('stops its animation loop when deactivated and unmounted', async () => {
    const {Animated} = require('react-native');
    const stopSpy = jest.fn();
    const loopSpy = jest
      .spyOn(Animated, 'loop')
      .mockImplementation(() => ({start: jest.fn(), stop: stopSpy, reset: jest.fn()}));
    let renderer!: Renderer;
    await act(async () => {
      renderer = ReactTestRenderer.create(<TapFingerHint active />);
    });
    expect(loopSpy).toHaveBeenCalledTimes(1);
    await act(async () => {
      renderer.update(<TapFingerHint active={false} />);
    });
    expect(stopSpy).toHaveBeenCalled();
    expect(renderer.toJSON()).toBeNull();
    await act(async () => {
      renderer.update(<TapFingerHint active />);
    });
    await act(async () => {
      renderer.unmount();
    });
    expect(stopSpy.mock.calls.length).toBeGreaterThanOrEqual(2);
    loopSpy.mockRestore();
  });
});

describe('FirstRunTutorial tap finger hint', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it('shows the non-blocking hint on all three steps', async () => {
    const renderer = await renderTutorial();
    expect(hasText(renderer, 'Welcome to Safeteed')).toBe(true);
    expect(hints(renderer).length).toBe(1);
    expect(hints(renderer)[0].props.pointerEvents).toBe('none');

    await press(renderer, 'Next');
    expect(hasText(renderer, 'Two camera modes')).toBe(true);
    expect(hints(renderer).length).toBe(1);

    await press(renderer, 'Next');
    expect(hasText(renderer, 'Scan, then inspect')).toBe(true);
    expect(hasText(renderer, 'Got it')).toBe(true);
    expect(hints(renderer).length).toBe(1);

    await act(async () => {
      renderer.unmount();
    });
  });

  it('removes the hint when the tutorial is dismissed with Got it', async () => {
    const renderer = await renderTutorial();
    await press(renderer, 'Next');
    await press(renderer, 'Next');
    expect(hints(renderer).length).toBe(1);

    await press(renderer, 'Got it');
    expect(renderer.toJSON()).toBeNull();

    await act(async () => {
      renderer.unmount();
    });
  });

  it('removes the hint when the tutorial is skipped', async () => {
    const renderer = await renderTutorial();
    expect(hints(renderer).length).toBe(1);
    const skip = renderer.root.findAll(
      node => node.props.accessibilityLabel === 'Skip tutorial' && typeof node.props.onPress === 'function',
    )[0];
    await act(async () => {
      skip.props.onPress();
    });
    await act(async () => {
      jest.advanceTimersByTime(1000);
    });
    expect(renderer.toJSON()).toBeNull();
    await act(async () => {
      renderer.unmount();
    });
  });
});
