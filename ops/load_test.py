"""Measure Admin dashboard API calls on an explicitly local test instance."""

import argparse
import asyncio
import math
import os
from time import perf_counter
from urllib.parse import urlparse

import httpx

ENDPOINTS = ("/health", "/admin/hotels", "/factors", "/peer-groups", "/audit/page?limit=25", "/ops/metrics")


async def run(base_url: str, users: int, rounds: int):
    latencies = []
    failures = 0
    requests = 0
    async with httpx.AsyncClient(base_url=base_url, timeout=10, trust_env=False, limits=httpx.Limits(max_connections=users * len(ENDPOINTS))) as client:
        async def dashboard():
            nonlocal failures, requests
            for _ in range(rounds):
                started = perf_counter()
                responses = await asyncio.gather(*(client.get(endpoint) for endpoint in ENDPOINTS), return_exceptions=True)
                requests += len(responses)
                failed = any(isinstance(item, BaseException) or item.status_code != 200 for item in responses)
                failures += failed
                latencies.append((perf_counter() - started) * 1000)

        started = perf_counter()
        await asyncio.gather(*(dashboard() for _ in range(users)))
        elapsed = perf_counter() - started
    return sorted(latencies), failures, requests, elapsed


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--base-url", default="http://127.0.0.1:58000")
    parser.add_argument("--users", type=int, default=10)
    parser.add_argument("--rounds", type=int, default=5)
    parser.add_argument("--max-p95-ms", type=float, default=2000)
    args = parser.parse_args()
    if os.getenv("ARROW_TEST_DATABASE") != "1" or not os.getenv("DB_NAME", "").startswith("arrow_test_"):
        parser.error("Set ARROW_TEST_DATABASE=1 and use an arrow_test_* database.")
    url = urlparse(args.base_url)
    if url.scheme != "http" or url.hostname not in {"localhost", "127.0.0.1", "::1"}:
        parser.error("Use a loopback test API URL.")
    if not 1 <= args.users <= 50 or not 1 <= args.rounds <= 100 or args.max_p95_ms <= 0:
        parser.error("Users: 1–50, rounds: 1–100, positive p95 threshold.")

    latencies, failures, requests, elapsed = asyncio.run(run(args.base_url.rstrip("/"), args.users, args.rounds))
    p95 = latencies[math.ceil(len(latencies) * 0.95) - 1]
    print(f"Virtual users: {args.users} | Dashboard cycles: {len(latencies)} | API requests: {requests}")
    print(f"Failures: {failures} | Elapsed: {elapsed:.2f}s | p95 dashboard API cycle: {p95:.2f} ms")
    return 0 if failures == 0 and p95 <= args.max_p95_ms else 1


if __name__ == "__main__":
    raise SystemExit(main())
