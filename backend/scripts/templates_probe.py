"""Exercise both assignment modes with no raw responses in evidence."""

import json
from datetime import UTC, datetime, timedelta
from uuid import uuid4

import httpx
from synthetic_only import OWNER, PATIENT, check, local_api, password, safe_main


def auth(client: httpx.Client, email: str) -> dict[str, str]:
    reply = client.post("/auth/login", json={"email": email, "password": password()})
    reply.raise_for_status()
    return {"Authorization": "Bearer " + reply.json()["access_token"]}


def create_templates(client: httpx.Client, owner: dict[str, str]) -> dict[str, str]:
    templates = {
        "form": {
            "title": "Formulário sintético",
            "sections": [
                {
                    "title": "Rotina",
                    "questions": [{"label": "Descrição", "field_type": "short_text"}],
                }
            ],
        },
    }
    result = {}
    for kind, body in templates.items():
        created = client.post(f"/{kind}-templates", headers=owner, json=body)
        created.raise_for_status()
        result[kind] = created.json()["id"]
    return result


def assign(
    client: httpx.Client,
    owner: dict[str, str],
    patient_id: str,
    kind: str,
    template: str,
    mode: str,
) -> str:
    now = datetime.now(UTC)
    body = {"patient_id": patient_id, "send_mode": mode}
    if mode == "scheduled":
        body["scheduled_send_at"] = (now + timedelta(minutes=2)).isoformat()
    response = client.post(
        f"/{kind}-templates/{template}/assign",
        json=body,
        headers={**owner, "Idempotency-Key": str(uuid4())},
    )
    response.raise_for_status()
    row = response.json()[kind]
    check(row["status"] == ("scheduled" if mode == "scheduled" else "assigned"))
    return str(row["id"])


def main() -> None:
    with httpx.Client(base_url=local_api(), trust_env=False, timeout=15) as client:
        owner = auth(client, OWNER)
        patient = auth(client, PATIENT)
        patient_id = client.get("/v1/patient/home", headers=patient).json()["patient_id"]
        for kind, template in create_templates(client, owner).items():
            for mode in ("immediate", "scheduled"):
                assign(client, owner, patient_id, kind, template, mode)
    print(json.dumps({"templates": 1, "assigned": 1, "scheduled": 1}))


if __name__ == "__main__":
    safe_main(main)
