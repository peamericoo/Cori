"""Synthetic-only Chromium motion benchmark and interruption audit.

From front-end, run with CORI_SYNTHETIC_TEST=1 and the isolated seed password in
CORI_SEED_PASSWORD. Use --stage before or after. --mode performance measures
actual emulated touchscreen input with and without CDP recording. --mode stress
uses in-page events (no Playwright actionability waits), plus environmental
changes. --mode conditions records interruptions, then exercises slow reads,
CPU throttling, theme, reduced motion, visibility, keyboard resize and offline.
--mode taps uses real Chromium touchscreen dispatch on safe, hit-tested targets.
Only filtered rendering events and numeric samples are kept from the traces.
Capture begins after sign-in. Never persist page state or trace args.
"""

import argparse
import base64
import gzip
import io
import json
import math
import os
import shutil
from collections import Counter
from pathlib import Path
from urllib.parse import urlsplit

from playwright.sync_api import sync_playwright

BASE, API = "http://localhost:8090", "http://localhost:8100"
FRONT = Path(__file__).resolve().parents[1]
ROLES = ("profissional", "paciente")
STEP = 1000 / 60
DURATION = 480
SIZES = [(390, 844), (320, 568), (360, 800), (375, 667), (430, 932), (393, 852)]
INTERVALS = (50, 100, 150, 250, 500)


def save(path, data):
    path.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")))


def percentiles(values):
    numbers = sorted(values)
    if not numbers:
        return None
    return {
        f"p{p}": round(numbers[math.ceil(len(numbers) * p / 100) - 1], 2)
        for p in (50, 95, 99)
    }


def timing(times):
    dt = [y - x for x, y in zip(times, times[1:])]
    return {
        "intervals": len(dt),
        "fps": round(1000 * len(dt) / sum(dt), 2) if sum(dt) else 0,
        "ms": percentiles(dt),
        "worstMs": round(max(dt, default=0), 2),
        "missed60HzSlots": sum(max(0, round(d / STEP) - 1) for d in dt),
    }


def bundle(folder):
    files = [f.read_bytes() for f in folder.rglob("*") if f.suffix in (".js", ".css")]
    return {
        "files": len(files),
        "bytes": sum(map(len, files)),
        "gzip": sum(len(gzip.compress(data, mtime=0)) for data in files),
    }


def only_local(route):
    req = route.request
    url = req.url
    if not url.startswith((BASE + "/", API + "/", "data:", "blob:")):
        return route.abort()
    if req.method not in ("GET", "HEAD", "OPTIONS") and not (
        req.method == "POST" and urlsplit(url).path in ("/auth/login", "/auth/refresh")
    ):
        return route.abort()
    route.continue_()


def login(browser, role):
    patient = role == ROLES[1]
    context = browser.new_context(
        viewport={"width": 390, "height": 844},
        is_mobile=True,
        has_touch=True,
        locale="pt-BR",
        timezone_id="America/Sao_Paulo",
        reduced_motion="reduce",
        service_workers="block",
    )
    context.route("**/*", only_local)
    page = context.new_page()
    errors = []
    page.on("pageerror", lambda error: errors.append(error.name))
    page.set_default_timeout(8500)
    # Count commits, not function-component calls. Missing injection is reported as null.
    page.add_init_script("""window.commits = [];
    window.__REACT_DEVTOOLS_GLOBAL_HOOK__ = {
      supportsFiber:true, inject:()=>1, onCommitFiberUnmount(){},
      onCommitFiberRoot:()=> window.commits.push(performance.now())
    }""")
    # Keep the transport local. The stress run can deliver the same harmless
    # invalidation consumed on a real connection, without writing server data.
    page.add_init_script("""{
      let current;
      window.WebSocket=class extends WebSocket {
        constructor(url, options){
          if (new URL(url).origin !== 'ws://localhost:8100') throw Error('loopback only');
          super(url, options);
          current=this;
        }
      };
      window.invalidateView=()=>{
        if(current?.readyState!==WebSocket.OPEN)return false;
        current.dispatchEvent(new MessageEvent("message",{data:'{"type":"availability_changed"}'}));
        return true;
      };
    }""")
    page.goto(BASE + "/entrar")
    page.get_by_label("E-mail", exact=True).fill(
        "paciente1@example.test" if patient else "dr.aurora@example.test"
    )
    page.get_by_role("button", name="Continuar", exact=True).tap()
    page.locator("input[type=password]:visible").fill(os.environ["CORI_SEED_PASSWORD"])
    for name in ("Entrar", "Só desta vez", "Pular" if patient else "Pular guia"):
        page.get_by_role("button", name=name, exact=True).tap()
    page.locator(".pt-hero" if patient else ".co-event").first.wait_for()
    page.emulate_media(reduced_motion="no-preference")
    page.evaluate("async()=>{await document.fonts.ready}")
    page.wait_for_timeout(520)
    assert not page.locator("input[type=password]").count()
    assert not errors, errors
    return page, errors


