"""Viewport, theme, keyboard, touch and transient failure audit for disposable PWA only."""

import base64
from os import environ
from pathlib import Path
from playwright.sync_api import expect, sync_playwright

BASE = "http://127.0.0.1:8090"
API = "http://127.0.0.1:8100"
OUT = Path(environ.get("CORI_WEB_EVIDENCE", "e2e-artifacts/matrix"))
SIZES = [
    (360, 800),
    (390, 844),
    (430, 932),
    (768, 1024),
    (1366, 768),
    (1440, 900),
    (1920, 1080),
]
RECORD = environ.get("CORI_MOTION_CAPTURE") == "1"


def button(page, name):
    return page.get_by_role("button", name=name, exact=True)


def audit(page):
    expect(page.get_by_role("heading", level=1)).to_have_count(1)
    assert not page.locator('a[href*="/atividades"]').count()
    assert not page.get_by_text("CSV", exact=False).count()
    overflow = page.evaluate("""()=> [...document.querySelectorAll(
    'html,body,.co,main,.co-home,.co-metrics,.pt-content,.pt-page,.co-tabs,.pt>nav,.pd-card,.fin-entry,dialog[open]')]
    .filter(e=>e.clientWidth && e.scrollWidth>e.clientWidth+1).map(e=>[e.tagName,e.className,e.scrollWidth,e.clientWidth])""")
    assert not overflow, overflow


def capture(page, name):
    page.evaluate(
        "async()=>{await document.fonts.ready;await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))}"
    )
    audit(page)
    page.screenshot(path=OUT / (name + ".png"))


def recording(page, role):
    if not RECORD:
        return lambda: None
    # Only the synthetic signed-in area, never login, browser storage, network or headers.
    folder = OUT / ("motion-" + role)
    folder.mkdir(parents=True, exist_ok=True)
    client = page.context.new_cdp_session(page)
    frames = []

    def frame(event):
        client.send("Page.screencastFrameAck", {"sessionId": event["sessionId"]})
        name = f"frame-{len(frames):05d}.jpg"
        (folder / name).write_bytes(base64.b64decode(event["data"]))
        frames.append((name, event["metadata"]["timestamp"]))

    client.on("Page.screencastFrame", frame)
    client.send(
        "Page.startScreencast", {"format": "jpeg", "quality": 91, "everyNthFrame": 1}
    )

    def stop():
        client.send("Page.stopScreencast")
        client.detach()
        with (folder / "frames.txt").open("w") as stream:
            for i, (name, timestamp) in enumerate(frames):
                duration = frames[i + 1][1] - timestamp if i + 1 < len(frames) else 0.7
                print(f"file '{name}'\nduration {max(duration,.008):.6f}", file=stream)
            print(f"file '{frames[-1][0]}'", file=stream)

    return stop


def interaction(page, role):
    page.set_viewport_size({"width": 390, "height": 844})
    page.evaluate(
        """()=>{localStorage.setItem('cori-theme','light');localStorage.setItem('cori-palette','mata');window.dispatchEvent(new StorageEvent('storage',{key:'cori-theme'}))}"""
    )
    page.emulate_media(reduced_motion="no-preference")
    page.wait_for_timeout(400)
    stop = recording(page, role)
    page.wait_for_timeout(500)
    if role == "profissional":
        captions = page.locator(".mi-caption")
        old = captions.all_inner_texts()
        page.wait_for_function(
            """values=>[...document.querySelectorAll('.mi-caption')].some((e,i)=>e.innerText!==values[i])""",
            arg=old,
            timeout=8000,
        )
        assert sum(a != b for a, b in zip(old, captions.all_inner_texts())) == 1
        row = page.locator(".co-event").first
        row.focus()
        page.keyboard.press("Enter")
        dialog = page.get_by_role("dialog")
        expect(dialog).to_be_visible()
        page.wait_for_timeout(550)
        button(page, "Histórico da consulta").tap()
        page.locator(".ht-row").first.wait_for()
        page.wait_for_timeout(780)
        button(page, "Voltar à consulta").tap()
        page.wait_for_timeout(620)
        page.keyboard.press("Escape")
        expect(page.locator("dialog[open]")).to_have_count(0)
        expect(row).to_be_focused()
        page.wait_for_timeout(450)
        button(page, "Menu").tap()
        page.wait_for_timeout(670)
        expect(page.locator("#office")).to_have_attribute("inert", "")
        button(page, "Menu").tap()
        page.wait_for_timeout(460)
        page.get_by_role("navigation", name="Atalhos").get_by_role(
            "link", name="Financeiro"
        ).tap()
        page.locator(".fin-entry").first.wait_for()
        page.wait_for_timeout(740)
        button(page, "Ocultar valores").tap()
        page.wait_for_timeout(540)
        button(page, "Mostrar valores").tap()
        page.wait_for_timeout(380)
    else:
        button(page, "Consultas").tap()
        page.wait_for_timeout(740)
        button(page, "Anteriores").tap()
        page.wait_for_timeout(710)
        button(page, "Início").tap()
        page.wait_for_timeout(550)
        button(page, "Recusar horário").tap()
        page.wait_for_timeout(640)
        page.locator("textarea").press_sequentially(
            "Tenho outro compromisso.", delay=48
        )
        button(page, "Revisar mensagem").tap()
        page.wait_for_timeout(870)
        button(page, "Voltar").tap()
        page.wait_for_timeout(440)
    stop()
    animations = page.evaluate("window.motionLog")
    assert "path" in animations, set(animations)
    if role == "profissional":
        assert animations.count("dialog") >= 2, set(animations)
        # Force a second toggle before the outgoing animation completes.
        trigger = button(page, "Menu")
        trigger.tap()
        page.wait_for_timeout(70)
        trigger.tap()
        page.wait_for_timeout(65)
        trigger.tap()
        page.wait_for_timeout(420)
        expect(trigger).to_have_attribute("aria-expanded", "true")
        expect(page.get_by_role("navigation", name="Principal")).to_have_count(1)
        trigger.tap()
        expect(page.locator("#menu")).to_have_count(0)
        expect(page.locator("#office")).not_to_have_attribute("inert", "")
        audit(page)
    print(
        role,
        "touch and keyboard motion",
        len(animations),
        "calls",
        sorted(set(animations)),
    )


