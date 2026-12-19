"""Automated unit tests for SQL-Sniffer's scikit-learn ML engine, preprocessing & XAI.

Run:
    python3 -m unittest discover -s tests -v
"""
from __future__ import annotations

import sys
import unittest
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT_DIR))

from ml.baseline_regex import RegexBaseline, tag_attack_type  # noqa: E402
from ml.detect import compare_models, detect  # noqa: E402
from ml.metrics import confusion_counts, evaluate_predictions, threshold_sweep  # noqa: E402
from ml.normalize import analyze_obfuscation, normalize_query  # noqa: E402
from ml.obfuscation_set import EXTERNAL_OOD_BENCHMARK, OBFUSCATION_BENCHMARK  # noqa: E402
from ml.preprocess import (  # noqa: E402
    STRUCTURAL_FEATURE_NAMES,
    build_tfidf_vectorizer,
    check_leakage,
    deduplicate_dataset,
    extract_structural_features,
    prepare_texts,
)


class TestNormalization(unittest.TestCase):
    def test_url_and_double_url_decode(self) -> None:
        self.assertEqual(normalize_query("%27%20OR%201%3D1--"), "' or 1=1--")
        self.assertEqual(normalize_query("%2527%2520OR%25201%253D1"), "' or 1=1")

    def test_inline_comment_collapse(self) -> None:
        self.assertEqual(
            normalize_query("UN/**/ION SE/**/LECT username FROM users"),
            "union select username from users",
        )

    def test_hex_and_char_decoding(self) -> None:
        self.assertIn("admin", normalize_query("username = 0x61646d696e"))
        self.assertIn("admin", normalize_query("CHAR(97,100,109,105,110)"))

    def test_obfuscation_flags(self) -> None:
        flags = analyze_obfuscation("UnIoN/**/SeLeCt %27 0x61646d696e")
        self.assertIn("url_encoded", flags)
        self.assertIn("inline_comment", flags)
        self.assertIn("hex_literal", flags)
        self.assertIn("mixed_case", flags)


class TestPreprocessingAndLeakage(unittest.TestCase):
    def test_deduplication_and_conflicts(self) -> None:
        rows = [
            ("admin' OR 1=1", 1),
            ("  ADMIN' or 1=1  ", 1),
            ("ambiguous query", 0),
            ("ambiguous query", 1),
            ("normal search", 0),
        ]
        deduped, stats = deduplicate_dataset(rows)
        self.assertEqual(stats["raw_rows"], 5)
        self.assertEqual(stats["unique_rows"], 2)
        self.assertEqual(stats["duplicates_removed"], 2)
        self.assertEqual(stats["label_conflicts_dropped"], 1)
        self.assertEqual(len(deduped), 2)

    def test_leakage_detector(self) -> None:
        res = check_leakage(["SELECT * FROM users", "hello"], ["select * from users", "world"])
        self.assertEqual(res["overlap_count"], 1)
        clean = check_leakage(["hello"], ["world"])
        self.assertEqual(clean["overlap_count"], 0)

    def test_sklearn_vectorizer_and_structural_features(self) -> None:
        vec = build_tfidf_vectorizer(min_df=1)
        X = vec.fit_transform(prepare_texts(["admin' OR '1'='1", "blue running shoes"]))
        self.assertEqual(X.shape[0], 2)
        self.assertGreater(X.shape[1], 10)

        struct = extract_structural_features("UNION SELECT 1,2,3--")
        self.assertEqual(len(struct), len(STRUCTURAL_FEATURE_NAMES))
        self.assertEqual(struct[STRUCTURAL_FEATURE_NAMES.index("has_union_select")], 1.0)

    def test_benchmarks_expanded(self) -> None:
        self.assertGreaterEqual(len(OBFUSCATION_BENCHMARK), 120)
        self.assertGreaterEqual(len(EXTERNAL_OOD_BENCHMARK), 60)


class TestBaselineAndMetrics(unittest.TestCase):
    def test_regex_baseline_and_tags(self) -> None:
        rb = RegexBaseline()
        self.assertEqual(rb.predict_one("admin' OR '1'='1"), 1)
        self.assertIn("union_select", rb.matched_rules("UNION SELECT password FROM users--"))
        self.assertEqual(rb.predict_one("blue running shoes"), 0)
        self.assertEqual(tag_attack_type("UNION SELECT 1,2--"), "Union-based")
        self.assertEqual(tag_attack_type("1; DROP TABLE users--"), "Stacked Queries")

    def test_sklearn_metrics_and_threshold_sweep(self) -> None:
        y_true = [1, 1, 0, 0]
        y_scores = [0.95, 0.75, 0.40, 0.10]
        self.assertEqual(confusion_counts(y_true, [1, 1, 0, 0]), {"tp": 2, "tn": 2, "fp": 0, "fn": 0})
        ev = evaluate_predictions(y_true, y_scores, threshold=0.5)
        self.assertEqual(ev["roc_auc"], 100.0)
        self.assertEqual(ev["pr_auc"], 100.0)
        self.assertEqual(ev["fpr"], 0.0)
        sweep = threshold_sweep(y_true, y_scores, thresholds=[0.3, 0.5, 0.8])
        self.assertEqual(sweep[2]["recall"], 50.0)


class TestSklearnDetectionAndCompare(unittest.TestCase):
    def test_detect_attack_with_xai(self) -> None:
        res = detect("admin' OR '1'='1'--", threshold=0.70, model_id="logistic_regression")
        self.assertEqual(res["prediction"], 1)
        self.assertEqual(res["verdict"], "Suspicious")
        self.assertEqual(res["attack_type_method"], "post-detection-rule-tag")
        self.assertEqual(res["model_id"], "logistic_regression")
        self.assertEqual(res["threshold"], 0.7)
        self.assertGreaterEqual(len(res["explanation"]), 1)

    def test_detect_obfuscated_attack(self) -> None:
        res = detect("1'/**/UN/**/ION%20SE/**/LECT%20password%20FROM%20users--")
        self.assertEqual(res["prediction"], 1)
        self.assertIn("inline_comment", res["obfuscation_flags"])
        self.assertIn("url_encoded", res["obfuscation_flags"])
        self.assertIn("union select", res["normalized_query"])

    def test_detect_benign(self) -> None:
        res = detect("best wireless headphones under 100")
        self.assertEqual(res["prediction"], 0)
        self.assertEqual(res["verdict"], "Normal")
        self.assertIsNone(res["attack_type"])

    def test_live_five_model_comparison(self) -> None:
        comp = compare_models("admin' OR '1'='1'--", threshold=0.70)
        self.assertEqual(len(comp["models"]), 5)
        ids = {m["id"] for m in comp["models"]}
        self.assertEqual(
            ids,
            {"logistic_regression", "linear_svm", "complement_nb", "random_forest", "regex_baseline"},
        )
        for m in comp["models"]:
            self.assertIn(m["verdict"], ("Suspicious", "Normal"))
            self.assertGreaterEqual(m["confidence"], 0.0)
            self.assertLessEqual(m["confidence"], 1.0)


if __name__ == "__main__":
    unittest.main()
