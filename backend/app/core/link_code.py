"""Keep new bearer codes out of request URLs and accept existing issued links."""

from typing import Annotated

from fastapi import Header, HTTPException

LinkHeader = Annotated[list[str] | None, Header(alias="X-Cori-Link")]


def resolve_link(path_code: str, codes: list[str] | None) -> str:
    if path_code != "current" and codes is None:
        return path_code
    if path_code != "current" or not codes or len(codes) != 1:
        raise HTTPException(400, "Código inválido.")
    code = codes[0].strip()
    if not code or len(code) > 1024 or "," in code:
        raise HTTPException(400, "Código inválido.")
    return code
