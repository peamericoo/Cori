"""Three mobile browser sessions, one disposable practice, no external traffic."""

from pathlib import Path
import os
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

from playwright.sync_api import expect, sync_playwright

WEB = "http://127.0.0.1:8090"
API = "http://127.0.0.1:8100"
if os.environ.get("CORI_MOTION_PAIR") == "1":
    WEB = "http://localhost:8090"
    API = "http://localhost:8100"
CLINIC = ZoneInfo("America/Sao_Paulo")
WAIT = 8000


def button(scope, name):
    return scope.get_by_role("button", name=name, exact=True)


def run():
    if os.environ.get("CORI_SYNTHETIC_TEST") != "1" or not os.environ.get(
        "CORI_SEED_PASSWORD"
    ):
        raise RuntimeError("Requires scripts/isolated pwa")
    with sync_playwright() as engine:
        browser = engine.chromium.launch(executable_path=os.environ["CHROMIUM"])
        errors = []

        def sign_in(address, professional=False):
            context = browser.new_context(
                viewport={"width": 390, "height": 844},
                is_mobile=True,
                has_touch=True,
                reduced_motion="reduce",
                timezone_id="UTC",
                locale="pt-BR",
                accept_downloads=True,
                service_workers="block",
            )
            context.route(
                "**/*",
                lambda route: route.continue_()
                if route.request.url.startswith(
                    (WEB + "/", API + "/", "blob:", "data:")
                )
                else route.abort(),
            )
            page = context.new_page()
            page.set_default_timeout(WAIT)
            page.on("pageerror", lambda error: errors.append(error.name))
            page.on(
                "response",
                lambda r: errors.append(r.status) if r.status >= 400 else None,
            )
            page.goto(WEB + "/entrar")
            page.get_by_label("E-mail").fill(address)
            button(page, "Continuar").tap()
            page.locator("input[type=password]").fill(os.environ["CORI_SEED_PASSWORD"])
            button(page, "Entrar").tap()
            button(page, "Só desta vez").tap()
            if professional:
                button(page, "Pular guia").tap()
                button(page, "Menu").tap()
            expect(page.locator(".co-app-bar")).to_be_visible(timeout=WAIT)
            expect(page.get_by_text("Conectado", exact=True)).to_have_count(0)
            if professional:
                page.get_by_role("navigation", name="Principal").get_by_role(
                    "link", name="Agenda", exact=True
                ).tap()
            else:
                button(page, "Pular").tap()

            return page

        pro = sign_in("dr.aurora@example.test", professional=True)
        patient = sign_in("paciente1@example.test")
        control = sign_in("paciente2@example.test")
        output = Path(os.environ.get("CORI_WEB_EVIDENCE", "e2e-artifacts/paired"))
        output.mkdir(parents=True, exist_ok=True)

        def capture(page, name):
            page.wait_for_timeout(280)
            page.screenshot(path=output / (name + ".png"))

        recording = None
        if os.environ.get("CORI_MOTION_PAIR") == "1":
            from motion_pair import PairRecording

            recording = PairRecording(pro, patient)

        def mark(page, label):
            if recording:
                recording.mark(page, label)

        def on(page, label):
            mark(page, label)
            button(page, label).tap()

        def date(page, offset):
            mark(page, "Mudar dia")
            target = datetime.now(CLINIC).date() + timedelta(days=offset)
            page.get_by_label("Data", exact=True).fill(target.isoformat())
            return target.isoformat()

        row = pro.locator(".co-event").filter(has_text="Paciente de teste 1")
        reason = "Imprevisto de teste. Não consegui comparecer."
        on(patient, "Consultas")
        on(patient, "Anteriores")
        absent = patient.locator('[data-visit="no_show"]').first
        expect(absent).to_be_visible()
        if button(absent, "Justificar falta").count():
            on(absent, "Justificar falta")
            patient.get_by_label("Justificativa", exact=True).fill(reason)
            on(patient, "Revisar mensagem")
            on(patient, "Justificar falta")
        expect(absent).to_contain_text("Justificativa enviada")
        on(patient, "Início")
        date(pro, -1)
        mark(pro, "Consultar falta")
        row.filter(has_text="14:00").tap()
        expect(pro.locator(".vs-messages")).to_contain_text(reason)
        capture(pro, "falta")
        on(pro, "Fechar")
        tomorrow = date(pro, 1)
        received = patient.locator(".pt-hero")
        await_reply = row.filter(has_text="11:00")
        expect(await_reply).to_be_visible()
        expect(received).to_contain_text("11:00")
        other_before = control.locator(".pt-page").inner_text()
        text = "Tenho um compromisso de teste."
        on(patient, "Recusar horário")
        patient.get_by_label("Observação (opcional)").fill(text)
        on(patient, "Revisar mensagem")
        capture(patient, "recusa")
        on(patient, "Recusar horário")
        expect(received).to_contain_text("Horário recusado")
        expect(await_reply).to_contain_text("Paciente recusou", timeout=WAIT)
        mark(pro, "Abrir recusa")
        await_reply.tap()
        expect(button(pro, "Confirmar")).to_have_count(0)
        expect(pro.locator(".vs-messages")).to_contain_text(text)
        capture(pro, "recusa-profissional")
        on(pro, "Histórico da consulta")
        expect(
            pro.locator(".ht-row").filter(has_text="Paciente recusou")
        ).to_be_visible()
        expect(pro.locator(".vs-timeline")).not_to_contain_text(text)
        on(pro, "Voltar à consulta")
        on(pro, "Reagendar")
        pro.locator("input[name=start]").fill(tomorrow + "T10:00")
        on(pro, "Reagendar")
        expect(received).to_contain_text("10:00", timeout=WAIT)
        expect(received).not_to_contain_text(text)
        mark(patient, "Avisos")
        patient.locator(".pt>nav button").nth(3).tap()
        notice = patient.locator(".pt-item").filter(has_text="Novo").first
        expect(notice).to_be_visible()
        capture(patient, "avisos")
        mark(patient, "Abrir proposta")
        notice.tap()
        expect(patient.locator(".pt-page")).to_contain_text("10:00")
        on(patient, "Confirmar presença")
        on(patient, "Confirmar presença")
        changed = row.filter(has_text="10:00")
        expect(changed).to_contain_text("Confirmada", timeout=WAIT)
        on(patient, "Enviar observação")
        patient.get_by_label("Observação", exact=True).fill("Observação de teste.")
        on(patient, "Revisar mensagem")
        on(patient, "Enviar observação")
        expect(changed).to_contain_text("Mensagem do paciente", timeout=WAIT)
        mark(pro, "Conferir confirmação")
        changed.tap()
        expect(pro.locator(".vs-messages")).to_contain_text("Observação de teste.")
        on(pro, "Histórico do paciente")
        timeline = pro.locator(".vs-timeline")
        expect(timeline).to_contain_text("Paciente confirmou")
        expect(timeline).to_contain_text("Consulta reagendada")
        expect(timeline).to_contain_text("Paciente recusou")
        mark(pro, "Detalhes")
        timeline.locator(".ht-row button").first.tap()
        capture(pro, "trajetoria")
        on(pro, "Voltar à consulta")
        on(pro, "Cancelar consulta")
        pro.get_by_label("Motivo administrativo").fill("Teste concluído")
        on(pro, "Cancelar consulta")
        expect(patient.locator(".pt-page")).to_contain_text("Cancelada", timeout=WAIT)
        expect(changed).to_contain_text("Cancelada")
        on(patient, "Início")
        expect(received).to_contain_text("14:00")
        assert other_before == control.locator(".pt-page").inner_text()
        assert not errors, errors
        print(
            "Decline retains appointment, only clinician moves, notice opens proposal, confirmation and observation sync, both histories, cancellation, unrelated patient unchanged"
        )
        if recording:
            recording.finish()
        browser.close()


if __name__ == "__main__":
    run()
