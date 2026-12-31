"""Journal journeys on synthetic patient accounts. Never record phrases, bodies or ciphertext."""

import os
from pathlib import Path
from uuid import uuid4

from playwright.sync_api import expect, sync_playwright

BASE = "http://127.0.0.1:8090"
API = "http://127.0.0.1:8100"
OUTPUT = Path(os.environ["CORI_WEB_EVIDENCE"])


def run():
    assert os.environ["CORI_SYNTHETIC_TEST"] == "1"
    OUTPUT.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as engine:
        browser = engine.chromium.launch(executable_path=os.environ.get("CHROMIUM"))
        context = browser.new_context(
            is_mobile=True,
            has_touch=True,
            viewport={"width": 390, "height": 844},
            locale="pt-BR",
            timezone_id="America/Sao_Paulo",
            reduced_motion="reduce",
        )
        context.route(
            "**/*",
            lambda r: r.continue_()
            if r.request.url.startswith((BASE + "/", API + "/", "blob:", "data:"))
            else r.abort(),
        )
        page = context.new_page()
        page.set_default_timeout(8500)
        errors = []
        page.on("pageerror", lambda e: errors.append(e.name))

        def tap(title):
            page.get_by_role("button", name=title, exact=True).tap()

        def capture(name):
            page.evaluate(
                "async()=>{await document.fonts.ready; await Promise.all([...document.images].map(img=>img.decode()))}"
            )
            page.wait_for_timeout(180)
            expect(page.locator("h1:visible")).to_have_count(1)
            assert not page.evaluate(
                """[...document.querySelectorAll('.co,main,.jr-shell,.jr-body,.jr-content,.jr-week,.jr-faces,.pt-content')].some(el=>el.scrollWidth>el.clientWidth+1)"""
            )
            page.screenshot(path=OUTPUT / (name + ".png"))
            print("render", name, flush=True)

        phrase = ""
        words = "Uma caminhada no fim da tarde me fez bem."
        journal_requests = []

        def inspect(req):
            if req.url.startswith(API):
                content = (req.post_data or "") + req.url
                if "/v1/patient/journal" in req.url:
                    journal_requests.append(req.method)
                if any(
                    secret and secret in content
                    for secret in (
                        phrase,
                        words,
                        "Gratidão",
                        "Esperança",
                        "Amanhã vou ler no jardim.",
                    )
                ):
                    errors.append("private text in HTTP")

        page.on("request", inspect)
        page.goto(BASE + "/entrar")
        page.get_by_label("E-mail", exact=True).fill("paciente1@example.test")
        tap("Continuar")
        page.locator("input[type=password]:visible").fill(
            os.environ["CORI_SEED_PASSWORD"]
        )
        tap("Entrar")
        tap("Só desta vez")
        expect(page.get_by_text("Oi, eu sou a Cori.")).to_be_visible()
        tap("Pular")
        expect(page.get_by_role("button", name="Meu diário")).to_be_visible()
        capture("inicio")
        tap("Bem")
        expect(page.locator(".jr-pick strong")).to_have_text("Bem")
        tap("Muito bem")
        capture("humor")
        for mood in ("Muito mal", "Mal", "Mais ou menos", "Bem", "Muito bem"):
            tap(mood)
            expect(page.locator(".jr-pick strong")).to_have_text(mood)
        page.set_viewport_size({"width": 320, "height": 640})
        capture("corujas-320")
        page.set_viewport_size({"width": 390, "height": 844})
        tap("Continuar")
        tap("Gratidão")
        tap("Calma")
        capture("emocoes")
        tap("Continuar")
        tap("Amigos")
        tap("Tempo para mim")
        tap("Continuar")
        note = page.get_by_label("Minha anotação")
        # No microphone permission or model installation in this test.
        page.evaluate("""() => {
          const unavailable = class {
            static async available(){return 'unavailable'}
            get processLocally(){return false}
            constructor(){throw Error('must not record')}
          };
          Object.defineProperty(window,'SpeechRecognition',{value:unavailable, configurable:true});
        }""")
        tap("Ditar em português")
        expect(
            page.get_by_text("O ditado local em português", exact=False)
        ).to_be_visible()
        tap("Etapa anterior")
        tap("Continuar")
        note.fill(words)
        capture("escrita")
        tap("Continuar")
        capture("revisao")
        private = os.environ.get("EXPO_PUBLIC_JOURNAL_MODE") == "encrypted"
        if private:
            tap("Proteger e continuar")
            expect(page.get_by_text("Crie uma frase de acesso")).to_be_visible()
            capture("protecao")
            if os.environ.get("CORI_JOURNAL_FULL") != "1":
                tap("Voltar")
                tap("Voltar")
                tap("Descartar")
                assert not errors
                print("Patient journal entry, privacy and exit verified")
                browser.close()
                return
            phrase = uuid4().hex
            password = page.locator(".jr-shell input[type=password]")
            password.fill(phrase)
            tap("Continuar")
            password.fill(phrase)
            tap("Criar diário")
        submit = "Salvar" if private else "Usar na prévia"
        tap(submit)
        expect(page.locator(".jr-row")).to_have_count(1)
        tap("Escrever")
        note.fill("Quero reservar um tempo para ler amanhã.")
        tap("Continuar")
        tap(submit)
        expect(page.locator(".jr-row")).to_have_count(2)
        capture("diario")
        page.get_by_label("Buscar no diário").fill("gratidao")
        expect(page.locator(".jr-row")).to_have_count(1)
        page.locator(".jr-row").tap()
        expect(page.get_by_text(words, exact=True)).to_be_visible()
        tap("Fixar")
        page.locator(".jr-row").first.tap()
        tap("Arquivar")
        expect(page.locator(".jr-row")).to_have_count(1)
        tap("Arquivo")
        page.locator(".jr-row").first.tap()
        tap("Restaurar")
        expect(page.locator(".jr-row")).to_have_count(2)
        page.locator(".jr-row").last.tap()
        tap("Editar")
        note.fill("Amanhã vou ler no jardim.")
        tap("Continuar")
        tap(submit)
        expect(page.get_by_text("Amanhã vou ler no jardim.")).to_be_visible()
        if private:
            tap("Fechar diário")
            tap("Meu diário")
            password.fill("frase incorreta de teste")
            tap("Abrir diário")
            expect(page.get_by_role("alert")).to_be_visible()
            expect(page.get_by_text("Amanhã vou ler no jardim.")).to_have_count(0)
            password.fill(phrase)
            tap("Abrir diário")
            expect(page.locator(".jr-row")).to_have_count(2)
        tap("Usar tema escuro")
        page.set_viewport_size({"width": 320, "height": 640})
        capture("noite")
        assert page.evaluate(
            """([a,b])=>[localStorage,sessionStorage].every(store=>![a,b].some(s=>JSON.stringify(store).includes(s)))""",
            [phrase or "unused-test-phrase", words],
        )
        page.evaluate("window.dispatchEvent(new Event('pagehide'))")
        expect(page.locator(".jr-shell")).to_have_count(0)
        assert not errors, errors
        if not private:
            assert not journal_requests
            tap("Meu diário")
            expect(page.locator(".jr-row")).to_have_count(0)
            print("Temporary mode verified. No journal requests, blank after closing.")
        else:
            print("Reopen and wrong phrase verified")
        print(
            "Mood, factors, writing, edit, archive, restore, search, no cleartext in HTTP/storage and pagehide verified"
        )
        browser.close()


if __name__ == "__main__":
    run()
