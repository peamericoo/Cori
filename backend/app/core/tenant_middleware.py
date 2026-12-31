from collections.abc import Awaitable, Callable

from fastapi import Request, Response
from starlette.middleware.base import BaseHTTPMiddleware
from starlette.responses import JSONResponse

from app.core.config import settings
from app.core.security import TokenType, TokenValidationError, decode_token


class TenantContextMiddleware(BaseHTTPMiddleware):
    async def dispatch(
        self,
        request: Request,
        call_next: Callable[[Request], Awaitable[Response]],
    ) -> Response:
        if settings.preview_expired():
            return JSONResponse(
                status_code=410,
                content={"detail": "Período de teste encerrado."},
                headers={"Cache-Control": "private, no-store"},
            )
        if request.url.path.startswith("/auth/passkeys/") and request.method == "POST":
            size = request.headers.get("content-length", "")
            if (
                not size.isascii()
                or not size.isdecimal()
                or len(size) > 5
                or int(size) > 65_536
                or "transfer-encoding" in request.headers
            ):
                return JSONResponse(status_code=413, content={"detail": "Resposta inválida."})
        if request.url.path.startswith("/v1/patient/journal") and request.method == "PUT":
            # Reject unbounded or oversized payloads before JSON decoding.
            size = request.headers.get("content-length", "")
            if (
                not size.isascii()
                or not size.isdecimal()
                or len(size) > 7
                or int(size) > 2_797_000
                or "transfer-encoding" in request.headers
            ):
                return JSONResponse(
                    status_code=413,
                    content={"detail": "Confira o tamanho do registro."},
                    headers={"Cache-Control": "private, no-store"},
                )
        request.state.tenant_id = None

        auth_header = request.headers.get("Authorization")
        if auth_header and auth_header.lower().startswith("bearer "):
            token = auth_header.split(" ", 1)[1]
            try:
                token_data = decode_token(token, expected_type=TokenType.ACCESS)
                request.state.tenant_id = str(token_data.tenant_id)
            except TokenValidationError:
                request.state.tenant_id = None

        response = await call_next(request)
        response.headers["Cache-Control"] = "private, no-store"
        response.headers["Referrer-Policy"] = "no-referrer"
        response.headers["X-Content-Type-Options"] = "nosniff"
        return response
