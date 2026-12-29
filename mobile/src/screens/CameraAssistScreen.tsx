import React, {
  forwardRef,
  memo,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  Animated,
  AppState,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  Vibration,
  View,
  useWindowDimensions,
  Platform,
} from 'react-native';
import Sound from 'react-native-sound';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {
  Camera,
  type CameraRef,
  useCameraDevice,
  useCameraPermission,
  useFrameOutput,
  usePhotoOutput,
} from 'react-native-vision-camera';
import {
  useResizer,
  type GPUFrame,
} from 'react-native-vision-camera-resizer';
import {scheduleOnRN} from 'react-native-worklets';
import {
  PrimaryButton,
  SecondaryButton,
  palette,
} from '../components/ui';
import {
  analyzeOpticalBgr,
  analyzeOpticalLumaPlane,
  type OpticalCandidate,
  type OpticalFrameAnalysis,
  type OpticalMode,
} from '../services/lensCv';
import {
  LOCK_MEMORY_HOLD_MS,
  LOCK_MEMORY_MAX_MS,
  POSSIBLE_HOLD_MS,
  lockThresholds,
  nextRapidPanFrames,
  RAPID_PAN_SUSTAIN_FRAMES,
  meetsStrongLockBlobArea,
  smoothReticlePosition,
} from '../services/opticalLock';
import {
  IR_GUIDANCE,
  LENS_GUIDANCE,
  nextSensitivity,
  passesOpticalFilter,
  sensitivityLabel,
  type OpticalSensitivity,
} from '../services/opticalQuality';
import type {EvidencePhoto} from '../types';
import {
  captureEvidenceBurst,
  clearEvidenceCache,
  removeEvidencePhoto,
} from '../services/evidenceCapture';
import {
  EvidenceBatchSheet,
  type EvidenceDescription,
} from '../components/EvidenceBatchSheet';
import {
  FRAME_ANALYSIS_RESOLUTION,
  opticalHudChanged,
  steadyTorchMode,
} from '../services/cameraSession';

const ANALYSIS_WIDTH = 180;
const ANALYSIS_HEIGHT = 240;
const SCAN_SIZE = 292;
const STRONG_HOLD_MS = 800;
const STEADY_STRONG_HOLD_MS = 900;
const STABLE_STRONG_HOLD_MS = 900;
const LOCK_DIVERGENCE_FRAMES = 3;
const POSSIBLE_SOUND_COOLDOWN_MS = 1800;
const STRONG_SOUND_COOLDOWN_MS = 2400;

type StableOpticalState = {
  candidate: OpticalCandidate | null;
  streak: number;
  averageScore: number;
  visible: boolean;
  strong: boolean;
  held: boolean;
  ambient: number;
  sourceWidth: number;
  sourceHeight: number;
  tooBrightForIr: boolean;
};

type HeldOpticalState = StableOpticalState & {
  holdUntil: number;
};

type LockMotionState = {
  x: number | null;
  y: number | null;
  emaMovement: number;
  stableFrames: number;
};

type LockedTargetMemory = {
  candidate: OpticalCandidate;
  streak: number;
  averageScore: number;
  ambient: number;
  contours: number;
  poolSize: number;
  rawCandidates: number;
  sourceWidth: number;
  sourceHeight: number;
  tooBrightForIr: boolean;
  updatedAt: number;
  divergenceFrames: number;
  missFrames: number;
};

type CameraHostHandle = {
  capture: () => Promise<string>;
};

type CameraHostProps = {
  mode: OpticalMode;
  highSensitivity: boolean;
  position: 'front' | 'back';
  torchOn: boolean;
  onAnalysis: (analysis: OpticalFrameAnalysis) => void;
  onPipelineIssue: (message: string) => void;
  onCameraError: (message: string) => void;
  onTorchAvailability: (available: boolean) => void;
  onTorchError: () => void;
  onPreviewReady: () => void;
};

const CameraHost = memo(
  forwardRef<CameraHostHandle, CameraHostProps>(
    function CameraHost(
      {
        mode,
        highSensitivity,
        position,
        torchOn,
        onAnalysis,
        onPipelineIssue,
        onCameraError,
        onTorchAvailability,
        onTorchError,
        onPreviewReady,
      },
      ref,
    ) {
      const device = useCameraDevice(position);
      const previewCameraRef = useRef<CameraRef>(null);

      const photoOutput = usePhotoOutput({
        qualityPrioritization: 'balanced',
        quality: 0.9,
      });

      useEffect(() => {
        onTorchAvailability(device?.hasTorch === true && position === 'back');
      }, [device, position, onTorchAvailability]);

      const {resizer, error: resizerError} = useResizer({
        width: ANALYSIS_WIDTH,
        height: ANALYSIS_HEIGHT,
        channelOrder: 'bgr',
        dataType: 'uint8',
        pixelLayout: 'interleaved',
        scaleMode: 'cover',
      });

      useEffect(() => {
        if (resizerError) {
          console.log(
            `[SWEEPER][OPTICAL][RESIZER_ERROR] ${String(
              resizerError,
            )}`,
          );
        }
      }, [resizerError]);

      const stableOnFrame = useCallback(
        (frame: any) => {
          'worklet';

          try {
            const runtime = globalThis as unknown as {
              __sweeperOpticalLastMs?: number;
              __sweeperOpticalLastPipelineIssueMs?: number;
            };

            const now = Date.now();
            const last = runtime.__sweeperOpticalLastMs || 0;

            // Lens V4: six analyses per second gives a sub-second warning
            // while direct Y-plane analysis remains lightweight.
            if (now - last < 100) {
              return;
            }

            runtime.__sweeperOpticalLastMs = now;

            if (mode === 'lens') {
              const planes = frame.getPlanes();

              if (planes.length === 0) {
                return;
              }

              const yPlane = planes[0];
              const pixels = new Uint8Array(
                yPlane.getPixelBuffer(),
              );

              const analysis = analyzeOpticalLumaPlane(
                pixels,
                yPlane.width,
                yPlane.height,
                yPlane.bytesPerRow,
                highSensitivity,
              );

              scheduleOnRN(onAnalysis, analysis);
              return;
            }

            if (resizer == null) {
              return;
            }

            // IR still uses BGR because purple/white color evidence matters.
            // Catch Metal failures so one bad GPU frame never tears down the
            // scanner or throws a red developer overlay.
            try {
              const resized = resizer.resize(frame) as GPUFrame;

              try {
                const pixels = new Uint8Array(
                  resized.getPixelBuffer(),
                );

                const analysis = analyzeOpticalBgr(
                  pixels,
                  ANALYSIS_WIDTH,
                  ANALYSIS_HEIGHT,
                  mode,
                  highSensitivity,
                );

                scheduleOnRN(onAnalysis, analysis);
              } finally {
                resized.dispose();
              }
            } catch (error) {
              const lastIssue =
                runtime.__sweeperOpticalLastPipelineIssueMs || 0;

              if (now - lastIssue > 3000) {
                runtime.__sweeperOpticalLastPipelineIssueMs = now;
                scheduleOnRN(
                  onPipelineIssue,
                  `IR resize frame skipped: ${String(error)}`,
                );
              }
            }
          } finally {
            frame.dispose();
          }

        },
        [mode, highSensitivity, onAnalysis, onPipelineIssue, resizer],
      );

      const frameOutput = useFrameOutput({
        pixelFormat: 'yuv',
        targetResolution: FRAME_ANALYSIS_RESOLUTION,
        // Lens mode reads the Y plane directly. Rotating this small analysis
        // output makes detector coordinates line up with the upright preview.
        enablePhysicalBufferRotation: true,
        dropFramesWhileBusy: true,
        allowDeferredStart: true,
        onFrame: stableOnFrame,
        onFrameDropped(reason) {
          onPipelineIssue(`frame-dropped:${reason}`);
        },
      });

      const outputs = useMemo(
        () => [photoOutput, frameOutput],
        [photoOutput, frameOutput],
      );

      useImperativeHandle(
        ref,
        () => ({
          capture: async () => {
            const result =
              await photoOutput.capturePhotoToFile(
                {flashMode: 'off'},
                {},
              );
            return result.filePath;
          },
        }),
        [photoOutput],
      );

      useEffect(() => {
        if (!device) {
          onCameraError('No camera available.');
        }
      }, [device, onCameraError]);

      if (!device) {
        return null;
      }

      return (
        <View style={StyleSheet.absoluteFill} collapsable={false}>
          <Camera
            ref={previewCameraRef}
            style={cameraFill}
            device={device}
            isActive
            outputs={outputs}
            torchMode={steadyTorchMode({
              hasTorch: device.hasTorch,
              position,
              torchOn,
            })}
            resizeMode="cover"
            onPreviewStarted={onPreviewReady}
            onError={error => {
              const message =
                error instanceof Error
                  ? error.message
                  : String(error);

              console.log(
                `[SWEEPER][OPTICAL][CAMERA_ERROR] ${message}`,
              );

              if (
                message.toLowerCase().includes('torch')
              ) {
                onTorchError();
              } else {
                onCameraError(
                  'Camera unavailable. Close this screen and try again.',
                );
              }
            }}
            {...(Platform.OS === 'android'
              ? {implementationMode: 'compatible'}
              : {})}
          />
        </View>
      );
    },
  ),
);

