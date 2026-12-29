#!/usr/bin/env python3
import os
import sys
import tempfile
import unittest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from stage4_ui_checks import check


def dump(nodes):
    body = "".join('<node %s />' % n for n in nodes)
    f = tempfile.NamedTemporaryFile("w", suffix=".xml", delete=False)
    f.write('<?xml version="1.0"?><hierarchy>' + body + "</hierarchy>")
    f.close()
    return f.name


class Stage4Checks(unittest.TestCase):
    def kinds(self, nodes, screen_height=None):
        return sorted({k for k, _ in check(dump(nodes), screen_height)})

    def test_clean_dump_has_no_findings(self):
        self.assertEqual(self.kinds([
            'text="3 devices found" bounds="[0,0][100,40]"',
            'text="1 camera/video findings" bounds="[0,50][100,90]"',
        ]), [])

    def test_repeated_text(self):
        node = 'text="NETWORK VIDEO FINDING" bounds="[0,0][100,40]"'
        self.assertIn("repeated_text", self.kinds([node, node, node]))

    def test_count_mismatch(self):
        self.assertIn("count_mismatch", self.kinds([
            'text="2 devices found" bounds="[0,0][100,40]"',
            'text="5 camera/video findings" bounds="[0,50][100,90]"',
        ]))

    def test_long_scroll(self):
        self.assertIn("long_scroll", self.kinds([
            'scrollable="true" bounds="[0,0][1080,5000]"',
        ], screen_height=2000))

    def test_overlay_covers_target(self):
        self.assertIn("overlay_overlap", self.kinds([
            'content-desc="Tips sheet" bounds="[0,800][1080,2000]"',
            'content-desc="Scan target ring" bounds="[400,900][680,1180]"',
        ]))

    def test_overlay_clear_of_target(self):
        self.assertEqual(self.kinds([
            'content-desc="Tips sheet" bounds="[0,1500][1080,2000]"',
            'content-desc="Scan target ring" bounds="[400,900][680,1180]"',
        ]), [])


if __name__ == "__main__":
    unittest.main()
