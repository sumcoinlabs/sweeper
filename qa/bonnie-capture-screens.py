#!/usr/bin/env python3
"""bonnie-capture-screens.py — full-app Safeteed screen capture for Bonnie Blue.

Walks every core Safeteed screen on the running headless emulator, locating
buttons by uiautomator text / content-desc (never blind coordinates), dismissing
system ANR / permission dialogs, and never aborting the whole scan when one
screen fails. Writes numbered PNGs plus capture-notes.log into the run dir.

Usage: bonnie-capture-screens.py <run-dir>
Skips Privacy Policy and Terms of Service (standing rule).
"""
import os, re, subprocess, sys, time
import xml.etree.ElementTree as ET

_pt = os.path.expanduser('~/android-sdk/platform-tools')
os.environ['PATH'] = _pt + os.pathsep + os.environ.get('PATH', '')

PKG = "com.sweepermobile"
ACT = PKG + "/.MainActivity"
RUN = sys.argv[1] if len(sys.argv) > 1 else "."
NOTES = os.path.join(RUN, "capture-notes.log")
os.makedirs(RUN, exist_ok=True)
captured, failed = [], []


def note(msg):
    line = "[%s] %s" % (time.strftime("%Y-%m-%d %H:%M:%S"), msg)
    with open(NOTES, "a") as f:
        f.write(line + "\n")
    print("[capture] " + msg, flush=True)


def adb(*args, timeout=40, binary=False):
    try:
        r = subprocess.run(["adb", *args], capture_output=True, timeout=timeout)
        return r.stdout if binary else r.stdout.decode("utf-8", "replace").replace("\r", "")
    except Exception as e:  # noqa
        note("adb %s failed: %s" % (" ".join(args), e))
        return b"" if binary else ""


def shell(cmd, timeout=40):
    return adb("shell", cmd, timeout=timeout)


def dump():
    """Dump the current UI hierarchy via uiautomator.

    Returns an ElementTree root or None on failure.
    """
    for attempt in range(5):
        # Remove stale dump before each attempt
        subprocess.run(["adb", "shell", "rm", "-f", "/sdcard/bonnie_ui.xml"],
                       capture_output=True, timeout=10)
        r = subprocess.run(["adb", "shell", "uiautomator", "dump", "/sdcard/bonnie_ui.xml"],
                           capture_output=True, text=True, timeout=30)
        out = (r.stdout + ' ' + r.stderr).strip()
        failed = False
        if r.returncode != 0 or "Killed" in out:
            failed = True
        elif "ERROR" in out or "already registered" in out:
            failed = True

        if failed:
            # Recover stuck uiautomator
            subprocess.run(["adb", "shell", "pkill", "-f", "uiautomator"],
                           capture_output=True, timeout=10)
            time.sleep(2)
            continue

        # Verify the file exists after dump
        cat_r = subprocess.run(["adb", "shell", "cat", "/sdcard/bonnie_ui.xml"],
                               capture_output=True, text=True, timeout=20)
        xml = cat_r.stdout
        i = xml.find("<?xml")
        if i < 0:
            i = xml.find("<hierarchy")
        if i >= 0:
            try:
                return ET.fromstring(xml[i:].strip())
            except ET.ParseError:
                pass
        time.sleep(1.5)
    return None


def nodes(root):
    return list(root.iter("node")) if root is not None else []


def label(n):
    return (n.get("text") or "").strip(), (n.get("content-desc") or "").strip()


def all_text(root):
    out = []
    for n in nodes(root):
        t, d = label(n)
        if t:
            out.append(t)
        if d and d != t:
            out.append(d)
    return out


def center(n):
    m = re.match(r"\[(\d+),(\d+)\]\[(\d+),(\d+)\]", n.get("bounds") or "")
    if not m:
        return None
    x1, y1, x2, y2 = map(int, m.groups())
    return (x1 + x2) // 2, (y1 + y2) // 2


def find(root, texts, exact=True):
    """Return first node whose text or content-desc matches any of texts (case-insensitive)."""
    want = [t.lower() for t in texts]
    for n in nodes(root):
        for lab in label(n):
            l = lab.lower()
            if not l:
                continue
            if (exact and l in want) or (not exact and any(w in l for w in want)):
                return n
    return None


def tap_node(n):
    c = center(n)
    if not c:
        return False
    shell("input tap %d %d" % c)
    return True


