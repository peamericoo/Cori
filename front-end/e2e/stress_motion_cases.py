"""Fast synthetic input and environmental changes for stress_motion.py."""

from collections import Counter
from pathlib import Path
from stress_motion import (
    INTERVALS,
    ROLES,
    SIZES,
    capture,
    export_frames,
    login,
    save,
)

PROBE = Path(__file__).with_name("stress_motion_probe.js").read_text()
ACTIONS = {
    "consulta": ["consult", "dismiss", "consult", "dismiss"],
    "menu": ["tools"] * 4,
    "resposta": ["reply", "back"] * 2,
    "abas": ["next", "next", "account", "home"],
    "calendario": ["calendar"] * 4,
    "contato": ["contact", "actions", "contact", "contact"],
}
COLUMNS = [
    "t",
    "event",
    "panel",
    "closing",
    "opacity",
    "y",
    "height",
    "backdrop",
    "heading",
    "tabsY",
    "mainVisible",
    "collisions",
    "imgPending",
    "content",
    "x",
    "width",
    "headingHeight",
]


def diagnose(data, name):
    observations = set()
    failures = set()
    start, end = data["before"], data["after"]
    first = data.get("firstCheck", end)
    if first["leftover"] or first["closing"] or first["invisibleTargets"]:
        observations.add("residualAt500")
    if end.get("expanded") and name in ("calendario", "contato"):
        failures.add("stillExpanded")
    if data["missing"]:
        failures.add("targetUnavailable")
    if any(
        end[k] for k in ("dialogs", "closing", "menu", "panel", "mainInert", "leftover")
    ):
        failures.add("stuck")
    if not end["mainVisible"] or end["tab"] != (3 if name == "contato" else 1):
        failures.add("wrongScreen")
    for key in (
        "overlap",
        "overflow",
        "textOverflow",
        "invisibleTargets",
        "loading",
        "stretched",
    ):
        if end[key]:
            observations.add(key)
    if name in ("consulta", "resposta"):
        if abs(end["scroll"] - start["scroll"]) > 2:
            observations.add("scrollLost")
        if not end["focus"]:
            observations.add("focusLost")
    if data["fontEvents"]:
        observations.add("fontLoad")
    samples = [dict(zip(COLUMNS, frame)) for frame in data["samples"]]
    heights = [s["tabsY"] for s in samples if s["tabsY"] is not None]
    if heights and max(heights) - min(heights) > 2:
        observations.add("tabShift")
    for a, b in zip(samples, samples[1:]):
        same_action = b["event"] == a["event"]
        if b["collisions"]:
            observations.add("competingProperties")
        if b["imgPending"]:
            observations.add("pendingImage")
        if not b["mainVisible"] and (b["opacity"] or 0) < 0.05:
            observations.add("emptyPanel")
        if not same_action or not a["panel"]:
            continue
        if b["panel"] != a["panel"]:
            if a["closing"] and a["opacity"] > 0.4 and b["t"] - a["t"] < 33:
                observations.add("removedVisible")
            continue
        if a["closing"] and b["opacity"] - a["opacity"] > 0.06:
            observations.add("exitRebound")
        if a["opacity"] > 0.5 and b["opacity"] > 0.5:
            if max(abs(b[k] - a[k]) for k in ("width", "height", "x", "y")) > 64:
                observations.add("jump64")
            if (
                a["headingHeight"]
                and b["headingHeight"]
                and abs(a["headingHeight"] - b["headingHeight"]) > 2
            ):
                observations.add("titleHeight")
        if a["closing"] and b["content"] == 0 and b["opacity"] > 0.65:
            observations.add("earlyContentExit")
    data["failures"] = sorted(failures)
    data["observations"] = sorted(observations)


def exercise(page, name, spacing):
    result = page.evaluate(
        "options=>stress.exercise(options)",
        {
            "spacing": spacing,
            "actions": ACTIONS[name],
        },
    )
    diagnose(result, name)
    return result


def summary(records, errors):
    groups = {}
    for case in records:
        group = groups.setdefault(
            case["test"],
            {
                "count": 0,
                "failures": Counter(),
                "observations": Counter(),
            },
        )
        group["count"] += 1
        group["failures"].update(case["failures"])
        group["observations"].update(case["observations"])
    return {"groups": groups, "errors": errors}


def click(page, key):
    page.evaluate("key=>stress.find(key).click()", key)


