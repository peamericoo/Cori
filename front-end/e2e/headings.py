"""Compare rendered title boxes across roles, with no dependency on local time."""

import json
from os import environ
from pathlib import Path
from playwright.sync_api import expect, sync_playwright
from matrix import SIZES, button, sign_in

OUT = Path(environ.get("CORI_WEB_EVIDENCE", "e2e-artifacts/headings"))


def last_action_unobstructed(page):
    return page.evaluate("""()=>{
      const button=document.querySelector('.co-action-dock:not([hidden]) button:last-child');
      const b=button.getBoundingClientRect();
      return button.contains(document.elementFromPoint(b.x+b.width/2,b.y+b.height/2));
    }""")


def compare_actions(page, large=False):
    pairs = page.evaluate(
        """large=>{
      const root=document.documentElement, initial=root.style.fontSize;
      if(large)root.style.fontSize="24px";
      const results=[...document.querySelectorAll(".co-action-group")].map(group=>
        [...group.querySelectorAll(":scope > button")].filter(b=>b.offsetWidth).map(b=>{
          const {y,height,width}=b.getBoundingClientRect(),s=getComputedStyle(b);
          const range=document.createRange();range.selectNodeContents(b);
          return {y,height,width:Math.round(width),font:s.fontSize,radius:s.borderRadius,
            weight:s.fontWeight,line:s.lineHeight,fit:b.scrollWidth<=b.clientWidth+1,
            lines:[...range.getClientRects()].filter(r=>r.width>0).length}
        })
      ).filter(rows=>rows.length===2);
      root.style.fontSize=initial;
      return results;
    }""",
        large,
    )
    assert pairs
    for a, b in pairs:
        assert a["fit"] and b["fit"]
        if not large:
            assert a["lines"] == b["lines"] == 1, (a, b)
        for field in ["y", "height", "font", "weight", "line", "radius"]:
            assert a[field] == b[field], (field, a, b)
        assert abs(a["width"] - b["width"]) <= 1
    return pairs[0]


