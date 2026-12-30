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