# Allowlisted rendering data only. CDP Tracing can otherwise contain URLs, user
# content, network headers and script arguments even without screenshots.
TRACE_NAMES = {
    "Layout",
    "UpdateLayoutTree",
    "Paint",
    "PrePaint",
    "CompositeLayers",
    "Layerize",
    "DrawFrame",
    "DroppedFrame",
    "Commit",
    "RasterTask",
    "RunTask",
    "BeginFrame",
    "AnimationFrame",
    "FireAnimationFrame",
    "EventDispatch",
}


def start_trace(cdp):
    events = []
    ready = []

    def collect(batch):
        for event in batch["value"]:
            if event["name"] in TRACE_NAMES:
                events.append(
                    {
                        key: event[key]
                        for key in ("ts", "dur", "ph", "pid", "tid", "name")
                        if key in event
                    }
                )

    cdp.on("Tracing.dataCollected", collect)
    cdp.on("Tracing.tracingComplete", lambda _: ready.append(True))
    cdp.send(
        "Tracing.start",
        {
            "categories": "devtools.timeline,disabled-by-default-devtools.timeline.frame",
            "transferMode": "ReportEvents",
        },
    )

    def finish(page, path):
        cdp.send("Tracing.end")
        for _ in range(200):
            if ready:
                break
            page.wait_for_timeout(30)
        assert ready, "incomplete trace"
        with gzip.open(path, "wt") as out:
            json.dump({"traceEvents": events}, out, separators=(",", ":"))
        totals = Counter(item["name"] for item in events)
        return {
            name: {
                "events": count,
                "sumMs": round(
                    sum(e.get("dur", 0) for e in events if e["name"] == name) / 1000, 2
                ),
            }
            for name, count in sorted(totals.items())
        }

    return finish


def capture(cdp):
    frames = []

    def record(frame):
        frames.append((frame["metadata"]["timestamp"], frame["data"]))
        cdp.send("Page.screencastFrameAck", {"sessionId": frame["sessionId"]})

    cdp.on("Page.screencastFrame", record)
    cdp.send(
        "Page.startScreencast", {"format": "jpeg", "quality": 91, "everyNthFrame": 1}
    )
    return frames


def export_frames(folder, frames, taps, origin):
    from PIL import Image, ImageChops, ImageStat

    folder.mkdir(exist_ok=True)
    stamps = []
    low_contrast = []
    previous = None
    for i, (stamp, encoded) in enumerate(frames):
        jpeg = base64.b64decode(encoded)
        (folder / f"{i:04}.jpg").write_bytes(jpeg)
        image = Image.open(io.BytesIO(jpeg)).convert("L")
        delta = (
            ImageStat.Stat(ImageChops.difference(previous, image)).mean[0]
            if previous
            else 0
        )
        sigma = ImageStat.Stat(image).stddev[0]
        # The textured paper has sigma 3.77 on the 390×844 light theme.
        # Exclude chrome and bottom actions. Inspect candidates manually.
        if image.size == (390, 844):
            region = image.crop((12, 80, 378, 689))
            if ImageStat.Stat(region).stddev[0] < 4:
                low_contrast.append(i)
        stamps.append(
            [stamp, round(stamp * 1000 - origin, 3), round(delta, 4), round(sigma, 2)]
        )
        previous = image
    save(folder / "frames.json", stamps)
    assert stamps
    # CDP emits only changed surfaces, so missing packets aren't missed vsyncs.
    frames_ms = [s[1] for s in stamps]
    response = [
        next(
            (
                round(t - t0, 2)
                for _, t, delta, _ in stamps
                if t0 <= t <= t0 + DURATION and delta > 0.1
            ),
            None,
        )
        for t0 in taps
    ]
    return {
        "frames": len(frames),
        "fpsWall": timing(frames_ms)["fps"],
        "interFrameMs": timing(frames_ms)["ms"],
        "firstChangeMs": response,
        "blankCandidates": [i for i, s in enumerate(stamps) if s[3] < 2],
        "lowContrastBody": low_contrast,
    }


