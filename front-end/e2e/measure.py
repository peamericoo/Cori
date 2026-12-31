"""Compare local production exports using five cold contexts and one login step."""

from os import environ

from playwright.sync_api import sync_playwright
import statistics
import gzip
import json
import pathlib

root = pathlib.Path("front-end/dist")
sizes = {
    str(p.relative_to(root)): [
        p.stat().st_size,
        len(gzip.compress(p.read_bytes(), mtime=0)),
    ]
    for p in root.rglob("*")
    if p.suffix in [".js", ".css"]
}
print(json.dumps(sizes))
print("total bytes / gzip", *[sum(row[i] for row in sizes.values()) for i in [0, 1]])
with sync_playwright() as p:
    print("WebKit", pathlib.Path(p.webkit.executable_path).exists())
    b = p.chromium.launch(executable_path=environ.get("CHROMIUM", "/usr/bin/chromium"))
    print(b.version)
    results = []
    for i in range(5):
        c = b.new_context(
            viewport={"width": 390, "height": 844},
            is_mobile=True,
            has_touch=True,
            reduced_motion="reduce",
        )
        page = c.new_page()
        page.add_init_script(
            """
            window.metrics = [0, 0, 0];
            const types = ['largest-contentful-paint', 'layout-shift', 'event'];
            for (const [index, type] of types.entries()) {
              new PerformanceObserver(list => {
                for (const entry of list.getEntries()) {
                  if (index === 0) window.metrics[0] = entry.startTime;
                  else if (index === 1 && !entry.hadRecentInput) window.metrics[1] += entry.value;
                  else if (index === 2 && entry.interactionId) {
                    window.metrics[2] = Math.max(window.metrics[2], entry.duration);
                  }
                }
              }).observe({type, buffered: true, durationThreshold: 16});
            }
            """
        )
        page.goto("http://127.0.0.1:8190/entrar")
        email = page.get_by_label("E-mail", exact=True)
        email.wait_for()
        page.wait_for_timeout(1500)
        email.fill("dr.aurora@example.test")
        page.get_by_role("button", name="Continuar", exact=True).tap()
        page.locator("input[type=password]:visible").wait_for()
        page.wait_for_timeout(550)
        results.append(page.evaluate("metrics"))
        c.close()
    print(
        "LCP ms | CLS cumulative | max event duration ms (threshold 16ms, not field INP)",
        results,
    )
    print("median", list(map(statistics.median, zip(*results))))
