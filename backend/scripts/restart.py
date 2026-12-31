"""Exercise one long offline interval and replacement of a disposable Uvicorn process."""

import asyncio
import json
import os
from contextlib import ExitStack
from time import perf_counter

import httpx
from realtime_cross_instance_probe import assign_form, headers, login, read, receive
from synthetic_only import OWNER, PATIENT, api_server, check, realtime, safe_main


async def probe(b: str) -> None:
    path = "/v1/patient/materials"
    async with httpx.AsyncClient(base_url=b, trust_env=False, timeout=15) as office:
        owner = await login(office, OWNER)
        patient = await login(office, PATIENT)
        who = (await read(office, "/v1/patient/home", patient))["patient_id"]

        async def create() -> str:
            response = await assign_form(office, headers(owner), who)
            return str(response.json()["id"])

        with ExitStack() as original:
            a = original.enter_context(api_server())
            os.environ["CORI_PROBE_API_A"] = a
            async with realtime(a, patient, browser=True) as ws:
                check(json.loads(await asyncio.wait_for(ws.recv(), 10))["type"] == "connected")
                await asyncio.to_thread(original.close)
                await asyncio.wait_for(ws.wait_closed(), 10)
                check(ws.close_code is not None)
        down = perf_counter()
        missed = await create()
        await asyncio.sleep(65)
        with api_server() as new:
            os.environ["CORI_PROBE_API_A"] = new
            ready = perf_counter()
            async with (
                realtime(new, patient, browser=True) as portal,
                httpx.AsyncClient(base_url=new, trust_env=False, timeout=15) as api,
            ):
                check(json.loads(await asyncio.wait_for(portal.recv(), 10))["type"] == "connected")
                items = await read(api, path, patient)
                check(items == await read(office, path, patient))
                check(sum(item["id"] == missed for item in items["forms"]) == 1)
                second = await create()
                check(missed != second)
                await receive(portal, "form_assigned", who, second)
                print(
                    json.dumps(
                        {
                            "probe": "restart",
                            "offline_until_ready_s": round(ready - down, 3),
                            "original_channel_closed": True,
                            "existing_session": True,
                            "recovered_once": True,
                            "new_event": True,
                        }
                    )
                )


def main() -> None:
    with api_server() as b:
        os.environ["CORI_PROBE_API_B"] = b
        asyncio.run(asyncio.wait_for(probe(b), timeout=165))


if __name__ == "__main__":
    safe_main(main)
