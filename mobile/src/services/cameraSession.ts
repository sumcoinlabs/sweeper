/**
 * Stable VisionCamera session helpers.
 *
 * useFrameOutput recreates the native frame output whenever the
 * targetResolution object identity changes. An inline `{width, height}`
 * therefore reconfigures the capture session on every CameraHost render,
 * which drops the preview and turns the torch off until it is applied again.
 */
export const FRAME_ANALYSIS_RESOLUTION = {
  width: 360,
  height: 480,
} as const;

export type TorchPosition = 'front' | 'back';

/** Steady torch only. Never returns a strobe or pulse mode. */
export function steadyTorchMode(options: {
  hasTorch: boolean;
  position: TorchPosition;
  torchOn: boolean;
}): 'on' | 'off' | undefined {
  if (!options.hasTorch) {
    return undefined;
  }
  return options.position === 'back' && options.torchOn ? 'on' : 'off';
}

export function opticalHudChanged(
  previous: {
    visible: boolean;
    strong: boolean;
    held: boolean;
    averageScore: number;
    ambient: number;
    candidate: {x: number; y: number} | null;
  },
  next: {
    visible: boolean;
    strong: boolean;
    held: boolean;
    averageScore: number;
    ambient: number;
    candidate: {x: number; y: number} | null;
  },
): boolean {
  if (
    previous.visible !== next.visible ||
    previous.strong !== next.strong ||
    previous.held !== next.held
  ) {
    return true;
  }
  if (Math.abs(previous.averageScore - next.averageScore) >= 0.04) {
    return true;
  }
  if (Math.abs(previous.ambient - next.ambient) >= 2) {
    return true;
  }
  if (!previous.candidate && !next.candidate) {
    return false;
  }
  if (!previous.candidate || !next.candidate) {
    return true;
  }
  return (
    Math.abs(previous.candidate.x - next.candidate.x) >= 0.004 ||
    Math.abs(previous.candidate.y - next.candidate.y) >= 0.004
  );
}
