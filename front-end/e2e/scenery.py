"""Regression checks for launch, image decoding and wallpaper changes.

Run only against the isolated web export. No login, recording or persistent
preferences. Hold local resources explicitly to make race conditions repeatable.
"""

from os import environ

from playwright.sync_api import sync_playwright

BASE = "http://localhost:8090/"
SIZES = (
    (320, 568),
    (360, 800),
    (375, 667),
    (390, 844),
    (393, 852),
    (430, 932),
    (768, 1024),
    (844, 390),
    (1440, 900),
)
MONITOR = """(() => {
    const decoded = new WeakSet(), painted = new WeakSet();
    const photo = HTMLImageElement.prototype, decode = photo.decode;
    photo.decode = async function () {
        await decode.call(this);
        decoded.add(this);
    };
    const canvas = CanvasRenderingContext2D.prototype, put = canvas.putImageData;
    canvas.putImageData = function(...args) {
        painted.add(this.canvas);
        return put.apply(this, args);
    };
    const seen = window.sceneAudit = {errors: [], frames: 0, dissolves: 0, exits: 0, masks: 0};
    let previous = 1;
    const fail = message => { if (!seen.errors.includes(message)) seen.errors.push(message); };
    function inspect() {
        seen.frames++;
        const changing = document.querySelector(".co-redraw");
        if (changing) {
            const front = Number(getComputedStyle(changing, "::before").opacity);
            const back = Number(getComputedStyle(changing, "::after").opacity);
            if (front > 0 && back > 0) seen.masks++;
            if (Math.abs(front + back - 0.11) > 0.002) fail("wallpaper flash");
        }
        const welcome = document.querySelector(".co-welcome[open]");
        if (welcome && !painted.has(welcome.querySelector("canvas"))) fail("empty canvas");
        if (welcome?.hasAttribute("data-closing")) {
            seen.exits++;
            const opacity = Number(getComputedStyle(welcome).opacity);
            if (opacity > previous + 0.001) fail("welcome opacity reversed");
            previous = opacity;
            const login = document.querySelector(".co-login");
            if (login && getComputedStyle(login).visibility !== "visible") fail("blank handoff");
        } else previous = 1;
        for (const node of document.querySelectorAll(".co-greece")) {
            const imgs = node.querySelectorAll("img");
            if (imgs.length > 2) fail("too many layers");
            if (imgs.length === 2) {
                seen.dissolves++;
                if (getComputedStyle(imgs[1]).opacity !== "1") fail("transparent backing layer");
            }
            const box = node.getBoundingClientRect();
            for (const img of imgs) {
                const style = getComputedStyle(img);
                if (style.opacity === "0") continue;
                if (!decoded.has(img) || !img.complete || !img.naturalWidth) fail("premature photo");
                if (style.objectFit !== "cover") fail("photo distorted");
                const rect = img.getBoundingClientRect();
                if (rect.left > box.left + 1 || rect.right < box.right - 1 ||
                    rect.top > box.top + 1 || rect.bottom < box.bottom - 1) fail("exposed gutter");
            }
        }
        requestAnimationFrame(inspect);
    }
    requestAnimationFrame(inspect);
})()"""


def run(browser):
    page = browser.new_page(
        viewport={"width": 390, "height": 844},
        is_mobile=True,
        has_touch=True,
        locale="pt-BR",
        service_workers="block",
    )
    page.set_default_timeout(8000)
    held = {}
    errors = []
    page.on("pageerror", lambda error: errors.append(error.name))

    def route(request):
        url = request.request.url
        if not url.startswith((BASE, "blob:", "data:")):
            return request.abort()
        for key in (".ttf", "milos.webp", "zakynthos.webp", "/patterns/mar.webp"):
            if url.endswith(key) and key not in held:
                held[key] = request
                return
        request.continue_()

    page.route("**/*", route)
    page.add_init_script(MONITOR)
    page.goto(BASE + "entrar", wait_until="domcontentloaded")
    mark = page.locator(".co-sunrise .co-mark")
    mark.wait_for()
    page.wait_for_timeout(180)
    # Neither the primary font nor the photo may block the first drawing.
    before = mark.bounding_box()
    held[".ttf"].continue_()
    page.evaluate("async () => {await document.fonts.ready}")
    page.wait_for_timeout(80)
    assert before == mark.bounding_box(), "typeface changed while the owl was moving"
    held["milos.webp"].continue_()
    banner = page.locator(".co-login .co-greece")
    page.locator('.co-login [data-view="milos"]').wait_for()
    displayed = page.evaluate("performance.now()")
    page.locator(".co-welcome").wait_for(state="detached")
    assert page.evaluate("sceneAudit.exits") > 0

    def pattern(name):
        page.evaluate(
            """name => dispatchEvent(new StorageEvent("storage", {
                key: "cori-pattern", newValue: name
            }))""",
            name,
        )

    pattern("mar")
    page.wait_for_timeout(150)
    assert page.locator("html").get_attribute("data-pattern") == "corujas"
    pattern("oliveiras")
    page.locator('html[data-pattern="oliveiras"]').wait_for()
    held["/patterns/mar.webp"].continue_()
    page.wait_for_timeout(420)
    assert page.locator("html").get_attribute("data-pattern") == "oliveiras"
    assert page.evaluate("sceneAudit.masks") > 0
    for w, h in SIZES:
        page.set_viewport_size({"width": w, "height": h})
        page.evaluate(
            "() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))"
        )
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1")
    page.set_viewport_size({"width": 390, "height": 844})
    page.evaluate("""() => {
        for (const gamma of [0, 80]) dispatchEvent(
            new DeviceOrientationEvent("deviceorientation", {gamma, beta: gamma})
        );
    }""")
    page.wait_for_function("start => performance.now() - start > 6200", arg=displayed)
    assert banner.get_attribute("data-view") == "milos"
    held["zakynthos.webp"].continue_()
    page.locator('.co-login [data-view="zakynthos"]').wait_for()
    page.wait_for_function("() => sceneAudit.dissolves > 0")
    page.emulate_media(reduced_motion="reduce")
    page.wait_for_function(
        "() => document.querySelectorAll('.co-login .co-depth img').length === 1"
    )
    assert (
        banner.locator(".co-depth").evaluate("el => getComputedStyle(el).transform")
        == "none"
    )
    assert banner.locator("img").evaluate("img => getComputedStyle(img).opacity") == "1"
    audit = page.evaluate("sceneAudit")
    assert not audit["errors"] and not errors, (audit, errors)
    print(
        "Launch, font, late/stale images, rotation, viewports and reduced motion", audit
    )
    page.context.close()


if __name__ == "__main__":
    assert environ.get("CORI_SYNTHETIC_TEST") == "1"
    with sync_playwright() as playwright:
        chromium = playwright.chromium.launch(executable_path=environ["CHROMIUM"])
        run(chromium)
        chromium.close()