SYSTEM_MARKERS = ["isn't responding", "isn\u2019t responding", "not responding", "close app", "keeps stopping", "has stopped"]
PERM_ALLOW = ["While using the app", "WHILE USING THE APP", "Only this time", "Allow", "ALLOW", "Allow all", "Allow only while using the app"]


def handle_dialogs(root=None, where=""):
    """Dismiss ANR / crash / runtime-permission dialogs. Returns True if something was dismissed."""
    acted = False
    for _ in range(4):
        root = dump() if root is None else root
        texts = all_text(root)
        joined = " | ".join(texts).lower()
        if any(m in joined for m in SYSTEM_MARKERS):
            w = find(root, ["Wait"])
            if w is not None and tap_node(w):
                note("NOTED emulator/system issue at %s: system dialog (%s) — tapped 'Wait' and continued." % (where, joined[:160]))
            else:
                shell("input keyevent KEYCODE_BACK")
                note("NOTED emulator/system issue at %s: system dialog (%s) — sent BACK and continued." % (where, joined[:160]))
            acted = True
            time.sleep(2)
            root = None
            continue
        pkgs = {n.get("package") for n in nodes(root)}
        if any(p and "permissioncontroller" in p for p in pkgs) or "permission" in joined and find(root, PERM_ALLOW):
            a = find(root, PERM_ALLOW)
            if a is not None and tap_node(a):
                note("NOTED permission dialog at %s: granted via '%s'." % (where, (label(a)[0] or label(a)[1])))
                acted = True
                time.sleep(2.5)
                root = None
                continue
        break
    return acted


def screen_has(markers, root=None):
    root = dump() if root is None else root
    joined = " | ".join(all_text(root)).lower()
    return any(m.lower() in joined for m in markers), root


def tap_text(texts, where, scrolls=4, exact=True):
    """Find a control by text; scroll down if needed. Returns True if tapped."""
    for s in range(scrolls + 1):
        handle_dialogs(where=where)
        root = dump()
        n = find(root, texts, exact=exact)
        if n is None and exact:
            n = find(root, texts, exact=False)
        if n is not None:
            if n.get("enabled") == "false":
                note("%s: control %s found but disabled." % (where, texts))
                return False
            tap_node(n)
            time.sleep(2.5)
            handle_dialogs(where=where)
            return True
        if s < scrolls:
            shell("input swipe 540 1700 540 700 400")
            time.sleep(1.2)
    note("%s: could not find control %s." % (where, texts))
    return False


def wait_for(markers, where, timeout=40):
    t0 = time.time()
    while time.time() - t0 < timeout:
        handle_dialogs(where=where)
        ok, _ = screen_has(markers)
        if ok:
            return True
        time.sleep(2)
    return False


def capture(name, markers, where):
    handle_dialogs(where=where)
    ok, root = screen_has(markers)
    if not ok:
        # one more chance after a short settle
        time.sleep(3)
        ok, root = screen_has(markers)
    # When markers is empty, treat the marker check as passed
    if not markers:
        ok = True
    png = adb("exec-out", "screencap", "-p", binary=True, timeout=30)
    path = os.path.join(RUN, name)
    with open(path, "wb") as f:
        f.write(png)
    size = os.path.getsize(path)
    joined = " | ".join(all_text(root)).lower()
    popup = any(m in joined for m in SYSTEM_MARKERS)
    if ok and not popup and size > 5000:
        captured.append(name)
        note("CAPTURED %s (%d bytes) — verified markers %s." % (name, size, markers))
        return True
    failed.append(name)
    note("PROBLEM %s (%d bytes): expected screen markers %s not confirmed%s. Visible: %s" % (
        name, size, markers, " and a system popup is visible" if popup else "", joined[:300]))
    return ok



def capture_expanded(toggle_texts, name, where, substring=True):
    """Stage 4: open an expanded state (Technical details, unnamed drawer, Tips), capture it, save the UI dump, then collapse."""
    try:
        root = dump()
        n = _find_toggles(root, toggle_texts, substring)
        if n is None:
            for _ in range(6):
                shell("input swipe 540 1500 540 600 300")
                time.sleep(1)
                root = dump()
                n = _find_toggles(root, toggle_texts, substring)
                if n is not None:
                    break
            if n is None:
                # scroll back up and search again
                for _ in range(6):
                    shell("input swipe 540 600 540 1500 300")
                    time.sleep(1)
                    root = dump()
                    n = _find_toggles(root, toggle_texts, substring)
                    if n is not None:
                        break
        if n is None:
            note("NOTE %s: expanded-state toggle %s not found; skipped." % (where, toggle_texts))
            return
        tap_node(n)
        time.sleep(2)
        capture(name, [], where + "-expanded")
        root = dump()
        if root is not None:
            ET.ElementTree(root).write(os.path.join(RUN, name.replace(".png", ".xml")))
        # Collapse
        _collapse_expanded(toggle_texts, root)
    except Exception as e:
        note("PROBLEM %s expanded capture: %s" % (where, e))