def directory(page):
    failed = False

    def synthetic(route):
        nonlocal failed
        if route.request.method != "GET":
            return route.continue_()
        if not failed:
            failed = True
            return route.fulfill(
                status=503,
                json={"detail": "Indisponível"},
                headers={"Access-Control-Allow-Origin": BASE},
            )
        response = route.fetch()
        example = response.json()[0]
        data = [
            dict(
                example,
                id=f"00000000-0000-4000-a000-{i:012d}",
                full_name=f"Paciente sintético {i:03d} " + ("Nomeextenso" * 8),
            )
            for i in range(160)
        ]
        route.fulfill(response=response, json=data)

    page.route(API + "/patients", synthetic)
    page.get_by_role("navigation", name="Atalhos").get_by_role(
        "link", name="Pacientes"
    ).tap()
    button(page, "Tentar novamente").tap()
    expect(page.get_by_text("160 pacientes ativos")).to_be_visible()
    rows = page.locator(".pd-card")
    n = rows.count()
    assert failed and 0 < n < 160
    rows.first.get_by_role("button", name="Ações de ").tap()
    page.wait_for_timeout(420)
    capture(page, "nome-extenso")
    button(page, "Mostrar mais").tap()
    expect(rows).to_have_count(n * 2)
    search = page.get_by_label("Buscar contatos")
    search.fill("Inexistente")
    page.set_viewport_size({"width": 360, "height": 475})
    expect(page.get_by_text("Nenhum contato encontrado.")).to_be_visible()
    capture(page, "sem-resultados")
    button(page, "Limpar filtros").tap()
    expect(rows).to_have_count(n)
    print(
        "503, retry, 160 synthetic rows, pagination, long names, empty results, short viewport ok"
    )


def run():
    if environ.get("CORI_SYNTHETIC_TEST") != "1" or not environ.get(
        "CORI_SEED_PASSWORD"
    ):
        raise RuntimeError("Run via scripts/isolated pwa")
    OUT.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as engine:
        browser = engine.chromium.launch(executable_path=environ["CHROMIUM"])
        for role, address in [
            ("profissional", "dr.aurora@example.test"),
            ("paciente", "paciente1@example.test"),
        ]:
            context = browser.new_context(
                viewport={"width": 390, "height": 844},
                locale="pt-BR",
                timezone_id="America/Sao_Paulo",
                is_mobile=True,
                has_touch=True,
                reduced_motion="reduce",
                service_workers="block",
            )
            page = context.new_page()
            page.set_default_timeout(8500)
            page.route(
                "**/*",
                lambda r: r.continue_()
                if r.request.url.startswith((BASE + "/", API + "/", "data:", "blob:"))
                else r.abort(),
            )
            errors = []
            page.on("pageerror", lambda e: errors.append(e.name))
            page.add_init_script("""window.motionLog=[];const animate=Element.prototype.animate;
            Element.prototype.animate=function(...args){window.motionLog.push(this.localName);return animate.apply(this,args)}""")
            page.goto(BASE + "/entrar")
            page.get_by_label("E-mail", exact=True).fill(address)
            button(page, "Continuar").tap()
            page.locator("input[type=password]").fill(environ["CORI_SEED_PASSWORD"])
            button(page, "Entrar").tap()
            button(page, "Pular guia" if role == "profissional" else "Pular").tap()
            page.locator(
                '.co-metrics[aria-busy="false"]'
                if role == "profissional"
                else ".pt-hero"
            ).wait_for()
            for width, height in SIZES:
                page.set_viewport_size({"width": width, "height": height})
                for color in ("mata", "iris", "caju"):
                    for mode in ("light", "dark"):
                        page.evaluate(
                            """([color,mode])=>{localStorage.setItem('cori-theme',mode);
                        localStorage.setItem('cori-palette',color);window.dispatchEvent(new StorageEvent('storage',{key:'cori-theme'}))}""",
                            [color, mode],
                        )
                        expect(page.locator("html")).to_have_attribute(
                            "data-theme", mode
                        )
                        expect(page.locator("html")).to_have_attribute(
                            "data-palette", color
                        )
                        capture(page, f"{role}-{width}-{color}-{mode}")
                print(role, width, "×", height, "6 variants ok")
            assert not page.evaluate('motionLog.includes("path")')
            interaction(page, role)
            if role == "profissional":
                directory(page)
            assert not errors, errors
            context.close()
        browser.close()


if __name__ == "__main__":
    run()
