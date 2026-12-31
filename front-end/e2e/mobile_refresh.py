"""Professional menus with synthetic accounts. Simulate latency by holding one agenda request."""

from os import environ
from pathlib import Path
from playwright.sync_api import expect, sync_playwright

BASE = "http://127.0.0.1:8090"
API = "http://127.0.0.1:8100"


def run():
    assert environ["CORI_SYNTHETIC_TEST"] == "1" and environ["APP_ENV"] == "test"
    output = Path(environ["CORI_WEB_EVIDENCE"])
    output.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=environ["CHROMIUM"])
        page = browser.new_page(
            viewport={"width": 390, "height": 844},
            is_mobile=True,
            has_touch=True,
            locale="pt-BR",
            reduced_motion="reduce",
        )
        page.set_default_timeout(8000)
        errors = []
        page.on("pageerror", lambda e: errors.append(e.name))
        held = []
        delay = False

        def route(r):
            if not r.request.url.startswith((BASE + "/", API + "/", "blob:", "data:")):
                return r.abort()
            if delay and "/agenda?" in r.request.url and r.request.method == "GET":
                held.append(r)
                return
            r.continue_()

        page.route("**/*", route)

        def tap(label):
            page.get_by_role("button", name=label, exact=True).tap()

        def link(label):
            source = "Principal" if page.locator("#menu.is-open").count() else "Atalhos"
            page.get_by_role("navigation", name=source).get_by_role(
                "link", name=label, exact=True
            ).tap()

        def capture(label):
            page.wait_for_timeout(310)
            page.evaluate(
                "async()=>{await document.fonts.ready;await Promise.all([...document.images].map(i=>i.decode()))}"
            )
            page.screenshot(path=output / (label + ".png"))
            assert page.evaluate(
                """()=>[...document.querySelectorAll('#office,.co-journey,.co-question,.co-flow-actions,.crdesk,.pd-directory,.cal-mini,.co-grid,.co-tabs')].every(n=>n.scrollWidth<=n.clientWidth+1)"""
            ), label
            print("render", label)

        def action():
            button = page.locator(".co-flow-actions .co-primary")
            expect(button).to_be_visible()
            assert button.evaluate("""e=>{
            const r=e.getBoundingClientRect(),s=getComputedStyle(e);
            function lum(rgb){
                const [r,g,b]=rgb.match(/[0-9.]+/g).map(Number).map(n=>n/255).map(n=>n<=0.04045?n/12.92:((n+0.055)/1.055)**2.4);
                return .2126*r+.7152*g+.0722*b
            }
            const a=lum(s.color),b=lum(s.backgroundColor);
            return r.bottom<=innerHeight+1&&r.height>=44&&r.left>=0&&r.right<=innerWidth+1&&e.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2))&&(Math.max(a,b)+.05)/(Math.min(a,b)+.05)>=4.5;
            }""")
            return button

        page.add_init_script("localStorage.setItem('cori-palette','iris')")
        page.goto(BASE + "/entrar")
        page.get_by_label("E-mail", exact=True).fill("dr.aurora@example.test")
        tap("Continuar")
        page.locator("input[type=password]:visible").fill(environ["CORI_SEED_PASSWORD"])
        tap("Entrar")
        tap("Só desta vez")
        tap("Pular guia")
        page.locator(".co-metrics").wait_for()
        expect(page.locator(".co-metrics")).to_have_attribute("aria-busy", "false")
        capture("inicio")
        pending = page.locator(".co-metrics button").last
        pending.tap()
        expect(pending).to_have_attribute("aria-pressed", "true")
        expect(page.locator(".co-event")).to_have_count(1)
        capture("pendentes")
        pending.tap()
        tap("Ocultar nomes")
        expect(page.locator(".co-metrics")).not_to_contain_text("Paciente de teste")
        expect(page.locator(".co-event").first).not_to_contain_text("Paciente de teste")
        tap("Mostrar nomes")
        link("Financeiro")
        page.locator(".fin-entry").first.wait_for()
        capture("financeiro")
        tap("Ocultar valores")
        expect(page.locator(".fin-totals")).not_to_contain_text(",00")
        tap("Mostrar valores")
        link("Início")

        tap("Menu")
        capture("menu")
        expect(page.locator('a[href*="/formularios"]')).to_have_count(0)
        link("Agenda")
        tap("Mês")
        page.locator(".co-grid").first.wait_for()
        capture("mes")
        tap("Ano")
        expect(page.locator(".cal-year button")).to_have_count(12)
        for width in (320, 390, 430):
            page.set_viewport_size({"width": width, "height": 844})
            capture("ano-" + str(width))
            assert page.evaluate("""()=>[...document.querySelectorAll('.cal-mini')].every(grid=>{
            const cells=[...grid.children].map(el=>el.getBoundingClientRect());
            return cells.every((r,i)=> r.width>=18&&r.height>=17&&(i%7===0||cells[i-1].right<=r.left+.2))
            })""")
        page.set_viewport_size({"width": 390, "height": 844})
        page.locator(".cal-year button[aria-current]").tap()
        expect(page.get_by_role("button", name="Mês", exact=True)).to_have_attribute(
            "aria-pressed", "true"
        )
        page.locator(".co-grid").first.wait_for()
        link("Pacientes")
        page.locator(".pd-card").first.wait_for()
        capture("pacientes")
        page.get_by_role("button", name="Ações de ").first.tap()
        capture("contato")
        delay = True
        link("Agenda")
        page.locator(".co-grid").first.wait_for(timeout=2100)
        page.wait_for_timeout(320)
        assert (
            held
            and not page.locator("main").get_by_text("Carregando horários…").count()
        )
        assert not page.get_by_text("Abrindo agenda…").count()
        delay = False
        for request in held:
            request.continue_()
        print(
            "Agenda returned with month selected before the held response was released"
        )
        link("Início")
        page.locator(".co-care").get_by_role("link", name="Triagens").tap()
        tap("Novo convite")
        page.get_by_text("Com perguntas", exact=True).tap()
        for width, height in [(320, 568), (390, 844), (320, 390)]:
            page.set_viewport_size({"width": width, "height": height})
            action()
            capture("convite-" + str(height))
        page.set_viewport_size({"width": 320, "height": 568})
        action().tap()
        action().tap()
        action().tap()
        page.locator("textarea[name=q0]").fill("O que gostaria de contar?")
        action().tap()
        expect(action()).to_have_accessible_name("Criar link privado")
        capture("triagem-revisao")
        action().tap()
        page.get_by_role("heading", name="Convite pronto").wait_for()
        tap("Concluir")
        page.locator(".crdesk-entry").first.wait_for()
        page.set_viewport_size({"width": 390, "height": 844})
        capture("triagens")
        tap("Menu")
        expect(page.locator('a[href*="/atividades"]')).to_have_count(0)
        tap("Usar tema escuro")
        link("Triagens")
        tap("Novo convite")
        action()
        capture("convite-noturno")
        tap("Fechar")
        assert not errors, errors
        browser.close()
        print(
            "12 months, directory, intake link, action visibility, hit testing and contrast verified"
        )


if __name__ == "__main__":
    run()
