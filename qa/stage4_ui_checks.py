#!/usr/bin/env python3
"""Stage 4 cross-cutting QA checks for Safeteed UI dumps (Android uiautomator XML).

Usage: stage4_ui_checks.py DUMP.xml [DUMP.xml ...] [--screen-height PX]

Checks per dump:
  - repeated_text: the same visible text (8+ chars) shown 3+ times (repeated cards for one finding)
  - count_mismatch: "N devices found" style tile vs "N unnamed ..." / list labels that disagree
  - long_scroll: scrollable content taller than ~2 screens (needs --screen-height)
  - overlay_overlap: a node marked as overlay/sheet/modal whose bounds cover the target ring
    (content-desc containing "target" or "reticle") or a top bar ("Step N of 4")
Exit code 1 if any finding is reported.
"""
import argparse
import re
import sys
import xml.etree.ElementTree as ET
from collections import Counter

BOUNDS = re.compile(r"\[(-?\d+),(-?\d+)\]\[(-?\d+),(-?\d+)\]")


def bounds(node):
    m = BOUNDS.match(node.get("bounds") or "")
    return tuple(int(v) for v in m.groups()) if m else None


def label(node):
    return ((node.get("text") or "").strip() or (node.get("content-desc") or "").strip())


def overlaps(a, b):
    return a[0] < b[2] and b[0] < a[2] and a[1] < b[3] and b[1] < a[3]


def check(path, screen_height=None):
    root = ET.parse(path).getroot()
    nodes = list(root.iter("node"))
    findings = []

    texts = [label(n) for n in nodes if len(label(n)) >= 8]
    for text, count in Counter(texts).items():
        if count >= 3:
            findings.append(("repeated_text", "%r appears %d times" % (text[:60], count)))

    found = None
    unnamed = None
    for n in nodes:
        t = label(n).lower()
        m = re.search(r"(\d+)\s+(?:devices? found|network devices)", t)
        if m and found is None:
            found = int(m.group(1))
    # "devices found" tile should never be smaller than the camera/video findings tile.
    findings_tile = None
    for n in nodes:
        t = label(n).lower()
        m = re.search(r"(\d+)\s+camera/video findings", t)
        if m:
            findings_tile = int(m.group(1))
    if found is not None and findings_tile is not None and findings_tile > found:
        findings.append(("count_mismatch", "camera/video findings %d > devices found %d" % (findings_tile, found)))

    if screen_height:
        for n in nodes:
            if n.get("scrollable") == "true":
                b = bounds(n)
                if b and (b[3] - b[1]) > 2 * screen_height:
                    findings.append(("long_scroll", "scrollable area %d px > 2 screens (%d px)" % (b[3] - b[1], 2 * screen_height)))

    targets = [bounds(n) for n in nodes if re.search(r"target|reticle", label(n), re.I) and bounds(n)]
    topbars = [bounds(n) for n in nodes if re.search(r"step \d of \d", label(n), re.I) and bounds(n)]
    for n in nodes:
        ident = ((n.get("resource-id") or "") + " " + (n.get("content-desc") or "")).lower()
        if not re.search(r"overlay|sheet|modal", ident):
            continue
        ob = bounds(n)
        if not ob:
            continue
        for tb in targets + topbars:
            if overlaps(ob, tb):
                findings.append(("overlay_overlap", "overlay %s covers %s" % (ob, tb)))
    return findings


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("dumps", nargs="+")
    ap.add_argument("--screen-height", type=int)
    args = ap.parse_args()
    total = 0
    for path in args.dumps:
        for kind, msg in check(path, args.screen_height):
            total += 1
            print("%s: %s: %s" % (path, kind, msg))
    print("stage4 checks: %d finding(s)" % total)
    return 1 if total else 0


if __name__ == "__main__":
    sys.exit(main())