def stress(browser, role, out):
    patient = role == ROLES[1]
    folder = out / (role + "-stress")
    folder.mkdir(exist_ok=True)
    page, errors = login(browser, role)
    page.evaluate(PROBE)
    cases = []
    tests = (
        ["resposta", "calendario", "abas"]
        if patient
        else ["consulta", "menu", "abas", "contato"]
    )
    for w, h in SIZES:
        page.set_viewport_size({"width": w, "height": h})
        page.wait_for_timeout(300)
        for name in tests:
            if name == "contato":
                click(page, "patients")
                page.locator(".pd-contact").first.wait_for()
                page.wait_for_timeout(500)
            if name == "consulta":
                page.locator(".co-event").first.evaluate(
                    "e=>e.scrollIntoView({block:'center',behavior:'instant'})"
                )
                page.wait_for_timeout(150)
            for spacing in INTERVALS:
                row = exercise(page, name, spacing)
                row.update(test=name, width=w, height=h)
                cases.append(row)
                if row["failures"]:
                    print(
                        "failure",
                        name,
                        spacing,
                        row["failures"],
                        row["missing"],
                        flush=True,
                    )
            if name == "contato":
                click(page, "home")
                page.locator(".co-event").first.wait_for()
                page.wait_for_timeout(520)
            save(folder / "samples.json", {"keys": COLUMNS, "cases": cases})
            save(folder / "summary.json", summary(cases, errors))
            print(role, w, name, len(cases), flush=True)
    page.context.close()
    print(summary(cases, errors), flush=True)
    if out.name == "after":
        assert not errors and not any(
            c["failures"] for c in cases
        ), "See stress summary"


