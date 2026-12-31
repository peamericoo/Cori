"""Shared boundaries for local probes. The wrapper owns all processes and inputs."""

from __future__ import annotations

import logging
import os
import re
import socket
import subprocess
import sys
import time
import traceback
from collections.abc import Callable, Iterator
from contextlib import contextmanager
from pathlib import Path
from urllib.parse import urlsplit

import httpx
from websockets.asyncio.client import connect
from websockets.typing import Subprotocol

OWNER = "dr.aurora@example.test"
PATIENT = "paciente1@example.test"
NEIGHBOR = "paciente2@example.test"


def check(condition: object) -> None:
    if not condition:
        raise RuntimeError("Condição do ensaio sintético não atendida.")


def require_synthetic() -> None:
    # Validate the actual Docker port and a fresh run label before touching either service.
    env = os.environ
    check(env.get("APP_ENV") == "test" and env.get("CORI_DISPOSABLE_DB") == "1")
    check(env.get("CORI_SYNTHETIC_TEST") == "1" and env.get("CORI_WEB_PUSH_ENABLED") == "0")
    check(env.get("CORI_PUSH_MODE") == "disabled" and not env.get("CORI_WEB_PUSH_REMINDER_MODE"))
    check(12 <= len(env.get("CORI_SEED_PASSWORD", "")) <= 128)
    check(env.get("DOCKER_HOST") == "unix:///var/run/docker.sock" and not env.get("DOCKER_CONTEXT"))
    from app.core.config import settings

    check(settings.database_url == env["DATABASE_URL"] and settings.redis_url == env["REDIS_URL"])
    check(settings.app_env == "test" and settings.notification_delivery_mode == "inline")
    run = env.get("CORI_PROBE_RUN", "")
    check(re.fullmatch(r"[a-f0-9]{32}", run))
    for variable, scheme, path, key, port in [
        ("DATABASE_URL", "postgresql+psycopg", "/cori", "CORI_PROBE_PG", "5432/tcp"),
        ("REDIS_URL", "redis", "/0", "CORI_PROBE_REDIS", "6379/tcp"),
    ]:
        url = urlsplit(env[variable])
        check(url.scheme == scheme and url.path == path and not url.query and not url.fragment)
        check(url.hostname == "127.0.0.1" and url.port)
        container = env[key]
        check(re.fullmatch(r"[a-f0-9]{64}", container))
        label = subprocess.check_output(
            ["docker", "inspect", "--format", '{{index .Config.Labels "cori.probe"}}', container],
            text=True,
            stderr=subprocess.DEVNULL,
            timeout=5,
        ).strip()
        check(label == run)
        address = subprocess.check_output(
            ["docker", "port", container, port], text=True, stderr=subprocess.DEVNULL, timeout=5
        ).strip()
        check(address == f"127.0.0.1:{url.port}")


def password() -> str:
    return os.environ["CORI_SEED_PASSWORD"]


def local_api(name: str = "A") -> str:
    url = os.environ[f"CORI_PROBE_API_{name}"]
    check(re.fullmatch(r"http://127\.0\.0\.1:[1-9][0-9]{3,4}", url))
    return url


def realtime(url: str, token: str, *, browser: bool = False) -> connect:
    check(url in {local_api("A"), local_api("B")})
    port = urlsplit(url).port
    if port is None:
        raise ValueError
    # Pin the socket to this loopback peer. Redirects cannot change its destination.
    peer = socket.create_connection(("127.0.0.1", port), timeout=5)
    return connect(
        url.replace("http://", "ws://", 1) + "/ws",
        proxy=None,
        sock=peer,
        open_timeout=8,
        close_timeout=3,
        subprotocols=[Subprotocol("cori"), Subprotocol(f"bearer.{token}")] if browser else None,
        additional_headers=None if browser else {"Authorization": f"Bearer {token}"},
    )


def safe_main(main: Callable[[], None]) -> None:
    logging.disable(logging.CRITICAL)
    try:
        require_synthetic()
        check(not any("password" in option or "email" in option for option in sys.argv[1:]))
        main()
    except Exception as exc:
        # Exceptions from HTTP, SQL, Pydantic or a provider may include private inputs.
        local = Path(__file__).resolve().parent
        frames = [
            f"{Path(frame.filename).name}@{frame.lineno}"
            for frame in traceback.extract_tb(exc.__traceback__)
            if Path(frame.filename).resolve().parent == local
        ]
        origin = frames[-1] if frames else "script"
        raise SystemExit(
            f"Ensaio interrompido ({origin}, {type(exc).__name__}). Use scripts/cross-instance."
        ) from None


@contextmanager
def api_server() -> Iterator[str]:
    with socket.socket() as listener:
        listener.bind(("127.0.0.1", 0))
        listener.listen()
        address = f"http://127.0.0.1:{listener.getsockname()[1]}"
        fd = listener.fileno()
        process = subprocess.Popen(
            [
                sys.executable,
                "-m",
                "uvicorn",
                "app.main:app",
                "--fd",
                str(fd),
                "--no-access-log",
                "--log-level",
                "critical",
            ],
            pass_fds=(fd,),
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        try:
            deadline = time.monotonic() + 35
            with httpx.Client(base_url=address, trust_env=False, timeout=1) as client:
                while time.monotonic() < deadline:
                    check(process.poll() is None)
                    try:
                        if client.get("/ready").status_code == 200:
                            break
                    except httpx.HTTPError:
                        pass
                    time.sleep(0.2)
                else:
                    raise TimeoutError
            yield address
        finally:
            process.terminate()
            try:
                process.wait(timeout=6)
            except subprocess.TimeoutExpired:
                process.kill()
                process.wait()


def run_suite() -> None:
    root = Path(__file__).resolve().parent
    mode = sys.argv[1] if len(sys.argv) > 1 else "cross"
    if mode == "check":
        return
    if mode == "restart":
        subprocess.run([sys.executable, root / "restart.py"], check=True, timeout=220)
        return
    if mode == "failure":
        for dependency in ("worker", "database", "redis"):
            print(f"Teste local · {dependency}", flush=True)
            subprocess.run(
                [sys.executable, root / "failure_probes.py", "--mode", dependency],
                timeout=140,
                check=True,
            )
        return
    with api_server() as api_a, api_server() as api_b:
        os.environ["CORI_PROBE_API_A"] = api_a
        os.environ["CORI_PROBE_API_B"] = api_b
        if mode == "cross":
            subprocess.run([sys.executable, root / "realtime_cross_instance_probe.py"], check=True)
        elif mode == "reconnect":
            subprocess.run([sys.executable, root / "reconnect.py"], check=True, timeout=70)
        elif mode == "legacy":
            commands: list[list[str | Path]] = [
                ["bash", root / "evidence_api_templates.sh"],
                [sys.executable, root / "realtime_two_clients_probe.py"],
                [sys.executable, root / "inject_patients_frontend_load.py", "--count", "10"],
                [sys.executable, root / "inject_frontend_workload_entities.py"],
                [
                    sys.executable,
                    root / "perf_harness.py",
                    "--mode",
                    "baseline",
                    "--concurrency",
                    "2",
                    "--duration-seconds",
                    "2",
                    "--realtime-samples",
                    "2",
                ],
            ]
            for command in commands:
                print(f"Teste local · {Path(command[1]).name}", flush=True)
                subprocess.run(command, check=True)
        else:
            raise ValueError


if __name__ == "__main__":
    safe_main(run_suite)
