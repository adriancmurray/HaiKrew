"""Jev contracts use synthetic responses; this suite never calls the service."""
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

SCRIPTS = Path(__file__).resolve().parents[1] / "skills" / "haikrew" / "scripts"
sys.path.insert(0, str(SCRIPTS))
import jev_decider as jev
import router


def response(tier="bounded", confidence=0.99):
    return {"model": "jev-1.14.0", "answers": {"route": {
        "type": "choice", "choice": tier, "confidence": confidence,
        "probabilities": {t: (0.98 if t == tier else 0.01)
                          for t in ("bounded", "routine", "sensitive")},
    }}, "usage": {"input_tokens": 240, "output_tokens": 20}}


class JevTests(unittest.TestCase):
    def setUp(self):
        self.env = patch.dict(os.environ, {"TYPESAFE_API_KEY": "synthetic-test-key"}, clear=True)
        self.env.start()
        self.addCleanup(self.env.stop)

    def decide(self, answer, **settings):
        with patch.object(jev, "request", return_value=answer):
            return jev.decide("Summarize a public guide", {"mode": "decide", **settings})

    def test_confident_choice_selects_only_a_known_tier_and_reports_usage(self):
        tier, info = self.decide(response())
        self.assertEqual(tier, "bounded")
        self.assertEqual(info["status"], "selected")
        self.assertEqual(info["model"], "jev-1.14.0")
        self.assertEqual(info["input_tokens"], 240)
        self.assertNotIn("synthetic-test-key", json.dumps(info))

    def test_shadow_and_low_confidence_leave_route_unchanged(self):
        for settings, answer, status in [
            ({"mode": "shadow"}, response(), "shadow"),
            ({}, response(confidence=0.84), "low_confidence"),
        ]:
            tier, info = self.decide(answer, **settings)
            self.assertIsNone(tier)
            self.assertEqual(info["status"], status)
            self.assertEqual(info["input_tokens"], 240)

    def test_off_missing_key_empty_and_oversized_tasks_never_send(self):
        with patch.object(jev, "request", side_effect=AssertionError("network forbidden")):
            self.assertEqual(jev.decide("hello", {"mode": "off"}), (None, {}))
            self.assertEqual(jev.decide("x" * 4001, {"mode": "decide"})[1]["status"], "oversized_task")
            self.assertEqual(jev.decide(" ", {"mode": "decide"})[1]["status"], "empty_task")
            with patch.dict(os.environ, {}, clear=True):
                self.assertEqual(jev.decide("hello", {"mode": "decide"})[1]["status"], "missing_key")

    def test_invalid_answers_fall_back_without_echoing_response(self):
        bad = [None, [], {}, {"answers": []}]
        for field, values in {
            "choice": ["unknown", [], None],
            "confidence": [True, -1, 2, 10 ** 500, float("nan"), float("inf"), "0.99"],
            "probabilities": [{}, {"bounded": 1}, {"bounded": 0.2, "routine": 0.7, "sensitive": 0.1},
                              {"bounded": 0.98, "routine": 0.01, "sensitive": float("nan")},
                              {"bounded": 0.98, "routine": 0.01, "sensitive": 0.9}],
        }.items():
            for value in values:
                item = response()
                item["answers"]["route"][field] = value
                bad.append(item)
        for answer in bad:
            with self.subTest(answer=answer):
                tier, info = self.decide(answer)
                self.assertIsNone(tier)
                self.assertEqual(info["status"], "invalid_response")

    def test_confidence_cannot_override_a_tie_or_low_winning_probability(self):
        for probabilities, status in [
            ({"bounded": 0.5, "routine": 0.5, "sensitive": 0}, "invalid_response"),
            ({"bounded": 0.6, "routine": 0.3, "sensitive": 0.1}, "low_confidence"),
        ]:
            answer = response(confidence=1)
            answer["answers"]["route"]["probabilities"] = probabilities
            tier, info = self.decide(answer)
            self.assertIsNone(tier)
            self.assertEqual(info["status"], status)

    def test_transport_errors_are_sanitized_and_not_retried(self):
        for error, status in [(TimeoutError("private"), "timeout"),
                              (subprocess.TimeoutExpired("private", 1), "timeout"),
                              (OSError("private credential"), "unavailable"),
                              (ValueError("private server body"), "unavailable")]:
            calls = []
            def fail(*args):
                calls.append(args)
                raise error
            with patch.object(jev, "request", side_effect=fail):
                tier, info = jev.decide("hello", {"mode": "decide"})
            self.assertIsNone(tier)
            self.assertEqual(info["status"], status)
            self.assertEqual(len(calls), 1)
            self.assertNotIn("private", json.dumps(info))

    def test_environment_file_is_data_and_environment_key_wins(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "settings.env"
            marker = Path(directory) / "must-not-exist"
            path.write_text(f'export TYPESAFE_API_KEY="file-test-key" # comment\nOTHER=$(touch {marker})\n')
            cfg = {"mode": "decide", "env_file": str(path)}
            keys = []
            def ask(body, key, timeout):
                keys.append(key)
                return response()
            with patch.object(jev, "request", side_effect=ask):
                jev.decide("hello", cfg)
                with patch.dict(os.environ, {}, clear=True):
                    jev.decide("hello", cfg)
            self.assertEqual(keys, ["synthetic-test-key", "file-test-key"])
            self.assertFalse(marker.exists())

    def test_invalid_settings_and_unreadable_key_file_fall_back(self):
        for value in [None, [], {"mode": "invalid"}, {"mode": "decide", "timeout_ms": 5000},
                      {"mode": "decide", "min_confidence": float("nan")},
                      {"mode": "decide", "api_key_env": "bad name"},
                      {"mode": "decide", "env_file": "relative.env"}]:
            with self.subTest(value=value), patch.object(jev, "request", side_effect=AssertionError("network")):
                self.assertIsNone(jev.decide("hello", value)[0])
        with patch.dict(os.environ, {}, clear=True):
            self.assertEqual(jev.decide("hello", {"mode": "decide", "env_file": "/missing/key.env"})[1]["status"], "missing_key")

    @unittest.skipUnless(hasattr(os, "mkfifo"), "requires FIFO support")
    def test_credential_fifo_cannot_hold_up_routing(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "blocked.env"
            os.mkfifo(path)
            code = ('import sys; sys.path.insert(0, ' + repr(str(SCRIPTS)) + '); '
                    'import jev_decider as j; '
                    'print(j.decide("hello", {"mode":"decide","env_file":' + repr(str(path)) + '}))')
            try:
                result = subprocess.run([sys.executable, "-B", "-c", code], env={},
                                        capture_output=True, text=True, timeout=1)
            except subprocess.TimeoutExpired:
                self.fail("credential FIFO must not block routing")
            self.assertEqual(result.returncode, 0)
            self.assertIn("missing_key", result.stdout)

    def test_request_contains_only_the_brief_and_fixed_choice(self):
        captured = []
        def ask(body, key, timeout):
            captured.append((body, key, timeout))
            return response()
        with patch.object(jev, "request", side_effect=ask):
            jev.decide("Public task", {"mode": "decide"})
        body, key, timeout = captured[0]
        self.assertEqual(body["state"], {"task": "Public task"})
        self.assertEqual(set(body["questions"]), {"route"})
        self.assertEqual(set(body["questions"]["route"]["criteria"]), {"bounded", "routine", "sensitive"})
        self.assertNotIn(key, json.dumps(body))
        self.assertEqual(timeout, 1.5)

    def test_http_transport_refuses_redirects_and_caps_response(self):
        with self.assertRaises(jev.urllib.error.URLError):
            jev.NoRedirect().redirect_request(None, None, 302, "Found", {}, "https://other.invalid")
        class LargeResponse:
            status = 200
            def __enter__(self): return self
            def __exit__(self, *args): pass
            def read(self, limit): return b"x" * limit
        class Opener:
            def open(self, req, timeout):
                self.request = req
                return LargeResponse()
        opener = Opener()
        with patch.object(jev.urllib.request, "build_opener", return_value=opener):
            with self.assertRaises(ValueError):
                jev.http_request({}, "test-key", 1)
        self.assertEqual(opener.request.full_url, "https://api.typesafe.ai/v1/systemone")
        self.assertEqual(opener.request.get_header("Authorization"), "Bearer test-key")

    def test_subprocess_enforces_total_deadline_without_key_in_argv(self):
        captured = []
        def run(command, **kwargs):
            captured.append((command, kwargs))
            raise subprocess.TimeoutExpired(command, kwargs["timeout"])
        with patch.object(jev.subprocess, "run", side_effect=run):
            with self.assertRaises(subprocess.TimeoutExpired):
                jev.request({"state": "hello"}, "private-key", 0.5)
        command, kwargs = captured[0]
        self.assertNotIn("private-key", " ".join(command))
        self.assertEqual(kwargs["timeout"], 0.5)
        self.assertEqual(json.loads(kwargs["input"])["key"], "private-key")


class RouterJevTests(unittest.TestCase):
    def route(self, args, answer=("bounded", {"status": "selected", "route": "bounded"})):
        value = {"hook_event_name": "PreToolUse", "tool_name": "spawn_agent", "tool_input": args}
        policy = json.loads(router.DEFAULT_CONFIG.read_text())
        policy["decider"] = {"mode": "decide"}
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "policy.json"
            path.write_text(json.dumps(policy))
            with patch.object(router, "decide", return_value=answer) as call:
                result = router.route(value, path)
                return result, call.call_count

    def test_explicit_inherited_sensitive_and_invalid_launches_bypass_jev(self):
        for args, expected in [
            ({"message": "hello", "model": "gpt-6.1-sol"}, "explicit"),
            ({"message": "hello", "fork_turns": "all"}, "inherited"),
            ({"message": "Review authentication"}, "sensitive"),
            ({"message": 123}, "deny"),
            ({"message": "Research public widgets", "reasoning_effort": "ultra"}, "deny"),
        ]:
            (result, reason), calls = self.route(args)
            self.assertEqual(reason, expected)
            self.assertEqual(calls, 0)

    def test_jev_preserves_explicit_effort_and_original_task(self):
        args = {"task_name": "fixture", "message": "Summarize a public guide", "reasoning_effort": "high"}
        (result, reason), _ = self.route(args)
        updated = result["hookSpecificOutput"]["updatedInput"]
        self.assertEqual(updated, {**args, "model": "gpt-6-luna", "fork_turns": "none"})
        self.assertEqual(reason, "jev_bounded")

    def test_jev_candidate_incompatible_with_explicit_effort_uses_fallback(self):
        (result, reason), _ = self.route({"message": "Implement a parser", "reasoning_effort": "ultra"})
        self.assertEqual(result["hookSpecificOutput"]["permissionDecision"], "allow")
        self.assertEqual(reason, "routine")
        self.assertEqual(result["hookSpecificOutput"]["updatedInput"]["model"], "gpt-6.1-sol")
        self.assertEqual(result["hookSpecificOutput"]["updatedInput"]["reasoning_effort"], "ultra")

    def test_fallback_preserves_lexical_route_and_receipt_has_metadata_only(self):
        args = {"message": "Implement a parser"}
        info = {"status": "low_confidence", "model": "jev-1.14.0", "input_tokens": 240, "output_tokens": 20}
        (result, reason), _ = self.route(args, (None, info))
        self.assertEqual(reason, "routine")
        self.assertEqual(result["hookSpecificOutput"]["updatedInput"]["model"], "gpt-6.1-sol")
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "receipt.jsonl"
            router.receipt(path, {"tool_input": args}, result, reason)
            record = json.loads(path.read_text())
            self.assertEqual(record["decider"], info)
            self.assertNotIn("Implement", path.read_text())


if __name__ == "__main__":
    unittest.main()
