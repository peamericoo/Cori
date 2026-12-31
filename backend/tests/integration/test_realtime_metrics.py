"""Use only with the integration suite's disposable PostgreSQL and Redis services."""

import json
import os
from contextlib import ExitStack
from datetime import UTC, datetime, timedelta
from math import ceil
from secrets import token_urlsafe
from time import perf_counter, process_time

from sqlalchemy import event

from app.core.database import engine


def _percentiles(values):
    ordered = sorted(values)
    return {f"p{p}": round(ordered[ceil(len(values) * p / 100) - 1], 2) for p in (50, 95, 99)}


def test_realtime_latency_and_reconnect(client, seed_tenant):
    account = seed_tenant(
        tenant_name="Ensaio sintético",
        email="latency@example.invalid",
        password=token_urlsafe(),
        user_full_name="Profissional de teste",
        psychologist_display_name="Profissional de teste",
        patient_name="Paciente de teste",
    )
    auth = client.post(
        "/auth/login", json={"email": account.email, "password": account.password}
    ).json()
    headers = {"Authorization": "Bearer " + auth["access_token"]}
    rules = client.put(
        f"/patients/{account.patient_id}/notification-preferences",
        headers=headers,
        json={"max_notifications_per_hour": 120, "push_enabled": False},
    )
    assert rules.status_code == 200

    samples = max(2, min(120, int(os.getenv("CORI_BENCH_SAMPLES", "4"))))
    devices = max(1, min(12, int(os.getenv("CORI_BENCH_DEVICES", "2"))))
    stats = {"queries": 0}

    def count(*_args):
        stats["queries"] += 1

    window = datetime.now(UTC) + timedelta(days=2)
    writes, syncs, connections = [], [], []
    started = perf_counter()
    cpu = process_time()
    event.listen(engine, "before_cursor_execute", count)
    try:
        for low, high in [(0, samples // 2), (samples // 2, samples)]:
            with ExitStack() as stack:
                sockets = []
                for _ in range(devices):
                    before = perf_counter()
                    ws = stack.enter_context(client.websocket_connect("/ws", headers=headers))
                    assert ws.receive_json()["type"] == "connected"
                    sockets.append(ws)
                    connections.append((perf_counter() - before) * 1000)
                for i in range(low, high):
                    at = window + timedelta(hours=i)
                    before = perf_counter()
                    booking = client.post(
                        "/sessions",
                        headers=headers,
                        json={
                            "patient_id": str(account.patient_id),
                            "scheduled_start_at": at.isoformat(),
                            "scheduled_end_at": (at + timedelta(minutes=50)).isoformat(),
                        },
                    )
                    writes.append((perf_counter() - before) * 1000)
                    assert booking.status_code == 200
                    for ws in sockets:
                        message = ws.receive_json()
                        assert message["entity_id"] == booking.json()["id"]
                        assert message["event_type"] == "session_created"
                    syncs.append((perf_counter() - before) * 1000)
    finally:
        event.remove(engine, "before_cursor_execute", count)
    result = {
        "samples": samples,
        "devices": devices,
        "messages": samples * devices,
        "queries": stats["queries"],
        "elapsed_s": round(perf_counter() - started, 3),
        "process_cpu_s": round(process_time() - cpu, 3),
        "post_ms": _percentiles(writes),
        "all_devices_ms": _percentiles(syncs),
        "connect_ms": _percentiles(connections),
    }
    print("CORI_METRICS", json.dumps(result))
