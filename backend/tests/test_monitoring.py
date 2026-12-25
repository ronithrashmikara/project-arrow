import unittest
from unittest.mock import patch

from fastapi.testclient import TestClient

from app.main import app
from app.ops.monitoring import RequestMetrics


class MonitoringTests(unittest.TestCase):
    def test_counts_statuses_and_recent_p95(self):
        metrics = RequestMetrics()
        self.assertIsNone(metrics.snapshot()["p95_response_ms"])
        for status, latency in [(200, 10), (404, 20), (503, 30)]:
            metrics.record(status, latency)
        data = metrics.snapshot()
        self.assertEqual(data["requests"], 3)
        self.assertEqual(data["client_errors"], 1)
        self.assertEqual(data["server_errors"], 1)
        self.assertEqual(data["p95_response_ms"], 30)

    def test_readiness_fails_if_db_is_down(self):
        with patch("app.main.database_status", return_value="down"):
            response = TestClient(app).get("/ready")
        self.assertEqual(response.status_code, 503)
        self.assertEqual(response.json()["database"], "down")
