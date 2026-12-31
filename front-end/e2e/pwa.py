"""Cori PWA smoke test, in isolated desktop Chromium emulating touch. No push permission."""

from os import environ
from pathlib import Path
from urllib.parse import urlsplit

from sounds import observe_audio, cues
from playwright.sync_api import expect, sync_playwright

BASE = "http://127.0.0.1:8090"
API = "http://127.0.0.1:8100"
OUTPUT = Path(environ.get("CORI_WEB_EVIDENCE", "/tmp/cori-pwa"))


def run():
    if environ.get("CORI_SYNTHETIC_TEST") != "1":
        raise RuntimeError("Synthetic, isolated backend required.")
    OUTPUT.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as engine:
        browser = engine.chromium.launch(executable_path=environ.get("CHROMIUM"))
        context = browser.new_context(
            viewport={"width": 390, "height": 844},
            is_mobile=True,
            has_touch=True,
            reduced_motion="reduce",
            locale="pt-BR",
        )
        context.route(
            "**/*",
            lambda route: route.continue_()
            if route.request.url.startswith((BASE + "/", API + "/", "data:", "blob:"))
            else route.abort(),
        )
        observe_audio(context)
        page = context.new_page()
        page.set_default_timeout(10000)
        errors = []
        api = set()
        page.on("pageerror", lambda error: errors.append(error.name))
        page.on(
            "response", lambda r: errors.append(r.status) if r.status >= 400 else None
        )
        page.on(
            "request",
            lambda r: api.add(urlsplit(r.url).path) if r.url.startswith(API) else None,
        )

        def tap(label):
            page.get_by_role("button", name=label, exact=True).tap()

        def link(title):
            page.get_by_role("link", name=title, exact=True).tap()

        def capture(name):
            page.evaluate("async () => { await document.fonts.ready }")
            page.wait_for_timeout(250)
            wide = page.evaluate("""Array.from(document.querySelectorAll(
                '.co,.co-tabs,.co-office main,.co-sheet,.co-office main>section,dialog[open],.co-journey form,.co-answer'
            )).filter(el=>el.scrollWidth > el.clientWidth + 1).map(el=>[el.tagName,el.className,
            el.scrollWidth,el.clientWidth])""")
            page.screenshot(path=OUTPUT / (name + ".png"))
            assert not wide, (name, wide)
            print("render", name)

        page.goto(BASE + "/")
        page.wait_for_url("**/entrar")
        expect(page.get_by_role("button", name="Continuar", exact=True)).to_be_visible()
        page.evaluate("""async () => {
          await navigator.serviceWorker.ready;
          if (!navigator.serviceWorker.controller) await new Promise((done, fail) => {
            navigator.serviceWorker.addEventListener("controllerchange", done, {once:true});
            setTimeout(()=>fail(new Error("Service worker did not take control")),8000);
          });
        }""")
        manifest_url = page.locator('link[rel="manifest"]').get_attribute("href")
        manifest = context.request.get(BASE + manifest_url).json()
        assert manifest["start_url"] == "/" and manifest["display"] == "standalone"
        assert page.evaluate(
            """[...document.fonts].some(f=>f.family.includes("Lora") && f.status==="loaded")"""
        )
        assert page.evaluate("navigator.maxTouchPoints > 0")
        print("manifest, active worker, touch and Lora ok")
        capture("entrada")
        page.get_by_label("E-mail", exact=True).fill("dr.boreal@example.test")
        tap("Continuar")
        page.locator("input[type=password]:visible").fill(environ["CORI_SEED_PASSWORD"])
        tap("Entrar")
        tap("Só desta vez")
        tap("Pular guia")
        page.get_by_role("button", name="Nova consulta", exact=True).wait_for()
        assert "/auth/identity" in api and "/auth/me" in api
        expect(page.get_by_role("navigation", name="Atalhos")).to_be_visible()
        assert page.evaluate("""Array.from(document.querySelectorAll('.co-tabs a')).every(el=>
          el.getBoundingClientRect().width >= 44 && el.getBoundingClientRect().height >= 44)""")
        expect(page.locator(".co-care a")).to_have_count(1)
        page.locator(".co-care a").first.tap()
        page.wait_for_url("**/psicologo/triagens")
        link("Início")
        link("Agenda")
        tap("Mês")
        page.locator(".co-grid").wait_for()
        capture("mes")
        tap("Nova consulta")
        patient = page.locator("input[name=patient]").first
        patient.wait_for()
        journey = page.locator(".co-journey")
        expect(journey.get_by_role("heading", level=1)).to_have_text(
            "Selecione seu paciente"
        )
        expect(journey.locator(".co-answer:visible")).to_have_count(1)
        expect(page.get_by_role("dialog")).to_have_count(0)
        capture("nova-consulta")
        tap("Cori · Selecione seu paciente")
        expect(page.locator(".co-says")).to_contain_text("Escolha um contato ativo")
        capture("ajuda-consulta")
        tap("Avançar")
        tap("Entendi")
        patient.check()
        selected = patient.input_value()
        tap("Continuar")
        expect(journey.get_by_role("heading", level=1)).to_have_text(
            "Quando começa a consulta?"
        )
        page.set_viewport_size({"width": 320, "height": 640})
        capture("inicio-consulta-320")
        tap("Voltar")
        expect(patient).to_be_checked()
        expect(patient).to_have_value(selected)
        page.set_viewport_size({"width": 390, "height": 844})
        tap("Fechar")
        expect(journey.get_by_role("heading", level=1)).to_have_text(
            "Descartar as alterações?"
        )
        tap("Continuar edição")
        expect(patient).to_be_checked()
        expect(patient).to_have_value(selected)
        tap("Fechar")
        tap("Descartar")
        expect(journey).to_have_count(0)
        link("Pacientes")
        tap("Novo paciente")
        expect(journey.get_by_role("heading", level=1)).to_have_text(
            "Qual é o nome completo?"
        )
        capture("cadastro")
        tap("Fechar")
        link("Financeiro")
        page.get_by_role("heading", name="Financeiro", exact=True).wait_for()
        page.get_by_label("Nome do paciente").wait_for()
        capture("financeiro")
        link("Conta")
        page.get_by_text("Esta sessão").wait_for()
        page.get_by_text("Avisos neste aparelho", exact=True).wait_for()
        capture("conta")
        cues(page, [])
        tap("Ouvir prévia")
        cues(page, [2])
        expect(
            page.get_by_role("button", name="Ativar sons da Cori")
        ).to_have_attribute("aria-pressed", "false")
        tap("Ativar sons da Cori")
        cues(page, [2, 0])
        tap("Silenciar sons da Cori")
        print("Office sound preview, opt-in and mute ok, real Web Audio")
        assert "/v1/push/config" in api and "/v1/push/subscription" in api
        link("Disponibilidade e bloqueios")
        page.get_by_role("heading", name="Disponibilidade", exact=True).wait_for()
        capture("horarios")
        tap("Editar horários")
        tap("Continuar")
        expect(journey.get_by_role("heading", level=1)).to_have_text(
            "Em quais dias você atende?"
        )
        capture("dias-de-atendimento")
        tap("Fechar")
        link("Conta")
        link("Consultório e lembretes")
        page.get_by_role("heading", name="Consultório", exact=True).wait_for()
        capture("consultorio")
        tap("Editar consultório")
        expect(page.get_by_label("Nome do consultório", exact=True)).to_have_value(
            "Consultório de teste"
        )
        tap("Fechar")
        tap("Menu")
        capture("menu")
        tap("Menu")
        link("Início")
        page.get_by_role("button", name="Nova consulta", exact=True).wait_for()
        page.set_viewport_size({"width": 320, "height": 640})
        capture("inicio-320")
        page.set_viewport_size({"width": 390, "height": 844})
        link("Conta")
        page.get_by_text("Esta sessão").wait_for()
        context.set_offline(True)
        tap("Sair deste aparelho")
        page.wait_for_url("**/entrar")
        page.get_by_role("button", name="Continuar", exact=True).wait_for()
        warning = page.get_by_role("alert")
        expect(warning).to_contain_text("encerre o acesso anterior em Conta")
        expect(warning).to_contain_text("permissão de notificações")
        capture("saida-offline")
        assert not errors, errors
        print("professional identity, touch navigation, push settings and logout ok")
        public = page.evaluate("""async () => {
          const names = await caches.keys();
          const requests = await Promise.all(names.map(async name => (await caches.open(name)).keys()));
          return requests.flat().map(r=>r.url).sort();
        }""")
        assert public == sorted(
            BASE + x
            for x in ["/theme.js", "/offline.html", "/icons/cori-192.png", "/icons/cori-512.png"]
        )
        page.goto(BASE + "/psicologo/agenda")
        expect(page.get_by_role("heading", name="Não foi possível abrir o Cori")).to_be_visible()
        capture("offline")
        context.set_offline(False)
        link("Tentar de novo")
        page.wait_for_url("**/entrar")
        expect(page.get_by_label("E-mail", exact=True)).to_have_value("")
        print(
            "Cache Storage restricted to four public resources, offline fallback and recovery ok"
        )
        browser.close()


if __name__ == "__main__":
    run()
