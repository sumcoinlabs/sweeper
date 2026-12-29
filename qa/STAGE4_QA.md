# Stage 4 — Cross-cutting QA

## Automated checks (Android emulator dumps)

- `qa/bonnie-capture-screens.py` is the capture helper used on Bonnie (`~/bin/bonnie-capture-screens.py`). It now also captures expanded states:
  - `04b-network-technical.png` (+ `.xml` UI dump): Wi-Fi "Show Technical details" open
  - `05b-bluetooth-unnamed.png` (+ `.xml`): unnamed Bluetooth drawer open
  - `06b-camera-tips.png` (+ `.xml`): camera "Tips" (Info and tips) open
  Each expanded state is collapsed again afterwards. The summary screen marker accepts "Submit evidence" (Stage 3 renamed "SUBMIT SWEEP").
- `qa/stage4_ui_checks.py DUMP.xml ... [--screen-height PX]` flags:
  - `repeated_text`: the same visible text (8+ chars) shown 3 or more times
  - `count_mismatch`: "camera/video findings" tile larger than "devices found"
  - `long_scroll`: a scrollable area taller than about 2 screens
  - `overlay_overlap`: a sheet/overlay/modal covering the target ring or the "Step N of 4" top bar
- Tests: `python3 qa/test_stage4_ui_checks.py`

## Physical-device checklist (iPhone, at deploy confirmation)

These need real hardware and are not run by CI:
1. Camera viewfinder is live and not black.
2. The scan light (torch) actually turns on when enabled.
3. Location permission prompt appears, and precise location can be granted.
4. Tips panel does not cover the target ring or the top bar.
5. Submit evidence is reachable within 2 taps from the summary and from the photo batch sheet.
