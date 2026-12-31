"""Exercise legacy code fields against intercepted, synthetic responses only."""

from functools import partial
from os import environ
from pathlib import Path
from threading import Thread
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright
from serve import AppHandler, ThreadingHTTPServer


def run():
    export = Path(
        environ.get("CORI_TEST_EXPORT", Path(__file__).resolve().parents[1] / "dist")
    )
    assert (export / "index.html").is_file()
    handler = partial(AppHandler, directory=str(export))
    with (
        ThreadingHTTPServer(("127.0.0.1", 0), handler) as server,
        sync_playwright() as engine,
    ):
        Thread(target=server.serve_forever, daemon=True).start()
        origin = f"http://127.0.0.1:{server.server_port}"
        code = "synthetic-input-for-layout-test"
        seen = []
        browser = engine.chromium.launch(executable_path=environ.get("CHROMIUM"))
        context = browser.new_context(
            viewport={"width": 390, "height": 844},
            has_touch=True,
            is_mobile=True,
            service_workers="block",
        )
        page = context.new_page()
        page.set_default_timeout(8000)

        def intercept(route):
            url = urlsplit(route.request.url)
            if route.request.url.startswith(origin + "/"):
                return route.continue_()
            if url.hostname != "127.0.0.1" or not url.path.startswith(
                "/notification-links/current/"
            ):
                return route.abort()
            headers = {
                "Access-Control-Allow-Origin": origin,
                "Access-Control-Allow-Headers": "content-type,x-cori-link",
            }
            if route.request.method == "OPTIONS":
                return route.fulfill(status=200, headers=headers)
            assert code not in route.request.url
            assert route.request.headers.get("x-cori-link") == code
            action = url.path.split("/")[-1]
            if action == "inbox":
                data = {
                    "patient_id": "test",
                    "patient_name": "Teste",
                    "notifications": [],
                }
            elif action == "preferences":
                data = {
                    "enabled": False,
                    "push_enabled": False,
                    "inbox_enabled": True,
                    "realtime_enabled": False,
                    "max_notifications_per_hour": 20,
                    "quiet_hours_start": None,
                    "quiet_hours_end": None,
                }
            else:
                return route.abort()
            seen.append(action)
            return route.fulfill(json=data, headers=headers)

        context.route("**/*", intercept)
        page.goto(origin + "/paciente/inbox")
        field = page.get_by_test_id("patient-inbox-token")
        expect(field).to_have_attribute("type", "password")
        field.fill(code)
        page.get_by_test_id("patient-inbox-load").tap()
        page.get_by_text("Inbox carregada.", exact=True).wait_for()
        page.get_by_text("Abrir preferencias de notificacao", exact=True).tap()
        page.wait_for_url(origin + "/paciente/preferencias-notificacao")
        target = page.get_by_test_id("patient-notification-preferences-token")
        expect(target).to_have_attribute("type", "password")
        expect(target).to_have_value(code)
        assert set(seen) == {"inbox", "preferences"}
        assert not page.locator('a[href*="token="]').count()
        assert not page.evaluate(
            "(v) => JSON.stringify(localStorage).includes(v)", code
        )
        for separator in ("#", "?"):
            page.close()
            page = context.new_page()
            page.set_default_timeout(8000)
            seen.clear()
            page.goto(origin + "/paciente/inbox" + separator + "token=" + code)
            page.wait_for_url(origin + "/paciente/inbox")
            page.get_by_text("Inbox carregada.", exact=True).wait_for()
            assert seen == ["inbox"] and code not in page.url
            assert page.evaluate("typeof window.coriReadLink") == "undefined"
        print(
            "Fragment and old query scrubbed, header verified on intercepted requests."
        )
        print(
            "Legacy handoff ok, masked controls, no code in destination URL or local storage."
        )
        browser.close()
        server.shutdown()


if __name__ == "__main__":
    run()
