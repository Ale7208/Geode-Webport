import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from relay import allowed_host


class RelayAllowlistTests(unittest.TestCase):
    def test_geometry_dash_and_newgrounds_hosts_are_allowed(self):
        allowed = (
            "www.boomlings.com",
            "boomlings.com",
            "api.boomlings.com",
            "robtopgames.org",
            "api.robtopgames.org",
            "audio.ngfiles.com",
            "audio-download.ngfiles.com",
            "cdn.ngfiles.com",
            "newgrounds.com",
            "www.newgrounds.com",
            "api.newgrounds.com",
            "geometrydashfiles.b-cdn.net",
            "cdn.geometrydashfiles.com",
        )
        for host in allowed:
            with self.subTest(host=host):
                self.assertTrue(allowed_host(host), host)

    def test_allowlist_matching_is_case_insensitive_and_ignores_trailing_dot(self):
        self.assertTrue(allowed_host("WWW.BOOMLINGS.COM."))
        self.assertTrue(allowed_host("Audio-Download.NGFILES.COM."))

    def test_lookalike_and_unrelated_hosts_are_rejected(self):
        rejected = (
            "evilboomlings.com",
            "boomlings.com.attacker.invalid",
            "newgrounds.com.attacker.invalid",
            "audio.ngfiles.com.attacker.invalid",
            "notnewgrounds.com",
            "example.com",
            "geometrydashfiles.com.attacker.invalid",
        )
        for host in rejected:
            with self.subTest(host=host):
                self.assertFalse(allowed_host(host), host)


if __name__ == "__main__":
    unittest.main()