function emptyStable(): StableOpticalState {
  return {
    candidate: null,
    streak: 0,
    averageScore: 0,
    visible: false,
    strong: false,
    held: false,
    ambient: 0,
    sourceWidth: FRAME_ANALYSIS_RESOLUTION.width,
    sourceHeight: FRAME_ANALYSIS_RESOLUTION.height,
    tooBrightForIr: false,
  };
}

function distance(
  a: OpticalCandidate,
  b: OpticalCandidate,
): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

export function CameraAssistScreen({
  onPhoto,
  onDone,
  photos,
  onDiscardPhotos,
  onSubmitEvidence,
  modeSwitcher,
  quickMode: _quickMode = false,
  doneLabel: _doneLabel = 'Next: Physical Check',
}: {
  onPhoto: (photo: EvidencePhoto) => void;
  onDone: () => void;
  photos?: EvidencePhoto[];
  onDiscardPhotos?: () => void;
  onSubmitEvidence?: (details: EvidenceDescription) => Promise<string>;
  /** Guided / Quick sweep mode switcher, shown under the scanner top bar. */
  modeSwitcher?: ReactNode;
  /** True while the sweep is in Quick Camera Check mode. */
  quickMode?: boolean;
  /** Label for the button that leaves the scanner. */
  doneLabel?: string;
}) {
  const insets = useSafeAreaInsets();
  const {
    width: viewportWidth,
    height: viewportHeight,
  } = useWindowDimensions();
  const {hasPermission, requestPermission} =
    useCameraPermission();

  const cameraRef = useRef<CameraHostHandle>(null);
  const trackerRef = useRef<StableOpticalState>(
    emptyStable(),
  );
  const lastLogRef = useRef(0);
  const lastHapticRef = useRef(0);
  const lastAlertLevelRef = useRef<'none' | 'possible' | 'strong'>(
    'none',
  );
  const holdRef = useRef<HeldOpticalState | null>(null);
  const rapidPanFramesRef = useRef(0);
  const lockMotionRef = useRef<LockMotionState>({
    x: null,
    y: null,
    emaMovement: 1,
    stableFrames: 0,
  });
  const lockedTargetRef = useRef<LockedTargetMemory | null>(null);
  const possibleSoundRef = useRef<Sound | null>(null);
  const strongSoundRef = useRef<Sound | null>(null);
  const lastPossibleSoundRef = useRef(0);
  const lastStrongSoundRef = useRef(0);

  const [mode, setMode] =
    useState<OpticalMode>('lens');
  const [position, setPosition] =
    useState<'front' | 'back'>('back');
  const [torchOn, setTorchOn] = useState(false);
  const [torchUnavailable, setTorchUnavailable] = useState(false);
  const [torchSupported, setTorchSupported] = useState(true);
  const [cameraError, setCameraError] = useState('');
  const [soundEnabled, setSoundEnabled] = useState(true);
  const torchOnRef = useRef(torchOn);
  const soundEnabledRef = useRef(soundEnabled);
  torchOnRef.current = torchOn;
  soundEnabledRef.current = soundEnabled;
  const [sensitivity, setSensitivity] =
    useState<OpticalSensitivity>('normal');
  const sensitivityRef = useRef<OpticalSensitivity>(sensitivity);
  sensitivityRef.current = sensitivity;
  const [state, setState] =
    useState<StableOpticalState>(emptyStable());
  const [capturing, setCapturing] = useState(false);
  const [batchPhotos, setBatchPhotos] = useState<EvidencePhoto[]>([]);
  const [batchOpen, setBatchOpen] = useState(false);
  const captureBusyRef = useRef(false);
  const autoCaptureArmedRef = useRef(true);
  const waitForUnlockRef = useRef(false);
  const captureMountedRef = useRef(true);
  const displayedPhotos = photos ?? batchPhotos;

  useEffect(() => {
    captureMountedRef.current = true;
    return () => {
      captureMountedRef.current = false;
    };
  }, []);
  const [message, setMessage] = useState('');
  const [infoOpen, setInfoOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [panningTooFast, setPanningTooFast] =
    useState(false);
  const [modeTrackWidth, setModeTrackWidth] = useState(0);
  const [bottomPanelHeight, setBottomPanelHeight] =
    useState(0);

  const scanTopLimit = insets.top + 118;
  const scanBottomLimit =
    viewportHeight -
    Math.max(insets.bottom + 6, 12) -
    bottomPanelHeight -
    8;
  const scanAvailable = Math.max(
    120,
    scanBottomLimit - scanTopLimit,
  );
  const scannerCenterY =
    bottomPanelHeight > 0
      ? (scanTopLimit + scanBottomLimit) / 2
      : viewportHeight * 0.43;
  const scannerScale =
    bottomPanelHeight > 0
      ? Math.min(
          1,
          scanAvailable / (SCAN_SIZE + 46),
          (viewportWidth - 16) / (SCAN_SIZE + 46),
        )
      : 1;

  const projectCandidate = useCallback(
    (
      candidate: OpticalCandidate,
      sourceWidth: number,
      sourceHeight: number,
    ) => {
      const safeWidth = Math.max(1, sourceWidth);
      const safeHeight = Math.max(1, sourceHeight);

      // Camera preview uses cover-style rendering. Recreate that transform so
      // a detector point can be drawn where it actually appears on screen.
      const scale = Math.max(
        viewportWidth / safeWidth,
        viewportHeight / safeHeight,
      );

      const renderedWidth = safeWidth * scale;
      const renderedHeight = safeHeight * scale;
      const offsetX = (viewportWidth - renderedWidth) / 2;
      const offsetY = (viewportHeight - renderedHeight) / 2;

      return {
        x: offsetX + candidate.x * renderedWidth,
        y: offsetY + candidate.y * renderedHeight,
      };
    },
    [viewportHeight, viewportWidth],
  );

  const scannerGeomRef = useRef({
    viewportWidth,
    viewportHeight,
    scannerCenterY,
    scannerScale,
  });
  scannerGeomRef.current = {
    viewportWidth,
    viewportHeight,
    scannerCenterY,
    scannerScale,
  };

  const candidateIsInsideScanner = useCallback(
    (
      candidate: OpticalCandidate,
      sourceWidth: number,
      sourceHeight: number,
    ) => {
      const geom = scannerGeomRef.current;
      const safeWidth = Math.max(1, sourceWidth);
      const safeHeight = Math.max(1, sourceHeight);
      const scale = Math.max(
        geom.viewportWidth / safeWidth,
        geom.viewportHeight / safeHeight,
      );
      const renderedWidth = safeWidth * scale;
      const renderedHeight = safeHeight * scale;
      const offsetX = (geom.viewportWidth - renderedWidth) / 2;
      const offsetY = (geom.viewportHeight - renderedHeight) / 2;
      const x = offsetX + candidate.x * renderedWidth;
      const y = offsetY + candidate.y * renderedHeight;
      const dx = x - geom.viewportWidth / 2;
      const dy = y - geom.scannerCenterY;
      const radius = SCAN_SIZE * 0.49 * geom.scannerScale;

      return dx * dx + dy * dy <= radius * radius;
    },
    [],
  );

  const pulse = useRef(new Animated.Value(0)).current;
  const sweep = useRef(new Animated.Value(0)).current;
  const modeSlide = useRef(
    new Animated.Value(0),
  ).current;
  const panHint = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    Sound.setCategory('Ambient', true);

    const possible = new Sound(
      'sweeper_possible.wav',
      Sound.MAIN_BUNDLE,
      error => {
        if (error) {
          console.log(
            `[SWEEPER][OPTICAL][SOUND_ERROR] possible ${error.message}`,
          );
        }
      },
    );

    const strong = new Sound(
      'sweeper_lock.wav',
      Sound.MAIN_BUNDLE,
      error => {
        if (error) {
          console.log(
            `[SWEEPER][OPTICAL][SOUND_ERROR] strong ${error.message}`,
          );
        }
      },
    );

    possibleSoundRef.current = possible;
    strongSoundRef.current = strong;

    return () => {
      possible.release();
      strong.release();
      possibleSoundRef.current = null;
      strongSoundRef.current = null;
    };
  }, []);

  useEffect(() => {
    console.log(
      `[SWEEPER][OPTICAL][TORCH] requested=${
        torchOn ? 'on' : 'off'
      }`,
    );
  }, [torchOn]);

  useEffect(() => {
    const pulseLoop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, {
          toValue: 1,
          duration: 520,
          useNativeDriver: true,
        }),
        Animated.timing(pulse, {
          toValue: 0,
          duration: 520,
          useNativeDriver: true,
        }),
      ]),
    );

    const sweepLoop = Animated.loop(
      Animated.sequence([
        Animated.timing(sweep, {
          toValue: 1,
          duration: 1800,
          useNativeDriver: true,
        }),
        Animated.timing(sweep, {
          toValue: 0,
          duration: 0,
          useNativeDriver: true,
        }),
      ]),
    );

    pulseLoop.start();
    sweepLoop.start();

    return () => {
      pulseLoop.stop();
      sweepLoop.stop();
    };
  }, [pulse, sweep]);

  useEffect(() => {
    Animated.timing(modeSlide, {
      toValue: mode === 'lens' ? 0 : 1,
      duration: 240,
      useNativeDriver: true,
    }).start();
  }, [mode, modeSlide]);

  useEffect(() => {
    Animated.timing(panHint, {
      toValue: panningTooFast ? 1 : 0,
      duration: 200,
      useNativeDriver: true,
    }).start();
  }, [panHint, panningTooFast]);

  useEffect(() => {
    setTorchUnavailable(false);
  }, [position]);

  useEffect(() => {
    const reset = emptyStable();
    trackerRef.current = reset;
    holdRef.current = null;
    lockMotionRef.current = {
      x: null,
      y: null,
      emaMovement: 1,
      stableFrames: 0,
    };
    lockedTargetRef.current = null;
    lastAlertLevelRef.current = 'none';
    setState(reset);
    setMessage('');
    setPanningTooFast(false);

    console.log(
      `[SWEEPER][OPTICAL] session mode=${mode} camera=${position} torch=${
        position === 'back' && torchOn ? 'on' : 'off'
      } detector=connected-components`,
    );
    // Torch changes must not reset tracking or restart the camera session.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, position]);

  const onAnalysis = useCallback(
    (analysis: OpticalFrameAnalysis) => {
      const previous = trackerRef.current;
      const now = Date.now();
      const torchActive = torchOnRef.current;
      const soundActive = soundEnabledRef.current;

      const inScanner = analysis.candidates.filter(
        candidate =>
          candidateIsInsideScanner(
            candidate,
            analysis.sourceWidth,
            analysis.sourceHeight,
          ) &&
          passesOpticalFilter(
            candidate,
            analysis.mode,
            sensitivityRef.current,
          ),
      );

      let candidate =
        inScanner.length > 0 ? inScanner[0] : null;

      const lockedMemory = lockedTargetRef.current;

      if (
        analysis.mode === 'lens' &&
        lockedMemory &&
        now - lockedMemory.updatedAt <= LOCK_MEMORY_MAX_MS &&
        inScanner.length > 0
      ) {
        let memoryCandidate: OpticalCandidate | null = null;
        let memoryMetric = Number.POSITIVE_INFINITY;

        for (const option of inScanner) {
          const d = distance(lockedMemory.candidate, option);
          if (d > 0.12) continue;

          const areaRatio = Math.abs(
            Math.log(
              (option.area + 1) /
                (lockedMemory.candidate.area + 1),
            ),
          );
          const circularityDelta = Math.abs(
            option.circularity -
              lockedMemory.candidate.circularity,
          );

          if (areaRatio > 1.35 || circularityDelta > 0.45) {
            continue;
          }

          const metric =
            d * 2.15 +
            areaRatio * 0.055 +
            circularityDelta * 0.08 -
            option.score * 0.018;

          if (metric < memoryMetric) {
            memoryMetric = metric;
            memoryCandidate = option;
          }
        }

        if (memoryCandidate) {
          candidate = memoryCandidate;
        }
      }

      // V5 precision tracking:
      // Once a return has a track, favor spatial continuity over whichever
      // nearby reflection happens to win the raw score on a single frame.
      if (previous.candidate && inScanner.length > 0) {
        let tracked: OpticalCandidate | null = null;
        let trackedMetric = Number.POSITIVE_INFINITY;
        const searchRadius = previous.strong ? 0.14 : 0.15;

        for (const option of inScanner) {
          const d = distance(previous.candidate, option);

          if (d > searchRadius) continue;

          // Distance dominates. Score/circularity only break close ties.
          const metric =
            d * 1.75 -
            option.score * 0.035 -
            option.circularity * 0.018;

          if (metric < trackedMetric) {
            trackedMetric = metric;
            tracked = option;
          }
        }

        if (tracked) {
          candidate = tracked;
        }
      }

      let streak = 0;
      let averageScore = 0;

      if (candidate) {
        const trackDistance =
          previous.candidate != null
            ? distance(previous.candidate, candidate)
            : Number.POSITIVE_INFINITY;
        const sameTrack =
          previous.candidate != null &&
          trackDistance <= (previous.strong ? 0.14 : 0.15);

        if (sameTrack && previous.candidate) {
          // Adaptive smoothing: tiny detector jitter barely moves the marker,
          // while a genuine camera/phone movement still catches up promptly.
          const alpha =
            trackDistance <= 0.028
              ? 0.26
              : trackDistance <= 0.060
                ? 0.42
                : 0.58;

          candidate = {
            ...candidate,
            x:
              previous.candidate.x * (1 - alpha) +
              candidate.x * alpha,
            y:
              previous.candidate.y * (1 - alpha) +
              candidate.y * alpha,
          };
        }

        streak = sameTrack
          ? Math.min(40, previous.streak + 1)
          : 1;

        averageScore = sameTrack
          ? previous.averageScore * 0.68 +
            candidate.score * 0.32
          : candidate.score;

        const motion = lockMotionRef.current;

        if (
          sameTrack &&
          motion.x != null &&
          motion.y != null
        ) {
          const visualMovement = Math.hypot(
            candidate.x - motion.x,
            candidate.y - motion.y,
          );
          const emaMovement =
            motion.emaMovement * 0.72 +
            visualMovement * 0.28;
          const stableFrames =
            emaMovement <= 0.010
              ? Math.min(60, motion.stableFrames + 1)
              : emaMovement <= 0.018
                ? Math.max(0, motion.stableFrames)
                : Math.max(0, motion.stableFrames - 2);

          lockMotionRef.current = {
            x: candidate.x,
            y: candidate.y,
            emaMovement,
            stableFrames,
          };
        } else {
          lockMotionRef.current = {
            x: candidate.x,
            y: candidate.y,
            emaMovement: 0,
            stableFrames: 0,
          };
        }
      } else {
        streak = Math.max(0, previous.streak - 1);
        averageScore = previous.averageScore * 0.78;
      }

      // V5 has two Lens confidence profiles.
      //
      // Passive: works from ambient illumination with stricter persistence
      // and shape requirements. Useful for finding a point to investigate.
      //
      // Illuminated: the phone's steady scan light creates a controlled
      // reflection, so acquisition can be faster and a strong lock can happen
      // sooner without lowering confidence indiscriminately.
      const passiveLens =
        analysis.mode === 'lens' && !torchActive;

      const high = sensitivityRef.current === 'high';
      const thresholds = lockThresholds(
        analysis.mode,
        torchActive,
        sensitivityRef.current,
      );

      rapidPanFramesRef.current = candidate
        ? nextRapidPanFrames(
            rapidPanFramesRef.current,
            lockMotionRef.current.emaMovement,
            lockMotionRef.current.stableFrames,
          )
        : 0;
      const rapidPan =
        rapidPanFramesRef.current >= RAPID_PAN_SUSTAIN_FRAMES;

      const sizeUsable =
        candidate != null &&
        candidate.area >=
          (analysis.mode === 'lens' ? (high ? 1 : 3) : 8) &&
        candidate.area <=
          (analysis.mode === 'lens'
            ? high ? 2880 : 180
            : high ? 1120 : 128);

      const sceneUsable =
        candidate != null &&
        (analysis.mode === 'lens'
          ? analysis.ambient >= (passiveLens ? 6 : 4)
          : !analysis.tooBrightForIr &&
            analysis.ambient <= (high ? 110 : 75) &&
            candidate.colorScore >= (high ? 0.25 : 0.30));

      const shapeUsable =
        candidate != null &&
        (analysis.mode !== 'lens' ||
          candidate.circularity >=
            (high ? 0.22 : passiveLens ? 0.30 : 0.24));

      const liveVisible =
        candidate != null &&
        sizeUsable &&
        sceneUsable &&
        shapeUsable &&
        streak >= thresholds.visibleStreak &&
        averageScore >= thresholds.visibleScore;

      const liveStrong =
        candidate != null &&
        liveVisible &&
        streak >= thresholds.strongStreak &&
        averageScore >= thresholds.strongScore &&
        candidate.circularity >= thresholds.strongCircularity &&
        (analysis.mode === 'lens'
          ? meetsStrongLockBlobArea(
              candidate.area,
              analysis.sourceWidth,
              analysis.sourceHeight,
              passiveLens,
            )
          : candidate.colorScore >= (high ? 0.30 : 0.40)) &&
        !rapidPan;

      let visible = liveVisible;
      let strong = liveStrong;
      let held = false;
      let displayCandidate = candidate;
      let displayStreak = streak;
      let displayScore = averageScore;
      let displayAmbient = analysis.ambient;

      const existingHold = holdRef.current;

      if (liveStrong && candidate) {
        const motion = lockMotionRef.current;
        const strongHoldMs =
          motion.stableFrames >= 7 &&
          motion.emaMovement <= 0.010
            ? STABLE_STRONG_HOLD_MS
            : motion.stableFrames >= 3 &&
                motion.emaMovement <= 0.018
              ? STEADY_STRONG_HOLD_MS
              : STRONG_HOLD_MS;

        lockedTargetRef.current = {
          candidate,
          streak,
          averageScore,
          ambient: analysis.ambient,
          contours: analysis.contours,
          poolSize: inScanner.length,
          rawCandidates: analysis.rawCandidates,
          sourceWidth: analysis.sourceWidth,
          sourceHeight: analysis.sourceHeight,
          tooBrightForIr: analysis.tooBrightForIr,
          updatedAt: now,
          divergenceFrames: 0,
          missFrames: 0,
        };

        const hold: HeldOpticalState = {
          candidate,
          streak,
          averageScore,
          visible: true,
          strong: true,
          held: false,
          ambient: analysis.ambient,
          sourceWidth: analysis.sourceWidth,
          sourceHeight: analysis.sourceHeight,
          tooBrightForIr: analysis.tooBrightForIr,
          holdUntil: now + strongHoldMs,
        };

        holdRef.current = hold;
      } else if (liveVisible && candidate) {
        const sameAsStrongHold =
          existingHold?.strong &&
          existingHold.candidate != null &&
          distance(existingHold.candidate, candidate) <=
            (torchActive ? 0.075 : 0.065) &&
          now < existingHold.holdUntil;

        if (sameAsStrongHold && existingHold) {
          strong = true;
          displayCandidate = {
            ...candidate,
            x:
              existingHold.candidate!.x * 0.55 +
              candidate.x * 0.45,
            y:
              existingHold.candidate!.y * 0.55 +
              candidate.y * 0.45,
          };

          const hold: HeldOpticalState = {
            ...existingHold,
            candidate: displayCandidate,
            streak: Math.max(existingHold.streak, streak),
            averageScore: Math.max(
              existingHold.averageScore,
              averageScore,
            ),
            held: false,
            ambient: analysis.ambient,
            sourceWidth: analysis.sourceWidth,
            sourceHeight: analysis.sourceHeight,
            holdUntil: Math.max(
              existingHold.holdUntil,
              now +
                (lockMotionRef.current.stableFrames >= 5
                  ? 3000
                  : 1500),
            ),
          };

          holdRef.current = hold;
        } else {
          const hold: HeldOpticalState = {
            candidate,
            streak,
            averageScore,
            visible: true,
            strong: false,
            held: false,
            ambient: analysis.ambient,
            sourceWidth: analysis.sourceWidth,
            sourceHeight: analysis.sourceHeight,
            tooBrightForIr: analysis.tooBrightForIr,
            holdUntil: now + POSSIBLE_HOLD_MS,
          };

          holdRef.current = hold;
        }
      } else {
        const memory = lockedTargetRef.current;
        const memoryAge =
          memory != null
            ? now - memory.updatedAt
            : Number.POSITIVE_INFINITY;

        const ambientDelta =
          memory != null
            ? Math.abs(analysis.ambient - memory.ambient)
            : Number.POSITIVE_INFINITY;
        const contourDelta =
          memory != null
            ? Math.abs(analysis.contours - memory.contours)
            : Number.POSITIVE_INFINITY;
        const poolDelta =
          memory != null
            ? Math.abs(inScanner.length - memory.poolSize)
            : Number.POSITIVE_INFINITY;

        const sceneStable =
          memory != null &&
          memoryAge <= LOCK_MEMORY_MAX_MS &&
          ambientDelta <= 24 &&
          contourDelta <=
            Math.max(20, memory.contours * 0.65) &&
          poolDelta <=
            Math.max(3, memory.poolSize * 1.75);

        const credibleFarCandidate =
          memory != null &&
          candidate != null &&
          candidate.score >= 0.74 &&
          distance(memory.candidate, candidate) > 0.18;

        let divergenceFrames =
          memory?.divergenceFrames ?? 0;

        if (memory) {
          divergenceFrames =
            credibleFarCandidate && !sceneStable
              ? Math.min(
                  LOCK_DIVERGENCE_FRAMES,
                  divergenceFrames + 1,
                )
              : Math.max(0, divergenceFrames - 1);

          lockedTargetRef.current = {
            ...memory,
            divergenceFrames,
            missFrames: memory.missFrames + 1,
          };
        }

        const memoryExpired =
          memory == null ||
          memoryAge > LOCK_MEMORY_MAX_MS ||
          divergenceFrames >= LOCK_DIVERGENCE_FRAMES;

        if (memoryExpired) {
          holdRef.current = null;
          lockedTargetRef.current = null;
          visible = false;
          strong = false;
          held = false;
        } else if (
          existingHold &&
          now < existingHold.holdUntil &&
          existingHold.candidate
        ) {
          visible = true;
          strong = existingHold.strong;
          held = true;
          displayCandidate = existingHold.candidate;
          displayStreak = existingHold.streak;
          displayScore = existingHold.averageScore;
          displayAmbient = existingHold.ambient;
        } else if (
          memory &&
          sceneStable &&
          lockMotionRef.current.stableFrames >= 3
        ) {
          // COASTING: the exact optical glint disappeared, but the recent
          // scene and target geometry still say the camera is essentially
          // looking at the same place. Keep the last locked point briefly.
          const coastUntil = Math.min(
            memory.updatedAt + LOCK_MEMORY_MAX_MS,
            now + LOCK_MEMORY_HOLD_MS,
          );

          visible = true;
          strong = true;
          held = true;
          const smoothedMemory = smoothReticlePosition(
            existingHold?.candidate,
            memory.candidate,
          );
          displayCandidate = {
            ...memory.candidate,
            x: smoothedMemory.x,
            y: smoothedMemory.y,
          };
          displayStreak = memory.streak;
          displayScore = memory.averageScore;
          displayAmbient = memory.ambient;

          holdRef.current = {
            candidate: memory.candidate,
            streak: memory.streak,
            averageScore: memory.averageScore,
            visible: true,
            strong: true,
            held: true,
            ambient: memory.ambient,
            sourceWidth: memory.sourceWidth,
            sourceHeight: memory.sourceHeight,
            tooBrightForIr: memory.tooBrightForIr,
            holdUntil: coastUntil,
          };
        } else {
          holdRef.current = null;
        }
      }

      const next: StableOpticalState = {
        candidate: displayCandidate,
        streak: displayStreak,
        averageScore: displayScore,
        visible,
        strong,
        held,
        ambient: displayAmbient,
        sourceWidth: analysis.sourceWidth,
        sourceHeight: analysis.sourceHeight,
        tooBrightForIr: analysis.tooBrightForIr,
      };

      trackerRef.current = {
        candidate,
        streak,
        averageScore,
        visible: liveVisible,
        strong: liveStrong,
        held: false,
        ambient: analysis.ambient,
        sourceWidth: analysis.sourceWidth,
        sourceHeight: analysis.sourceHeight,
        tooBrightForIr: analysis.tooBrightForIr,
      };
      setState(current => (opticalHudChanged(current, next) ? next : current));

      // HUD only: reuse the existing EFF rapid-pan check so the user sees
      // when the phone is moving too fast for the reticle lock to settle.
      const motionNow = lockMotionRef.current;
      const tooFast = motionNow.x != null && rapidPan;
      setPanningTooFast(current =>
        current === tooFast ? current : tooFast,
      );

      const alertLevel = strong
        ? 'strong'
        : visible
          ? 'possible'
          : 'none';

      if (alertLevel !== lastAlertLevelRef.current) {
        const previousLevel = lastAlertLevelRef.current;
        lastAlertLevelRef.current = alertLevel;

        console.log(
          `[SWEEPER][OPTICAL][ALERT] level=${alertLevel} previous=${previousLevel} mode=${analysis.mode} illumination=${analysis.mode === 'lens' ? (torchActive ? 'active' : 'passive') : 'n/a'} held=${
            held ? 'yes' : 'no'
          } x=${
            displayCandidate
              ? displayCandidate.x.toFixed(3)
              : 'n/a'
          } y=${
            displayCandidate
              ? displayCandidate.y.toFixed(3)
              : 'n/a'
          } score=${displayScore.toFixed(2)} streak=${displayStreak}`,
        );

        if (
          analysis.mode === 'lens' &&
          soundActive &&
          !held &&
          alertLevel === 'possible' &&
          now - lastPossibleSoundRef.current >
            POSSIBLE_SOUND_COOLDOWN_MS
        ) {
          lastPossibleSoundRef.current = now;
          possibleSoundRef.current?.stop(() => {
            possibleSoundRef.current?.play();
          });
        }

        if (
          analysis.mode === 'lens' &&
          soundActive &&
          !held &&
          alertLevel === 'strong' &&
          now - lastStrongSoundRef.current >
            STRONG_SOUND_COOLDOWN_MS
        ) {
          lastStrongSoundRef.current = now;
          strongSoundRef.current?.stop(() => {
            strongSoundRef.current?.play();
          });
        }

        if (
          analysis.mode === 'lens' &&
          !held &&
          alertLevel === 'possible'
        ) {
          Vibration.vibrate(35);
        }
      }

      if (
        liveStrong &&
        now - lastHapticRef.current > 1600
      ) {
        lastHapticRef.current = now;
        Vibration.vibrate([0, 45, 35, 75, 35, 105]);
      }

      if (now - lastLogRef.current > 500) {
        lastLogRef.current = now;

        console.log(
          `[SWEEPER][OPTICAL][FRAME] mode=${analysis.mode} ambient=${analysis.ambient.toFixed(
            1,
          )} contours=${analysis.contours} raw=${analysis.rawCandidates} pool=${
            inScanner.length
          } best=${
            candidate
              ? candidate.score.toFixed(2)
              : 'none'
          } circ=${
            candidate
              ? candidate.circularity.toFixed(2)
              : 'n/a'
          } area=${
            candidate
              ? candidate.area.toFixed(1)
              : 'n/a'
          } color=${
            candidate
              ? candidate.colorScore.toFixed(2)
              : 'n/a'
          } fill=${
            candidate
              ? candidate.fill.toFixed(2)
              : 'n/a'
          } torch=${
            analysis.mode === 'lens' && torchActive
              ? 'on'
              : 'off'
          } streak=${streak} live=${
            liveVisible ? 'yes' : 'no'
          } visible=${visible ? 'yes' : 'no'} strong=${
            strong ? 'yes' : 'no'
          } held=${held ? 'yes' : 'no'} x=${
            candidate ? candidate.x.toFixed(3) : 'n/a'
          } y=${
            candidate ? candidate.y.toFixed(3) : 'n/a'
          } motion=${lockMotionRef.current.emaMovement.toFixed(
            4,
          )} stableFrames=${lockMotionRef.current.stableFrames} holdMs=${
            holdRef.current
              ? Math.max(
                  0,
                  holdRef.current.holdUntil - now,
                )
              : 0
          } illumination=${
            analysis.mode === 'lens'
              ? torchActive
                ? 'active'
                : 'passive'
              : 'n/a'
          } memoryAge=${
            lockedTargetRef.current
              ? now - lockedTargetRef.current.updatedAt
              : -1
          } divergence=${
            lockedTargetRef.current?.divergenceFrames ?? 0
          } misses=${
            lockedTargetRef.current?.missFrames ?? 0
          }`,
        );
      }
    },
    [candidateIsInsideScanner],
  );

  const onPipelineIssue = useCallback((issue: string) => {
    console.log(`[SWEEPER][OPTICAL][PIPELINE] ${issue}`);
  }, []);

  const handleCameraError = useCallback(
    (message: string) => {
      setCameraError(message);
    },
    [],
  );

  const handlePreviewReady = useCallback(() => {
    setCameraError('');
  }, []);

  const handleTorchError = useCallback(() => {
    setTorchOn(false);
    setTorchUnavailable(true);
  }, []);

  const handleTorchAvailability = useCallback(
    (available: boolean) => {
      setTorchSupported(available);
    },
    [],
  );

  const selectLens = () => {
    setMode('lens');
    setPosition('back');
  };

  const selectIr = () => {
    setMode('ir');
    // Camera position and the steady torch stay as the user left them.
    // The front camera has no torch, so the session turns the light off
    // only while that camera is active.
  };

  const capture = async () => {
    if (captureBusyRef.current) return;

    captureBusyRef.current = true;
    autoCaptureArmedRef.current = false;
    waitForUnlockRef.current = false;
    setCapturing(true);
    setMessage('');

    try {
      const path = await captureEvidenceBurst(
        async () => {
          const camera = cameraRef.current;
          if (!camera) {
            throw new Error('Camera capture was unavailable.');
          }
          return camera.capture();
        },
        {
          frames: 3,
          isCancelled: () => !captureMountedRef.current,
        },
      );

      if (!path) return;

      if (!captureMountedRef.current) {
        await removeEvidencePhoto(path);
        return;
      }

      const photo: EvidencePhoto = {
        path,
        createdAt: new Date().toISOString(),
      };
      onPhoto(photo);
      setBatchPhotos(current => [...current, photo]);
      Vibration.vibrate(20);
      setBatchOpen(true);
    } catch {
      if (captureMountedRef.current) {
        setMessage('Could not take a photo. Try again.');
      }
    } finally {
      captureBusyRef.current = false;
      if (captureMountedRef.current) {
        setCapturing(false);
      }
    }
  };

  const captureRef = useRef(capture);
  captureRef.current = capture;

  useEffect(() => {
    if (waitForUnlockRef.current) {
      if (!state.strong) {
        waitForUnlockRef.current = false;
        autoCaptureArmedRef.current = true;
      }
      return;
    }
    if (
      hasPermission &&
      state.strong &&
      state.visible &&
      !state.held &&
      autoCaptureArmedRef.current &&
      !captureBusyRef.current &&
      !batchOpen &&
      !infoOpen &&
      (AppState.currentState == null || AppState.currentState === 'active')
    ) {
      void captureRef.current();
    }
  }, [state, hasPermission, batchOpen, infoOpen]);

  useEffect(() => {
    const timer = setInterval(() => {
      const hold = holdRef.current;

      if (!hold || Date.now() < hold.holdUntil) {
        return;
      }

      holdRef.current = null;
      setState(current =>
        current.visible
          ? {
              ...emptyStable(),
              ambient: current.ambient,
              sourceWidth: current.sourceWidth,
              sourceHeight: current.sourceHeight,
              tooBrightForIr: current.tooBrightForIr,
            }
          : current,
      );
    }, 250);

    return () => clearInterval(timer);
  }, []);

  if (!hasPermission) {
    return (
      <View style={styles.permission}>
        {modeSwitcher ? (
          <View style={styles.permissionSwitcher}>{modeSwitcher}</View>
        ) : null}
        <Text style={styles.permissionTitle}>
          Camera Scanner
        </Text>
        <Text style={styles.permissionBody}>
          Safeteed analyzes the live camera feed on this
          {Platform.OS === 'ios' ? 'iPhone' : 'phone'}. Frames stay on-device and are not saved
          unless you capture a photo.
        </Text>

        <PrimaryButton
          title="ENABLE CAMERA"
          onPress={async () => {
            const granted =
              await requestPermission();

            if (!granted) {
              setMessage(
                'Camera permission was not granted.',
              );
            }
          }}
        />

        <SecondaryButton title="Close" onPress={onDone} />
      </View>
    );
  }

  const candidate = state.candidate;

  let markerStyle: {
    left: number;
    top: number;
    width: number;
    height: number;
    borderRadius: number;
  } | null = null;

  if (state.visible && candidate) {
    const point = projectCandidate(
      candidate,
      state.sourceWidth,
      state.sourceHeight,
    );
    const radius = state.strong ? 18 : 13;

    markerStyle = {
      left: point.x - radius,
      top: point.y - radius,
      width: radius * 2,
      height: radius * 2,
      borderRadius: radius,
    };
  }

  const alertColor =
    mode === 'lens'
      ? state.strong
        ? torchOn
          ? '#ff4d4f'
          : '#ff7a45'
        : '#ffb44d'
      : '#b889ff';

  const statusTitle = state.visible
    ? mode === 'lens'
      ? state.strong
        ? state.held
          ? 'HOLDING TARGET'
          : torchOn
            ? 'TARGET LOCKED'
            : 'TARGET LOCKED'
        : torchOn
          ? 'Possible camera detected'
          : 'Possible passive reflection'
      : state.strong
        ? 'Strong IR light source'
        : 'Possible IR light source'
    : mode === 'lens'
      ? !torchOn
        ? 'Lens Glint'
        : state.ambient < 12
          ? 'Move closer'
          : 'Lens Glint'
      : state.tooBrightForIr
        ? 'Room is too bright'
        : 'IR Check';

  const statusBody = state.visible
    ? mode === 'lens'
      ? state.strong
        ? state.held
          ? 'Optical return briefly lost. Stable-lock memory is holding the last target while the camera remains visually steady; re-aim at that exact point to confirm.'
          : 'Strong persistent lens-like return LOCKED at the red target. Inspect that exact point and change angle slightly to confirm.'
        : state.held
          ? 'Possible return briefly lost. Safeteed is holding the last position momentarily so you can confirm the same point.'
          : 'Possible lens-like return at the orange target. Keep it centered while you change your angle slowly.'
      : state.strong
        ? state.held
          ? 'Holding the last strong IR point briefly so you can re-aim at the same source.'
          : 'Strong IR-like source at the purple target. Change angle and verify it before saving evidence.'
        : state.held
          ? 'Holding the possible IR source briefly so you can re-aim at the same point.'
          : 'Possible IR-like source at the purple target. Keep it centered and verify it in darkness.'
    : mode === 'lens'
      ? torchOn
        ? state.ambient < 12
          ? 'The scene is too dark for a reliable lens call. Move closer so the steady scan light reaches the object.'
          : LENS_GUIDANCE
        : 'Passive mode can flag compact ambient reflections. Turn on the steady scan light and re-aim at the same point for a much higher-confidence confirmation.'
      : state.tooBrightForIr
        ? 'Turn the room lights off or make the area darker, then scan again.'
        : IR_GUIDANCE;

  return (
    <View style={styles.container}>
      <CameraHost
        ref={cameraRef}
        mode={mode}
        highSensitivity={sensitivity === 'high'}
        position={position}
        torchOn={torchOn}
        onAnalysis={onAnalysis}
        onPipelineIssue={onPipelineIssue}
        onCameraError={handleCameraError}
        onTorchAvailability={handleTorchAvailability}
        onTorchError={handleTorchError}
        onPreviewReady={handlePreviewReady}
      />

      {cameraError ? (
        <View
          pointerEvents="none"
          style={[styles.cameraErrorBanner, {top: insets.top + 118}]}>
          <Text style={styles.cameraErrorText}>
            {cameraError}
          </Text>
        </View>
      ) : null}

      <View style={[styles.topBar, {top: insets.top + 8}]}>
        <View
          style={styles.modeToggle}
          accessibilityRole="tablist"
          onLayout={event =>
            setModeTrackWidth(
              event.nativeEvent.layout.width,
            )
          }>
          {modeTrackWidth > 0 ? (
            <Animated.View
              pointerEvents="none"
              style={[
                styles.modePill,
                mode === 'ir' && styles.modePillIr,
                {
                  width: (modeTrackWidth - 8) / 2,
                  transform: [
                    {
                      translateX: modeSlide.interpolate({
                        inputRange: [0, 1],
                        outputRange: [
                          0,
                          (modeTrackWidth - 8) / 2,
                        ],
                      }),
                    },
                  ],
                },
              ]}
            />
          ) : null}

          <Pressable
            onPress={selectLens}
            accessibilityRole="tab"
            accessibilityLabel="Lens Glint mode"
            accessibilityState={{selected: mode === 'lens'}}
            style={styles.mode}>
            <Text
              style={[
                styles.modeGlyph,
                mode === 'lens' && styles.modeGlyphLens,
              ]}>
              ◎
            </Text>
            <Text
              numberOfLines={1}
              style={[
                styles.modeText,
                mode === 'lens' && styles.modeTextActive,
              ]}>
              Lens Glint
            </Text>
          </Pressable>

          <Pressable
            onPress={selectIr}
            accessibilityRole="tab"
            accessibilityLabel="IR Check mode"
            accessibilityState={{selected: mode === 'ir'}}
            style={styles.mode}>
            <Text
              style={[
                styles.modeGlyph,
                mode === 'ir' && styles.modeGlyphIr,
              ]}>
              ◉
            </Text>
            <Text
              numberOfLines={1}
              style={[
                styles.modeText,
                mode === 'ir' && styles.modeTextActive,
              ]}>
              IR Check
            </Text>
          </Pressable>
        </View>

        <Pressable
          onPress={onDone}
          accessibilityRole="button"
          accessibilityLabel="Close scanner"
          hitSlop={8}
          style={styles.closeButton}>
          <Text style={styles.closeText}>×</Text>
        </Pressable>
      </View>

      <Animated.View
        pointerEvents="none"
        accessibilityLiveRegion="polite"
        style={[
          styles.panHint,
          {top: insets.top + 118},
          {
            opacity: panHint,
            transform: [
              {
                translateY: panHint.interpolate({
                  inputRange: [0, 1],
                  outputRange: [-8, 0],
                }),
              },
            ],
          },
        ]}>
        <Text style={styles.panHintText}>
          Moving too fast · pan slowly so the lock can settle
        </Text>
      </Animated.View>

      <View
        pointerEvents="none"
        style={[
          styles.scannerWrap,
          {
            top: scannerCenterY,
            transform: [{scale: scannerScale}],
          },
        ]}>
        <Animated.View
          style={[
            styles.outerRing,
            state.visible && {
              borderColor: alertColor,
              shadowColor: alertColor,
              opacity: pulse.interpolate({
                inputRange: [0, 1],
                outputRange: [0.45, 1],
              }),
              transform: [
                {
                  scale: pulse.interpolate({
                    inputRange: [0, 1],
                    outputRange: [0.96, 1.08],
                  }),
                },
              ],
            },
          ]}
        />

        <View
          style={[
            styles.scanCircle,
            state.visible && {
              borderColor: alertColor,
              borderWidth: state.strong ? 7 : 5,
              backgroundColor:
                mode === 'lens'
                  ? state.strong
                    ? 'rgba(255,77,79,0.18)'
                    : 'rgba(255,180,77,0.10)'
                  : 'rgba(184,137,255,0.10)',
            },
          ]}>
          <Animated.View
            style={[
              styles.scanLine,
              {
                transform: [
                  {
                    translateY: sweep.interpolate({
                      inputRange: [0, 1],
                      outputRange: [
                        -SCAN_SIZE / 2 + 18,
                        SCAN_SIZE / 2 - 18,
                      ],
                    }),
                  },
                ],
              },
            ]}
          />

          {mode === 'lens' ? (
            <>
              <Animated.View
                pointerEvents="none"
                style={[
                  styles.scannerPulseOuter,
                  {
                    borderColor:
                      state.visible
                        ? alertColor
                        : torchOn
                          ? '#ffb44d'
                          : '#66778b',
                    opacity: pulse.interpolate({
                      inputRange: [0, 1],
                      outputRange: state.held
                        ? [0.72, 0.20]
                        : state.visible
                          ? [0.58, 0.16]
                          : [0.30, 0.08],
                    }),
                    transform: [
                      {
                        scale: pulse.interpolate({
                          inputRange: [0, 1],
                          outputRange: state.held
                            ? [0.970, 1.055]
                            : state.strong
                              ? [0.978, 1.045]
                              : [0.985, 1.035],
                        }),
                      },
                    ],
                  },
                ]}
              />
              <Animated.View
                pointerEvents="none"
                style={[
                  styles.scannerPulseInner,
                  {
                    borderColor:
                      state.visible
                        ? alertColor
                        : torchOn
                          ? '#ffcf8a'
                          : '#566476',
                    opacity: pulse.interpolate({
                      inputRange: [0, 1],
                      outputRange: [0.10, 0.34],
                    }),
                    transform: [
                      {
                        scale: pulse.interpolate({
                          inputRange: [0, 1],
                          outputRange: [1.018, 0.992],
                        }),
                      },
                    ],
                  },
                ]}
              />
            </>
          ) : null}

          {state.visible && mode === 'lens' ? (
            <View
              pointerEvents="none"
              style={[
                styles.alertReticle,
                {
                  borderColor: alertColor,
                  opacity: state.strong ? 1 : 0.72,
                },
              ]}>
              {state.strong ? (
                <>
                  <View
                    style={[
                      styles.lockBracket,
                      styles.lockBracketTl,
                      {borderColor: alertColor},
                    ]}
                  />
                  <View
                    style={[
                      styles.lockBracket,
                      styles.lockBracketTr,
                      {borderColor: alertColor},
                    ]}
                  />
                  <View
                    style={[
                      styles.lockBracket,
                      styles.lockBracketBl,
                      {borderColor: alertColor},
                    ]}
                  />
                  <View
                    style={[
                      styles.lockBracket,
                      styles.lockBracketBr,
                      {borderColor: alertColor},
                    ]}
                  />
                  <Text
                    style={[
                      styles.lockLabel,
                      {color: alertColor},
                    ]}>
                    TARGET LOCK
                  </Text>
                </>
              ) : null}
            </View>
          ) : null}

        </View>
      </View>

      {markerStyle ? (
        <Animated.View
          pointerEvents="none"
          style={[
            styles.preciseMarker,
            markerStyle,
            state.strong
              ? styles.preciseMarkerStrong
              : styles.preciseMarkerPossible,
            {
              borderColor: alertColor,
              shadowColor: alertColor,
              transform: [
                {
                  scale: pulse.interpolate({
                    inputRange: [0, 1],
                    outputRange: state.strong
                      ? [0.96, 1.10]
                      : [0.98, 1.06],
                  }),
                },
              ],
            },
          ]}>
          <View
            style={[
              styles.preciseMarkerH,
              {backgroundColor: alertColor},
            ]}
          />
          <View
            style={[
              styles.preciseMarkerV,
              {backgroundColor: alertColor},
            ]}
          />
          <View
            style={[
              styles.preciseMarkerCore,
              {backgroundColor: alertColor},
            ]}
          />
          {state.strong ? (
            <Animated.View
              style={[
                styles.lockHalo,
                {
                  borderColor: alertColor,
                  transform: [
                    {
                      scale: pulse.interpolate({
                        inputRange: [0, 1],
                        outputRange: [1, 1.35],
                      }),
                    },
                  ],
                  opacity: pulse.interpolate({
                    inputRange: [0, 1],
                    outputRange: [0.95, 0.20],
                  }),
                },
              ]}
            />
          ) : null}
        </Animated.View>
      ) : null}

      <View
        style={[
          styles.bottomPanel,
          {bottom: Math.max(insets.bottom + 6, 12)},
        ]}
        onLayout={event => {
          const h = Math.round(
            event.nativeEvent.layout.height,
          );
          setBottomPanelHeight(
            current => (current === h ? current : h),
          );
        }}>
        <View style={styles.statusRow}>
          <View style={styles.statusCopy}>
            <Text
              numberOfLines={1}
              style={[
                styles.statusTitle,
                state.visible && {color: alertColor},
              ]}>
              {statusTitle}
            </Text>
            <Text style={styles.statusInstruction}>
              {mode === 'lens'
                ? 'Slowly pan the room. Look for tiny sparkles of reflected light.'
                : 'Dim the lights and look for small bright points.'}
            </Text>
          </View>
          {displayedPhotos.length > 0 ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="View captured photos"
              onPress={() => setBatchOpen(true)}
              disabled={capturing}
              hitSlop={8}
              style={styles.photoCount}>
              <Text style={styles.photoCountText}>
                {displayedPhotos.length === 1
                  ? '1 photo'
                  : displayedPhotos.length + ' photos'}
              </Text>
            </Pressable>
          ) : null}
        </View>

        <View style={styles.toolRow}>
          {mode === 'lens' ? (
            <Pressable
              onPress={() => setTorchOn(value => !value)}
              accessibilityRole="button"
              accessibilityLabel={torchOn ? 'Turn scan light off' : 'Turn scan light on'}
              accessibilityState={{disabled: torchUnavailable || !torchSupported, selected: torchOn}}
              disabled={torchUnavailable || !torchSupported}
              style={[
                styles.iconButton,
                torchOn && styles.iconButtonOn,
              ]}>
              <Text style={styles.iconButtonText}>{torchOn ? 'Light on' : 'Light'}</Text>
            </Pressable>
          ) : (
            <Pressable
              onPress={() =>
                setPosition(value =>
                  value === 'back' ? 'front' : 'back',
                )
              }
              accessibilityRole="button"
              accessibilityLabel="Switch camera"
              style={styles.iconButton}>
              <Text style={styles.iconButtonText}>
                {position === 'back' ? 'Front camera' : 'Rear camera'}
              </Text>
            </Pressable>
          )}

          <Pressable
            onPress={() => setMoreOpen(true)}
            accessibilityRole="button"
            accessibilityLabel="More camera options"
            style={styles.iconButton}>
            <Text style={styles.iconButtonText}>More</Text>
          </Pressable>
        </View>

        {state.visible ? (
          <View style={styles.scoreTrack}>
            <View
              style={[
                styles.scoreFill,
                {
                  width: `${Math.round(
                    Math.max(
                      0,
                      Math.min(1, state.averageScore),
                    ) * 100,
                  )}%`,
                  backgroundColor: alertColor,
                },
              ]}
            />
          </View>
        ) : null}

        {message ? (
          <Text style={styles.message}>
            {message}
          </Text>
        ) : null}

        <PrimaryButton
          title={
            state.visible
              ? 'Mark this spot'
              : 'Take a photo'
          }
          onPress={capture}
          loading={capturing}
        />

        <Modal
          transparent
          animationType="fade"
          visible={moreOpen}
          onRequestClose={() => setMoreOpen(false)}>
          <View style={styles.moreBackdrop}>
            <View style={[styles.moreSheet, {paddingBottom: insets.bottom + 16}]}>
              <Text style={styles.moreTitle}>More</Text>
              <Pressable
                onPress={() => setSensitivity(value => nextSensitivity(value))}
                accessibilityRole="button"
                accessibilityLabel="Change detection sensitivity"
                style={styles.moreRow}>
                <Text style={styles.moreRowText}>{sensitivityLabel(sensitivity)}</Text>
              </Pressable>
              <Pressable
                onPress={() => setSoundEnabled(value => !value)}
                accessibilityRole="button"
                accessibilityLabel={soundEnabled ? 'Turn sound off' : 'Turn sound on'}
                style={styles.moreRow}>
                <Text style={styles.moreRowText}>
                  {soundEnabled ? 'Sound on' : 'Sound off'}
                </Text>
              </Pressable>
              <Pressable
                onPress={() => {
                  setMoreOpen(false);
                  setInfoOpen(true);
                }}
                accessibilityRole="button"
                accessibilityLabel="Info and tips"
                style={styles.moreRow}>
                <Text style={styles.moreRowText}>Tips</Text>
              </Pressable>
              <Pressable
                onPress={() => setMoreOpen(false)}
                accessibilityRole="button"
                accessibilityLabel="Close more options"
                style={styles.moreRow}>
                <Text style={styles.moreClose}>Done</Text>
              </Pressable>
            </View>
          </View>
        </Modal>

        <Modal
          transparent
          animationType="fade"
          visible={infoOpen}
          onRequestClose={() => setInfoOpen(false)}>
          <View
            style={{
              flex: 1,
              justifyContent: 'flex-end',
              backgroundColor: 'rgba(0,0,0,0.45)',
            }}>
            <View
              style={{
                height: Math.min(viewportHeight * 0.4, 360),
                backgroundColor: palette.panel,
                borderTopLeftRadius: 22,
                borderTopRightRadius: 22,
                padding: 16,
                paddingBottom: insets.bottom + 12,
              }}>
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  marginBottom: 12,
                }}>
                <Text
                  style={{
                    color: palette.text,
                    fontSize: 18,
                    fontWeight: 'bold',
                    flex: 1,
                  }}>
                  Tips
                </Text>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Close tips"
                  style={{
                    minHeight: 44,
                    justifyContent: 'center',
                  }}
                  onPress={() => setInfoOpen(false)}>
                  <Text style={{color: palette.accent, fontSize: 15}}>
                    Close
                  </Text>
                </Pressable>
              </View>
              <ScrollView style={{flex: 1}}>
                <Text style={styles.statusBody}>
                  {statusBody}
                </Text>
                {mode === 'ir' ? (
                  <Text style={styles.infoCue}>
                    If IR is not visible, switch cameras.
                  </Text>
                ) : null}
                <Text style={styles.infoCue}>
                  Lens Glint: tilt the phone and pan slowly.
                </Text>
                <Text style={styles.infoCue}>
                  IR Check: dim the lights and look for bright points.
                </Text>
                <Text style={styles.infoCue}>
                  Sensitivity: Low shows only strong reflections.
                </Text>
                <Text style={styles.infoCue}>
                  Sensitivity: Normal is best for most rooms.
                </Text>
                <Text style={styles.infoCue}>
                  Sensitivity: High shows faint reflections and close-up targets.
                </Text>
                <Text style={styles.infoHonest}>
                  No glint is not an all-clear. Check the room too.
                </Text>
              </ScrollView>
            </View>
          </View>
        </Modal>
      </View>
      <EvidenceBatchSheet
        visible={batchOpen}
        photos={displayedPhotos}
        onCaptureAnother={() => {
          setBatchOpen(false);
          setMessage('Aim at the next spot.');
          if (state.strong) {
            waitForUnlockRef.current = true;
            autoCaptureArmedRef.current = false;
          } else {
            autoCaptureArmedRef.current = true;
          }
        }}
        onDone={() => setBatchOpen(false)}
        onSubmitEvidence={onSubmitEvidence}
        onDiscard={async () => {
          if (captureBusyRef.current) {
            throw new Error('A capture is still in progress.');
          }
          await clearEvidenceCache();
          if (!captureMountedRef.current) return;
          setBatchPhotos([]);
          onDiscardPhotos?.();
          setBatchOpen(false);
          setMessage('');
        }}
      />
    </View>
  );
}

