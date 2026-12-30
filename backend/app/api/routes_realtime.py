import asyncio
import json
from dataclasses import dataclass
from datetime import UTC, datetime
from uuid import UUID

from fastapi import APIRouter, WebSocket, WebSocketDisconnect
from sqlalchemy import text

from app.core.config import settings
from app.core.database import SessionLocal
from app.core.dependencies import resolve_account
from app.core.security import TokenValidationError
from app.services.notification_service import NotificationServiceError, notification_service
from app.services.realtime_hub import realtime_hub

router = APIRouter(tags=["realtime"])


@dataclass(frozen=True)
class RealtimeConnectionContext:
    tenant_id: UUID
    allowed_channels: set[str]
    default_channels: set[str]
    can_watch_slots: bool = False


def _extract_access_context(access_token: str) -> RealtimeConnectionContext:
    with SessionLocal() as db:
        db.execute(text("SET LOCAL ROLE cori_app"))
        account = resolve_account(access_token.strip(), db)
    channel = (
        f"patient:{account.patient_id}" if account.patient_id else f"tenant:{account.tenant_id}"
    )
    return RealtimeConnectionContext(
        account.tenant_id, {channel}, {channel}, can_watch_slots=account.patient_id is not None
    )


def _extract_patient_context(patient_access_token: str) -> RealtimeConnectionContext:
    with SessionLocal() as db:
        db.execute(text("SET LOCAL ROLE cori_app"))
        try:
            patient, tenant_id = notification_service.resolve_public_token(
                db,
                patient_access_token=patient_access_token.strip(),
            )
        except NotificationServiceError as exc:
            raise TokenValidationError(exc.detail) from exc

    patient_channel = f"patient:{patient.id}"
    return RealtimeConnectionContext(
        tenant_id=tenant_id,
        allowed_channels={patient_channel},
        default_channels={patient_channel},
    )


def _extract_realtime_context(websocket: WebSocket) -> RealtimeConnectionContext:
    if settings.preview_expired():
        raise TokenValidationError("Período de teste encerrado.")
    authorization = websocket.headers.get("Authorization", "")
    if authorization.lower().startswith("bearer "):
        return _extract_access_context(authorization[7:])
    protocols = websocket.scope.get("subprotocols", [])
    if "cori" in protocols:
        for value in protocols:
            if value.startswith("bearer."):
                return _extract_access_context(value[7:])
    if settings.app_env.lower() not in {"test", "development", "local"}:
        raise TokenValidationError("Use uma sessão autenticada.")
    access_token = websocket.query_params.get("token")
    if access_token is not None and access_token.strip() != "":
        return _extract_access_context(access_token)

    patient_token = websocket.query_params.get("patient_token")
    if patient_token is not None and patient_token.strip() != "":
        return _extract_patient_context(patient_token)

    raise TokenValidationError("Token de acesso ausente para realtime.")


@router.websocket("/ws")
async def websocket_realtime(websocket: WebSocket) -> None:
    try:
        context = await asyncio.to_thread(_extract_realtime_context, websocket)
    except TokenValidationError:
        await websocket.close(code=4401)
        return

    def authorized() -> bool:
        try:
            return _extract_realtime_context(websocket) == context
        except TokenValidationError:
            return False

    websocket.state.still_authorized = authorized
    await realtime_hub.connect(
        websocket,
        tenant_id=context.tenant_id,
        default_channels=context.default_channels,
        subprotocol="cori" if "cori" in websocket.scope.get("subprotocols", []) else None,
        allowed_channels=context.allowed_channels,
    )

    try:
        while True:
            try:
                timeout = 30.0
                if settings.preview_ends_at is not None:
                    remaining = (settings.preview_ends_at - datetime.now(UTC)).total_seconds()
                    timeout = min(timeout, max(0.0, remaining))
                raw = await asyncio.wait_for(websocket.receive_text(), timeout=timeout)
            except TimeoutError:
                raw = None
            if not await asyncio.to_thread(authorized):
                await websocket.close(code=4401)
                realtime_hub.disconnect(websocket, tenant_id=context.tenant_id)
                return
            if raw is None:
                continue
            try:
                message = json.loads(raw)
            except json.JSONDecodeError:
                await realtime_hub.send_error(
                    websocket,
                    message="Mensagem realtime invalida.",
                )
                continue

            message_type = str(message.get("type", "")).strip()
            if message_type == "ping":
                await realtime_hub.send_pong(websocket)
                continue

            if message_type == "watch_slots":
                enabled = message.get("enabled")
                if not context.can_watch_slots or not isinstance(enabled, bool):
                    await realtime_hub.send_error(websocket, message="Solicitação inválida.")
                    continue
                websocket.state.watching_slots = enabled
                if enabled:
                    # Close the gap between the initial GET and watching the schedule.
                    await websocket.send_json({"type": "availability_changed"})
                continue

            if message_type == "subscribe":
                requested_channel = str(message.get("channel", "")).strip()
                if len(requested_channel) == 0:
                    await realtime_hub.send_error(
                        websocket,
                        message="Canal de assinatura nao informado.",
                    )
                    continue

                subscribed = await realtime_hub.subscribe(
                    websocket,
                    channel=requested_channel,
                )
                if not subscribed:
                    await realtime_hub.send_error(
                        websocket,
                        message="Canal invalido para o contexto autenticado.",
                    )
                continue

            await realtime_hub.send_error(
                websocket,
                message="Tipo de mensagem realtime nao suportado.",
            )
    except WebSocketDisconnect:
        realtime_hub.disconnect(websocket, tenant_id=context.tenant_id)
    except Exception:
        realtime_hub.disconnect(websocket, tenant_id=context.tenant_id)
        await websocket.close(code=1011)
