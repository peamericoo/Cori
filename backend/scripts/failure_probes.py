"""Interrupt only this probe's loopback connections, never pre-existing services."""

import asyncio
import json
import os
import select
import socket
import socketserver
import subprocess
import sys
import threading
import time
from urllib.parse import urlsplit

import httpx
from realtime_cross_instance_probe import run_probe
from synthetic_only import api_server, check, safe_main


def probe_worker_recovery() -> dict[str, object]:
    from app.worker.job_handlers import JOB_FORMS_DISPATCH
    from app.worker.job_queue import job_queue
    from app.worker.main import _drain_ready_jobs

    check(not any(job_queue.queue_depth().values()))
    job_queue.enqueue(job_type=JOB_FORMS_DISPATCH, payload={})
    # An independent consumer exits after claiming, before handling or acknowledging.
    subprocess.run(
        [
            sys.executable,
            "-c",
            "from app.worker.job_queue import job_queue; "
            "raise SystemExit(job_queue.claim_next(timeout_seconds=1) is None)",
        ],
        check=True,
        timeout=15,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    check(job_queue.queue_depth()["processing"] == 1)
    recovered = job_queue.requeue_processing()
    check(recovered == 1)
    stats = _drain_ready_jobs(job_queue)
    check(stats["acked"] == 1 and not any(job_queue.queue_depth().values()))
    return {"probe": "worker", "requeued": recovered, **stats}


class LocalLink(socketserver.ThreadingTCPServer):
    online: threading.Event
    target: tuple[str, int]


class Relay(socketserver.BaseRequestHandler):
    """A relay with one fixed loopback upstream, shutting down both directions on failure."""

    server: LocalLink

    def handle(self) -> None:
        if not self.server.online.is_set():
            return
        try:
            with socket.create_connection(self.server.target, timeout=3) as remote:
                peers = {self.request: remote, remote: self.request}
                while self.server.online.is_set():
                    for source in select.select(list(peers), [], [], 0.05)[0]:
                        data = source.recv(65536)
                        if not data:
                            return
                        peers[source].sendall(data)
        except OSError:
            return


def check_health(client: httpx.Client, *, down: str | None = None) -> int:
    response = client.get("/health")
    check(response.status_code == (503 if down else 200))
    check(
        response.json()["dependencies"]
        == {key: "down" if down == key else "ok" for key in ("database", "redis")}
    )
    check(client.get("/ready").status_code == response.status_code)
    return response.status_code


def probe_dependency(mode: str) -> dict[str, object]:
    variable = {"database": "DATABASE_URL", "redis": "REDIS_URL"}[mode]
    original = os.environ[variable]
    target = urlsplit(original)
    if target.port is None:
        raise ValueError
    with LocalLink(("127.0.0.1", 0), Relay) as relay:
        relay.online = threading.Event()
        relay.online.set()
        relay.target = ("127.0.0.1", target.port)
        thread = threading.Thread(target=relay.serve_forever, daemon=True)
        thread.start()
        try:
            # Only A uses the relay. B remains a healthy source of remote events.
            with api_server() as api_b:
                os.environ[variable] = original.replace(
                    f"127.0.0.1:{target.port}/", f"127.0.0.1:{relay.server_address[1]}/"
                )
                with api_server() as api_a:
                    os.environ[variable] = original
                    os.environ["CORI_PROBE_API_A"] = api_a
                    os.environ["CORI_PROBE_API_B"] = api_b
                    with httpx.Client(base_url=api_a, trust_env=False, timeout=20) as client:
                        before = check_health(client)
                        relay.online.clear()
                        time.sleep(0.15)
                        during = check_health(client, down=mode)
                        relay.online.set()
                        after = check_health(client)
                    # Verify the recovered instance with a real login and two-way event flow.
                    convergence = asyncio.run(run_probe())
        finally:
            os.environ[variable] = original
            relay.online.clear()
            relay.shutdown()
            thread.join()
    return {
        "probe": mode,
        "health_and_readiness": [before, during, after],
        "after_recovery": convergence,
    }


def main() -> None:
    check(len(sys.argv) == 3 and sys.argv[1] == "--mode")
    mode = sys.argv[2]
    check(mode in {"worker", "redis", "database"})
    result = probe_worker_recovery() if mode == "worker" else probe_dependency(mode)
    print(json.dumps(result))


if __name__ == "__main__":
    safe_main(main)
