"""Mobile Chromium against a disposable PostgreSQL + Redis + FastAPI stack."""

import os
from pathlib import Path
from sounds import observe_audio, cues
from playwright.sync_api import expect, sync_playwright

BASE = "http://127.0.0.1:8090"
API = "http://127.0.0.1:8100"
out = Path(os.environ.get("CORI_WEB_EVIDENCE", "e2e-artifacts/patient"))


def run():
    if os.environ.get("CORI_SYNTHETIC_TEST") != "1":
        raise RuntimeError("Requires scripts/isolated pwa")
    out.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as engine:
        browser = engine.chromium.launch(executable_path=os.environ.get("CHROMIUM"))
        context = browser.new_context(
            is_mobile=True,
            has_touch=True,
            viewport={"width": 390, "height": 844},
            locale="pt-BR",
            timezone_id="UTC",
            reduced_motion="reduce",
        )
        context.route(
            "**/*",
            lambda r: r.continue_()
            if r.request.url.startswith((BASE + "/", API + "/", "data:", "blob:"))
            else r.abort(),
        )
        observe_audio(context)
        page = context.new_page()
        page.set_default_timeout(7500)
        errors = []
        page.on("pageerror", lambda e: errors.append(e.name))
        page.on(
            "response", lambda r: errors.append(r.status) if r.status >= 400 else None
        )

        def button(text):
            return page.get_by_role("button", name=text, exact=True)

        def tap(text):
            button(text).tap()

        def tab(i):
            page.locator(".pt>nav button").nth([0, 1, 3, 4][i]).tap()

        def ready(text):
            expect(page.get_by_text(text, exact=True).first).to_be_visible()

        def day_contrast():
            ratio = page.locator('.pt-month [aria-pressed="true"]').evaluate("""el=>{
                const lum = color => color.match(/[0-9.]+/g).slice(0,3).map(x=>Number(x)/255)
                  .map(x=>x<=.04045?x/12.92:Math.pow((x+.055)/1.055,2.4))
                  .reduce((v,x,i)=>v+x*[.2126,.7152,.0722][i],0);
                const css=getComputedStyle(el);
                const a=lum(css.color),b=lum(css.backgroundColor);
                return (Math.max(a,b)+.05)/(Math.min(a,b)+.05);
            }""")
            assert ratio >= 4.5, ratio
            print("day contrast ratio", round(ratio, 2))

        def capture(name):
            page.evaluate("""async () => {
              await document.fonts.ready;
              await Promise.all(Array.from(document.images, img=>img.decode()));
            }""")
            page.wait_for_timeout(160)
            expect(page.locator("main h1:visible")).to_have_count(1)
            expect(page.locator("dialog[open]")).to_have_count(0)
            page.screenshot(path=out / (name + ".png"))
            wide = page.evaluate("""[...document.querySelectorAll(
             '.co,main,.pt-content,.pt-page,.pt-guide,.pt-hero,.pt>nav,dialog[open]'
             )].filter(el=>el.scrollWidth>el.clientWidth+1).map(el=>el.className)""")
            assert not wide, (name, wide)
            print("render", name)

        def login():
            page.get_by_label("E-mail").fill("paciente1@example.test")
            tap("Continuar")
            page.locator("input[type=password]:visible").fill(
                os.environ["CORI_SEED_PASSWORD"]
            )
            tap("Entrar")
            tap("Só desta vez")
            page.wait_for_url("**/paciente/portal")
            expect(page.locator(".pt-hero")).to_be_visible()
            ready("Próxima consulta")

        page.goto(BASE + "/psicologo/agenda")
        login()
        ready("Oi, eu sou a Cori.")

        def bottom_guide():
            assert page.locator(".pt-guide").evaluate("""guide=>{
                const rect = tag => document.querySelector(".pt>"+tag).getBoundingClientRect();
                const box = guide.getBoundingClientRect();
                return !guide.closest("dialog") && box.top >= rect("main").bottom-1
                    && Math.abs(box.bottom-rect("nav").top)<1
                    && rect("nav").bottom <= innerHeight+1
                    && getComputedStyle(guide).animationName==="none"
                    && [...guide.querySelectorAll("button")].every(el=>
                      el.clientWidth>=42 && el.clientHeight>=42 && el.getBoundingClientRect().right<=innerWidth);
            }""")

        expect(page.locator(".pt-link")).to_contain_text("Minhas consultas")
        capture("guia")
        bottom_guide()
        page.set_viewport_size({"width": 320, "height": 640})
        bottom_guide()
        capture("guia-320")
        page.set_viewport_size({"width": 390, "height": 844})
        print("bottom guide integrated, reduced motion and touch targets ok")
        cues(page, [])
        assert not page.evaluate(
            "['cori','owl'].some(name=>performance.getEntriesByName(location.origin+'/sounds/'+name+'.wav').length)"
        )
        tap("Ativar sons da Cori")
        cues(page, [0])
        tap("Avançar")
        cues(page, [0, 0.05])
        bottom_guide()
        tap("Pausar guia")
        tab(3)
        tap("Sair da conta")
        login()
        tab(3)
        page.locator("summary").filter(has_text="Sons da Cori").tap()
        expect(button("Ativar sons da Cori")).to_have_attribute("aria-pressed", "false")
        page.get_by_role("slider", name="Volume").press("End")
        expect(page.get_by_role("slider", name="Volume")).to_have_value("100")
        page.get_by_role("slider", name="Volume").press("Home")
        tap("Ativar sons da Cori")
        cues(page, [0, 0.05])
        page.get_by_role("slider", name="Volume").press("ArrowRight")
        tap("Ouvir prévia")
        cues(page, [0, 0.05, 2])
        tap("Silenciar sons da Cori")
        page.get_by_role("slider", name="Volume").press("End")
        tap("Ativar sons da Cori")
        cues(page, [0, 0.05, 2, 0])
        tap("Ouvir a Cori")
        expected = [0, 0.05, 2, 0, 0.05]
        cues(page, expected)
        assert page.evaluate("window.readAudioCues().at(-1).duration === 1.12")
        page.get_by_role("region", name="Sons da Cori").evaluate(
            "el=>el.scrollIntoView({block:'center'})"
        )
        capture("sons")
        print(
            "Web Audio verified, no autoplay, opt-in, volume zero, preview, mute and reset after logout"
        )
        page.locator("summary").filter(has_text="Aparência").tap()
        for palette, value in (("Íris", "iris"), ("Caju", "caju"), ("Mar", "mar")):
            tap(palette)
            expect(page.locator("html")).to_have_attribute("data-palette", value)
            for mode, key in (("Escuro", "dark"), ("Claro", "light")):
                tap(mode)
                expect(page.locator("html")).to_have_attribute("data-theme", key)
                ratio = page.evaluate("""()=>{
                    const style=getComputedStyle(document.documentElement);
                    const lum = k => {
                      const raw=k.startsWith("#")?k:style.getPropertyValue("--"+k).trim();
                      if(!/^#([a-f0-9]{3}|[a-f0-9]{6})$/i.test(raw)) throw Error(k);
                      const hex=raw.length===4 ? "#"+raw.slice(1).split("").map(x=>x+x).join("") : raw;
                      return hex.slice(1).match(/../g).map(n=>parseInt(n,16)/255)
                      .map(x=>x<=.04045?x/12.92:Math.pow((x+.055)/1.055,2.4))
                      .reduce((v,x,i)=>v+x*[.2126,.7152,.0722][i],0);
                    }
                    return Math.min(...[["ink","surface"],["muted","surface"],["green","surface"],
                        ["ink","paper"],["muted","paper"],["green","mint"],["#fffaf0","brand"],
                        ["gold","cream"],["red","rose"]].map(([a,b])=>{
                      const x=lum(a),y=lum(b);
                      return (Math.max(x,y)+.05)/(Math.min(x,y)+.05);
                    }));
                }""")
                print("min text contrast", value, key, round(ratio, 2))
                assert ratio >= 4.5
                if value == "iris" and key == "dark":
                    page.locator(".pt>main").evaluate("el=>el.scrollTo(0,0)")
                    capture("aparencia")

        def voiced_tap(label, offset):
            tap(label)
            expected.append(offset)
            cues(page, expected)

        voiced_tap("Retomar guia", 0.05)
        ready("Sua próxima consulta")
        voiced_tap("Voltar no guia", 1)
        for _ in range(4):
            voiced_tap("Avançar", 0.05)
        voiced_tap("Concluir", 2)
        expect(page.locator(".pt-guide")).to_have_count(0)
        capture("agenda")
        tab(3)
        voiced_tap("Rever guia", 0.05)
        tap("Pular")
        voiced_tap("Ajuda da Cori em Início", 0.05)
        bottom_guide()
        tap("Entendi")
        expect(page.locator(".pt-guide")).to_have_count(0)
        print("login, logout, resume, back, complete, replay and skip ok")
        cues(page, expected)
        page.locator(".pt-calendar summary").tap()
        tap("Próximo mês")
        tap("Mês anterior")
        tap("Hoje")
        page.locator(".pt-month button.has-visit").first.tap()
        capture("calendario")
        page.locator(".pt-calendar summary").tap()
        for removed in (
            "Agendar consulta",
            "Reagendar",
            "Cancelar",
            "Horários",
            "Materiais",
        ):
            expect(button(removed)).to_have_count(0)
        tab(1)
        tap("Anteriores")
        capture("anteriores")
        item = page.locator('[data-visit="no_show"]').first
        item.get_by_role("button", name="Justificar falta").tap()
        expect(button("Revisar mensagem")).to_be_disabled()
        justification = "Imprevisto de teste. Não consegui comparecer."
        page.get_by_label("Justificativa", exact=True).fill(justification)
        capture("justificativa")
        tap("Revisar mensagem")
        tap("Voltar")
        expect(page.get_by_label("Justificativa", exact=True)).to_have_value(
            justification
        )
        tap("Revisar mensagem")
        tap("Justificar falta")
        ready("Justificativa enviada à psicóloga.")
        expect(item.get_by_text("Justificativa enviada", exact=True)).to_be_visible()
        expect(button("Justificar falta")).to_have_count(0)
        item.locator("summary").tap()
        ready(justification)
        capture("justificada")
        assert page.evaluate(
            "msg=>![localStorage,sessionStorage].some(s=>Object.values(s).some(t=>t.includes(msg)))",
            justification,
        )
        print(
            "Absence justification captured once with review, retained status and no web storage"
        )
        tab(2)
        with page.expect_response(
            lambda res: res.url.endswith("/open") and res.request.method == "POST"
        ) as receipt:
            page.locator(".pt-item").filter(has_text="Novo").first.tap()
        assert receipt.value.ok
        tab(3)
        page.locator("summary").filter(has_text="Avisos neste aparelho").tap()
        if page.evaluate("Notification.permission==='denied'"):
            ready(
                "Avisos bloqueados. Para permitir, abra os ajustes de notificações do sistema ou do navegador."
            )
            print("Chromium denied permission, settings guidance ok")
        else:
            ready("Os avisos fora do Cori ainda estão indisponíveis neste ambiente.")
        expect(button("Permitir avisos neste aparelho")).to_have_count(0)
        expect(page.locator(".cori-push button")).to_have_count(0)
        page.get_by_text("Dados e privacidade").tap()
        tap("Solicitar análise")
        tap("Registrar pedido")
        ready("Solicitação registrada. Acompanhe com o consultório.")
        page.get_by_text("Meus acessos", exact=True).tap()
        ready("Esta sessão")
        assert page.evaluate("Notification.permission!=='granted'")
        print("notice, push unavailable, privacy request and access list ok")
        tab(0)
        tap("Usar tema escuro")
        page.set_viewport_size({"width": 320, "height": 640})
        capture("agenda-320")
        tab(1)
        page.locator(".pt-calendar summary").tap()
        day_contrast()
        capture("consultas-320")
        page.set_viewport_size({"width": 768, "height": 1024})
        capture("consultas-768")
        context.set_offline(True)
        expect(page.get_by_text("Envio indisponível.", exact=False).first).to_be_visible()
        context.set_offline(False)
        expect(page.get_by_text("Envio indisponível.", exact=False)).to_have_count(0)
        assert page.evaluate(
            """!Object.values(localStorage).some(value=>/example.test|Exemplo sintético|access_token|refresh_token/.test(value))"""
        )
        page.reload()
        expect(button("Continuar")).to_be_visible()
        assert not errors, errors
        print("dark, narrow, tablet, reconnection, no stored tokens, reload gate ok")
        browser.close()


if __name__ == "__main__":
    run()