def conditions(browser, role, out):
    """Interrupt an active surface, then verify it and the restored context."""
    patient = role == ROLES[1]
    folder = out / (role + "-conditions")
    folder.mkdir(exist_ok=True)
    page, errors = login(browser, role)
    page.evaluate(PROBE)
    cdp = page.context.new_cdp_session(page)
    results = {"runs": [], "errors": errors}
    opening, closing = ("reply", "back") if patient else ("consult", "dismiss")
    node = ".pt-check" if patient else "dialog[open]"
    live = "panel" if patient else "dialogs"

    def state():
        return page.evaluate("stress.inspect()")

    def report(name, checks):
        page.wait_for_timeout(620)
        end = state()
        checks["restored"] = bool(
            end["mainVisible"]
            and not end["mainInert"]
            and end["tab"] == 1
            and not any(
                end[k]
                for k in ("closing", "dialogs", "menu", "leftover", "panel", "overflow")
            )
        )
        results["runs"].append({"test": name, "checks": checks, "end": end})
        save(folder / "summary.json", results)
        print(role, name, checks, flush=True)

    def enter():
        click(page, opening)
        page.locator(node).wait_for()
        page.wait_for_timeout(55)

    def close():
        if page.evaluate("key=>!!stress.find(key)", closing):
            click(page, closing)

    # Preserve a short CDP strip of rapid reversals, with clocks aligned to rAF data.
    frames = capture(cdp)
    page.wait_for_timeout(220)
    sequences = ["resposta", "calendario"] if patient else ["consulta", "menu"]
    rows = []
    for name in sequences:
        for delay in [100, 500]:
            sample = exercise(page, name, delay)
            sample["test"] = name
            rows.append(sample)
    cdp.send("Page.stopScreencast")
    taps = [e[1] for row in rows for e in row["events"]]
    origin = page.evaluate("performance.timeOrigin")
    save(
        folder / "interruptions.json",
        {
            "keys": COLUMNS,
            "cases": rows,
            "cdp": export_frames(folder / "frames", frames, taps, origin),
        },
    )
    report("rapid", {"targets": not any(r["missing"] for r in rows)})

    # Check suspect elements with only tag names, class names and numerical sizes.
    results["overflow"] = (
        page.evaluate("""()=>[...document.querySelectorAll("h1,h2,strong,button,p,summary")]
      .filter(e=>e.clientWidth>0 && e.scrollWidth>e.clientWidth + 2)
      .map(e=>[e.tagName,e.className,e.clientWidth,e.scrollWidth])""")
    )
    enter()
    page.set_viewport_size({"width": 844, "height": 390})
    page.wait_for_timeout(180)
    portrait = bool(state()[live])
    page.set_viewport_size({"width": 390, "height": 844})
    close()
    report("rotate", {"survived": portrait})

    enter()
    initial = page.evaluate("document.documentElement.dataset.theme")
    page.evaluate("""()=>{
        localStorage.setItem("cori-theme",document.documentElement.dataset.theme==="dark"?"light":"dark");
        window.dispatchEvent(new StorageEvent("storage",{key:"cori-theme"}));
    }""")
    changed = initial != page.evaluate("document.documentElement.dataset.theme")
    close()
    report("theme", {"changed": changed})

    enter()
    page.emulate_media(reduced_motion="reduce")
    page.wait_for_timeout(130)
    animations = page.evaluate("""()=>document.getAnimations().filter(a=>{
        const target=a.effect?.target;
        return target?.closest("dialog, .pt-check") && a.playState==="running" &&
         Number.isFinite(a.effect.getTiming().iterations);
    }).length""")
    close()
    report("reduce", {"noFiniteAnimations": animations == 0})
    page.emulate_media(reduced_motion="no-preference")

    cdp.send("Emulation.setCPUThrottlingRate", {"rate": 4})
    enter()
    close()
    report("cpu4x", {})
    cdp.send("Emulation.setCPUThrottlingRate", {"rate": 1})

    enter()
    if not patient:
        click(page, "cancel")
    field = page.locator(node + " textarea")
    field.wait_for()
    field.focus()
    page.set_viewport_size({"width": 390, "height": 510})
    page.wait_for_timeout(300)
    focus = field.evaluate("""e=>{
       const r=e.getBoundingClientRect();
       return document.activeElement===e && r.bottom>0 && r.y<innerHeight;
    }""")
    close()
    page.set_viewport_size({"width": 390, "height": 844})
    report("keyboardResize", {"inputFocusedInViewport": focus})

    page.evaluate("""()=>{
      window.visibilityAudit=[];
      document.addEventListener("visibilitychange",()=>visibilityAudit.push(document.visibilityState));
    }""")
    enter()
    # Headless Chrome can keep every tab visible. Exercise the actual application's
    # visibility listeners using DOM simulation and label it explicitly.
    page.evaluate("""()=>{
       Object.defineProperty(document,"hidden",{value:true,configurable:true});
       Object.defineProperty(document,"visibilityState",{value:"hidden",configurable:true});
       document.dispatchEvent(new Event("visibilitychange"));
    }""")
    page.wait_for_timeout(220)
    page.evaluate("""()=>{
       delete document.hidden; delete document.visibilityState;
       document.dispatchEvent(new Event("visibilitychange"));
    }""")
    page.wait_for_timeout(250)
    lifecycle = page.evaluate("visibilityAudit")
    results["visibility"] = lifecycle
    close()
    report(
        "simulatedVisibility",
        {"hiddenThenVisible": "hidden" in lifecycle and lifecycle[-1] == "visible"},
    )

    enter()
    page.context.set_offline(True)
    page.wait_for_timeout(240)
    offline = page.evaluate("!navigator.onLine")
    page.context.set_offline(False)
    page.wait_for_timeout(300)
    close()
    report(
        "offline", {"offline": offline, "recovered": page.evaluate("navigator.onLine")}
    )

    # Dispatch a synthetic invalidation on the live local WebSocket. No server write.
    page.wait_for_timeout(1000)
    counts = []

    def changed(req):
        if req.resource_type in ("xhr", "fetch") and req.method == "GET":
            counts.append(1)

    page.on("request", changed)
    enter()
    counts.clear()
    socket = page.evaluate("invalidateView()")
    page.wait_for_timeout(300)
    intact = bool(state()[live])
    close()
    report(
        "realtime",
        {"simulatedMessage": socket, "newReads": bool(counts), "open": intact},
    )

    # Slow the loopback network and count matching reads still in flight
    # when the next action is dispatched. No headers, URLs or response bodies.
    def hold(pattern, action):
        pending = set()

        def start_request(req):
            if pattern in req.url:
                pending.add(req)

        def end_request(req):
            pending.discard(req)

        page.on("request", start_request)
        page.on("requestfinished", end_request)
        page.on("requestfailed", end_request)

        def latency(ms):
            cdp.send(
                "Network.emulateNetworkConditions",
                {
                    "offline": False,
                    "latency": ms,
                    "downloadThroughput": -1,
                    "uploadThroughput": -1,
                },
            )

        latency(800)
        try:
            # Cancellation on unmount is expected. Sample immediately *before*
            # the navigation or dismissal, not after the request may be aborted.
            return action(pending)
        finally:
            latency(0)
            page.remove_listener("request", start_request)
            page.remove_listener("requestfinished", end_request)
            page.remove_listener("requestfailed", end_request)
            page.wait_for_timeout(420)

    def late_image(pending):
        with page.expect_request(lambda r: "/greece/" in r.url):
            click(page, "account" if patient else "tools")
        during = len(pending)
        if patient:
            click(page, "home")
        else:
            page.locator('#menu a[href="/psicologo/sessao"]').evaluate("e=>e.click()")
        return during

    stalled = hold("/greece/", late_image)
    report("duringImageLoad", {"held": stalled > 0})

    if not patient:

        def late_dialog(pending):
            enter()
            with page.expect_request(lambda r: "/timeline-events" in r.url):
                click(page, "history")
            during = len(pending)
            close()
            return during

        stalled = hold("/timeline-events", late_dialog)
        report("historyPending", {"held": stalled > 0})
        click(page, "patients")
        page.locator(".pd-contact").first.wait_for()
    click(page, "calendar" if patient else "contact")
    page.wait_for_timeout(75)
    click(page, "next" if patient else "home")
    if patient:
        page.wait_for_timeout(340)
        click(page, "home")
    report("navigateExpanding", {})
    if not patient:
        click(page, "patients")
        page.wait_for_function("()=>location.pathname.endsWith('/pacientes')")
        page.wait_for_timeout(50)
        page.evaluate("history.back()")
        report("historyBack", {"requested": True})

    page.context.close()
    save(folder / "summary.json", results)
    if out.name == "after":
        assert not errors and all(
            all(r["checks"].values()) for r in results["runs"]
        ), "See condition summary"