const cameraFill = {flex: 1, width: '100%', height: '100%'} as const;

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#000',
  },
  permission: {
    flex: 1,
    backgroundColor: palette.bg,
    paddingHorizontal: 24,
    paddingTop: 100,
  },
  permissionTitle: {
    color: palette.text,
    fontSize: 36,
    fontWeight: '900',
    marginBottom: 12,
  },
  permissionBody: {
    color: palette.muted,
    fontSize: 17,
    lineHeight: 25,
    marginBottom: 12,
  },
  sweepModeBar: {
    position: 'absolute',
    left: 12,
    right: 12,
    paddingHorizontal: 6,
    paddingTop: 4,
    borderRadius: 16,
    backgroundColor: 'rgba(5,9,15,0.88)',
  },
  permissionSwitcher: {
    alignSelf: 'stretch',
    marginBottom: 12,
  },
  topBar: {
    position: 'absolute',
    left: 12,
    right: 12,
    height: 54,
    borderRadius: 18,
    padding: 5,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: 'rgba(5,9,15,0.92)',
    borderWidth: 1,
    borderColor: 'rgba(90,120,155,0.45)',
  },
  headerLogo: {
    marginLeft: 1,
  },
  modeToggle: {
    flex: 1,
    alignSelf: 'stretch',
    flexDirection: 'row',
    padding: 4,
    borderRadius: 14,
    backgroundColor: 'rgba(16,24,34,0.9)',
  },
  modePill: {
    position: 'absolute',
    left: 4,
    top: 4,
    bottom: 4,
    borderRadius: 11,
    backgroundColor: '#10342f',
    borderWidth: 1,
    borderColor: 'rgba(85,214,190,0.75)',
  },
  modePillIr: {
    backgroundColor: '#281c43',
    borderColor: 'rgba(184,137,255,0.75)',
  },
  mode: {
    flex: 1,
    borderRadius: 11,
    flexDirection: 'row',
    gap: 5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modeGlyph: {
    color: '#8492a4',
    fontSize: 15,
    fontWeight: '900',
  },
  modeGlyphLens: {
    color: '#55d6be',
  },
  modeGlyphIr: {
    color: '#c3a6ff',
  },
  modeText: {
    color: '#8492a4',
    fontWeight: '900',
    fontSize: 12,
    letterSpacing: 0.3,
  },
  modeTextActive: {
    color: '#fff',
  },
  closeButton: {
    width: 42,
    alignSelf: 'stretch',
    borderRadius: 13,
    backgroundColor: '#192330',
    alignItems: 'center',
    justifyContent: 'center',
  },
  closeText: {
    color: '#dce5ee',
    fontWeight: '700',
    fontSize: 26,
    lineHeight: 30,
  },
  panHint: {
    position: 'absolute',
    alignSelf: 'center',
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 99,
    backgroundColor: 'rgba(60,40,8,0.92)',
    borderWidth: 1,
    borderColor: 'rgba(255,180,77,0.8)',
  },
  panHintText: {
    color: '#ffd08a',
    fontSize: 12,
    fontWeight: '800',
  },
  scannerWrap: {
    position: 'absolute',
    width: SCAN_SIZE + 46,
    height: SCAN_SIZE + 46,
    left: '50%',
    top: '43%',
    marginLeft: -(SCAN_SIZE + 46) / 2,
    marginTop: -(SCAN_SIZE + 46) / 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  outerRing: {
    position: 'absolute',
    width: SCAN_SIZE + 34,
    height: SCAN_SIZE + 34,
    borderRadius: (SCAN_SIZE + 34) / 2,
    borderWidth: 3,
    borderColor: 'rgba(85,214,190,0.42)',
    shadowOpacity: 0.95,
    shadowRadius: 18,
  },
  scanCircle: {
    width: SCAN_SIZE,
    height: SCAN_SIZE,
    borderRadius: SCAN_SIZE / 2,
    borderWidth: 3,
    borderColor: '#55d6be',
    overflow: 'hidden',
    backgroundColor: 'rgba(0,0,0,0.05)',
  },
  scanLine: {
    position: 'absolute',
    left: 20,
    right: 20,
    top: '50%',
    height: 2,
    backgroundColor: 'rgba(85,214,190,0.68)',
    shadowColor: '#55d6be',
    shadowOpacity: 0.9,
    shadowRadius: 8,
  },
  preciseMarker: {
    position: 'absolute',
    zIndex: 20,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
    shadowOpacity: 1,
  },
  preciseMarkerPossible: {
    shadowRadius: 9,
    backgroundColor: 'rgba(255,180,77,0.08)',
  },
  preciseMarkerStrong: {
    borderWidth: 3,
    shadowRadius: 14,
    backgroundColor: 'rgba(255,77,79,0.10)',
  },
  preciseMarkerH: {
    position: 'absolute',
    width: 14,
    height: 1,
  },
  preciseMarkerV: {
    position: 'absolute',
    width: 1,
    height: 14,
  },
  preciseMarkerCore: {
    width: 5,
    height: 5,
    borderRadius: 3,
  },
  lockHalo: {
    position: 'absolute',
    width: 58,
    height: 58,
    borderRadius: 29,
    borderWidth: 2,
  },
  scannerPulseOuter: {
    ...StyleSheet.absoluteFill,
    margin: 5,
    borderRadius: SCAN_SIZE,
    borderWidth: 1.5,
  },
  scannerPulseInner: {
    ...StyleSheet.absoluteFill,
    margin: 14,
    borderRadius: SCAN_SIZE,
    borderWidth: 1,
  },
  alertReticle: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  lockBracket: {
    position: 'absolute',
    width: 34,
    height: 34,
  },
  lockBracketTl: {
    left: 18,
    top: 18,
    borderLeftWidth: 4,
    borderTopWidth: 4,
  },
  lockBracketTr: {
    right: 18,
    top: 18,
    borderRightWidth: 4,
    borderTopWidth: 4,
  },
  lockBracketBl: {
    left: 18,
    bottom: 18,
    borderLeftWidth: 4,
    borderBottomWidth: 4,
  },
  lockBracketBr: {
    right: 18,
    bottom: 18,
    borderRightWidth: 4,
    borderBottomWidth: 4,
  },
  lockLabel: {
    position: 'absolute',
    top: 18,
    fontSize: 12,
    fontWeight: '900',
    letterSpacing: 2,
    textShadowColor: '#000',
    textShadowRadius: 4,
  },
  bottomPanel: {
    position: 'absolute',
    left: 14,
    right: 14,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: palette.border,
    backgroundColor: palette.panel,
    paddingHorizontal: 14,
    paddingTop: 12,
    paddingBottom: 12,
  },
  statusCopy: {flex: 1, paddingRight: 8},
  statusInstruction: {
    color: palette.muted,
    fontSize: 14,
    lineHeight: 19,
    marginTop: 4,
  },
  photoCount: {minHeight: 32, justifyContent: 'center'},
  photoCountText: {color: palette.text, fontSize: 14, fontWeight: '700'},
  iconButton: {
    minHeight: 44,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: palette.border,
    backgroundColor: palette.panel2,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 14,
  },
  iconButtonOn: {
    borderColor: palette.accent,
    backgroundColor: '#E5F4EC',
  },
  iconButtonText: {color: palette.text, fontSize: 14, fontWeight: '800'},
  moreBackdrop: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(20,20,20,0.35)',
  },
  moreSheet: {
    backgroundColor: palette.panel,
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    padding: 16,
  },
  moreTitle: {
    color: palette.text,
    fontSize: 20,
    fontWeight: '800',
    marginBottom: 8,
  },
  moreRow: {
    minHeight: 48,
    justifyContent: 'center',
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: palette.border,
  },
  moreRowText: {color: palette.text, fontSize: 16, fontWeight: '700'},
  moreClose: {color: palette.accent, fontSize: 16, fontWeight: '800'},
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  statusTitle: {
    color: palette.text,
    fontSize: 18,
    lineHeight: 23,
    fontWeight: '900',
    flexShrink: 1,
  },
  statusBody: {
    color: '#e1e8ef',
    fontSize: 13,
    lineHeight: 18,
  },
  infoButtonOn: {
    borderColor: '#55d6be',
    backgroundColor: 'rgba(85,214,190,0.14)',
  },
  infoDrawer: {
    overflow: 'hidden',
  },
  infoDrawerInner: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    paddingTop: 10,
  },
  infoCue: {
    color: '#c5d2df',
    fontSize: 12,
    lineHeight: 16,
    marginTop: 6,
  },
  infoHonest: {
    color: '#ffd08a',
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '700',
    marginTop: 7,
  },
  toolRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 8,
    marginTop: 8,
  },
  toolButton: {
    flexBasis: '46%',
    flexGrow: 1,
    minHeight: 44,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#405166',
    backgroundColor: '#151e2a',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 8,
  },
  toolButtonOn: {
    borderColor: '#55d6be',
    backgroundColor: '#11372f',
  },
  messageReserved: {
    opacity: 0,
  },
  cameraErrorBanner: {
    position: 'absolute',
    top: 62,
    left: 12,
    right: 12,
    alignItems: 'center',
    zIndex: 10,
    backgroundColor: 'rgba(19,27,36,0.95)',
    padding: 10,
    borderRadius: 12,
  },
  cameraErrorText: {
    color: '#ff4d4f',
    fontSize: 13,
    fontWeight: '700',
    textAlign: 'center',
  },
  toolText: {
    color: '#f2f6fa',
    fontSize: 13,
    fontWeight: '900',
  },
  soundButton: {
    flexBasis: '46%',
    flexGrow: 1,
    minHeight: 44,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#4a5667',
    backgroundColor: '#121a24',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 8,
  },
  soundButtonOn: {
    borderColor: '#ffb44d',
    backgroundColor: 'rgba(255,180,77,0.12)',
  },
  soundButtonText: {
    color: '#e8edf3',
    fontSize: 13,
    fontWeight: '900',
  },

  scoreTrack: {
    height: 7,
    borderRadius: 99,
    backgroundColor: '#263342',
    overflow: 'hidden',
    marginTop: 10,
  },
  scoreFill: {
    height: '100%',
  },
  message: {
    color: '#55d6be',
    fontWeight: '800',
    fontSize: 12,
    marginTop: 8,
  },
  irTip: {
    color: '#a98aff',
    fontSize: 11,
    lineHeight: 16,
    marginTop: 7,
    textAlign: 'center',
  },
  disclaimer: {
    color: '#728294',
    fontSize: 10,
    lineHeight: 14,
    textAlign: 'center',
    marginTop: 8,
  },
});