MONITOR = """()=>{
 const log=window.motionAudit={t:[],down:[],click:[],events:{},react:commits.length>0};
 commits.length=0;
 for (const type of ['longtask','long-animation-frame','layout-shift','event']) {
   if (!PerformanceObserver.supportedEntryTypes.includes(type)) continue;
   const dest=log.events[type]=[];
   new PerformanceObserver(batch=>{
     for (const e of batch.getEntries()){
       if(type==='event' && !e.interactionId) continue;
       dest.push([e.startTime,e.duration,e.value,e.hadRecentInput,e.interactionId])
     }
   }).observe({type,durationThreshold:16})
 }
 addEventListener('pointerdown',e=>log.down.push(e.timeStamp),true);
 addEventListener('click',e=>log.click.push(performance.now()),true);
 let running=true;
 window.stopAudit=()=>{
   running=false;
   return {...log,origin:performance.timeOrigin,commits:log.react?commits:null}
 };
 requestAnimationFrame(function update(t){
   if(!running)return;
   log.t.push(t);requestAnimationFrame(update)
 });
}"""


def metrics(cdp):
    data = cdp.send("Performance.getMetrics")["metrics"]
    return {item["name"]: item["value"] for item in data}


def totals(before, after):
    elapsed = after["Timestamp"] - before["Timestamp"]
    delta = {
        key: round(
            (after[key] - before[key]) * (1000 if key.endswith("Duration") else 1), 3
        )
        for key in (
            "LayoutCount",
            "LayoutDuration",
            "RecalcStyleCount",
            "RecalcStyleDuration",
            "ScriptDuration",
            "TaskDuration",
            "ThreadTime",
            "ProcessTime",
        )
        if key in before and key in after
    }
    delta["mainTaskPct"] = round(0.1 * delta["TaskDuration"] / elapsed, 2)
    delta["processCPUPercentOfCore"] = round(100 * delta["ProcessTime"] / elapsed, 2)
    delta["elapsedMs"] = round(elapsed * 1000, 2)
    for key in ("JSHeapUsedSize", "Nodes", "Documents", "JSEventListeners"):
        delta[key] = [before[key], after[key]]
    return delta


def steps(role):
    if role == ROLES[0]:
        return [
            ("consulta", ".co-event"),
            ("fechar", 'dialog[open] [aria-label="Fechar"]'),
            ("menu", '[aria-label="Menu"]'),
            ("recolher", '[aria-label="Menu"]'),
            ("pacientes", ".co-tabs > :nth-child(3)"),
            ("inicio", ".co-tabs > :first-child"),
        ]
    return [
        ("resposta", "Recusar horário"),
        ("voltar", "Voltar"),
        ("consultas", ".co-tabs > :nth-child(2)"),
        ("anteriores", "Anteriores"),
        ("conta", ".co-tabs > :nth-child(5)"),
        ("inicio", ".co-tabs > :first-child"),
    ]


def target(page, selector):
    if selector.startswith((".", "[", "dialog")):
        return page.locator(selector).first
    return page.get_by_role("button", name=selector, exact=True)