def taps(browser, role, out):
    """Tap without Playwright auto-waits. Never dispatch to a covered control."""
    page, errors = login(browser, role)
    page.evaluate(PROBE)
    page.evaluate("""()=>{
      window.touches=[];
      for (const type of ["pointerdown","click","keydown"]) {
        document.addEventListener(type,e=>touches.push([type,e.timeStamp,e.isTrusted]),true);
      }
    }""")
    trials = []
    paths = {"abas": ["next", "next", "account", "home"]}
    if role == ROLES[0]:
        paths["menu"] = ["tools"] * 4
        paths["consulta"] = ["consult", "Escape"]
    for w, h in SIZES:
        page.set_viewport_size({"width": w, "height": h})
        page.wait_for_timeout(250)
        for name, actions in paths.items():
            if name == "consulta":
                page.locator(".co-event").first.wait_for()
                page.evaluate(
                    "stress.find('consult').scrollIntoView({block:'center',behavior:'instant'})"
                )
                page.wait_for_timeout(120)
            for spacing in INTERVALS:
                page.evaluate("touches.length=0")
                missed = []
                for index, key in enumerate(actions):
                    if index:
                        page.evaluate(
                            """ms=>new Promise(resolve=>{
                          const previous=touches.findLast(a=>a[0]==="pointerdown");
                          setTimeout(resolve,previous ? Math.max(0,previous[1]+ms-performance.now()) : ms)
                        })""",
                            spacing,
                        )
                    if key == "Escape":
                        page.keyboard.press(key)
                        continue
                    xy = page.evaluate(
                        """key=>{
                        const e=stress.find(key);
                        if (!e || e.closest("[hidden],[inert]") || e.disabled) return;
                        const r=e.getBoundingClientRect(), x=Math.floor(r.x+r.width/2), y=Math.floor(r.y+r.height/2);
                        const hit=document.elementFromPoint(x,y);
                        // During capture Chrome can transiently report only HTML.
                        // A trusted tap is still routed to the fixed bottom bar.
                        if(e.contains(hit) || (e.closest(".co-tabs") &&
                            hit===document.documentElement && hit.classList.contains("co-transition") &&
                            e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}))) return [x,y]
                    }""",
                        key,
                    )
                    if xy:
                        page.touchscreen.tap(*xy)
                    else:
                        missed.append(key)
                page.wait_for_timeout(560)
                state = page.evaluate("stress.inspect()")
                delivered = page.evaluate("touches.slice()")
                expected = len(actions) - int(name == "consulta")
                checks = {
                    "input": not missed
                    and all(trusted for _, _, trusted in delivered)
                    and sum(k == "click" for k, _, _ in delivered) == expected,
                    "home": state["tab"] == 1
                    and state["mainVisible"]
                    and not any(
                        state[k]
                        for k in ("menu", "dialogs", "closing", "mainInert", "leftover")
                    ),
                }
                trials.append(
                    {
                        "test": name,
                        "size": [w, h],
                        "spacing": spacing,
                        "events": delivered,
                        "checks": checks,
                        "missed": missed,
                        "end": state,
                    }
                )
                if not all(checks.values()):
                    print(
                        "tap failure",
                        role,
                        w,
                        name,
                        spacing,
                        checks,
                        missed,
                        flush=True,
                    )
                    # Recover only after recording the failure, so later trials are independent.
                    page.wait_for_timeout(600)
                    if state["menu"] or state["dialogs"]:
                        page.keyboard.press("Escape")
                    else:
                        click(page, "home")
                    page.wait_for_timeout(650)
            save(out / (role + "-taps.json"), {"trials": trials, "errors": errors})
            print(role, w, name, len(trials), flush=True)
    page.context.close()
    if out.name == "after":
        assert not errors and all(
            all(t["checks"].values()) for t in trials
        ), "See tap trials"