def _find_toggles(root, toggle_texts, substring):
    """Find toggle nodes case-insensitively by substring on text OR content-desc.
    For 'Tips' or 'info and tips', only match exact text 'tips' or 'info and tips'."""
    want = [t.lower() for t in toggle_texts]
    is_tips_search = any(w == 'tips' for w in want)
    for n in nodes(root):
        t, d = label(n)
        t_lower = t.lower()
        d_lower = d.lower()
        for lab in [t_lower, d_lower]:
            if not lab:
                continue
            if is_tips_search:
                if lab == 'tips' or lab == 'info and tips':
                    return n
            else:
                if any(w in lab for w in want):
                    return n
    return None


def _collapse_expanded(toggle_texts, root):
    """Collapse the expanded state and verify."""
    # Determine which type of expanded state this is
    texts_lower = " ".join(toggle_texts).lower()
    collapse = None
    if 'technical details' in texts_lower:
        collapse = find(root, ['Hide Technical details'], exact=False)
        if collapse is None:
            # tap the toggle again
            collapse = find(root, toggle_texts, exact=False)
    elif 'unnamed' in texts_lower:
        collapse = find(root, toggle_texts, exact=False)
    elif 'tips' in texts_lower or 'info and tips' in texts_lower:
        collapse = find(root, ['Close tips'], exact=False)
    if collapse is not None:
        tap_node(collapse)
        time.sleep(1)
        note("NOTE %s: collapsed expanded state." % "expanded")
    else:
        # Fallback for Tips: keyevent 4
        if 'tips' in texts_lower or 'info and tips' in texts_lower:
            shell("input keyevent 4")
            time.sleep(1)
            note("NOTE %s: collapsed expanded state (fallback keyevent)." % "expanded")
        else:
            note("NOTE %s: could not find collapse control; tried keyevent." % "expanded")
            shell("input keyevent 4")
            time.sleep(1)
    # Verify close tips is gone if it was Tips
    if 'tips' in texts_lower or 'info and tips' in texts_lower:
        root2 = dump()
        if find(root2, ['Close tips'], exact=False) is not None:
            shell("input keyevent 4")
            time.sleep(1)
            note("NOTE %s: still open after collapse, sent keyevent 4." % "expanded")


def relaunch(where):
    note("Recovering to app at %s." % where)
    shell("am start -n %s" % ACT)
    time.sleep(4)
    handle_dialogs(where=where)


def suppress_system_dialogs():
    for k, v in [("anr_show_background", 0), ("window_animation_scale", 0),
                 ("transition_animation_scale", 0), ("animator_duration_scale", 0)]:
        shell("settings put global %s %d" % (k, v))
    shell("settings put secure anr_show_background 0")
    for p in ["android.permission.ACCESS_FINE_LOCATION", "android.permission.ACCESS_COARSE_LOCATION",
              "android.permission.CAMERA", "android.permission.BLUETOOTH_SCAN",
              "android.permission.BLUETOOTH_CONNECT", "android.permission.NEARBY_WIFI_DEVICES"]:
        shell("pm grant %s %s" % (PKG, p))
    note("Suppressed ANR dialogs + animations; pre-granted runtime permissions. Waiting 10s for System UI to settle.")
    time.sleep(10)
    handle_dialogs(where="post-boot settle")


def dismiss_onboarding():
    for _ in range(6):
        handle_dialogs(where="onboarding")
        root = dump()
        n = find(root, ["Skip tutorial", "Skip"])
        if n is not None:
            tap_node(n)
            note("Onboarding: tapped Skip on first-run tutorial.")
            time.sleep(2)
            continue
        n = find(root, ["Get Started", "Continue"])
        if n is not None:
            tap_node(n)
            note("Onboarding: tapped '%s'." % (label(n)[0] or label(n)[1]))
            time.sleep(2)
            continue
        # age checkbox: only check it if it is unchecked
        cb = None
        for x in nodes(root):
            if x.get("checkable") == "true" or "16 or older" in (label(x)[1] + label(x)[0]).lower():
                cb = x
                break
        if cb is not None and cb.get("checkable") == "true" and cb.get("checked") == "false":
            tap_node(cb)
            note("Onboarding: checked the '16 or older' consent box.")
            time.sleep(1.5)
            continue
        break


