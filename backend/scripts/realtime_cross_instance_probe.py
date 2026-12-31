"""Two live Uvicorn processes. All identifiers and response bodies stay in memory."""

from __future__ import annotations

import asyncio
import json
from time import perf_counter
from typing import Any

import httpx
from synthetic_only import NEIGHBOR, OWNER, PATIENT, check, local_api, password, realtime, safe_main
from websockets.asyncio.client import ClientConnection


async def login(client: httpx.AsyncClient, email: str) -> str:
    response = await client.post("/auth/login", json={"email": email, "password": password()})
    response.raise_for_status()
    return str(response.json()["access_token"])


def headers(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


async def read(client: httpx.AsyncClient, path: str, token: str) -> Any:
    response = await client.get(path, headers=headers(token))
    response.raise_for_status()
    return response.json()


async def assign_form(
    client: httpx.AsyncClient, auth: dict[str, str], patient_id: str
) -> httpx.Response:
    draft = await client.post(
        "/forms",
        headers=auth,
        json={
            "patient_id": patient_id,
            "title": "Synthetic cross-instance",
            "sections": [
                {"title": "Teste", "questions": [{"label": "Teste", "field_type": "short_text"}]}
            ],
        },
    )
    draft.raise_for_status()
    result = await client.post(
        f"/forms/{draft.json()['id']}/actions", headers=auth, json={"action": "send"}
    )
    result.raise_for_status()
    return result


async def receive(ws: ClientConnection, event_type: str, patient: str, form: str) -> str:
    message = json.loads(await asyncio.wait_for(ws.recv(), timeout=10))
    check(message["type"] == "notification" and message["event_type"] == event_type)
    check(message["entity_id"] == form and message["patient_id"] == patient)
    check("Synthetic cross-instance" not in str(message))
    return str(message["id"])


async def run_probe() -> dict[str, object]:
    a, b = local_api("A"), local_api("B")
    check(a != b)
    async with (
        httpx.AsyncClient(base_url=a, trust_env=False, timeout=15) as client_a,
        httpx.AsyncClient(base_url=b, trust_env=False, timeout=15) as client_b,
    ):
        owner = await login(client_b, OWNER)
        patient = await login(client_a, PATIENT)
        neighbor = await login(client_a, NEIGHBOR)
        patient_id = (await read(client_a, "/v1/patient/home", patient))["patient_id"]
        path = "/v1/patient/materials"
        async with (
            realtime(a, patient, browser=True) as portal,
            realtime(b, owner) as office,
            realtime(a, neighbor, browser=True) as other,
        ):
            for ws in (portal, office, other):
                greeting = json.loads(await asyncio.wait_for(ws.recv(), timeout=10))
                check(greeting["type"] == "connected")
            check(portal.subprotocol == "cori" and other.subprotocol == "cori")

            started = perf_counter()
            assigned = await assign_form(client_b, headers(owner), patient_id)
            form = assigned.json()["id"]
            first = await receive(portal, "form_assigned", patient_id, form)
            assign_ms = round((perf_counter() - started) * 1000, 2)
            check(first == await receive(office, "form_assigned", patient_id, form))
            before = await read(client_a, path, patient)
            check(before == await read(client_b, path, patient))
            check(sum(row["id"] == form for row in before["forms"]) == 1)
            check(not (await read(client_a, path, neighbor))["forms"])

            action = f"{path}/forms/{form}/actions"
            current = next(row for row in before["forms"] if row["id"] == form)
            payload = {
                "action": "submit",
                "answers": {"q1": "Teste"},
                "expected_updated_at": current["updated_at"],
            }
            started = perf_counter()
            completed = await client_a.post(action, headers=headers(patient), json=payload)
            completed.raise_for_status()
            second = await receive(office, "form_submitted", patient_id, form)
            complete_ms = round((perf_counter() - started) * 1000, 2)
            check(
                first != second
                and second == await receive(portal, "form_submitted", patient_id, form)
            )
            detail = await read(client_b, f"/forms/{form}", owner)
            check(detail["status"] == "submitted")
            duplicate = await client_b.post(action, headers=headers(patient), json=payload)
            check(duplicate.status_code == 409)
            history = await read(client_b, f"/forms/{form}/timeline-events", owner)
            check(sum(row["event_type"] == "submitted" for row in history) == 1)
            after = await read(client_b, path, patient)
            check(after == await read(client_a, path, patient))
            check(not any(row["id"] == form for row in after["forms"]))
            await other.send(json.dumps({"type": "ping"}))
            check(json.loads(await asyncio.wait_for(other.recv(), timeout=5)) == {"type": "pong"})
            check(not (await read(client_b, "/v1/patient/home", neighbor))["notifications"])
            return {
                "success": True,
                "api_processes": 2,
                "sockets": 3,
                "matched_events": 2,
                "delivery_observations": 4,
                "matching_reads": 2,
                "completed_timeline_entries": 1,
                "duplicate_http_status": duplicate.status_code,
                "unrelated_notifications": 0,
                "assign_b_to_a_ms": assign_ms,
                "complete_a_to_b_ms": complete_ms,
            }


def main() -> None:
    print(json.dumps(asyncio.run(run_probe()), ensure_ascii=True))


if __name__ == "__main__":
    safe_main(main)
