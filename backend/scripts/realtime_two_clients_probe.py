"""Exercise authenticated patient and professional TestClient sockets."""

import json
from datetime import UTC, datetime
from threading import Timer

from fastapi.testclient import TestClient
from synthetic_only import OWNER, PATIENT, check, safe_main
from templates_probe import assign, auth, create_templates

from app.main import app


def run_probe() -> None:
    with TestClient(app) as client:
        owner = auth(client, OWNER)
        patient = auth(client, PATIENT)
        patient_id = client.get("/v1/patient/home", headers=patient).json()["patient_id"]
        template = create_templates(client, owner)["form"]
        with (
            client.websocket_connect("/ws", headers=owner) as office,
            client.websocket_connect("/ws", headers=patient) as portal,
        ):
            for ws in (office, portal):
                check(ws.receive_json()["type"] == "connected")
            form = assign(client, owner, patient_id, "form", template, "immediate")
            timings = {}
            deliveries = set()
            for role, ws in (("professional", office), ("patient", portal)):
                timeout = Timer(10, ws.send_json, args=[{"type": "ping"}])
                timeout.start()
                try:
                    event = ws.receive_json()
                finally:
                    timeout.cancel()
                check(event["type"] == "notification" and event["entity_id"] == form)
                check(event["patient_id"] == patient_id)
                deliveries.add(event["id"])
                sent = datetime.fromisoformat(event["created_at"])
                timings[role] = round((datetime.now(UTC) - sent).total_seconds() * 1000, 2)
            check(len(deliveries) == 1)
    print(json.dumps({"matched_clients": 2, "latency_ms": timings}))


if __name__ == "__main__":
    safe_main(run_probe)
