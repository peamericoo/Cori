"""Browser-only session transport and shared throttling for anonymous auth requests."""

import hmac
from urllib.parse import urlsplit

from fastapi import HTTPException, Request, Response
from redis.exceptions import RedisError

from app.core.config import settings
from app.core.redis_client import redis_client
from app.schemas.auth import RememberedResponse, TokenPairResponse
from app.services.auth_service import TokenBundle


def guard(
    request: Request, identity: str | None = None, *, scope: str = "access", source_limit: int = 120
) -> None:
    # Separate fixed windows for source and account. Neither identifier is stored verbatim.
    source = request.client.host if request.client else "unknown"
    for name, value, limit in (("source", source, source_limit), ("account", identity, 12)):
        if value is None:
            continue
        digest = hmac.digest(settings.jwt_secret_key.encode(), value.encode(), "sha256").hex()
        key = f"cori:{scope}:{name}:{digest}"
        try:
            with redis_client.pipeline() as pipe:
                pipe.incr(key)
                pipe.expire(key, 60, nx=True)
                count, _ = pipe.execute()
        except RedisError as exc:
            raise HTTPException(503, "Acesso temporariamente indisponível.") from exc
        if count > limit:
            raise HTTPException(
                429, "Aguarde antes de tentar novamente.", headers={"Retry-After": "60"}
            )


def trusted_origin(request: Request) -> str:
    sources = request.headers.getlist("origin")
    if len(sources) != 1 or sources[0] not in settings.web_origins:
        raise HTTPException(403, "Origem não autorizada.")
    origin = sources[0]
    parsed = urlsplit(origin)
    if parsed.scheme != "https" and not (
        settings.app_env.lower() in {"development", "test", "local"}
        and parsed.scheme == "http"
        and parsed.hostname in {"localhost", "127.0.0.1", "::1"}
        and request.url.hostname in {"localhost", "127.0.0.1", "::1"}
    ):
        raise HTTPException(403, "Origem não autorizada.")
    return origin


def cookie_name(origin: str) -> str:
    # __Host- forbids Domain and non-root paths, protecting against subdomain collisions.
    return "__Host-cori-refresh" if origin.startswith("https://") else "cori-local-refresh"


def forget_cookie(response: Response, origin: str) -> None:
    response.delete_cookie(
        cookie_name(origin), secure=origin.startswith("https://"), httponly=True, samesite="strict"
    )


def remember_cookie(response: Response, origin: str, bundle: TokenBundle) -> RememberedResponse:
    response.set_cookie(
        cookie_name(origin),
        value=bundle.refresh_token,
        max_age=bundle.refresh_expires_in,
        secure=origin.startswith("https://"),
        httponly=True,
        samesite="strict",
    )
    # Deliberately separate DTOs. Cookie mode never serializes a refresh token.
    return RememberedResponse(
        access_token=bundle.access_token,
        access_expires_in=bundle.access_expires_in,
        refresh_expires_in=bundle.refresh_expires_in,
    )


def login_response(
    response: Response, bundle: TokenBundle, origin: str | None
) -> TokenPairResponse | RememberedResponse:
    if origin:
        return remember_cookie(response, origin, bundle)
    return TokenPairResponse.model_validate(bundle, from_attributes=True)