def performance(browser, role, video, out, loops):
    page, errors = login(browser, role)
    folder = out / (role + ("-cdp" if video else "-livre"))
    folder.mkdir(exist_ok=True)
    cdp = page.context.new_cdp_session(page)
    cdp.send("Performance.enable", {"timeDomain": "timeTicks"})
    cdp.send("HeapProfiler.collectGarbage")
    clean_before = metrics(cdp)
    finish_trace = start_trace(cdp)
    frames = capture(cdp) if video else []
    page.evaluate(MONITOR)
    page.wait_for_timeout(240)
    before = metrics(cdp)
    labels = []
    for _ in range(loops):
        for label, selector in steps(role):
            item = target(page, selector)
            item.wait_for()
            if label == "consulta":
                item.evaluate(
                    "e=>e.scrollIntoView({block:'center',behavior:'instant'})"
                )
                page.wait_for_timeout(150)
            print(role, video, label, flush=True)
            x, y = item.evaluate("""e=>{
                const r=e.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;
                if(!e.contains(document.elementFromPoint(x,y)))throw Error('covered target');
                return [x,y]
            }""")
            page.touchscreen.tap(x, y)
            labels.append(label)
            page.wait_for_timeout(DURATION + 110)
    after = metrics(cdp)
    data = page.evaluate("stopAudit()")
    data["labels"] = labels
    save(folder / "runtime.json", data)
    if video:
        cdp.send("Page.stopScreencast")
    trace = finish_trace(page, folder / "render.json.gz")
    cdp.send("HeapProfiler.collectGarbage")
    clean_after = metrics(cdp)
    page.context.close()
    events = data["events"]
    taps = data["down"]
    assert len(labels) == len(taps) == len(data["click"]), (labels, taps)
    summary = {
        "role": role,
        "capture": video,
        "raf": timing(data["t"]),
        "pointerToClickMs": percentiles([t - t0 for t0, t in zip(taps, data["click"])]),
        "eventsMs16Plus": percentiles([e[1] for e in events["event"]]),
        "longTasks": [e[1] for e in events["longtask"]],
        "longAnimationFrames": [e[1] for e in events["long-animation-frame"]],
        "layoutShifts": round(sum(e[2] for e in events["layout-shift"] if not e[3]), 5),
        "reactCommits": len(data["commits"]) if data["react"] else None,
        "afterGC": {
            k: [clean_before[k], clean_after[k]]
            for k in ("JSHeapUsedSize", "Nodes", "Documents", "JSEventListeners")
        },
        "trace": trace,
        "metrics": totals(before, after),
        "errors": errors,
    }
    if video:
        summary["cdp"] = export_frames(folder / "frames", frames, taps, data["origin"])
    by_action = {}
    for label in dict.fromkeys(labels):
        samples = []
        for name, tap in zip(labels, taps):
            if name != label:
                continue
            # Include the vsync slot crossing pointerdown, even on a slow opening.
            start = max(i for i, t in enumerate(data["t"]) if t <= tap)
            end = next(
                (i for i, t in enumerate(data["t"]) if t >= tap + DURATION),
                len(data["t"]) - 1,
            )
            seq = data["t"][start : end + 1]
            samples.extend(y - x for x, y in zip(seq, seq[1:]))
        cumulative = [0]
        for sample in samples:
            cumulative.append(cumulative[-1] + sample)
        by_action[label] = timing(cumulative)
    summary["transitions"] = by_action
    save(folder / "summary.json", summary)
    assert not errors, errors
    return summary


def run():
    args = argparse.ArgumentParser(description=__doc__)
    args.add_argument("--stage", required=True, choices=("before", "after", "smoke"))
    args.add_argument(
        "--mode",
        choices=("performance", "stress", "conditions", "taps"),
        default="performance",
    )
    args.add_argument("--loops", type=int, default=3)
    args.add_argument("--dist", type=Path, default=FRONT / "dist")
    args.add_argument("--role", choices=ROLES)
    options = args.parse_args()
    if os.environ.get("CORI_SYNTHETIC_TEST") != "1" or not os.environ.get(
        "CORI_SEED_PASSWORD"
    ):
        raise RuntimeError("Local synthetic installation required")
    out = Path(os.getenv("CORI_WEB_EVIDENCE", "e2e-artifacts/motion")) / options.stage
    out.mkdir(parents=True, exist_ok=True)
    roles = [options.role] if options.role else ROLES
    with sync_playwright() as pw:
        browser = pw.chromium.launch(
            executable_path=os.getenv("CHROMIUM") or shutil.which("chromium")
        )
        if options.mode == "performance":
            results = {
                "browser": browser.version,
                "bundle": bundle(options.dist),
                "runs": [],
            }
            for role in roles:
                for video in (False, True) if role == ROLES[0] else (True, False):
                    results["runs"].append(
                        performance(browser, role, video, out, options.loops)
                    )
                    save(out / "performance.json", results)
        else:
            from stress_motion_cases import stress, conditions, taps

            for role in roles:
                {"stress": stress, "conditions": conditions, "taps": taps}[
                    options.mode
                ](browser, role, out)
        browser.close()


if __name__ == "__main__":
    run()
