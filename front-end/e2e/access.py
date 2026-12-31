"""Test device-only sign-in on a fresh loopback DB using Chromium's virtual authenticator."""

from os import environ
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import expect, sync_playwright
from matrix import recording

OUT = Path(environ.get("CORI_WEB_EVIDENCE", "e2e-artifacts/access"))
BASE, API = "http://localhost:8090", "http://localhost:8100"


def run(browser, patient):
    name = "paciente" if patient else "profissional"
    context = browser.new_context(
        viewport={"width": 390, "height": 844},
        is_mobile=True,
        has_touch=True,
        service_workers="block",
        locale="pt-BR",
        timezone_id="America/Sao_Paulo",
        reduced_motion="reduce",
    )
    context.route(
        "**/*",
        lambda r: r.continue_()
        if r.request.url.startswith((BASE + "/", API + "/", "data:", "blob:"))
        else r.abort(),
    )
    p = context.new_page()
    p.set_default_timeout(8000)
    failures, calls = [], []
    first_party = []
    p.on(
        "response",
        lambda r: first_party.append(urlsplit(r.url).path)
        if r.url.startswith(BASE + "/auth/") and r.status == 200
        else None,
    )
    p.on("pageerror", lambda e: failures.append(e.name))
    p.on(
        "response",
        lambda r: calls.append((urlsplit(r.url).path, r.status))
        if r.url.startswith((API + "/auth/", BASE + "/auth/"))
        else None,
    )
    p.add_init_script("""window.entries=[];
    const original=Element.prototype.animate;
    Element.prototype.animate=function(frames,opts){
      if(opts?.id==="cori-enter" && this.matches(".pt-heading h1")) window.headingEntries++;
      if(opts?.id==="cori-arrival" && this.querySelector(".co-greece")) window.arrivalArt=true;
      if(opts?.id?.startsWith("cori-"))window.entries.push([opts.id,opts.delay||0,!!this.closest("#office,.pt")]);
      return original.call(this,frames,opts)
    }""")

    def tap(label):
        p.get_by_role("button", name=label, exact=True).tap()

    def account():
        if patient:
            tap("Conta")
        else:
            p.get_by_role("link", name="Conta", exact=True).tap()

    def capture(label):
        assert not p.locator("input[type=password]:visible").count()
        p.wait_for_timeout(380)
        assert p.evaluate("document.documentElement.scrollWidth<=innerWidth")
        p.screenshot(path=OUT / (name + "-" + label + ".png"))

    def home():
        p.locator(".pt-hero" if patient else ".co-metrics").wait_for()

    def clean():
        assert p.evaluate(
            """()=>![localStorage,sessionStorage].some(s=>Object.keys(s).some(k=>/eyJ[A-Za-z0-9_-]{24}|@example.test|refresh_token/.test(s.getItem(k))))"""
        )
        assert not failures, failures

    def login():
        p.get_by_label("E-mail", exact=True).fill(
            "paciente1@example.test" if patient else "dr.aurora@example.test"
        )
        tap("Continuar")
        p.locator("input[type=password]:visible").fill(environ["CORI_SEED_PASSWORD"])
        p.emulate_media(reduced_motion="no-preference")
        tap("Entrar")
        p.locator(".da-choice").wait_for()
        assert p.locator(".da-choice").evaluate("""el=>{
          const ink=getComputedStyle(el,"::before");
          return ink.maskImage.includes("/patterns/corujas.webp") &&
                 ink.position==="fixed" && parseFloat(ink.height)>=innerHeight &&
                 parseFloat(ink.width)>=innerWidth && parseFloat(ink.opacity)>0;
        }""")
        capture("escolha")

        # Check appearance changes from a second tab while remaining at the same step.
        if not patient:
            other = context.new_page()
            other.goto(BASE + "/offline.html")
            for design in (
                "mar",
                "oliveiras",
                "ilhas",
                "lua",
                "jardim",
                "ceramica",
                "aconchego",
                "gatos",
                "limoes",
                "corujas",
            ):
                other.evaluate("id=>localStorage.setItem('cori-pattern',id)", design)
                expect(p.locator("html")).to_have_attribute("data-pattern", design)
                p.evaluate(
                    """async id=>{
                  const picture=new Image();picture.src="/patterns/"+id+".webp";await picture.decode();
                  if(!getComputedStyle(document.querySelector(".da-choice"),"::before").maskImage.includes(picture.src)) throw Error("pattern mismatch")
                }""",
                    design,
                )
                capture("fundo-" + design)
            other.close()
            p.bring_to_front()

    try:
        p.goto(BASE + "/entrar")
        channel = context.new_cdp_session(p)
        channel.send("WebAuthn.enable")
        channel.send(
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
        expect(p.locator("html")).to_have_attribute("data-palette", "iris")
        expect(p.locator("html")).to_have_attribute("data-pattern", "corujas")
        p.get_by_label("E-mail", exact=True).wait_for()
        capture("inicio")
        tap("Outras formas de entrar")
        capture("opcoes")
        tap("Voltar")
        login()
        # Capture the computed loading state before the first paint. The common
        # paragraph animation must not override the short wait for initial data.
        p.evaluate("""()=>{
          window.headingEntries=0;window.arrivalArt=false;window.anchored=[];
          window.waitStates=[];
          const observed=new WeakSet();
          window.waitObserver=new MutationObserver(()=>{
            for (const el of document.querySelectorAll('.co-wait-status')) {
              if (observed.has(el)) continue;
              observed.add(el);
              if(el.closest(".pt")){
                const heading=document.querySelector(".pt-heading h1");
                window.anchored.push(!!heading?.getClientRects().length && !!document.querySelector(".pt-heading .co-greece"))
              }
              const style=getComputedStyle(el);
              window.waitStates.push([style.visibility,style.animationName]);
            }
          });
          window.waitObserver.observe(document.body,{childList:true,subtree:true})
        }""")
        stop = recording(p, "entrada-" + name, channel)
        p.wait_for_timeout(300)
        tap("Usar chave de acesso" if patient else "Entrar automaticamente")
        home()
        p.wait_for_timeout(790)
        stop()
        states = p.evaluate(
            "()=>{window.waitObserver.disconnect();return window.waitStates}"
        )
        assert all(state == ["hidden", "co-wait-status"] for state in states), states
        assert p.evaluate("window.arrivalArt")
        if patient:
            anchored = p.evaluate("window.anchored")
            assert anchored and all(anchored), anchored
            assert p.evaluate("window.headingEntries") == 1
            print(name, "visible heading before data and no replay after response")
        print(name, "initial placeholders deferred", len(states))
        motion = p.evaluate("window.entries")
        assert any(i == "cori-arrival" for i, _, _ in motion), motion
        assert len({d for i, d, b in motion if b and i == "cori-enter"}) >= 2, motion
        assert p.locator(".co-arrival").count() == 0
        print(name, "arrival and stagger verified", len(motion))
        tap("Pular" if patient else "Pular guia")
        p.emulate_media(reduced_motion="reduce")
        capture("painel")
        clean()
        mode = "passkey" if patient else "automatic"
        assert p.evaluate("localStorage.getItem('cori:device-option')") == mode
        if not patient:
            cookie = context.cookies(API)
            assert (
                len(cookie) == 1
                and cookie[0]["httpOnly"]
                and cookie[0]["sameSite"] == "Strict"
            )
            assert not p.evaluate("document.cookie")
        else:
            assert not context.cookies(API)
        p.reload()
        if patient:
            p.get_by_role("button", name="Usar chave de acesso", exact=True).wait_for()
            capture("chave")
            tap("Usar chave de acesso")
        home()
        assert not p.evaluate("window.entries.some(([i])=>i==='cori-arrival')")
        clean()
        assert len([1 for path, n in calls if path == "/auth/login" and n == 200]) == 1
        endpoint = "/auth/passkeys/login/verify" if patient else "/auth/resume"
        assert (endpoint, 200) in calls, calls
        if not patient:
            assert "/auth/remember" in first_party and "/auth/resume" in first_party
        print(name, mode, "reload without password verified")
        account()
        if patient:
            p.get_by_text("Aparência", exact=True).first.tap()
        chooser = p.get_by_role("group", name="Papel de parede")
        expect(chooser).to_be_visible()
        assert chooser.get_by_role("button").count() == 10
        for index in range(10):
            btn = chooser.get_by_role("button").nth(index)
            btn.tap()
            expect(p.locator("html")).to_have_attribute(
                "data-pattern", btn.get_attribute("data-pattern")
            )
            expect(btn).to_have_attribute("aria-pressed", "true")
            assert btn.evaluate("""async b=>{
                const pattern=b.dataset.pattern, root=document.documentElement;
                const picture=new Image();picture.src="/patterns/"+pattern+".webp";await picture.decode();
                // Reject empty gutters and visible joins in both directions.
                const n=picture.naturalWidth,c=document.createElement("canvas");
                c.width=c.height=n;const ctx=c.getContext("2d");ctx.drawImage(picture,0,0);
                const rgba=ctx.getImageData(0,0,n,n).data;
                const alpha=(x,y)=>rgba[(y*n+x)*4+3];
                for (const pixel of [alpha,(x,y)=>alpha(y,x)]) {
                  let crosses=0;
                  for(let x=0;x<n;x++) {
                    let ink=0;
                    for(let y=0;y<n;y++) ink+=pixel(x,y);
                    if(ink<255) return false;
                    if(pixel(x,0)>40 && pixel(x,n-1)>40) crosses++;
                  }
                  if(crosses<5) return false;
                }
                return root.dataset.pattern===pattern && n>=1024 && picture.naturalHeight===n &&
                 getComputedStyle(document.querySelector(".co-office,.pt"),"::before").maskImage.includes(picture.src) &&
                 getComputedStyle(root).getPropertyValue("--paper").trim()===document.querySelector('meta[name="theme-color"]').content;
            }""")
        chooser.get_by_role("button").nth(2).tap()
        chooser.evaluate("e=>e.scrollIntoView({block:'center'})")
        capture("papeis")
        p.get_by_text("Segurança de entrada", exact=True).first.tap()
        p.wait_for_timeout(300)
        if patient:
            tap("Remover chave")
            tap("Confirmar remoção")
        else:
            tap("Sair deste aparelho")
        p.get_by_label("E-mail", exact=True).wait_for()
        p.wait_for_timeout(300)
        assert not context.cookies(API)
        if not patient:
            assert "/auth/forget" in first_party
        p.reload()
        p.get_by_label("E-mail", exact=True).wait_for()
        expect(p.locator("html")).to_have_attribute("data-pattern", "oliveiras")
        clean()
        print(
            name,
            "10 patterns, preference after reload, revocation and no re-entry verified",
        )
    except Exception:
        print(name, calls)
        raise
    finally:
        # Closing the entire isolated context discards its virtual authenticator.
        context.close()


if __name__ == "__main__":
    assert environ.get("CORI_SYNTHETIC_TEST") == "1" and environ.get(
        "CORI_SEED_PASSWORD"
    )
    OUT.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=environ["CHROMIUM"])
        for patient in [False, True]:
            run(browser, patient)
        browser.close()
