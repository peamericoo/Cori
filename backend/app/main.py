from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.api.routes_activities import router as activities_router
from app.api.routes_activity_templates import router as activity_templates_router
from app.api.routes_admin import router as admin_router
from app.api.routes_auth import router as auth_router
from app.api.routes_form_templates import router as form_templates_router
from app.api.routes_forms import router as forms_router
from app.api.routes_health import router as health_router
from app.api.routes_journal import router as journal_router
from app.api.routes_materials import router as materials_router
from app.api.routes_notifications import router as notifications_router
from app.api.routes_panel import router as panel_router
from app.api.routes_patient_portal import router as portal_router
from app.api.routes_patients import router as patients_router
from app.api.routes_practice_profile import router as practice_profile_router
from app.api.routes_realtime import router as realtime_router
from app.api.routes_sessions import router as sessions_router
from app.api.routes_triage import router as triage_router
from app.api.routes_web_push import router as push_router
from app.core.config import settings
from app.core.tenant_middleware import TenantContextMiddleware
from app.services.realtime_hub import realtime_hub


@asynccontextmanager
async def _lifespan(_: FastAPI) -> AsyncIterator[None]:
    await realtime_hub.start()
    try:
        yield
    finally:
        await realtime_hub.stop()


def create_app() -> FastAPI:
    app = FastAPI(title=settings.app_name, version=settings.app_version, lifespan=_lifespan)
    app.add_middleware(TenantContextMiddleware)
    if settings.web_origins:
        app.add_middleware(
            CORSMiddleware,
            allow_origins=settings.web_origins,
            allow_methods=["GET", "POST", "PATCH", "PUT", "DELETE"],
            allow_headers=["Content-Type", "Authorization", "Idempotency-Key", "X-Cori-Link"],
        )

    @app.exception_handler(RequestValidationError)
    async def invalid(request: Request, exc: RequestValidationError) -> JSONResponse:
        if request.url.path.startswith("/v1/patient/journal"):
            return JSONResponse(status_code=422, content={"detail": "Registro inválido."})
        # Pydantic may include the entire input (including passwords) and exception context.
        return JSONResponse(
            status_code=422,
            content={
                "detail": [
                    {"loc": e["loc"], "type": e["type"], "msg": "Campo inválido."}
                    for e in exc.errors()
                ]
            },
        )

    app.include_router(activities_router)
    app.include_router(activity_templates_router)
    app.include_router(auth_router)
    app.include_router(portal_router)
    app.include_router(journal_router)
    app.include_router(push_router)
    app.include_router(materials_router)
    app.include_router(admin_router)
    app.include_router(forms_router)
    app.include_router(form_templates_router)
    app.include_router(notifications_router)
    app.include_router(panel_router)
    app.include_router(practice_profile_router)
    app.include_router(triage_router)
    app.include_router(patients_router)
    app.include_router(sessions_router)
    app.include_router(realtime_router)
    app.include_router(health_router)
    return app


app = create_app()