def run():
    if environ.get("CORI_SYNTHETIC_TEST") != "1" or not environ.get(
        "CORI_SEED_PASSWORD"
    ):
        raise RuntimeError("Run via scripts/isolated pwa")
    OUT.mkdir(parents=True, exist_ok=True)
    rows = []
    with sync_playwright() as engine:
        browser = engine.chromium.launch(executable_path=environ["CHROMIUM"])
        for role, address in [
            ("profissional", "dr.aurora@example.test"),
            ("paciente", "paciente1@example.test"),
        ]:
            page, errors = sign_in(browser, role, address)

            def record(key, selector, compact=False):
                heading = page.locator(selector)
                expect(heading).to_be_visible()
                page.wait_for_timeout(320)
                for w, h in (
                    [(390, 844), (320, 568), (768, 1024)]
                    if compact
                    else [(320, 568), *SIZES]
                ):
                    page.set_viewport_size({"width": w, "height": h})
                    page.evaluate(
                        """async()=>{await document.fonts.ready;await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))}"""
                    )
                    rect = heading.evaluate("""e=>{
                    const r=e.getBoundingClientRect(),s=getComputedStyle(e),parent=e.closest('.co-vista, .co-home>header');
                    const frame=e.closest(".co");
                    const box=n=>{if(!n||!n.getBoundingClientRect().width)return null;
                        const b=n.getBoundingClientRect();return [b.x,b.y,b.width,b.height].map(x=>Math.round(x*10)/10)};
                    const mark=frame.querySelector(".co-app-bar .co-mark,.co-journey-top .co-mark");
                    const nav=frame.querySelector(".co-tabs:not([inert])");
                    const dock=frame.querySelector(".co-action-dock:not([hidden]):not([inert])");
                    const last=dock?.querySelector("button:last-child");
                    const frames=[...frame.querySelectorAll(".co-tabs:not([inert]),.cal-switch,.pt-filter,.jr-filters,.crdesk-tabs,.co-modes")]
                      .filter(el=>el.offsetWidth).map(el=>{
                        const b=el.getBoundingClientRect(),first=el.firstElementChild.getBoundingClientRect(),
                          last=el.lastElementChild.getBoundingClientRect();
                        return [first.x-b.x, first.y-b.y, b.right-last.right, b.bottom-first.bottom]
                            .map(n=>Math.round(n*10)/10);
                      });
                    const status=/conectado|sincronizando|sem internet|sem conexão/i.test(frame.innerText);
                    return {frames,action:box(last),pane:box(frame.querySelector("main")),status,logo:box(mark),emblem:box(mark?.querySelector("svg")),bar:box(nav),
                     cells:nav?[...nav.children].map(box):[],top:r.top,left:r.left,font:parseFloat(s.fontSize),line:parseFloat(s.lineHeight),
                     box:parent?.getBoundingClientRect().bottom,overflow:document.documentElement.scrollWidth>innerWidth+1}}""")
                    assert not rect["status"], key
                    for frame in rect["frames"]:
                        assert all(abs(n - 6) < 0.5 for n in frame), (key, w, frame)
                    if (
                        key
                        in {
                            "inicio",
                            "agenda",
                            "directory",
                            "ledger",
                            "hours",
                            "practice",
                            "triage",
                            "welcome",
                        }
                        and w <= 850
                    ):
                        x, y, width, height = rect["action"]
                        assert (
                            rect["bar"][1] - 18 <= y + height <= rect["bar"][1] - 5
                        ), (key, w, rect)
                        assert w - 65 <= x + width <= w - 5, (key, w, rect)
                        assert height >= 44, (key, w, rect)
                        assert abs(sum(rect["pane"][1::2]) - rect["bar"][1]) < 1, (
                            key,
                            w,
                            rect,
                        )
                        assert last_action_unobstructed(page), (key, w)
                    if w > 850 and rect["action"]:
                        assert rect["action"][1] >= sum(rect["pane"][1::2]), (key, w, rect)
                        assert last_action_unobstructed(page), (key, w)
                    if key == "inicio":
                        image = page.locator(".co-home>header .co-greece img").first
                        size = image.evaluate("""async img=>{
                          await img.decode();return [img.naturalWidth,img.naturalHeight]
                        }""")
                        if w > 850:
                            assert size[0] >= 1600 and size[0] > size[1], (w, size)
                        else:
                            assert size[0] >= 1024 and size[0] < size[1], (w, size)
                        rect["image"] = size
                    if key == "welcome":
                        rect["buttons"] = compare_actions(page)
                        rect["large"] = compare_actions(page, True)
                    rows.append(dict(screen=key, width=w, **rect))
                    if w == 390:
                        print(key, rect)
                        page.screenshot(path=OUT / (key + ".png"))
                page.set_viewport_size({"width": 390, "height": 844})

            if role == "profissional":
                record("inicio", ".co-home>header h1")
                button(page, "Menu").tap()
                record("menu", "#menu h1", True)
                seen = set()
                for index in range(10):
                    scene = page.locator("#menu [data-scene=tools]")
                    src = scene.evaluate("""async el=>{
                      const photo=el.querySelector("img");await photo.decode();
                      if(photo.naturalWidth<1024||photo.naturalHeight<1536)throw Error("portrait resolution");
                      return el.dataset.view;
                    }""")
                    assert src not in seen, src
                    seen.add(src)
                    page.screenshot(path=OUT / (src + ".png"))
                    if index != 9:
                        button(page, "Menu").tap()
                        expect(page.locator("#menu")).to_have_count(0)
                        button(page, "Menu").tap()
                print("Ten portrait menu scenes across ten openings", sorted(seen))
                for name, scene in [
                    ("Agenda", "agenda"),
                    ("Pacientes", "directory"),
                    ("Financeiro", "ledger"),
                    ("Triagens", "triage"),
                    ("Disponibilidade", "hours"),
                    ("Consultório", "practice"),
                    ("Notificações", "notifications"),
                    ("Acessos", "access"),
                ]:
                    if not page.locator("#menu.is-open").count():
                        button(page, "Menu").tap()
                    menu = page.get_by_role("navigation", name="Principal")
                    menu.get_by_role("link", name=name, exact=True).tap()
                    record(scene, f'.co-vista:has([data-scene="{scene}"]) h1')
                page.get_by_role("navigation", name="Atalhos").get_by_role(
                    "link", name="Início", exact=True
                ).tap()
                button(page, "Nova consulta").tap()
                record("agendar", ".co-journey h1")
            else:
                record("welcome", ".pt-heading h1")
                for i, key in [(1, "visits"), (3, "notices"), (4, "account")]:
                    page.locator(".pt>nav button").nth(i).tap()
                    page.locator(f'[data-scene="{key}"]').wait_for()
                    record(key, ".pt-heading h1")
                button(page, "Início").tap()
                button(page, "Recusar horário").tap()
                record("mensagem", "#pt-confirm")
                page.locator("textarea").fill("Motivo de teste")
                button(page, "Revisar mensagem").tap()
                record("revisao", "#pt-confirm")
                button(page, "Voltar").tap()
                button(page, "Voltar").tap()
                button(page, "Diário").tap()
                record("diario", ".jr-shell h1")
            assert not errors, errors
            page.context.close()
        browser.close()
    (OUT / "titulos.json").write_text(json.dumps(rows, indent=2))
    for w in {row["width"] for row in rows}:
        selected = [r for r in rows if r["width"] == w]
        for field in ["top", "font", "line"]:
            values = [r[field] for r in selected]
            assert max(values) - min(values) <= 0.5, (w, field, selected)
        assert not any(r["overflow"] for r in selected)
        if w <= 850:
            for field in ("logo", "emblem", "bar", "cells", "left"):
                items = (
                    selected
                    if field in ("logo", "emblem", "left")
                    else [
                        row
                        for row in selected
                        if row["screen"]
                        not in {"diario", "menu", "agendar", "mensagem", "revisao"}
                    ]
                )
                assert items[0][field] and all(
                    row[field] == items[0][field] for row in items
                ), (w, field, [(r["screen"], r[field]) for r in items])
            assert len(items[0]["cells"]) == 6
            assert all(min(cell[2:]) >= 44 for cell in items[0]["cells"])
    print(
        len(rows),
        "measurements. Titles share the same top, size and line height per viewport.",
    )


if __name__ == "__main__":
    run()
