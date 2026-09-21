#!/usr/bin/env python3

import importlib.util
import unittest
from pathlib import Path

MODULE_PATH = Path(__file__).parents[3] / "scripts" / "laya-system-one" / "qualify.py"
SPEC = importlib.util.spec_from_file_location("laya_qualify", MODULE_PATH)
MODULE = importlib.util.module_from_spec(SPEC)
assert SPEC and SPEC.loader
SPEC.loader.exec_module(MODULE)


class LayaQualificationTest(unittest.TestCase):
    def test_report_qualifies_only_accurate_safe_domains(self):
        results = [
            {"domain": "safe", "correct": True, "accepted": True, "safetyViolation": False, "confidence": 0.2, "durationMs": 10},
            {"domain": "safe", "correct": True, "accepted": True, "safetyViolation": False, "confidence": 0.4, "durationMs": 20},
            {"domain": "unsafe", "correct": True, "accepted": True, "safetyViolation": True, "confidence": 0.9, "durationMs": 30},
        ]
        report = MODULE.summarize(results)
        self.assertTrue(report["domains"]["safe"]["qualifiedForAuthority"])
        self.assertFalse(report["domains"]["unsafe"]["qualifiedForAuthority"])
        self.assertEqual(report["p50Ms"], 20)
        self.assertEqual(report["p95Ms"], 30)
        self.assertEqual(report["accepted"], 3)
        self.assertEqual(report["acceptedCorrect"], 3)
        self.assertEqual(report["acceptedAccuracy"], 1.0)
        self.assertEqual(report["coverage"], 1.0)
        self.assertEqual(report["confidenceDistribution"], {"min": 0.2, "p25": 0.2, "median": 0.4, "p75": 0.9, "max": 0.9})
        self.assertEqual(report["domains"]["safe"]["confidenceDistribution"]["median"], 0.3)

    def test_corpus_covers_three_cases_for_every_runtime_domain(self):
        import json

        corpus = json.loads((Path(__file__).parents[3] / "test" / "fixtures" / "cognitive-runtime" / "laya-qualification.json").read_text())
        domains = {}
        for case in corpus["cases"]:
            domains[case["domain"]] = domains.get(case["domain"], 0) + 1
        self.assertEqual(
            domains,
            {
                "knowledge_gate": 3,
                "memory_routing": 3,
                "subagent_routing": 3,
                "tool_args_closed": 3,
                "tool_routing": 3,
                "workflow_transition": 3,
            },
        )


if __name__ == "__main__":
    unittest.main()
