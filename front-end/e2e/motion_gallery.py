"""Record isolated Cori interactions with CDP presentation timestamps, never form secrets."""

import base64
import json
import os
import time
from pathlib import Path
from playwright.sync_api import sync_playwright

BASE = "http://localhost:8090"
API = "http://localhost:8100"
OUT = Path(os.environ["CORI_WEB_EVIDENCE"])
assert os.environ.get("CORI_SYNTHETIC_TEST") == "1"
assert os.environ.get("CORI_SEED_PASSWORD")
OUT.mkdir(parents=True, exist_ok=True)
# Focus on component identities and geometry, never copy text or field values.
SAMPLE = """() => {
 const selectors='h1,dialog[open],.co-answer:not([hidden]),.pd-menu,.pd-reveal,.co-tabs,.co-greece,.co-metrics,.pt-hero,.co-question,#menu,.co-says,.co-login>section,.jr-body,.vs-timeline,.co-week,.co-event,.fin-entry,.pt-page';
 const buttons=Array.from(document.querySelectorAll("main button,nav a,nav button,summary,dialog button,input,textarea,select"));
 return {path:location.pathname,controls:[...new Set(buttons.filter(e=>e.getClientRects().length).map(e=>[e.localName,e.type,e.className].join('.')))],
 nodes:[...document.querySelectorAll(selectors)].map(e=>{
 const r=e.getBoundingClientRect();return [e.id==='menu'?'menu':e.className||e.localName,...[r.x,r.y,r.width,r.height].map(Math.round)]
 }).filter(r=>r[3]&&r[4]),fonts:document.fonts.status}
}"""