def main():
    open(NOTES, "w").close()
    note("Full-app capture started for run dir %s" % RUN)
    suppress_system_dialogs()
    shell("input keyevent KEYCODE_WAKEUP; wm dismiss-keyguard")
    shell("am force-stop %s" % PKG)
    shell("am start -n %s" % ACT)
    time.sleep(8)
    handle_dialogs(where="launch")
    dismiss_onboarding()

    # 01 Home
    if not wait_for(["Start Sweep", "SAFETEED"], "home", 30):
        relaunch("home")
        dismiss_onboarding()
    capture("01-home.png", ["Start Sweep"], "home")

    # 02 Account & data (settings)
    try:
        if tap_text(["Account & data"], "account", scrolls=2):
            wait_for(["Export My Data", "Delete Account"], "account", 15)
            capture("02-account-data.png", ["Export My Data", "Account"], "account")
            if not tap_text(["Back"], "account-back", scrolls=3):
                shell("input keyevent KEYCODE_BACK")
            time.sleep(2)
        else:
            failed.append("02-account-data.png")
    except Exception as e:
        note("PROBLEM account screen: %s" % e)
        relaunch("account")

    # 03 Location (Start Sweep)
    try:
        if not screen_has(["Start Sweep"])[0]:
            relaunch("before-start")
            dismiss_onboarding()
        tap_text(["Start Sweep"], "start-sweep", scrolls=2)
        handle_dialogs(where="location")
        wait_for(["CONTINUE", "GPS", "location"], "location", 25)
        time.sleep(3)
        capture("03-location.png", ["CONTINUE"], "location")
    except Exception as e:
        note("PROBLEM location screen: %s" % e)
        relaunch("location")

    # 04 Network scan
    try:
        progressed = False
        for attempt in range(4):
            handle_dialogs(where="location-continue")
            root = dump()
            n = find(root, ["CONTINUE"])
            if n is not None and n.get("enabled") != "false":
                tap_node(n)
                time.sleep(3)
                progressed = True
                break
            # GPS not ready: inject a mock fix and refresh
            adb("emu", "geo", "fix", "-116.2023", "43.6150", "10", "12", "5")
            note("Location: CONTINUE not enabled (attempt %d); sent emulator geo fix and refreshing GPS." % (attempt + 1))
            r = find(root, ["Refresh GPS", "Try GPS again"])
            if r is not None:
                tap_node(r)
            time.sleep(6)
        if not progressed:
            note("PROBLEM: could not continue past Location (GPS accuracy gate).")
        wait_for(["CHECK WI-FI", "Next: Bluetooth Check", "Wi-Fi", "network"], "network", 25)
        capture("04-network-scan.png", ["Bluetooth Check", "WI-FI", "network"], "network")
        # Pre-check: if no technical details or devices found, tap CHECK WI-FI
        root = dump()
        if root is not None:
            joined = " ".join(all_text(root)).lower()
            if "technical details" not in joined and "devices found" not in joined:
                note("Network: no results yet, tapping CHECK WI-FI and waiting.")
                tap_text(["CHECK WI-FI"], "network-precheck")
                t0 = time.time()
                while time.time() - t0 < 60:
                    time.sleep(3)
                    root = dump()
                    if root is not None:
                        joined = " ".join(all_text(root)).lower()
                        if "devices found" in joined or "technical details" in joined:
                            break
        capture_expanded(["Show Technical details"], "04b-network-technical.png", "network")
    except Exception as e:
        note("PROBLEM network screen: %s" % e)
        relaunch("network")

    # 05 Bluetooth
    try:
        if not tap_text(["Next: Bluetooth Check"], "to-bluetooth", scrolls=5):
            note("PROBLEM: could not navigate to Bluetooth.")
        wait_for(["CHECK BLUETOOTH", "Camera Lens", "Bluetooth"], "bluetooth", 25)
        capture("05-bluetooth.png", ["Bluetooth"], "bluetooth")
        # Pre-check: if no unnamed/named bluetooth or devices found, tap CHECK BLUETOOTH
        root = dump()
        if root is not None:
            joined = " ".join(all_text(root)).lower()
            if "unnamed" not in joined and "named" not in joined and "devices found" not in joined:
                note("Bluetooth: no results yet, tapping CHECK BLUETOOTH and waiting.")
                tap_text(["CHECK BLUETOOTH"], "bluetooth-precheck")
                t0 = time.time()
                while time.time() - t0 < 40:
                    time.sleep(3)
                    root = dump()
                    if root is not None:
                        joined = " ".join(all_text(root)).lower()
                        if "devices found" in joined or "unnamed" in joined or "named" in joined:
                            break
        capture_expanded(["unnamed Bluetooth signal"], "05b-bluetooth-unnamed.png", "bluetooth")
    except Exception as e:
        note("PROBLEM bluetooth screen: %s" % e)
        relaunch("bluetooth")

    # 06 Camera assist
    try:
        if not tap_text(["Next: Camera Lens & IR Check"], "to-camera", scrolls=5):
            note("PROBLEM: could not navigate to Camera Assist.")
        handle_dialogs(where="camera")
        wait_for(["Lens Glint", "IR Check", "ENABLE CAMERA", "Physical Check"], "camera", 25)
        root = dump()
        en = find(root, ["ENABLE CAMERA"])
        if en is not None:
            tap_node(en)
            time.sleep(3)
            handle_dialogs(where="camera-permission")
            time.sleep(3)
        capture("06-camera-assist.png", ["Lens Glint", "IR Check", "Camera", "Physical Check"], "camera")
        capture_expanded(["Tips"], "06b-camera-tips.png", "camera", substring=False)
    except Exception as e:
        note("PROBLEM camera screen: %s" % e)
        relaunch("camera")

    # 07 Physical checklist
    try:
        # Close Tips if open (never use it as the exit)
        root = dump()
        if root is not None:
            close_tips = find(root, ["Close tips"], exact=False)
            if close_tips is not None:
                tap_node(close_tips)
                note("Camera: closed Tips before leaving.")
                time.sleep(2)
        # Try to navigate to Physical Check
        if not tap_text(["Next: Physical Check"], "to-checklist", scrolls=4):
            # Tap camera close control (content-desc 'Close', not 'Close tips')
            root = dump()
            if root is not None:
                cam_close = None
                for n in nodes(root):
                    t, d = label(n)
                    if d == "Close" and t != "Close tips":
                        cam_close = n
                        break
                if cam_close is None:
                    cam_close = find(root, ["X"], exact=True)
                if cam_close is not None:
                    tap_node(cam_close)
                    note("Camera: tapped close control to exit.")
                    time.sleep(2)
            # Now look for physical check or Next again
            if not tap_text(["Next: Physical Check", "Close"], "to-checklist", scrolls=4):
                note("PROBLEM: could not leave Camera Assist toward Physical Check.")
        wait_for(["physical check", "Nothing suspicious", "CHECK 1 OF"], "checklist", 25)
        capture("07-physical-check.png", ["physical check", "Nothing suspicious"], "checklist")
    except Exception as e:
        note("PROBLEM checklist screen: %s" % e)
        relaunch("checklist")

    # 08 Summary
    try:
        for i in range(8):
            handle_dialogs(where="checklist-answers")
            root = dump()
            if find(root, ["Next: Review Summary"]) is not None:
                break
            n = find(root, ["Nothing suspicious"])
            if n is not None:
                tap_node(n)
                time.sleep(1.5)
            # Answering auto-advances to the next area; do NOT also tap "Next area" (that skipped a check).
        if not tap_text(["Next: Review Summary"], "to-summary", scrolls=4):
            note("PROBLEM: could not navigate to Summary.")
        wait_for(["Submit evidence", "SUBMIT SWEEP", "Start a new sweep", "Summary"], "summary", 25)
        capture("08-summary.png", ["Submit evidence", "SUBMIT SWEEP", "Start a new sweep", "Summary"], "summary")
    except Exception as e:
        note("PROBLEM summary screen: %s" % e)

    note("Full-app capture finished: captured=%s problems=%s" % (captured, failed))
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except Exception as e:  # never fail the watcher hard
        note("Capture helper crashed: %r — continuing." % e)
        sys.exit(0)
