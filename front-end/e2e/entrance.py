"""Inspect real rendered artwork and simulated sensor input on the disposable PWA."""

import os
from pathlib import Path

from playwright.sync_api import expect, sync_playwright


def run():
    assert os.environ.get("CORI_SYNTHETIC_TEST") == "1"
    output = Path(os.environ["CORI_WEB_EVIDENCE"])
    output.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as engine:
        browser = engine.chromium.launch(executable_path=os.environ["CHROMIUM"])
        page = browser.new_page(
            viewport={"width": 390, "height": 844},
            has_touch=True,
            is_mobile=True,
            locale="pt-BR",
        )
        page.set_default_timeout(9000)
        page.route(
            "**/*",
            lambda request: request.continue_()
            if request.request.url.startswith(
                ("http://127.0.0.1:8090/", "data:", "blob:")
            )
            else request.abort(),
        )
        page.goto("http://127.0.0.1:8090/entrar")
        canvas = page.locator(".co-sunrise canvas")
        expect(canvas).to_be_visible()
        sample = "el=>el.toDataURL().length"
        flat = canvas.evaluate(sample)
        page.screenshot(path=output / "chegada.png")
        page.wait_for_timeout(475)
        assert canvas.evaluate(sample) != flat
        page.screenshot(path=output / "voo.png")
        expect(canvas).to_have_count(0)
        expect(page.get_by_label("E-mail", exact=True)).to_be_visible()
        page.reload()
        expect(canvas).to_be_visible()
        page.get_by_role("button", name="Pular", exact=True).tap()
        expect(canvas).to_have_count(0)
        page.evaluate(
            """()=>{window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true}))}"""
        )
        expect(canvas).to_be_visible()
        page.get_by_role("button", name="Pular", exact=True).tap()
        expect(canvas).to_have_count(0)
        scene = page.locator(".co-landscape .co-greece")
        page.evaluate(
            "async()=>await Promise.all(Array.from(document.images,img=>img.decode()))"
        )
        assert page.locator(".co-login>section").bounding_box()["y"] > 390
        page.wait_for_timeout(400)
        page.screenshot(path=output / "entrada.png")
        expect(page.locator(".co-photo-actions")).to_have_count(0)
        assert scene.locator("img").first.evaluate(
            "el=>el.naturalWidth===1024 && el.naturalHeight===1536"
        )
        original = scene.get_attribute("data-view")
        page.evaluate(
            """()=>{window.attempts=0; DeviceOrientationEvent.requestPermission=async()=>{window.attempts++;return "granted"}}"""
        )
        assert page.evaluate("window.attempts") == 0
        page.wait_for_function(
            "v=>document.querySelector('.co-landscape .co-greece').dataset.view!==v",
            arg=original,
            timeout=7500,
        )
        assert scene.locator("img").first.evaluate(
            "el=>el.complete && el.naturalWidth===1024"
        )
        page.evaluate(
            """()=>{for(const gamma of [0,18]) window.dispatchEvent(new DeviceOrientationEvent('deviceorientation',{gamma,beta:1}))}"""
        )
        page.wait_for_timeout(120)
        dx = scene.evaluate("el=>parseFloat(el.style.getPropertyValue('--dx'))")
        assert 0 < abs(dx) <= 7
        page.emulate_media(reduced_motion="reduce")
        expect(page.get_by_role("button", name="Desativar inclinação")).to_have_count(0)
        assert (
            scene.locator(".co-depth").evaluate("el=>getComputedStyle(el).transform")
            == "none"
        )
        assert page.evaluate(
            """async()=>{for(let n=1;n<=30;n++){const img=new Image();img.src='/greece/'+n+'.webp';await img.decode();if(img.naturalWidth!==756||img.naturalHeight!==328)return false}return true}"""
        )
        page.get_by_role("button", name="Outras formas de entrar").tap()
        page.get_by_role("button", name="Cori · Como entrar").tap()
        expect(page.locator(".co-help")).to_contain_text("Oi, eu sou a Cori!")
        page.get_by_role("button", name="Avançar", exact=True).tap()
        expect(page.locator(".co-says")).to_contain_text("e-mail")
        page.get_by_role("button", name="Pular", exact=True).tap()
        page.goto("http://127.0.0.1:8090/#aviso=cd696406-f21e-4819-b412-115c5d33feb1")
        expect(page.get_by_label("E-mail", exact=True)).to_be_visible()
        assert (
            "#" not in page.url
            and page.evaluate("sessionStorage.getItem('cori.pending')")
            == "cd696406-f21e-4819-b412-115c5d33feb1"
        )
        browser.close()
        print(
            "Cold launch, reload, restored page, six-second rotation, high-resolution covers, all 30 views, simulated input without permission prompt, reduced motion, contextual help and cold notice verified."
        )


if __name__ == "__main__":
    run()