def run(browser, patient):
    role = "paciente" if patient else "profissional"
    ctx = browser.new_context(
        viewport={"width": 390, "height": 844},
        is_mobile=True,
        has_touch=True,
        service_workers="block",
        locale="pt-BR",
        timezone_id="America/Sao_Paulo",
    )
    ctx.route(
        "**/*",
        lambda r: r.continue_()
        if r.request.url.startswith((BASE + "/", API + "/", "data:", "blob:"))
        else r.abort(),
    )
    p = ctx.new_page()
    p.set_default_timeout(4200)
    errors = []
    p.on("pageerror", lambda e: errors.append(e.name))
    c = ctx.new_cdp_session(p)
    c.send("WebAuthn.enable")
    c.send(
        "WebAuthn.addVirtualAuthenticator",
        {
            "options": {
                "protocol": "ctap2",
                "transport": "internal",
                "hasResidentKey": True,
                "hasUserVerification": True,
                "isUserVerified": True,
                "automaticPresenceSimulation": True,
            }
        },
    )
    frames = []
    actions = []
    folder = None
    wait = p.wait_for_timeout

    def frame(ev):
        c.send("Page.screencastFrameAck", {"sessionId": ev["sessionId"]})
        if folder is None:
            return
        index = len(frames)
        frames.append(ev["metadata"]["timestamp"])
        (folder / f"{index:05}.jpg").write_bytes(base64.b64decode(ev["data"]))

    c.on("Page.screencastFrame", frame)

    def end():
        nonlocal folder
        if folder is None:
            return
        wait(140)
        c.send("Page.stopScreencast")
        (folder / "times.json").write_text(
            json.dumps(
                dict(actions=actions, frames=frames, errors=errors), ensure_ascii=False
            )
        )
        print(folder.name, len(frames), len(actions), errors)
        folder = None

    def start(label):
        nonlocal folder
        end()
        assert not p.locator("input[type=password]:visible").count()
        folder = OUT / (role + "-" + label)
        folder.mkdir(exist_ok=True)
        frames.clear()
        actions.clear()
        c.send(
            "Page.startScreencast",
            {"format": "jpeg", "quality": 92, "everyNthFrame": 1},
        )
        wait(190)

    def record(label, fn, delay=450):
        ev = {"label": label, "at": time.time()}
        actions.append(ev)
        fn()
        wait(delay)
        ev.update(p.evaluate(SAMPLE))

    def tap(label, delay=450):
        record(
            label, lambda: p.get_by_role("button", name=label, exact=True).tap(), delay
        )

    def first(label, selector):
        record(label, p.locator(selector).first.tap)

    def tab(label):
        record(
            label,
            lambda: p.locator(".co-tabs").get_by_text(label, exact=True).tap(),
            570,
        )

    def menu(label):
        tap("Menu")
        record(
            label,
            lambda: p.locator("#menu")
            .get_by_role("link", name=label, exact=True)
            .tap(),
            570,
        )

    def leave():
        record("Esc", lambda: p.keyboard.press("Escape"))

    try:
        if not patient and not os.environ.get("SKIP_INTRO"):
            start("01-abertura")
            record("Abrir", lambda: p.goto(BASE + "/entrar"), 430)
            p.locator(".co-sunrise").wait_for(state="hidden", timeout=13000)
            wait(560)
            record("Reabrir", lambda: p.reload(), 700)
            if p.locator(".co-welcome").count():
                tap("Pular")
            wait(320)
            start("02-acesso")
            tap("Outras formas de entrar")
            tap("Cori · Como entrar")
            tap("Avançar")
            tap("Pular")
            tap("Ativar acesso ou redefinir senha")
            tap("Voltar ao login")
            tap("Outras formas de entrar")
            first("Abrir convite", 'a[href*="convite"]')
            record("Retornar", p.go_back, 700)
            p.locator(".co-welcome").wait_for(state="hidden", timeout=12000)
        else:
            p.emulate_media(reduced_motion="reduce")
            p.goto(BASE + "/entrar")
        p.get_by_label("E-mail", exact=True).fill(
            "paciente1@example.test" if patient else "dr.aurora@example.test"
        )
        if not patient:
            tap("Continuar")
            tap("Voltar")
            tap("Continuar")
            end()
        else:
            tap("Continuar", 50)
        p.locator("input[type=password]:visible").fill(os.environ["CORI_SEED_PASSWORD"])
        p.get_by_role("button", name="Entrar", exact=True).tap()
        p.locator(".da-choice").wait_for()
        p.emulate_media(reduced_motion="no-preference")
        if not os.environ.get("MOTION_WRITES"):
            start("03-chegada")
        tap("Usar chave de acesso" if patient else "Entrar automaticamente", 880)
        tap("Avançar")
        tap("Pular" if patient else "Pular guia")
        tab("Início")
        if os.environ.get("MOTION_WRITES") and not patient:
            from datetime import datetime, timedelta
            from zoneinfo import ZoneInfo
            from playwright.sync_api import expect

            start("12-cadastro")
            tab("Pacientes")
            tap("Novo paciente")
            name = "Contato de teste visual"
            p.get_by_label("Nome completo", exact=True).fill(name)
            for _ in range(3):
                tap("Continuar")
            field = p.get_by_role("textbox", name="Telefone", exact=True)
            record("Telefone incompleto", lambda: field.fill("123"))
            tap("Continuar")
            expect(p.locator(".co-journey [role=alert]")).to_contain_text(
                "entre 8 e 15"
            )
            field.fill("")
            tap("Continuar")
            tap("Continuar")
            tap("Salvar contato", 850)
            p.get_by_label("Buscar contatos").fill(name)
            expect(p.get_by_text(name, exact=True)).to_be_visible()
            start("13-agendar")
            tab("Início")
            tap("Próximo")
            tap("Nova consulta")
            p.locator(".co-journey").get_by_role("radio", name=name, exact=True).check()
            tap("Continuar")
            date = (
                datetime.now(ZoneInfo("America/Sao_Paulo")) + timedelta(days=1)
            ).strftime("%Y-%m-%d")
            p.locator("input[name=start]").fill(date + "T17:00")
            tap("Continuar")
            p.locator("input[name=end]").fill(date + "T12:00")
            tap("Continuar")
            expect(p.locator(".co-journey [role=alert]")).to_contain_text(
                "posterior ao início"
            )
            p.locator("input[name=end]").fill(date + "T17:50")
            for _ in range(3):
                tap("Continuar")
            tap("Agendar", 980)
            expect(p.locator(".co-event").filter(has_text=name)).to_be_visible()
            start("14-pagamento")
            tab("Financeiro")
            first("Pagamento", '.fin-entry[aria-label^="Editar"]')
            p.get_by_label("Valor em reais").fill("180,00")
            record(
                "Recebido",
                lambda: p.get_by_label("Pagamento recebido").set_checked(True),
            )
            tap("Salvar pagamento", 900)
            expect(p.locator("dialog[open]")).to_have_count(0)
            expect(
                p.locator(".fin-entry").filter(has_text="180,00").first
            ).to_be_visible()
            return
        if not patient:
            start("04-consulta")
            first("Abrir consulta", ".co-event")
            tap("Histórico da consulta")
            first("Detalhes", ".ht-row button")
            first("Recolher", ".ht-row button")
            tap("Voltar à consulta")
            tap("Cancelar consulta")
            leave()
            start("05-agenda")
            first("Pendentes", ".co-metrics button:last-of-type")
            first("Todos", ".co-metrics button:last-of-type")
            tap("Ocultar nomes")
            tap("Mostrar nomes")
            tab("Agenda")
            for label in ("Semana", "Próximo", "Anterior", "Mês", "Ano"):
                tap(label)
            first("Abrir mês", ".cal-year button[aria-current]")
            tap("Dia")
            start("06-pacientes")
            tab("Pacientes")
            first("Ações", ".pd-toggle")
            tap("Histórico do paciente")
            tap("Fechar")
            first("Contato", ".pd-contact")
            first("Recolher", ".pd-contact")
            tap("Novo paciente")
            tap("Fechar")
            start("07-financeiro")
            tab("Financeiro")
            tap("Ocultar valores")
            tap("Mostrar valores")
            first("Pagamento", '.fin-entry[aria-label^="Editar"]')
            tap("Fechar")
            start("08-menu")
            tap("Menu")
            tap("Menu")
            menu("Disponibilidade")
            tap("Editar horários")
            tap("Continuar")
            tap("Voltar")
            tap("Fechar")
            start("09-triagem")
            menu("Triagens")
            tap("Novo convite")
            first("Com perguntas", "text=Com perguntas")
            tap("Continuar")
            tap("Voltar")
            tap("Fechar")
            if p.get_by_role("button", name="Descartar", exact=True).count():
                tap("Descartar")
            start("10-conta")
            for area in ("Consultório", "Notificações", "Acessos"):
                menu(area)
        else:
            start("04-consultas")
            tab("Consultas")
            if p.locator(".pt-calendar summary").count():
                first("Calendário", ".pt-calendar summary")
                tap("Próximo mês")
                tap("Mês anterior")
                first("Recolher", ".pt-calendar summary")
            tap("Anteriores")
            tab("Início")
            tap("Confirmar presença")
            tap("Voltar")
            tap("Recusar horário")
            record(
                "Escrita de exemplo",
                lambda: p.locator("textarea").fill("Exemplo de teste."),
            )
            tap("Revisar mensagem")
            tap("Voltar")
            tap("Voltar")
            start("05-humor")
            tap("Bem")
            for mood in ("Muito mal", "Mal", "Mais ou menos", "Bem", "Muito bem"):
                tap(mood, 330)
            tap("Continuar")
            tap("Gratidão")
            tap("Calma")
            tap("Continuar")
            tap("Amigos")
            tap("Tempo para mim")
            tap("Continuar")
            start("06-diario")
            p.evaluate(
                "()=>Object.defineProperty(window,'SpeechRecognition',{value:class { static async available(){return 'unavailable'} get processLocally(){return false} constructor(){throw Error('no capture')} },configurable:true})"
            )
            tap("Ditar em português")
            tap("Etapa anterior")
            tap("Continuar")
            note = p.get_by_label("Minha anotação")
            record("Escrever", lambda: note.fill("Hoje vi o mar."))
            tap("Continuar")
            tap("Usar na prévia")
            first("Abrir", ".jr-row")
            tap("Editar")
            for _ in range(3):
                tap("Continuar")
            note.fill("Hoje vi o mar e o sol.")
            tap("Continuar")
            tap("Usar na prévia")
            tap("Fechar diário")
            start("07-conta")
            tab("Avisos")
            tab("Conta")
            first("Aparência", "summary:text-is('Aparência')")
        first("Papel de parede", '[data-pattern][aria-pressed="false"]')
        first("Segurança", "summary:has-text('Segurança de entrada')")
        first("Recolher", "summary:has-text('Segurança de entrada')")
        if not patient:
            tap("Menu")
        tap("Usar tema escuro")
        tap("Usar tema claro")
        start("11-retorno")
        record("Reabrir", p.reload, 850)
        if p.locator(".co-welcome").count():
            tap("Pular")
        if patient:
            tap("Usar chave de acesso", 750)
        if patient:
            tab("Conta")
            tap("Sair da conta", 710)
        else:
            tap("Menu")
            tap("Sair", 710)
        p.locator(".co-entry").wait_for()
        assert p.url.endswith("/entrar")
        assert not errors, errors
    finally:
        end()
        ctx.close()


if __name__ == "__main__":
    with sync_playwright() as pw:
        for which in os.environ.get("MOTION_ROLES", "profissional paciente").split():
            b = pw.chromium.launch(executable_path=os.environ["CHROMIUM"])
            try:
                run(b, which == "paciente")
            finally:
                b.close()
