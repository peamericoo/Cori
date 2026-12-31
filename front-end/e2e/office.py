"""Exercise an isolated Cori seed with Chromium. No real accounts or outbound requests."""

from datetime import datetime, timedelta
from os import environ
from pathlib import Path
from urllib.parse import urlsplit
from zoneinfo import ZoneInfo

from playwright.sync_api import expect, sync_playwright

ARTIFACTS = Path(environ.get("CORI_WEB_EVIDENCE", "e2e-artifacts"))
BASE = "http://127.0.0.1:8090"
API = "http://127.0.0.1:8100"


def run():
    if environ.get("CORI_SYNTHETIC_TEST") != "1":
        raise RuntimeError(
            "Use exclusively with an isolated database and synthetic seed."
        )
    ARTIFACTS.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as engine:
        browser = engine.chromium.launch(
            executable_path=environ.get("CHROMIUM"), headless=True
        )
        page = browser.new_page(
            viewport={"width": 1440, "height": 920}, reduced_motion="reduce"
        )
        page.set_default_timeout(8000)
        errors = []
        responses = []
        page.on("pageerror", lambda e: errors.append(e.name))
        page.on(
            "console", lambda c: errors.append(c.type) if c.type == "error" else None
        )
        page.on(
            "response",
            lambda r: responses.append(r.status) if r.status >= 400 else None,
        )
        page.route(
            "**/*",
            lambda route: route.continue_()
            if route.request.url.startswith((BASE + "/", API + "/", "data:", "blob:"))
            else route.abort(),
        )

        def button(label):
            return page.get_by_role("button", name=label, exact=True)

        def nav(label):
            page.get_by_role("navigation", name="Principal").get_by_role(
                "link", name=label, exact=True
            ).click()

        journey = page.locator(".co-journey")

        def question(title):
            expect(journey.get_by_role("heading", level=1)).to_have_text(title)
            expect(journey.locator(".co-answer:visible")).to_have_count(1)

        def advance(*titles):
            for title in titles:
                button("Continuar").click()
                question(title)

        def capture(filename):
            page.evaluate("async () => { await document.fonts.ready }")
            page.wait_for_timeout(300)
            assert page.evaluate("""Array.from(document.querySelectorAll(
                '.co,.co-office main,.co-sheet,.co-office main>section,dialog[open],.co-journey form,.co-answer'
            )).every(el=>el.scrollWidth <= el.clientWidth + 1)"""), filename
            page.screenshot(path=ARTIFACTS / (filename + ".png"))
            print("render", filename)

        email = "dr.boreal@example.test"
        page.goto(BASE + "/psicologo/agenda")
        expect(button("Continuar")).to_be_visible()
        expect(page.get_by_label("E-mail", exact=True)).to_have_value("")
        capture("login")
        button("Outras formas de entrar").click()
        button("Ativar acesso ou redefinir senha").click()
        expect(page.get_by_label("Código de acesso", exact=True)).to_be_visible()
        button("Voltar ao login").click()
        page.get_by_label("E-mail", exact=True).fill(email)
        button("Continuar").click()
        expect(page.locator("input[type=password]:visible")).to_have_value("")
        page.locator("input[type=password]:visible").fill(environ["CORI_SEED_PASSWORD"])
        button("Entrar").click()
        button("Só desta vez").click()
        page.wait_for_url("**/psicologo/{onboarding,sessao}")
        page.locator("#office").wait_for()
        if urlsplit(page.url).path.endswith("onboarding"):
            question("Como se chama o consultório?")
            page.get_by_label("Nome do consultório", exact=True).fill(
                "Consultório de teste"
            )
            advance("Qual é sua abordagem clínica?")
            page.get_by_label("Abordagem clínica", exact=True).fill("Teste sintético")
            button("Voltar").click()
            expect(page.get_by_label("Nome do consultório", exact=True)).to_have_value(
                "Consultório de teste"
            )
            advance("Qual é sua abordagem clínica?", "Como você atende?")
            page.get_by_role("radio", name="Presencial").check()
            advance("Onde é o atendimento presencial?")
            button("Voltar").click()
            page.get_by_role("radio", name="Online").check()
            advance(
                "Qual é o valor da consulta?",
                "Quando o cancelamento é tardio?",
                "Qual é a taxa de cancelamento tardio?",
                "Qual é a taxa por falta?",
                "Quando lembrar da consulta?",
                "Quais canais quer usar?",
            )
            expect(journey.locator("input[type=checkbox]:checked")).to_have_count(0)
            advance("Como apresentar a triagem?", "Confira o consultório")
            expect(journey.locator(".co-recap")).to_contain_text("Teste sintético")
            expect(journey.locator(".co-recap")).to_contain_text("Desativados")
            button("Salvar e abrir painel").click()
        button("Pular guia").click()
        expect(button("Nova consulta")).to_be_visible(timeout=9000)
        expect(page.locator(".co-metrics")).to_be_visible()
        assert page.evaluate("!localStorage.getItem('@cori:v2:auth-session')")
        print("login, profile and WebSocket ok")

        nav("Disponibilidade")
        button("Editar horários").click()
        question("Qual é o fuso do consultório?")
        advance("Em quais dias você atende?")
        for day in ("Seg", "Ter", "Qua", "Qui", "Sex", "Sáb", "Dom"):
            page.get_by_label(day, exact=True).check()
        advance(
            "Qual é o horário de atendimento?",
            "Quanto dura cada consulta?",
            "Quanto tempo deixar entre consultas?",
            "Quer bloquear algum período?",
        )
        page.get_by_label("Bloquear a partir de").fill("2030-06-11T11:00")
        button("Continuar").click()
        expect(journey.get_by_role("alert")).to_contain_text("Adicione o bloqueio")
        page.get_by_label("Bloquear a partir de").fill("")
        advance("Confira os horários")
        expect(journey.locator(".co-recap")).to_contain_text("Dom")
        button("Salvar horários").click()
        expect(page.get_by_text("Alterações salvas.")).to_be_visible()
        print("availability ok")

        nav("Pacientes")
        button("Novo paciente").click()
        name = "Paciente teste " + datetime.now().strftime("%H%M%S")
        question("Qual é o nome completo?")
        page.get_by_label("Nome completo", exact=True).fill(name)
        advance(
            "Como prefere ser chamado?",
            "Qual é o e-mail do paciente?",
            "Qual é o telefone?",
        )
        page.get_by_role("textbox", name="Telefone", exact=True).fill("123")
        button("Continuar").click()
        expect(journey.get_by_role("alert")).to_contain_text("entre 8 e 15 dígitos")
        page.get_by_role("textbox", name="Telefone", exact=True).fill("")
        advance("Qual é o canal preferido?", "Confira o contato")
        expect(journey.locator(".co-recap")).to_contain_text(name)
        button("Salvar contato").click()
        page.get_by_label("Buscar contatos").fill(name)
        page.get_by_text(name, exact=True).wait_for()
        print("patient registration and search ok")

        other = browser.new_page(viewport={"width": 1280, "height": 900})
        other.on("pageerror", lambda e: errors.append(e.name))
        other.on(
            "console", lambda c: errors.append(c.type) if c.type == "error" else None
        )
        other.route(
            "**/*",
            lambda route: route.continue_()
            if route.request.url.startswith((BASE + "/", API + "/", "data:", "blob:"))
            else route.abort(),
        )
        other.goto(BASE)
        other.locator(".co-login").wait_for()
        expect(other.locator(".co-welcome")).to_have_count(0)
        other.get_by_label("E-mail", exact=True).fill(email)
        other.get_by_role("button", name="Continuar", exact=True).click()
        other.locator("input[type=password]:visible").fill(
            environ["CORI_SEED_PASSWORD"]
        )
        other.get_by_role("button", name="Entrar", exact=True).click()
        other.get_by_role("button", name="Só desta vez", exact=True).click()
        other.get_by_role("button", name="Pular guia", exact=True).click()
        expect(other.locator(".co-metrics")).to_be_visible()
        mirror = other.locator(".co-event").filter(has_text=name)
        nav("Visão geral")
        button("Próximo").click()
        other.get_by_role("button", name="Próximo", exact=True).click()
        button("Nova consulta").click()
        question("Selecione seu paciente")
        journey.get_by_role("radio", name=name, exact=True).check()
        advance("Quando começa a consulta?")
        now = datetime.now(ZoneInfo("America/Sao_Paulo")) + timedelta(days=1)

        def start(hour):
            page.locator("input[name=start]").fill(
                now.strftime("%Y-%m-%d") + f"T{hour}:00"
            )

        start("13")
        advance("Quando termina?")
        expect(page.locator("input[name=end]")).to_have_value(
            now.strftime("%Y-%m-%dT13:50")
        )
        page.locator("input[name=end]").fill(now.strftime("%Y-%m-%dT12:00"))
        button("Continuar").click()
        expect(journey.get_by_role("alert")).to_contain_text("posterior ao início")
        page.locator("input[name=end]").fill(now.strftime("%Y-%m-%dT13:50"))
        advance(
            "Como será o atendimento?", "A consulta se repete?", "Confira a consulta"
        )
        expect(journey.locator(".co-recap")).to_contain_text(name)
        expect(journey.locator(".co-recap")).to_contain_text("13:50")
        capture("revisao-consulta")
        button("Agendar").click()
        row = page.locator(".co-event").filter(has_text=name)
        expect(row).to_contain_text("Agendada")
        expect(mirror).to_contain_text("Agendada", timeout=8000)
        row.click()
        capture("acoes")
        button("Confirmar").click()
        expect(row).to_contain_text("Confirmada")
        expect(mirror).to_contain_text("Confirmada", timeout=8000)
        page.mouse.move(0, 0)
        capture("painel")
        button("Usar tema escuro").click()
        capture("painel-escuro")
        button("Usar tema claro").click()
        for width in (768, 390):
            page.set_viewport_size({"width": width, "height": 844})
            capture(f"painel-{width}")
        page.set_viewport_size({"width": 1440, "height": 920})
        row.click()
        button("Reagendar").click()
        start("14")
        expect(page.locator("input[name=end]")).to_have_value(
            now.strftime("%Y-%m-%dT14:50")
        )
        capture("reagendar")
        button("Reagendar").click()
        expect(row).to_contain_text("Reagendada")
        nav("Agenda")
        page.get_by_label("Data", exact=True).fill(now.date().isoformat())
        for mode in ("Semana", "Mês", "Dia"):
            button(mode).click()
            expect(row).to_contain_text("14:00")
        capture("agenda")
        row.click()
        button("Confirmar").click()
        expect(row).to_contain_text("Confirmada")
        row.click()
        button("Reagendar").click()
        start("15")
        button("Reagendar").click()
        expect(row).to_contain_text("15:00")
        expect(mirror).to_contain_text("15:00", timeout=8000)
        print(
            "create, confirm and reschedule on both home and calendar, calendar views ok"
        )
        other.get_by_role("navigation", name="Principal").get_by_role(
            "link", name="Financeiro", exact=True
        ).click()
        mirror_ledger = other.locator(".fin-entry").filter(has_text=name)
        expect(mirror_ledger).to_contain_text("0,00")

        nav("Financeiro")
        page.get_by_label("Nome do paciente").fill(name)
        ledger = page.locator(".fin-entry").filter(has_text=name)
        total = page.locator(".fin-totals")
        expect(page.get_by_text("CSV", exact=False)).to_have_count(0)
        expect(ledger).to_contain_text("0,00")
        expect(total).to_contain_text("0,00")
        for value, paid in [("180,00", True), ("0", False)]:
            button("Editar pagamento de " + name).click()
            page.get_by_label("Valor em reais").fill(value)
            page.get_by_label("Pagamento recebido").set_checked(paid)
            button("Salvar pagamento").click()
            expect(page.locator("dialog[open]")).to_have_count(0)
            if paid:
                expect(ledger).to_contain_text("180,00")
                expect(total).to_contain_text("180,00")
                expect(mirror_ledger).to_contain_text("180,00", timeout=8000)
                capture("financeiro")
            else:
                expect(ledger).not_to_contain_text("180,00")
                expect(total).not_to_contain_text("180,00")
                expect(mirror_ledger).not_to_contain_text("180,00", timeout=8000)
        print("finance synchronized in second session")
        other.get_by_role("navigation", name="Principal").get_by_role(
            "link", name="Visão geral", exact=True
        ).click()
        if other.get_by_role("button", name="Hoje", exact=True).count():
            other.get_by_role("button", name="Hoje", exact=True).click()
        other.get_by_role("button", name="Próximo", exact=True).click()
        expect(mirror).to_contain_text("15:00")
        nav("Agenda")
        row.click()
        button("Cancelar consulta").click()
        page.get_by_label("Motivo administrativo").fill("Fim do teste")
        button("Cancelar consulta").click()
        expect(row).to_contain_text("Cancelada")
        expect(mirror).to_contain_text("Cancelada", timeout=8000)
        other.get_by_role("button", name="Sair", exact=True).click()
        expect(
            other.get_by_role("button", name="Continuar", exact=True)
        ).to_be_visible()
        other.close()
        print("two simultaneous sessions converged")

        button("Nova consulta").click()
        journey.get_by_role("radio", name=name, exact=True).check()
        advance("Quando começa a consulta?")
        first = now
        page.locator("input[name=start]").fill(first.strftime("%Y-%m-%dT12:00"))
        advance("Quando termina?", "Como será o atendimento?", "A consulta se repete?")
        page.locator("select[name=count]").select_option("2")
        advance("Confira a consulta")
        expect(journey.locator(".co-recap")).to_contain_text("2 consultas semanais")
        expect(journey.locator(".co-recap")).to_contain_text(
            (first + timedelta(days=7)).strftime("%d/%m/%Y")
        )
        button("Agendar").click()
        expect(journey).to_have_count(0)
        for day in (first, first + timedelta(days=7)):
            if day == first:
                nav("Visão geral")
                page.locator(".co-home .cal-nav").wait_for()
                if button("Hoje").count():
                    button("Hoje").click()
                button("Próximo").click()
            else:
                nav("Agenda")
                page.get_by_label("Data", exact=True).fill(day.strftime("%Y-%m-%d"))
            occurrence = row.filter(has_text="12:00")
            expect(occurrence).to_be_visible()
            occurrence.click()
            button("Cancelar consulta").click()
            page.get_by_label("Motivo administrativo").fill("Fim da série de teste")
            button("Cancelar consulta").click()
            expect(occurrence).to_contain_text("Cancelada")
        print("weekly series and individual cancellations ok")

        for label, path in [
            ("Notificações", "timeline"),
            ("Triagens", "triagens"),
            ("Consultório", "configuracoes"),
        ]:
            nav(label)
            page.wait_for_url("**/psicologo/" + path, timeout=6000)
            page.get_by_role("main").get_by_role(
                "heading", name=label, exact=True
            ).first.wait_for()
        expect(page.locator('a[href*="/formularios"]')).to_have_count(0)
        print("Office routes, no forms link ok")
        nav("Disponibilidade")
        button("Editar horários").wait_for()
        capture("disponibilidade")
        nav("Acessos")
        page.get_by_text("Esta sessão").wait_for()
        button("Sair").click()
        expect(button("Continuar")).to_be_visible()
        assert not errors and not responses, (errors, responses)
        print(
            "cancel, availability, session and logout ok, zero browser and HTTP errors"
        )
        browser.close()


if __name__ == "__main__":
    run()
