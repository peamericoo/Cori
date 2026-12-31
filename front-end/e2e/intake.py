"""Exercise a synthetic triage in memory. No message provider, no external hosts."""

import os
from urllib.parse import urlsplit

from playwright.sync_api import sync_playwright

BASE = "http://127.0.0.1:8090"
API = "http://127.0.0.1:8100"


def run():
    if (
        os.environ.get("CORI_SYNTHETIC_TEST") != "1"
        or os.environ.get("APP_ENV") != "test"
    ):
        raise RuntimeError("Requires scripts/isolated pwa")
    with sync_playwright() as engine:
        http = engine.request.new_context(base_url=API, max_redirects=0)
        session = http.post(
            "/auth/login",
            data={
                "email": "dr.aurora@example.test",
                "password": os.environ["CORI_SEED_PASSWORD"],
            },
        )
        assert session.ok
        pair = session.json()
        draft = http.post(
            "/intakes/invites",
            data={"mode": "simple_invite", "expires_in_hours": 2},
            headers={"Authorization": "Bearer " + pair["access_token"]},
        )
        assert draft.ok
        assert http.post(
            "/auth/logout", data={"refresh_token": pair["refresh_token"]}
        ).ok
        data = draft.json()
        http.dispose()
        code = data["invite_token"]
        parts = urlsplit(data["invite_link"])
        assert not parts.query and parts.fragment == "token=" + code
        browser = engine.chromium.launch(executable_path=os.environ["CHROMIUM"])
        ctx = browser.new_context(
            viewport={"width": 390, "height": 844}, has_touch=True, is_mobile=True
        )
        ctx.route(
            "**/*",
            lambda r: r.continue_()
            if r.request.url.startswith((BASE + "/", API + "/", "data:", "blob:"))
            else r.abort(),
        )
        page = ctx.new_page()
        seen = []
        page.on("request", lambda request: seen.append(request))
        try:
            page.goto(BASE + parts.path + "#" + parts.fragment)
            page.get_by_text("Convite carregado com sucesso.", exact=True).wait_for(
                timeout=10000
            )
            next_step = page.get_by_role("button", name="Continuar", exact=True)
            for width, height in [(390, 844), (320, 568), (320, 390)]:
                page.set_viewport_size({"width": width, "height": height})
                page.wait_for_timeout(280)
                assert next_step.evaluate("""button=>{
                    const r=button.getBoundingClientRect()
                    return r.bottom<=innerHeight+1 && r.height>=44 && r.left>=0 && r.right<=innerWidth+1
                      && button.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2))
                }""")
            page.locator("input[name=name]").fill("Pessoa de teste")
            next_step.tap()
            page.locator("input[name=email]").wait_for()
            page.get_by_role("button", name="Voltar", exact=True).tap()
            assert page.locator("input[name=name]").input_value() == "Pessoa de teste"
            assert page.url == BASE + parts.path
            assert all(code not in request.url for request in seen)
            assert any(
                request.url == API + "/intake-links/current"
                and request.headers.get("x-cori-link") == code
                for request in seen
            )
            assert not page.evaluate(
                "(code)=>[localStorage,sessionStorage].some(s=>JSON.stringify(s).includes(code))",
                code,
            )
        except Exception:
            raise RuntimeError(
                "Falha na abertura da triagem sintética. Dados omitidos."
            ) from None
        finally:
            browser.close()
        print(
            "Synthetic triage, forward/back at 320 px, visible footer, fragment scrubbed, real GET by header, no code in request URLs or web storage."
        )


if __name__ == "__main__":
    run()
