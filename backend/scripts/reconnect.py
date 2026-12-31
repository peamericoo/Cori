"""A bounded reconnect wave across two loopback APIs with one fixture account."""

import asyncio
import json
from math import ceil
from time import perf_counter

import httpx
from realtime_cross_instance_probe import assign_form, headers, login, read
from synthetic_only import OWNER, PATIENT, check, local_api, realtime, safe_main

COUNT = 24


def report(durations: list[float]) -> dict[str, float]:
    values = sorted(durations)
    return {
        f"p{rank}": round(values[ceil(rank * len(values) / 100) - 1], 2) for rank in (50, 95, 99)
    }


async def run() -> None:
    a, b = local_api("A"), local_api("B")
    check(a != b)
    async with (
        httpx.AsyncClient(base_url=a, trust_env=False, timeout=20) as primary,
        httpx.AsyncClient(base_url=b, trust_env=False, timeout=20) as secondary,
    ):
        patient = await login(primary, PATIENT)
        owner = await login(secondary, OWNER)
        patient_id = (await read(primary, "/v1/patient/home", patient))["patient_id"]
        path = "/v1/patient/materials"
        opened: list[float] = []
        reconciled: list[float] = []
        ready = asyncio.Barrier(COUNT + 1)
        disconnected = asyncio.Barrier(COUNT + 1)
        resume = asyncio.Event()
        confirmed = asyncio.Event()
        missed = ""
        live = ""

        async def assign() -> str:
            res = await assign_form(secondary, headers(owner), patient_id)
            return str(res.json()["id"])

        async def device(i: int) -> str:
            url, api = (a, primary) if i % 2 else (b, secondary)
            async with realtime(url, patient, browser=True) as first:
                check(json.loads(await first.recv())["type"] == "connected")
            await disconnected.wait()
            await resume.wait()
            start = perf_counter()
            async with realtime(url, patient, browser=True) as ws:
                check(json.loads(await ws.recv())["type"] == "connected")
                opened.append((perf_counter() - start) * 1000)
                data = await read(api, path, patient)
                check(sum(row["id"] == missed for row in data["forms"]) == 1)
                reconciled.append((perf_counter() - start) * 1000)
                await ready.wait()
                msg = json.loads(await ws.recv())
                await confirmed.wait()
                check(msg["event_type"] == "form_assigned" and msg["entity_id"] == live)
                return str(msg["id"])

        async with asyncio.TaskGroup() as group:
            channels = [group.create_task(device(i)) for i in range(COUNT)]
            await disconnected.wait()
            missed = await assign()
            resume.set()
            await ready.wait()
            live = await assign()
            confirmed.set()
        check(missed != live and len({task.result() for task in channels}) == 1)
        print(
            json.dumps(
                {
                    "sockets": COUNT,
                    "api_processes": 2,
                    "reconnect_ms": report(opened),
                    "reconnect_and_read_ms": report(reconciled),
                    "missed_reconciled": len(reconciled),
                    "live_events_verified": len(channels),
                    "errors": 0,
                }
            )
        )


def main() -> None:
    asyncio.run(asyncio.wait_for(run(), timeout=50))


if __name__ == "__main__":
    safe_main(main)
