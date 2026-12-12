from collections import deque
from math import ceil
from threading import Lock
from time import perf_counter


class RequestMetrics:
    def __init__(self):
        self.started = perf_counter()
        self.lock = Lock()
        self.total = 0
        self.client_errors = 0
        self.server_errors = 0
        self.recent_ms = deque(maxlen=1000)

    def record(self, status: int, elapsed_ms: float):
        with self.lock:
            self.total += 1
            self.client_errors += 400 <= status < 500
            self.server_errors += status >= 500
            self.recent_ms.append(elapsed_ms)

    def snapshot(self):
        with self.lock:
            samples = sorted(self.recent_ms)
            p95 = samples[ceil(len(samples) * 0.95) - 1] if samples else None
            return {
                "uptime_seconds": int(perf_counter() - self.started),
                "requests": self.total,
                "client_errors": self.client_errors,
                "server_errors": self.server_errors,
                "sample_count": len(samples),
                "p95_response_ms": round(p95, 2) if p95 is not None else None,
            }


metrics = RequestMetrics()


async def monitor_requests(request, call_next):
    if request.url.path == "/ops/metrics":
        return await call_next(request)
    started = perf_counter()
    status = 500
    try:
        response = await call_next(request)
        status = response.status_code
        return response
    finally:
        metrics.record(status, (perf_counter() - started) * 1000)
