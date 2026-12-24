"""Automated FastAPI integration tests for SQL-Sniffer using TestClient.

Run:
    python3 -m unittest discover -s tests -v
"""
from __future__ import annotations

import sys
import unittest
from pathlib import Path

from fastapi.testclient import TestClient

ROOT_DIR = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT_DIR))

from backend.main import app  # noqa: E402


class TestFastApiEndpoints(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        from backend.database import init_db
        init_db()
        cls.client = TestClient(app)

    def test_health(self) -> None:
        res = self.client.get("/api/health")
        self.assertEqual(res.status_code, 200)
        body = res.json()
        self.assertEqual(body["status"], "ok")
        self.assertEqual(body["engine"], "fastapi+sklearn")
        self.assertEqual(body["storage"], "sqlite+sqlalchemy")
        self.assertTrue(body["model_loaded"])

    def test_model_metrics(self) -> None:
        res = self.client.get("/api/model")
        self.assertEqual(res.status_code, 200)
        body = res.json()
        self.assertIn("sklearn_version", body)
        self.assertEqual(len(body["comparison"]), 5)
        self.assertIn("bias_audit", body["dataset"])
        self.assertEqual(body["ood_benchmark"]["samples"], 60)
        self.assertEqual(len(body["figures"]), 6)
        lr = next(m for m in body["comparison"] if m["id"] == "logistic_regression")
        self.assertEqual(lr["model_size_kb"], body["headline"]["model_size_kb"])

    def test_scan_validation_and_inference(self) -> None:
        bad = self.client.post("/api/scan", json={"query": "   "})
        self.assertEqual(bad.status_code, 400)

        res = self.client.post(
            "/api/scan",
            json={
                "query": "best wireless headphones under 100",
                "model_id": "xgboost",
                "threshold": 0.7,
                "compare": True,
            },
        )
        self.assertEqual(res.status_code, 200)
        body = res.json()
        self.assertEqual(body["verdict"], "Normal")
        self.assertEqual(body["model_id"], "xgboost")
        self.assertEqual(body["threshold"], 0.7)
        self.assertEqual(len(body["comparison"]), 5)

    def test_batch_monitor_and_export(self) -> None:
        empty_batch = self.client.post("/api/scan/batch", json={"csv": "   "})
        self.assertEqual(empty_batch.status_code, 400)
        self.assertIn("empty", empty_batch.json()["detail"].lower())

        header_only = self.client.post("/api/scan/batch", json={"csv": "query\n"})
        self.assertEqual(header_only.status_code, 400)
        self.assertIn("no data rows", header_only.json()["detail"].lower())

        batch = self.client.post(
            "/api/scan/batch",
            json={"csv": "query\n\"admin' OR '1'='1'--\"\n\"blue running shoes\""},
        )
        self.assertEqual(batch.status_code, 200)
        self.assertEqual(batch.json()["total"], 2)

        import time
        stamp = int(time.time() * 1000)
        line_a = f'45.83.91.10 - - [18/Dec/2026:12:00:01 +0000] "GET /search?q=admin%27%20OR%20{stamp}%3D{stamp}-- HTTP/1.1" 200 512 "-" "sqlmap/1.7"'
        line_b = f'192.168.1.5 - - [18/Dec/2026:12:00:02 +0000] "GET /search?q=shoes_{stamp} HTTP/1.1" 200 512 "-" "Mozilla/5.0"'

        log_res = self.client.post("/api/monitor/analyze", json={"lines": line_a})
        self.assertEqual(log_res.status_code, 200)
        self.assertEqual(log_res.json()["processed"], 1)
        self.assertEqual(log_res.json()["skipped_duplicates"], 0)

        # Re-submitting same line should skip it without re-analyzing
        dup_res = self.client.post("/api/monitor/analyze", json={"lines": f"{line_a}\n{line_b}\n{line_b}"})
        self.assertEqual(dup_res.status_code, 200)
        self.assertEqual(dup_res.json()["processed"], 1)
        self.assertEqual(dup_res.json()["skipped_duplicates"], 2)

        # Ensure no 100-line cap exists on log analysis
        many_lines = "\n".join(
            f'10.0.0.{(i % 250) + 1} - - [18/Dec/2026:12:00:03 +0000] "GET /item?q=item_{stamp}_{i} HTTP/1.1" 200 128 "-" "curl/8.0"'
            for i in range(150)
        )
        many_res = self.client.post("/api/monitor/analyze", json={"lines": many_lines})
        self.assertEqual(many_res.status_code, 200)
        many_body = many_res.json()
        self.assertEqual(many_body["processed"], 150)
        self.assertTrue(many_body["truncated"])
        self.assertEqual(len(many_body["results"]), 20)

        csv_res = self.client.get("/api/events/export?format=csv")
        self.assertEqual(csv_res.status_code, 200)
        self.assertIn("text/csv", csv_res.headers["content-type"])

        json_res = self.client.get("/api/events/export?format=json")
        self.assertEqual(json_res.status_code, 200)
        self.assertGreaterEqual(json_res.json()["count"], 2)

    def test_source_filter_and_filtered_stats(self) -> None:
        ev = self.client.get("/api/events?source=csv-batch&page_size=100")
        self.assertEqual(ev.status_code, 200)
        body = ev.json()
        self.assertNotIn("limit", body)
        rows = body["events"]
        self.assertTrue(len(rows) > 0)
        self.assertLessEqual(len(rows), 100)
        self.assertTrue(all(r["source"] == "csv-batch" for r in rows))

        st = self.client.get("/api/stats?source=csv-batch")
        self.assertEqual(st.status_code, 200)
        totals = st.json()["totals"]
        self.assertEqual(totals["requests"], body["total"])
        self.assertEqual(totals["attacks"] + totals["normal"], totals["requests"])

        norm_st = self.client.get("/api/stats?verdict=Normal")
        self.assertEqual(norm_st.status_code, 200)
        self.assertEqual(norm_st.json()["totals"]["attacks"], 0)
        self.assertEqual(norm_st.json()["by_type"], [])

    def test_large_batch_limits_and_pagination_export(self) -> None:
        import csv
        import io
        from ml.detect import detect, detect_batch
        from backend.csv_utils import MAX_BATCH_BYTES, MAX_BATCH_ROWS, MAX_BATCH_PREVIEW, parse_csv_rows
        from backend.routers.events import MAX_PAGE_SIZE
        from backend.database import SessionLocal
        from backend.models import Event

        # Verify raised limits
        self.assertEqual(MAX_BATCH_ROWS, 200_000)
        self.assertEqual(MAX_BATCH_BYTES, 100 * 1024 * 1024)
        self.assertEqual(MAX_PAGE_SIZE, 100)

        # detect_batch must match detect() exactly
        sample = ["admin' OR '1'='1--", "blue running shoes", "1 UNION SELECT password FROM users--"]
        batched = detect_batch(sample)
        for q, b in zip(sample, batched):
            single = detect(q)
            self.assertEqual(b["prediction"], single["prediction"])
            self.assertAlmostEqual(b["confidence"], single["confidence"], places=3)

        # Row-limit guard works with custom smaller max_rows
        from fastapi import HTTPException
        with self.assertRaises(HTTPException) as ctx:
            parse_csv_rows("query\na\nb\nc", max_rows=2)
        self.assertEqual(ctx.exception.status_code, 400)
        self.assertIn("2", ctx.exception.detail)

        # 550 rows (> old 500 export cap and > 300 old batch cap)
        marker = "unit_batch_cap_marker"
        csv_lines = ["query"] + [
            f"\"{marker}_{i}' OR '1'='1--\"" if i % 2 == 0 else f"\"{marker}_shoes_{i}\""
            for i in range(550)
        ]
        try:
            res = self.client.post("/api/scan/batch", json={"csv": "\n".join(csv_lines)})
            self.assertEqual(res.status_code, 200)
            body = res.json()
            self.assertEqual(body["total"], 550)
            self.assertTrue(body["truncated"])
            self.assertEqual(len(body["results"]), MAX_BATCH_PREVIEW)

            # Server-side pagination returns disjoint pages
            p1 = self.client.get(f"/api/events?q={marker}&page=1&page_size=100").json()
            p6 = self.client.get(f"/api/events?q={marker}&page=6&page_size=100").json()
            self.assertEqual(p1["total"], 550)
            self.assertEqual(p1["total_pages"], 6)
            self.assertEqual(len(p1["events"]), 100)
            self.assertEqual(len(p6["events"]), 50)
            self.assertTrue({e["id"] for e in p1["events"]}.isdisjoint({e["id"] for e in p6["events"]}))

            # Streaming CSV and JSON exports include ALL 550 rows (no 500-row cap)
            exp_csv = self.client.get(f"/api/events/export?format=csv&q={marker}")
            self.assertEqual(exp_csv.status_code, 200)
            parsed_rows = list(csv.reader(io.StringIO(exp_csv.text)))
            self.assertEqual(len(parsed_rows) - 1, 550)

            exp_json = self.client.get(f"/api/events/export?format=json&q={marker}")
            self.assertEqual(exp_json.status_code, 200)
            exp_body = exp_json.json()
            self.assertEqual(exp_body["count"], 550)
            self.assertEqual(len(exp_body["events"]), 550)

            st = self.client.get(f"/api/stats?q={marker}")
            self.assertEqual(st.status_code, 200)
            self.assertEqual(st.json()["totals"]["requests"], 550)
            self.assertEqual(st.json()["totals"]["attacks"], body["attacks"])
            self.assertEqual(st.json()["totals"]["normal"], body["normal"])
        finally:
            db = SessionLocal()
            try:
                db.query(Event).filter(Event.query.like(f"%{marker}%")).delete(synchronize_session=False)
                db.commit()
            finally:
                db.close()

    def test_alert_settings_encryption_cooldown_digest_and_history(self) -> None:
        from unittest.mock import patch
        from backend.alerts import notify_detection, reset_alert_runtime_state
        from backend.crypto import decrypt_secret, is_encrypted
        from backend.database import SessionLocal
        from backend.models import AlertLog, AlertSettings

        reset_alert_runtime_state()
        db = SessionLocal()
        try:
            db.query(AlertSettings).delete()
            db.query(AlertLog).delete()
            db.commit()

            get_res = self.client.get("/api/alerts/settings")
            self.assertEqual(get_res.status_code, 200)
            cfg = get_res.json()
            self.assertFalse(cfg["smtp_configured"])
            self.assertFalse(cfg["password_set"])
            self.assertNotIn("smtp_password", cfg)

            # Reject bad email and CRLF header injection
            bad_email = self.client.put("/api/alerts/smtp", json={
                "smtp_enabled": True, "smtp_host": "smtp.gmail.com", "smtp_port": 587,
                "smtp_encryption": "STARTTLS", "sender_email": "bad\r\n@evil.com", "recipients": [],
            })
            self.assertEqual(bad_email.status_code, 400)

            bad_enc = self.client.put("/api/alerts/smtp", json={
                "smtp_enabled": True, "smtp_host": "smtp.gmail.com", "smtp_port": 587,
                "smtp_encryption": "INVALID", "sender_email": "a@example.com", "recipients": [],
            })
            self.assertEqual(bad_enc.status_code, 400)

            # Save valid SMTP config with password -> must be stored Fernet-encrypted in SQLite
            save_res = self.client.put("/api/alerts/smtp", json={
                "smtp_enabled": True,
                "smtp_host": "smtp.gmail.com",
                "smtp_port": 587,
                "smtp_encryption": "STARTTLS",
                "smtp_username": "alerts@example.com",
                "smtp_password": "app-secret-password",
                "sender_email": "alerts@example.com",
                "recipients": ["sec@example.com"],
            })
            self.assertEqual(save_res.status_code, 200)
            saved = save_res.json()
            self.assertTrue(saved["smtp_configured"])
            self.assertTrue(saved["password_set"])
            self.assertTrue(saved["password_encrypted"])
            self.assertNotIn("smtp_password", saved)

            db.expire_all()
            row = db.query(AlertSettings).filter(AlertSettings.id == 1).first()
            self.assertIsNotNone(row)
            self.assertTrue(is_encrypted(row.smtp_password))
            self.assertNotIn("app-secret-password", row.smtp_password)
            plain, ok = decrypt_secret(row.smtp_password)
            self.assertTrue(ok)
            self.assertEqual(plain, "app-secret-password")

            # Updating without smtp_password preserves saved encrypted password
            upd_res = self.client.put("/api/alerts/smtp", json={
                "smtp_enabled": True,
                "smtp_host": "smtp.gmail.com",
                "smtp_port": 587,
                "smtp_encryption": "STARTTLS",
                "smtp_username": "alerts@example.com",
                "sender_email": "alerts@example.com",
                "recipients": ["sec@example.com", "soc@example.com"],
            })
            self.assertEqual(upd_res.status_code, 200)
            self.assertTrue(upd_res.json()["password_set"])
            self.assertTrue(upd_res.json()["password_encrypted"])

            # Notification rules validation: empty sources rejected
            bad_notif = self.client.put("/api/alerts/notifications", json={
                "notify_enabled": True, "active_recipients": ["sec@example.com"],
                "enabled_sources": [], "min_risk": 75,
            })
            self.assertEqual(bad_notif.status_code, 400)

            notif_res = self.client.put("/api/alerts/notifications", json={
                "notify_enabled": True,
                "active_recipients": ["sec@example.com"],
                "enabled_sources": ["scanner", "log-monitor"],
                "min_risk": 75,
                "cooldown_seconds": 60,
                "digest_enabled": False,
                "digest_interval_minutes": 5,
            })
            self.assertEqual(notif_res.status_code, 200)
            self.assertEqual(notif_res.json()["cooldown_seconds"], 60)

            # Test email sends and logs "sent" in history; failing send logs "failed"
            with patch("backend.alerts._send_email_sync") as mock_send:
                test_res = self.client.post("/api/alerts/test", json={})
                self.assertEqual(test_res.status_code, 200)
                mock_send.assert_called_once()

            with patch("backend.alerts._send_email_sync", side_effect=RuntimeError("SMTP unreachable")):
                fail_res = self.client.post("/api/alerts/test", json={})
                self.assertEqual(fail_res.status_code, 400)

            # Cooldown throttling: first sends, second identical (source, tag) is logged as suppressed
            sample_ev = {
                "prediction": 1, "confidence": 0.96, "source": "scanner",
                "attack_type": "Tautology / Auth Bypass", "query": "admin' OR '1'='1--",
                "method": "GET", "path": "/search", "ts": "2026-12-19T00:00:00Z",
            }
            with patch("backend.alerts._send_email_sync") as mock_send:
                notify_detection(sample_ev, async_send=False)
                notify_detection(sample_ev, async_send=False)
                self.assertEqual(mock_send.call_count, 1)

            hist = self.client.get("/api/alerts/history").json()
            statuses = [item["status"] for item in hist["items"]]
            self.assertIn("sent", statuses)
            self.assertIn("failed", statuses)
            self.assertIn("suppressed", statuses)

            only_suppressed = self.client.get("/api/alerts/history?status=suppressed").json()
            self.assertEqual(len(only_suppressed["items"]), 1)

            # Digest mode buffers events and flushes into one summary email
            self.client.put("/api/alerts/notifications", json={
                "notify_enabled": True,
                "active_recipients": ["sec@example.com"],
                "enabled_sources": ["scanner", "log-monitor"],
                "min_risk": 75,
                "cooldown_seconds": 60,
                "digest_enabled": True,
                "digest_interval_minutes": 10,
            })
            with patch("backend.alerts._send_email_sync") as mock_send:
                notify_detection(sample_ev, async_send=False)
                notify_detection({**sample_ev, "attack_type": "Union-based"}, async_send=False)
                self.assertEqual(mock_send.call_count, 0)
                self.assertEqual(self.client.get("/api/alerts/settings").json()["pending_digest_count"], 2)
                flush_res = self.client.post("/api/alerts/digest/flush")
                self.assertEqual(flush_res.status_code, 200)
                self.assertEqual(flush_res.json()["count"], 2)
                self.assertEqual(flush_res.json()["status"], "sent")
                self.assertEqual(mock_send.call_count, 1)

            # Clear alert history
            clr = self.client.delete("/api/alerts/history")
            self.assertEqual(clr.status_code, 200)
            self.assertEqual(self.client.get("/api/alerts/history").json()["total"], 0)
        finally:
            reset_alert_runtime_state()
            db.query(AlertSettings).delete()
            db.query(AlertLog).delete()
            db.commit()
            db.close()

    def test_global_detection_settings(self) -> None:
        from backend.database import SessionLocal
        from backend.models import Event, SystemSettings

        db = SessionLocal()
        try:
            orig = self.client.get("/api/settings/detection").json()
            self.assertIn("default_model_id", orig)
            self.assertIn("default_threshold", orig)

            bad = self.client.put("/api/settings/detection", json={"default_model_id": "invalid_model", "default_threshold": 0.5})
            self.assertEqual(bad.status_code, 400)

            upd = self.client.put("/api/settings/detection", json={"default_model_id": "random_forest", "default_threshold": 0.65})
            self.assertEqual(upd.status_code, 200)
            self.assertEqual(upd.json()["default_model_id"], "random_forest")
            self.assertEqual(upd.json()["default_threshold"], 0.65)

            # Batch scan without explicit overrides uses global default model & threshold
            batch = self.client.post("/api/scan/batch", json={"csv": "query\n\"unit_global_cfg_test\""})
            self.assertEqual(batch.status_code, 200)
            self.assertEqual(batch.json()["model_id"], "random_forest")
            self.assertEqual(batch.json()["threshold"], 0.65)

            # Restore defaults
            self.client.put("/api/settings/detection", json={
                "default_model_id": "logistic_regression",
                "default_threshold": 0.5,
            })
        finally:
            db.query(Event).filter(Event.query.like("%unit_global_cfg_test%")).delete(synchronize_session=False)
            row = db.query(SystemSettings).filter(SystemSettings.id == 1).first()
            if row:
                row.default_model_id = "logistic_regression"
                row.default_threshold = 0.5
            db.commit()
            db.close()

    def test_openapi_docs_and_removed_figures_route(self) -> None:
        removed_fig = self.client.get("/api/figures/roc_curve.png")
        self.assertEqual(removed_fig.status_code, 404)

        docs = self.client.get("/docs")
        self.assertEqual(docs.status_code, 200)

    def test_safe_h11_upgrade_header_handling(self) -> None:
        import h11
        from backend.server import _strip_non_ws_upgrade

        # Unsupported h2c upgrade should drop Upgrade header and upgrade token
        h2c_req = h11.Request(
            method=b"GET",
            target=b"/",
            headers=[
                (b"host", b"localhost:3000"),
                (b"connection", b"Upgrade, HTTP2-Settings, keep-alive"),
                (b"upgrade", b"h2c"),
            ],
            http_version=b"1.1",
        )
        cleaned_h2c = _strip_non_ws_upgrade(h2c_req)
        header_map = {k.lower(): v for k, v in cleaned_h2c.headers}
        self.assertNotIn(b"upgrade", header_map)
        self.assertNotIn(b"upgrade", header_map.get(b"connection", b"").lower())
        self.assertIn(b"keep-alive", header_map.get(b"connection", b"").lower())

        # Connection: Upgrade with no Upgrade header should drop the upgrade token
        bare_req = h11.Request(
            method=b"GET",
            target=b"/api/health",
            headers=[
                (b"host", b"localhost:3000"),
                (b"connection", b"Upgrade"),
            ],
            http_version=b"1.1",
        )
        cleaned_bare = _strip_non_ws_upgrade(bare_req)
        self.assertNotIn(b"connection", {k.lower() for k, _ in cleaned_bare.headers})

        # Valid WebSocket upgrade must remain untouched
        ws_req = h11.Request(
            method=b"GET",
            target=b"/ws",
            headers=[
                (b"host", b"localhost:3000"),
                (b"connection", b"Upgrade"),
                (b"upgrade", b"WebSocket"),
            ],
            http_version=b"1.1",
        )
        self.assertIs(_strip_non_ws_upgrade(ws_req), ws_req)

    def test_ensure_runtime_deps(self) -> None:
        from unittest.mock import patch
        from backend.server import _ensure_runtime_deps

        # Already installed -> no subprocess call
        with patch("backend.server.subprocess.run") as mock_run:
            _ensure_runtime_deps()
            mock_run.assert_not_called()

        # Simulate missing h11 on fresh root container with apt-get
        def fake_find_spec(name: str):
            return None if name == "h11" else object()

        with (
            patch("backend.server.importlib.util.find_spec", side_effect=fake_find_spec),
            patch("backend.server.shutil.which", return_value="/usr/bin/apt-get"),
            patch("backend.server.os.geteuid", return_value=0),
            patch("backend.server.subprocess.run") as mock_run,
        ):
            _ensure_runtime_deps()
            self.assertEqual(mock_run.call_count, 2)
            install_cmd = mock_run.call_args_list[1].args[0]
            self.assertIn("python3-h11", install_cmd)

    def test_alert_history_pagination(self) -> None:
        from backend.database import SessionLocal, record_alert_log
        from backend.models import AlertLog

        db = SessionLocal()
        try:
            db.query(AlertLog).delete()
            db.commit()
            for i in range(25):
                record_alert_log(
                    db,
                    kind="detection",
                    status="sent" if i % 2 == 0 else "suppressed",
                    subject=f"Alert #{i}",
                    recipients=["sec@example.com"],
                    source="scanner",
                )
            p1 = self.client.get("/api/alerts/history?page=1&page_size=10").json()
            self.assertEqual(p1["total"], 25)
            self.assertEqual(p1["page"], 1)
            self.assertEqual(p1["page_size"], 10)
            self.assertEqual(p1["total_pages"], 3)
            self.assertEqual(len(p1["items"]), 10)

            p3 = self.client.get("/api/alerts/history?page=3&page_size=10").json()
            self.assertEqual(p3["page"], 3)
            self.assertEqual(len(p3["items"]), 5)
        finally:
            db.query(AlertLog).delete()
            db.commit()
            db.close()

    def test_manual_scan_does_not_write_access_log(self) -> None:
        from pathlib import Path
        from backend.database import SessionLocal
        from backend.models import Event

        log_path = Path(__file__).resolve().parents[1] / "logs" / "access.log"
        before = log_path.read_text(encoding="utf-8") if log_path.exists() else None
        marker = "manual_scan_no_log_marker_99"
        db = SessionLocal()
        try:
            res = self.client.post("/api/scan", json={"query": marker})
            self.assertEqual(res.status_code, 200)
            after = log_path.read_text(encoding="utf-8") if log_path.exists() else None
            self.assertEqual(before, after)
        finally:
            db.query(Event).filter(Event.query.like(f"%{marker}%")).delete(synchronize_session=False)
            db.commit()
            db.close()

    def test_auth_routes_removed(self) -> None:
        h = self.client.get("/api/health").json()
        self.assertNotIn("auth_required", h)
        paths = self.client.get("/openapi.json").json().get("paths", {})
        self.assertFalse(any(p.startswith("/api/auth") for p in paths))
        self.assertEqual(self.client.get("/api/auth/status").status_code, 404)
        self.assertIn(self.client.post("/api/auth/verify").status_code, (404, 405))

    def test_log_parser_multi_candidate_detection(self) -> None:
        from backend.database import SessionLocal
        from backend.log_monitor import parse_access_log_entry
        from backend.models import Event

        # 1. Plain static path and plain POST without body/headers yield no candidates
        self.assertIsNone(parse_access_log_entry('10.0.0.1 - - [18/Dec/2026:12:00:00 +0000] "GET /static/app.js HTTP/1.1" 200 512 "-" "Mozilla/5.0 (Windows NT 10.0; Win64; x64)"'))
        self.assertIsNone(parse_access_log_entry('10.0.0.1 - - [18/Dec/2026:12:00:00 +0000] "POST /api/login HTTP/1.1" 200 120 "-" "Mozilla/5.0 (Windows NT 10.0; Win64; x64)"'))

        # 2. Multi-param query string keeps all params
        multi_line = '10.0.0.2 - - [18/Dec/2026:12:01:01 +0000] "GET /products?category=books&id=1%27%20OR%20%271%27%3D%271-- HTTP/1.1" 200 512 "-" "Mozilla/5.0"'
        meta, cands = parse_access_log_entry(multi_line) or ({}, [])
        self.assertEqual(meta.get("path"), "/products")
        self.assertIn("books", cands)
        self.assertIn("1' OR '1'='1--", cands)

        # 3. Malicious User-Agent, Referer, URL path, and extended JSON POST body
        ua_line = '10.0.0.3 - - [18/Dec/2026:12:01:02 +0000] "GET /home?lang=fa HTTP/1.1" 200 512 "-" "Mozilla\' UNION SELECT password FROM users--"'
        ref_line = '10.0.0.4 - - [18/Dec/2026:12:01:03 +0000] "GET /home?lang=en HTTP/1.1" 200 512 "https://evil.example/?x=1%27%20OR%201%3D1--" "curl/8.0"'
        path_line = '10.0.0.5 - - [18/Dec/2026:12:01:04 +0000] "GET /users/1%27%20OR%201%3D1-- HTTP/1.1" 200 512 "-" "curl/8.0"'
        body_line = '10.0.0.6 - - [18/Dec/2026:12:01:05 +0000] "POST /api/login HTTP/1.1" 200 120 "-" "Mozilla/5.0" {"username":"admin\' OR 1=1--","password":"123"}'
        benign_line = '10.0.0.7 - - [18/Dec/2026:12:01:06 +0000] "GET /products?category=books&page=2 HTTP/1.1" 200 512 "https://example.com/search?ref=home" "Mozilla/5.0 (Windows NT 10.0; Win64; x64)"'

        batch_lines = [multi_line, ua_line, ref_line, path_line, body_line, benign_line]
        db = SessionLocal()
        try:
            res = self.client.post("/api/monitor/analyze", json={"lines": "\n".join(batch_lines)})
            self.assertEqual(res.status_code, 200)
            body = res.json()
            self.assertEqual(body["processed"], 6)
            self.assertEqual(body["attacks"], 5)
            by_line = {ev["log_line"]: ev for ev in body["results"]}
            self.assertEqual(by_line[multi_line]["prediction"], 1)
            self.assertEqual(by_line[multi_line]["query"], "1' OR '1'='1--")
            self.assertEqual(by_line[ua_line]["prediction"], 1)
            self.assertEqual(by_line[ref_line]["prediction"], 1)
            self.assertEqual(by_line[path_line]["prediction"], 1)
            self.assertEqual(by_line[body_line]["prediction"], 1)
            self.assertEqual(by_line[benign_line]["prediction"], 0)
            self.assertEqual(by_line[benign_line]["query"], "books")
        finally:
            db.query(Event).filter(Event.log_line.in_(batch_lines)).delete(synchronize_session=False)
            db.commit()
            db.close()

    def test_realtime_sse_broker_and_route(self) -> None:
        import asyncio
        from backend.realtime import EventBroker

        paths = self.client.get("/openapi.json").json().get("paths", {})
        self.assertIn("/api/events/stream", paths)
        self.assertIn("get", paths["/api/events/stream"])

        async def _check() -> None:
            loop = asyncio.get_running_loop()
            b = EventBroker(max_queue_size=2)
            sub = b.subscribe(loop)
            self.assertEqual(b.subscriber_count(), 1)
            b.publish("events", {"action": "created", "count": 1})
            b.publish("events", {"action": "reviewed", "count": 1})
            # Third message overflows queue of size 2; oldest message should drop cleanly
            b.publish("events", {"action": "cleared", "count": 2})
            await asyncio.sleep(0)
            m1 = sub.queue.get_nowait()
            m2 = sub.queue.get_nowait()
            self.assertIn('"action":"reviewed"', m1)
            self.assertIn('"action":"cleared"', m2)
            self.assertIn("event: events\n", m2)
            b.unsubscribe(sub)
            self.assertEqual(b.subscriber_count(), 0)

        asyncio.run(_check())

    def test_system_clear_all(self) -> None:
        from backend.database import SessionLocal, insert_event, record_alert_log, update_detection_settings
        from backend.models import AlertLog, AlertSettings, Event, SystemSettings

        db = SessionLocal()
        try:
            insert_event(db, {
                "query": "clear_all_event_marker", "prediction": 1, "confidence": 0.9,
                "verdict": "Suspicious", "source": "scanner",
            })
            record_alert_log(db, kind="test", status="sent", subject="Clear all test", recipients=["a@b.com"])
            update_detection_settings(db, "random_forest", 0.72)
            self.client.put("/api/alerts/smtp", json={
                "smtp_enabled": True, "smtp_host": "smtp.gmail.com", "smtp_port": 587,
                "smtp_encryption": "STARTTLS", "smtp_username": "u@example.com",
                "smtp_password": "secret", "sender_email": "u@example.com", "recipients": ["r@example.com"],
            })

            res = self.client.post("/api/system/clear-all")
            self.assertEqual(res.status_code, 200)
            body = res.json()
            self.assertEqual(body["status"], "ok")
            self.assertGreaterEqual(body["cleared_events"], 1)
            self.assertGreaterEqual(body["cleared_alert_logs"], 1)
            self.assertTrue(body["smtp_reset"])
            self.assertTrue(body["detection_settings_reset"])

            db.expire_all()
            self.assertEqual(db.query(Event).count(), 0)
            self.assertEqual(db.query(AlertLog).count(), 0)
            self.assertEqual(db.query(AlertSettings).count(), 0)
            self.assertEqual(db.query(SystemSettings).count(), 0)

            cfg = self.client.get("/api/settings/detection").json()
            self.assertEqual(cfg["default_model_id"], "logistic_regression")
            self.assertEqual(cfg["default_threshold"], 0.5)
        finally:
            db.close()

    def test_review_labels_confusion_metrics_and_filters(self) -> None:
        from backend.database import SessionLocal
        from backend.models import Event

        marker = "unit_review_marker_99"
        db = SessionLocal()
        try:
            # Labeled CSV batch scan persists ground_truth and returns confusion summary
            labeled_csv = (
                "query,label\n"
                f"\"{marker}_atk' OR '1'='1--\",1\n"
                f"\"{marker}_benign blue running shoes\",0\n"
            )
            batch_res = self.client.post("/api/scan/batch", json={"csv": labeled_csv})
            self.assertEqual(batch_res.status_code, 200)
            batch_body = batch_res.json()
            self.assertIsNotNone(batch_body["confusion"])
            self.assertEqual(batch_body["confusion"]["labeled_count"], 2)
            self.assertEqual(batch_body["confusion"]["tp"], 1)
            self.assertEqual(batch_body["confusion"]["tn"], 1)

            # Query filtered stats & events for marker
            ev_list = self.client.get(f"/api/events?q={marker}").json()["events"]
            self.assertEqual(len(ev_list), 2)
            atk_ev = next(e for e in ev_list if "atk" in e["query"])
            ben_ev = next(e for e in ev_list if "benign" in e["query"])
            self.assertEqual(atk_ev["ground_truth"], 1)
            self.assertEqual(atk_ev["outcome"], "TP")
            self.assertEqual(ben_ev["ground_truth"], 0)
            self.assertEqual(ben_ev["outcome"], "TN")

            # Filter by outcome
            tp_rows = self.client.get(f"/api/events?q={marker}&review=tp").json()["events"]
            self.assertEqual(len(tp_rows), 1)
            self.assertEqual(tp_rows[0]["id"], atk_ev["id"])

            # Patch review label -> FN / FP / unreviewed transitions
            r_fn = self.client.patch(f"/api/events/{ben_ev['id']}/review", json={"ground_truth": 1})
            self.assertEqual(r_fn.status_code, 200)
            self.assertEqual(r_fn.json()["outcome"], "FN")

            r_fp = self.client.patch(f"/api/events/{atk_ev['id']}/review", json={"ground_truth": 0})
            self.assertEqual(r_fp.status_code, 200)
            self.assertEqual(r_fp.json()["outcome"], "FP")

            st = self.client.get(f"/api/stats?q={marker}").json()
            rm = st["review_metrics"]
            self.assertEqual(rm["reviewed"], 2)
            self.assertEqual(rm["unreviewed"], 0)
            self.assertEqual(rm["fp"], 1)
            self.assertEqual(rm["fn"], 1)

            r_clr = self.client.patch(f"/api/events/{atk_ev['id']}/review", json={"ground_truth": None})
            self.assertEqual(r_clr.status_code, 200)
            self.assertIsNone(r_clr.json()["ground_truth"])
            self.assertIsNone(r_clr.json()["outcome"])

            unrev = self.client.get(f"/api/events?q={marker}&review=unreviewed").json()
            self.assertEqual(unrev["total"], 1)

            missing = self.client.patch("/api/events/999999999/review", json={"ground_truth": 1})
            self.assertEqual(missing.status_code, 404)
        finally:
            db.query(Event).filter(Event.query.like(f"%{marker}%")).delete(synchronize_session=False)
            db.commit()
            db.close()

    def test_group_evaluation_and_external_benchmarks(self) -> None:
        import json as _json
        from backend.database import SessionLocal
        from backend.models import Event

        model_body = self.client.get("/api/model").json()
        self.assertIn("similarity_audit", model_body)
        self.assertIn("group_evaluation", model_body)
        self.assertEqual(model_body["group_evaluation"]["group_shuffle_overlap"], 0)

        bench_res = self.client.get("/api/model/external-benchmarks")
        self.assertEqual(bench_res.status_code, 200)
        ids = [b["id"] for b in bench_res.json()["benchmarks"]]
        self.assertIn("webinject2026_sqli", ids)

        db = SessionLocal()
        try:
            before_count = db.query(Event).count()

            # Unified streaming endpoint: bundled external benchmark runs without inserting into events table
            eval_bundled = self.client.post(
                "/api/model/evaluate-external?bundled_id=webinject2026_sqli&model_id=logistic_regression&threshold=0.5&tz=Asia/Tehran"
            )
            self.assertEqual(eval_bundled.status_code, 200)
            b_lines = [_json.loads(line) for line in eval_bundled.text.splitlines() if line.strip()]
            self.assertTrue(any(m["type"] == "progress" for m in b_lines))
            eb = next(m for m in b_lines if m["type"] == "result")["data"]
            self.assertEqual(eb["total"], 999)
            self.assertIn("f1", eb)
            self.assertEqual(eb["overlap_with_train"], 1)

            # Custom CSV without label column emits NDJSON error message
            bad_csv = self.client.post(
                "/api/model/evaluate-external?model_id=logistic_regression&threshold=0.5",
                content=b"query\n\"SELECT * FROM users\"\n",
                headers={"Content-Type": "text/csv"},
            )
            self.assertEqual(bad_csv.status_code, 200)
            err_lines = [_json.loads(line) for line in bad_csv.text.splitlines() if line.strip()]
            self.assertTrue(any(m["type"] == "error" for m in err_lines))

            # Custom labeled CSV evaluates cleanly without storing rows
            custom_csv = self.client.post(
                "/api/model/evaluate-external?model_id=logistic_regression&threshold=0.5&tz=UTC",
                content=b"query,label,category\n\"admin' OR '1'='1--\",1,tautology\n\"best running shoes\",0,benign\n",
                headers={"Content-Type": "text/csv"},
            )
            self.assertEqual(custom_csv.status_code, 200)
            c_lines = [_json.loads(line) for line in custom_csv.text.splitlines() if line.strip()]
            cf = next(m for m in c_lines if m["type"] == "result")["data"]
            self.assertEqual(cf["total"], 2)

            db.expire_all()
            self.assertEqual(db.query(Event).count(), before_count)
        finally:
            db.close()

    def test_timezone_exports_and_external_stream(self) -> None:
        import json as _json
        from backend.database import SessionLocal
        from backend.models import Event

        marker = "unit_tz_export_marker_42"
        db = SessionLocal()
        try:
            res = self.client.post("/api/scan", json={"query": marker})
            self.assertEqual(res.status_code, 200)

            # /api/events respects tz=Asia/Tehran (+03:30) and tz=UTC (Z)
            ev_teh = self.client.get(f"/api/events?q={marker}&tz=Asia/Tehran").json()
            ev_utc = self.client.get(f"/api/events?q={marker}&tz=UTC").json()
            self.assertEqual(ev_teh["timezone"], "Asia/Tehran")
            self.assertTrue(ev_teh["events"][0]["ts"].endswith("+03:30"))
            self.assertEqual(ev_utc["timezone"], "UTC")
            self.assertTrue(ev_utc["events"][0]["ts"].endswith("Z"))

            # /api/stats respects tz
            st_teh = self.client.get(f"/api/stats?q={marker}&tz=Asia/Tehran").json()
            st_utc = self.client.get(f"/api/stats?q={marker}&tz=UTC").json()
            self.assertEqual(st_teh["timezone"], "Asia/Tehran")
            self.assertTrue(st_teh["timeseries"][0]["bucket"].endswith("+03:30"))
            self.assertEqual(st_utc["timezone"], "UTC")
            self.assertTrue(st_utc["timeseries"][0]["bucket"].endswith("Z"))

            # CSV export respects tz and filename
            csv_teh = self.client.get(f"/api/events/export?format=csv&q={marker}&tz=Asia/Tehran")
            self.assertIn("tehran.csv", csv_teh.headers.get("content-disposition", ""))
            self.assertIn("+03:30", csv_teh.text)

            csv_utc = self.client.get(f"/api/events/export?format=csv&q={marker}&tz=UTC")
            self.assertIn("utc.csv", csv_utc.headers.get("content-disposition", ""))
            self.assertNotIn("+03:30", csv_utc.text)

            # JSON export respects tz and filename
            json_teh = self.client.get(f"/api/events/export?format=json&q={marker}&tz=Asia/Tehran")
            self.assertIn("tehran.json", json_teh.headers.get("content-disposition", ""))
            jt = json_teh.json()
            self.assertEqual(jt["timezone"], "Asia/Tehran")
            self.assertTrue(jt["exported_at"].endswith("+03:30"))
            self.assertTrue(jt["events"][0]["ts"].endswith("+03:30"))

            json_utc = self.client.get(f"/api/events/export?format=json&q={marker}&tz=UTC")
            ju = json_utc.json()
            self.assertEqual(ju["timezone"], "UTC")
            self.assertTrue(ju["exported_at"].endswith("Z"))
            self.assertTrue(ju["events"][0]["ts"].endswith("Z"))

            # Unified streaming external evaluation (bundled + raw CSV upload, no row cap)
            s_res = self.client.post(
                "/api/model/evaluate-external?bundled_id=webinject2026_sqli&model_id=logistic_regression&threshold=0.5&tz=Asia/Tehran"
            )
            self.assertEqual(s_res.status_code, 200)
            lines = [_json.loads(line) for line in s_res.text.splitlines() if line.strip()]
            self.assertTrue(any(m["type"] == "progress" for m in lines))
            final = next(m for m in lines if m["type"] == "result")["data"]
            self.assertEqual(final["total"], 999)
            self.assertEqual(final["timezone"], "Asia/Tehran")
            self.assertTrue(final["exported_at"].endswith("+03:30"))

            raw_csv = b"query,label\n\"admin' OR '1'='1--\",1\n\"blue running shoes\",0\n"
            up_res = self.client.post(
                "/api/model/evaluate-external?model_id=logistic_regression&threshold=0.5&tz=UTC",
                content=raw_csv,
                headers={"Content-Type": "text/csv"},
            )
            self.assertEqual(up_res.status_code, 200)
            up_lines = [_json.loads(line) for line in up_res.text.splitlines() if line.strip()]
            up_final = next(m for m in up_lines if m["type"] == "result")["data"]
            self.assertEqual(up_final["total"], 2)
            self.assertEqual(up_final["timezone"], "UTC")
            self.assertTrue(up_final["exported_at"].endswith("Z"))
        finally:
            db.query(Event).filter(Event.query.like(f"%{marker}%")).delete(synchronize_session=False)
            db.commit()
            db.close()

    def test_event_immutability_and_export_columns(self) -> None:
        import csv
        import io
        from backend.database import SessionLocal, insert_event
        from backend.models import Event, SystemSettings

        marker = "unit_immut_event_marker_77"
        db = SessionLocal()
        try:
            # 1) Create an event explicitly with XGBoost @ 0.70
            r1 = self.client.post(
                "/api/scan",
                json={
                    "query": f"{marker}_xgb admin' OR '1'='1--",
                    "model_id": "xgboost",
                    "threshold": 0.70,
                },
            )
            self.assertEqual(r1.status_code, 200)
            ev1 = r1.json()
            self.assertEqual(ev1["model_id"], "xgboost")
            self.assertEqual(ev1["threshold"], 0.70)

            # 2) Switch global settings to Random Forest @ 0.65 and ingest a batch + log line
            upd_rf = self.client.put(
                "/api/settings/detection",
                json={"default_model_id": "random_forest", "default_threshold": 0.65},
            )
            self.assertEqual(upd_rf.status_code, 200)

            r2 = self.client.post(
                "/api/scan/batch",
                json={"csv": f"query\n\"{marker}_batch blue shoes\""},
            )
            self.assertEqual(r2.status_code, 200)
            ev2 = r2.json()["results"][0]
            self.assertEqual(ev2["model_id"], "random_forest")
            self.assertEqual(ev2["threshold"], 0.65)

            log_line = (
                f'10.0.0.5 - - [24/Dec/2026:10:00:00 +0000] '
                f'"GET /search?q={marker}_log HTTP/1.1" 200 100 "-" "Mozilla/5.0"'
            )
            r3 = self.client.post("/api/monitor/analyze", json={"lines": log_line})
            self.assertEqual(r3.status_code, 200)
            ev3 = r3.json()["results"][0]
            self.assertEqual(ev3["model_id"], "random_forest")
            self.assertEqual(ev3["threshold"], 0.65)

            # 3) Legacy event inserted with NULL model_id / threshold stays clean
            legacy = insert_event(
                db,
                {
                    "query": f"{marker}_legacy",
                    "prediction": 0,
                    "confidence": 0.12,
                    "verdict": "Normal",
                    "source": "scanner",
                },
            )
            self.assertIsNone(legacy["model_id"])
            self.assertIsNone(legacy["threshold"])

            # 4) Change global default again -> NONE of the previous events may mutate
            upd_cnb = self.client.put(
                "/api/settings/detection",
                json={"default_model_id": "complement_nb", "default_threshold": 0.25},
            )
            self.assertEqual(upd_cnb.status_code, 200)

            ev_rows = self.client.get(f"/api/events?q={marker}&page_size=25").json()["events"]
            by_id = {e["id"]: e for e in ev_rows}
            self.assertEqual(by_id[ev1["id"]]["model_id"], "xgboost")
            self.assertEqual(by_id[ev1["id"]]["threshold"], 0.70)
            self.assertEqual(by_id[ev1["id"]]["verdict"], ev1["verdict"])
            self.assertEqual(by_id[ev1["id"]]["confidence"], ev1["confidence"])
            self.assertEqual(by_id[ev2["id"]]["model_id"], "random_forest")
            self.assertEqual(by_id[ev2["id"]]["threshold"], 0.65)
            self.assertEqual(by_id[ev3["id"]]["model_id"], "random_forest")
            self.assertEqual(by_id[ev3["id"]]["threshold"], 0.65)
            self.assertIsNone(by_id[legacy["id"]]["model_id"])
            self.assertIsNone(by_id[legacy["id"]]["threshold"])

            # 5) Streaming CSV export includes model_id and threshold columns with exact values
            csv_res = self.client.get(f"/api/events/export?format=csv&q={marker}&tz=UTC")
            self.assertEqual(csv_res.status_code, 200)
            parsed = list(csv.DictReader(io.StringIO(csv_res.text)))
            self.assertIn("model_id", parsed[0])
            self.assertIn("threshold", parsed[0])
            csv_by_id = {int(row["id"]): row for row in parsed}
            self.assertEqual(csv_by_id[ev1["id"]]["model_id"], "xgboost")
            self.assertEqual(csv_by_id[ev1["id"]]["threshold"], "0.70")
            self.assertEqual(csv_by_id[ev2["id"]]["model_id"], "random_forest")
            self.assertEqual(csv_by_id[ev2["id"]]["threshold"], "0.65")
            self.assertEqual(csv_by_id[legacy["id"]]["model_id"], "")
            self.assertEqual(csv_by_id[legacy["id"]]["threshold"], "")

            # 6) Streaming JSON export includes model_id and threshold fields with exact values
            json_res = self.client.get(f"/api/events/export?format=json&q={marker}&tz=UTC")
            self.assertEqual(json_res.status_code, 200)
            json_by_id = {e["id"]: e for e in json_res.json()["events"]}
            self.assertEqual(json_by_id[ev1["id"]]["model_id"], "xgboost")
            self.assertEqual(json_by_id[ev1["id"]]["threshold"], 0.70)
            self.assertEqual(json_by_id[ev2["id"]]["model_id"], "random_forest")
            self.assertEqual(json_by_id[ev2["id"]]["threshold"], 0.65)
            self.assertIsNone(json_by_id[legacy["id"]]["model_id"])
            self.assertIsNone(json_by_id[legacy["id"]]["threshold"])
        finally:
            db.query(Event).filter(Event.query.like(f"%{marker}%")).delete(synchronize_session=False)
            row = db.query(SystemSettings).filter(SystemSettings.id == 1).first()
            if row:
                row.default_model_id = "logistic_regression"
                row.default_threshold = 0.5
            db.commit()
            db.close()

    def test_custom_training_lifecycle_cancel_and_reset(self) -> None:
        import time
        from backend.custom_training import ensure_default_backup, sanitize_display_filename, sanitize_profile_name

        # Filename & profile name sanitization
        self.assertEqual(sanitize_display_filename("../../evil/dir/my<data>.csv"), "my_data_.csv")
        self.assertEqual(sanitize_display_filename("clean_sql_dataset"), "clean_sql_dataset.csv")
        self.assertEqual(sanitize_profile_name("  My\nCustom   Run  "), "My Custom Run")
        self.assertEqual(sanitize_profile_name("", fallback="clean_sql_dataset.csv"), "clean_sql_dataset")

        ensure_default_backup()
        orig_status = self.client.get("/api/model/custom-train/status").json()
        self.assertEqual(orig_status["active_profile_id"], "default")
        self.assertFalse(orig_status["is_custom"])
        self.assertTrue(any(p["id"] == "default" and p["is_default"] for p in orig_status["profiles"]))

        # Default profile cannot be renamed or deleted
        self.assertEqual(self.client.put("/api/model/profiles/default", json={"name": "Nope"}).status_code, 400)
        self.assertEqual(self.client.delete("/api/model/profiles/default").status_code, 400)

        # Reject empty upload and invalid profile IDs
        empty_res = self.client.post("/api/model/custom-train?filename=empty.csv", content=b"")
        self.assertEqual(empty_res.status_code, 400)
        self.assertEqual(self.client.post("/api/model/profiles/invalid-id-123/activate").status_code, 404)
        self.assertIn(self.client.post("/api/model/profiles/..%2Fetc/activate").status_code, (404, 405))

        # Build a tiny realistic dataset with duplicates, a label conflict, and blank/invalid rows
        rows = ["query,label"]
        for i in range(30):
            rows.append(f"\"admin_{i}' OR {i}={i}--\",1")
            rows.append(f"\"normal search product item {i}\",0")
        rows.append("\"admin_0' OR 0=0--\",1")  # duplicate
        rows.append("\"conflict_query_row\",1")  # conflict (label 1)
        rows.append("\"conflict_query_row\",0")  # conflict (label 0)
        rows.append(",1")                        # blank query (skipped)
        rows.append("\"bad_label_row\",maybe")   # invalid label (skipped)
        csv_bytes = ("\n".join(rows) + "\n").encode("utf-8")

        saved_id: str | None = None
        try:
            start_res = self.client.post(
                "/api/model/custom-train?filename=tiny_custom.csv&name=Clean+Alpha",
                content=csv_bytes,
                headers={"Content-Type": "text/csv"},
            )
            self.assertEqual(start_res.status_code, 202)
            self.assertEqual(start_res.json()["status"], "running")

            deadline = time.time() + 90
            st = start_res.json()
            while st["status"] == "running" and time.time() < deadline:
                time.sleep(0.5)
                st = self.client.get("/api/model/custom-train/status").json()

            self.assertEqual(st["status"], "completed", f"Expected completed, got {st}")
            self.assertEqual(st["pct"], 100)
            self.assertTrue(st["is_custom"])
            saved_id = st["saved_profile_id"]
            self.assertIsNotNone(saved_id)
            self.assertEqual(st["active_profile_id"], saved_id)
            self.assertEqual(st["active_profile_name"], "Clean Alpha")
            self.assertEqual(st["active_dataset"], "tiny_custom.csv")
            self.assertEqual(st["stats"]["unique_rows"], 60)
            self.assertEqual(st["stats"]["duplicates_removed"], 2)
            self.assertEqual(st["stats"]["label_conflicts_dropped"], 1)
            self.assertEqual(st["stats"]["skipped_rows"], 2)

            # Verify /api/model and external benchmark matrix updated
            m_body = self.client.get("/api/model").json()
            self.assertTrue(m_body["dataset"]["is_custom"])
            self.assertEqual(m_body["dataset"]["file"], "tiny_custom.csv")
            self.assertEqual(m_body["dataset"]["leakage_overlap"], 0)
            self.assertEqual(len(m_body["comparison"]), 5)
            ext_body = self.client.get("/api/model/external-benchmarks/results").json()
            self.assertEqual(ext_body["train_dataset"], "tiny_custom.csv")

            # Rename saved profile
            ren_res = self.client.put(f"/api/model/profiles/{saved_id}", json={"name": "Clean Alpha v2"})
            self.assertEqual(ren_res.status_code, 200)
            self.assertEqual(ren_res.json()["active_profile_name"], "Clean Alpha v2")

            # Switch to Default profile via picker endpoint
            sw_def = self.client.post("/api/model/profiles/default/activate")
            self.assertEqual(sw_def.status_code, 200)
            self.assertEqual(sw_def.json()["active_profile_id"], "default")
            self.assertFalse(sw_def.json()["is_custom"])
            restored = self.client.get("/api/model").json()
            self.assertEqual(restored["dataset"]["file"], "Modified_SQL_Dataset.csv")
            self.assertEqual(len(restored["figures"]), 6)

            # Switch back to saved custom profile
            sw_cust = self.client.post(f"/api/model/profiles/{saved_id}/activate")
            self.assertEqual(sw_cust.status_code, 200)
            self.assertEqual(sw_cust.json()["active_profile_id"], saved_id)
            self.assertTrue(sw_cust.json()["is_custom"])
            self.assertEqual(self.client.get("/api/model").json()["dataset"]["file"], "tiny_custom.csv")

            # Cancel mid-run leaves active custom profile intact
            cancel_start = self.client.post(
                "/api/model/custom-train?filename=should_cancel.csv&name=Cancelled+Run",
                content=csv_bytes,
                headers={"Content-Type": "text/csv"},
            )
            self.assertEqual(cancel_start.status_code, 202)
            cancel_res = self.client.post("/api/model/custom-train/cancel")
            self.assertEqual(cancel_res.status_code, 200)
            self.assertEqual(cancel_res.json()["status"], "cancelled")
            self.assertEqual(cancel_res.json()["active_profile_id"], saved_id)

            # Deleting active custom profile auto-switches back to Default
            del_res = self.client.delete(f"/api/model/profiles/{saved_id}")
            self.assertEqual(del_res.status_code, 200)
            self.assertEqual(del_res.json()["active_profile_id"], "default")
            self.assertFalse(del_res.json()["is_custom"])
            self.assertFalse(any(p["id"] == saved_id for p in del_res.json()["profiles"]))
            saved_id = None
        finally:
            self.client.post("/api/model/custom-train/cancel")
            if saved_id:
                self.client.delete(f"/api/model/profiles/{saved_id}")
            self.client.post("/api/model/profiles/default/activate")


if __name__ == "__main__":
    unittest.main()

